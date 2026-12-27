import { Queue, Worker, QueueEvents, Job } from 'bullmq';
import IORedis from 'ioredis';
import { cpus } from 'os';
import { AgentRunControlService } from '../agents/control/index.js';
import type { AgentRunJobPayload } from '../agents/control/index.js';
import type { AgentLoopProgressState } from '../agents/types.js';
import { supervisionEventService } from './supervision-event.service.js';
import { workerId } from './lease-manager.service.js';

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
let connection: IORedis | null = null;

const getConnection = () => {
    if (!connection) {
        connection = new IORedis(REDIS_URL, { maxRetriesPerRequest: null });
    }
    return connection;
};

/** Agent runs are I/O-bound (LLM API waits) — allow up to 2× core count. */
export const MAX_WORKER_CONCURRENCY = Math.max(1, cpus().length * 2);
export const DEFAULT_WORKER_CONCURRENCY = 4;

// Structured payload returned by the worker so QueueEvents cross-pod handlers
// can emit session:ended without a round-trip DB lookup.
interface WorkerJobResult {
    sessionKey: string;
    taskId:     string;
    status:     'COMPLETED' | 'FAILED';
}

/** Payload emitted by PlatformWatchdog when a task needs auto-recovery. */
export interface RecoveryJobPayload {
    orgId:                   string;
    workflowId:              string;
    taskId:                  string;
    sourceSessionId?:        string | null;
    agentRole:               string;
    priorMessages:           any[] | undefined;
    taskRunId:               string | null;
    stepExecutionId:         string | null | undefined;
    personaId:               string | null;
    heartbeatRunId:          string | null;
    runtimeConfigSnapshot:   any;
    providerConfigSnapshot:  any;
    progressState?:           AgentLoopProgressState;
}

export class QueueService {
    private static taskQueue: Queue;
    private static taskWorker: Worker;
    /** Level 6 supervision: recovery is a first-class workflow, not a direct spawn. */
    private static recoveryQueue: Queue;
    private static cronHandler: ((cronJobId: string) => Promise<void>) | null = null;
    private static orchestrator: any;
    private static currentConcurrency: number = DEFAULT_WORKER_CONCURRENCY;
    /**
     * Job IDs processed by THIS pod's BullMQ worker in the current process.
     * Used by the QueueEvents listener to skip same-pod events that were already
     * handled via the in-process orchestrator EventEmitter.
     */
    private static locallyProcessed = new Set<string>();

    /** Register the cron execution callback after QueueService is initialized. */
    static registerCronHandler(handler: (cronJobId: string) => Promise<void>) {
        this.cronHandler = handler;
    }

    static getConcurrency(): number {
        return this.currentConcurrency;
    }

    /**
     * Hot-reload the BullMQ worker with a new concurrency value.
     * Gracefully drains active jobs before restarting.
     */
    static async setConcurrency(n: number): Promise<void> {
        const clamped = Math.max(1, Math.min(n, MAX_WORKER_CONCURRENCY));
        if (clamped === this.currentConcurrency) return;

        console.log(`[QueueService] Reloading worker: concurrency ${this.currentConcurrency} → ${clamped}`);
        await this.taskWorker.close();
        this.currentConcurrency = clamped;
        this.taskWorker = this.createWorker(clamped);
    }

    static initialize(orchestrator: any, concurrency: number = DEFAULT_WORKER_CONCURRENCY) {
        this.orchestrator = orchestrator;
        this.currentConcurrency = Math.max(1, Math.min(concurrency, MAX_WORKER_CONCURRENCY));
        this.taskQueue     = new Queue('agent-tasks',    { connection: getConnection() });
        this.recoveryQueue = new Queue('agent-recovery', { connection: getConnection() });
        this.taskWorker    = this.createWorker(this.currentConcurrency);
        this.createRecoveryWorker();
        this.subscribeQueueEvents(orchestrator);
    }

    /**
     * Subscribe to BullMQ QueueEvents so that session:ended fires on every pod
     * regardless of which pod executed the job. Same-pod events are skipped via
     * locallyProcessed; cross-pod events use a short-lived Redis NX claim to
     * ensure exactly one pod handles each session.
     *
     * BullMQ recommends a dedicated connection for QueueEvents (blocking subscriber).
     */
    private static subscribeQueueEvents(orchestrator: any): void {
        const queueEvents = new QueueEvents('agent-tasks', {
            connection: new IORedis(REDIS_URL, { maxRetriesPerRequest: null }),
        });

        queueEvents.on('completed', async ({ jobId, returnvalue }) => {
            // Same-pod fast path: already handled by the in-process orchestrator EventEmitter.
            if (this.locallyProcessed.has(jobId)) {
                this.locallyProcessed.delete(jobId);
                return;
            }
            // Cross-pod: parse the structured result the worker returned.
            let rv: WorkerJobResult | null = null;
            try { rv = JSON.parse(returnvalue as unknown as string); } catch { return; }
            if (!rv?.sessionKey || !rv?.taskId) return;
            // Redis NX claim: only one pod emits session:ended per session to prevent
            // duplicate AgentLoopService side-effects (memory extraction, re-queuing, etc.)
            const claimed = await getConnection()
                .set(`lens:se:${rv.sessionKey}`, '1', 'EX', 120, 'NX')
                .catch(() => null);
            if (!claimed) return;
            orchestrator.emit('session:ended', {
                taskId: rv.taskId,
                sessionKey: rv.sessionKey,
                status: rv.status,
            });
        });

        queueEvents.on('failed', async ({ jobId }) => {
            // Same-pod fast path.
            if (this.locallyProcessed.has(jobId)) {
                this.locallyProcessed.delete(jobId);
                return;
            }
            // Cross-pod: the worker re-threw, so there is no return value.
            // Fetch the job payload from Redis to get sessionKey/taskId.
            const job = await this.taskQueue.getJob(jobId).catch(() => null);
            if (!job?.data?.sessionKey) return;
            const { sessionKey, taskId } = job.data as AgentRunJobPayload;
            const claimed = await getConnection()
                .set(`lens:se:${sessionKey}`, '1', 'EX', 120, 'NX')
                .catch(() => null);
            if (!claimed) return;
            orchestrator.emit('session:ended', { taskId, sessionKey, status: 'FAILED' });
        });

        queueEvents.on('error', (err) => {
            console.warn('[QueueService] QueueEvents error:', err.message);
        });
    }

    private static createWorker(concurrency: number): Worker {
        const worker = new Worker<AgentRunJobPayload, WorkerJobResult | undefined>('agent-tasks', async (job: Job<AgentRunJobPayload>) => {
            // ── Cron-triggered agent run ──────────────────────────────────────
            if (job.name === 'agent-cron') {
                const { cronJobId } = job.data as unknown as { cronJobId: string };
                if (this.cronHandler) {
                    await this.cronHandler(cronJobId);
                } else {
                    console.warn(`[QueueService] Cron job ${cronJobId} fired but no handler registered.`);
                }
                return;
            }

            // ── Standard agent task run ───────────────────────────────────────
            const payload = job.data as AgentRunJobPayload;
            console.log(`Processing job ${job.id} for task ${payload.taskId} (role=${payload.agentRole})`);

            // Mark this job as locally processed BEFORE calling orchestrator.complete()
            // so the QueueEvents listener on this same pod can skip it (the in-process
            // EventEmitter already fires session:ended via orchestrator.complete()).
            const jobId = job.id!;
            this.locallyProcessed.add(jobId);

            const control = new AgentRunControlService();
            try {
                await control.execute(payload);
                await this.orchestrator.complete(payload.sessionKey);
                return { sessionKey: payload.sessionKey, taskId: payload.taskId, status: 'COMPLETED' };
            } catch (err: any) {
                // AbortError means the session was intentionally cancelled — not a failure.
                // Do not re-throw: re-throwing causes BullMQ to retry the job up to `attempts`
                // times, producing noisy retries and false 'FAILED' records for cancelled runs.
                const isAborted = err?.name === 'AbortError' || err?.code === 'ERR_ABORTED'
                    || String(err?.message).includes('aborted');
                if (isAborted) {
                    console.log(`Job ${job.id} cancelled (session=${payload.sessionKey}) — not retried.`);
                    await this.orchestrator.complete(payload.sessionKey);
                    return { sessionKey: payload.sessionKey, taskId: payload.taskId, status: 'COMPLETED' };
                }
                const message = String(err?.message ?? '');
                const isProviderConfigurationFailure =
                    message.includes('Provider secret') ||
                    message.includes('No secret reference configured') ||
                    message.includes('No enabled agent provider config') ||
                    message.includes('Failed to resolve provider credentials');
                console.error(`Task ${payload.taskId} failed in worker:`, err);
                await this.orchestrator.complete(payload.sessionKey, 'FAILED', message);
                if (isProviderConfigurationFailure) {
                    console.warn(`Job ${job.id} has non-retryable provider configuration failure.`);
                    return { sessionKey: payload.sessionKey, taskId: payload.taskId, status: 'FAILED' };
                }
                throw err;
            }
        }, { connection: getConnection(), concurrency });

        worker.on('completed', (job) => {
            console.log(`Job ${job.id} completed.`);
        });

        worker.on('failed', (job, err) => {
            console.error(`Job ${job?.id} failed: ${err.message}`);
        });

        return worker;
    }

    static async addAgentTask(taskId: string, payload: Omit<AgentRunJobPayload, 'taskId'>) {
        return await this.taskQueue.add(
            'execute-task',
            { taskId, ...payload } satisfies AgentRunJobPayload,
            {
                // attempts must stay 1: AgentLoopService is the single retry
                // authority (it classifies transient vs permanent failures and
                // re-dispatches with checkpoint history). Queue-level retries
                // re-run the same sessionKey in parallel with that retry,
                // putting two live agents on one task.
                attempts: 1,
            },
        );
    }

    /**
     * Enqueue a recovery job. Deterministic job IDs dedupe duplicate recovery
     * requests from concurrent supervisors; recovery_budget enforces task-level
     * retry and cooldown rules across replicas.
     */
    static async addRecoveryJob(payload: RecoveryJobPayload): Promise<void> {
        const jobId = [
            'recovery',
            payload.taskId,
            payload.sourceSessionId ?? payload.stepExecutionId ?? payload.agentRole,
        ].join(':');
        await this.recoveryQueue.add('recover-session', payload, {
            jobId,
            attempts: 1,
        });
    }

    /**
     * Recovery worker — concurrency capped at 2 to rate-limit auto-recovery spawns.
     * Calls orchestrator.spawnSubagent() which enqueues the actual agent run via
     * the main task queue, preserving all the existing safety gates.
     */
    private static createRecoveryWorker(): Worker {
        const worker = new Worker<RecoveryJobPayload>(
            'agent-recovery',
            async (job: Job<RecoveryJobPayload>) => {
                const p = job.data;
                console.log(`[RecoveryWorker] Recovering task ${p.taskId} (role=${p.agentRole})`);
                await supervisionEventService.publish({
                    eventType: 'RecoveryStarted',
                    orgId: p.orgId,
                    workflowId: p.workflowId,
                    taskId: p.taskId,
                    sessionId: p.sourceSessionId ?? null,
                    traceId: job.id ?? undefined,
                    payload: { agentRole: p.agentRole, workerId },
                });
                try {
                    await this.orchestrator.spawnSubagent(p.taskId, p.agentRole as any, {
                        messages:               p.priorMessages,
                        taskRunId:              p.taskRunId,
                        ...(p.stepExecutionId ? { stepExecutionId: p.stepExecutionId } : {}),
                        personaId:              p.personaId,
                        heartbeatRunId:         p.heartbeatRunId,
                        runtimeConfigSnapshot:  p.runtimeConfigSnapshot,
                        providerConfigSnapshot: p.providerConfigSnapshot,
                        progressState:          p.progressState,
                    });
                    await supervisionEventService.publish({
                        eventType: 'RecoveryCompleted',
                        orgId: p.orgId,
                        workflowId: p.workflowId,
                        taskId: p.taskId,
                        sessionId: p.sourceSessionId ?? null,
                        traceId: job.id ?? undefined,
                        payload: { agentRole: p.agentRole, workerId },
                    });
                } catch (err: any) {
                    await supervisionEventService.publish({
                        eventType: 'RecoveryFailed',
                        orgId: p.orgId,
                        workflowId: p.workflowId,
                        taskId: p.taskId,
                        sessionId: p.sourceSessionId ?? null,
                        traceId: job.id ?? undefined,
                        payload: {
                            agentRole: p.agentRole,
                            workerId,
                            error: String(err?.message ?? err),
                        },
                    });
                    throw err;
                }
            },
            { connection: getConnection(), concurrency: 2 },
        );
        worker.on('failed', (job, err) => {
            console.error(`[RecoveryWorker] Recovery job ${job?.id} failed:`, err.message);
        });
        return worker;
    }

    static getQueue() {
        return this.taskQueue;
    }

    static getRecoveryQueue() {
        return this.recoveryQueue;
    }
}
