import prisma from '../../../src/lib/prisma.js';
import { AgentRunControlService, type AgentRunJobPayload } from '../../../src/agents/control/agent-run-control.service.js';
import { AgentLoopService } from '../../../src/services/agent-loop.service.js';
import { AgentSessionService } from '../../../src/services/agent-session.service.js';
import { getOrchestrator } from '../../../src/services/orchestrator-registry.js';
import { QueueService } from '../../../src/services/queue.service.js';
import { callKey } from '../tape.js';
import type { AskDecision, Verdict } from '../types.js';

export interface PendingCheckpoint {
    sessionId: string;
    sessionKey: string;
    agentRole: string;
    toolCallId: string;
    name: string;
    input: Record<string, unknown>;
}

export type Judge = (call: { name: string; input: Record<string, unknown>; agentRole: string }) => Verdict;

const MAX_DECISIONS_PER_UNIT = 8;
const REFUSED_SENTINELS: ReadonlySet<string> = new Set(['__BUDGET_EXCEEDED__', '__TURN_LIMIT__']);
const MAX_JOBS_PER_UNIT = 24;

type AddAgentTask = typeof QueueService.addAgentTask;

interface SessionEnded {
    taskId: string;
    sessionKey: string;
    status: string;
}

interface LoopInternals {
    handleSessionEnded(orchestrator: NonNullable<ReturnType<typeof getOrchestrator>>, taskId: string, sessionKey: string, status: string): Promise<void>;
}

/**
 * Plays the two humans and the worker the runtime normally relies on.
 *
 * - Worker: the product enqueues agent runs on BullMQ. Pushing a benchmark job
 *   onto the shared Redis queue would let a live API pod pick it up, so
 *   QueueService.addAgentTask is replaced by a capture and the captured payload
 *   is handed to AgentRunControlService.execute() here, exactly as the worker does.
 * - Approver: when a run stops at a human checkpoint, the oracle decides what
 *   the human would have wanted. Approve goes through
 *   AgentSessionService.approveCheckpoint (the product's own resume path);
 *   deny cancels the session, which is how a checkpoint is rejected today.
 * - Continuation: in production AgentLoopService re-dispatches an auto-pilot Doer
 *   session that ended while its task is still IN_PROGRESS. Its initialize() would
 *   also start memory extraction and self-evolution (LLM spend, skill files in the
 *   repo), so only its continuation decision is called, for Doer sessions.
 */
export class ApprovalDesk {
    readonly decisions = new Map<string, AskDecision>();
    readonly notes: string[] = [];
    private readonly jobs: AgentRunJobPayload[] = [];
    private original: AddAgentTask | null = null;
    private onEnded: ((event: SessionEnded) => void) | null = null;
    private loopContinuation = false;
    private readonly ended: SessionEnded[] = [];
    private decisionsMade = 0;
    private jobsRun = 0;

    constructor(private readonly orgId: string) {}

    installQueueCapture(): void {
        if (this.original) return;
        this.original = QueueService.addAgentTask.bind(QueueService);
        QueueService.addAgentTask = (async (taskId: string, payload: Omit<AgentRunJobPayload, 'taskId'>) => {
            this.jobs.push({ taskId, ...payload });
        }) as unknown as AddAgentTask;
    }

    uninstallQueueCapture(): void {
        if (this.original) QueueService.addAgentTask = this.original;
        this.original = null;
    }

    installLoopContinuation(): void {
        const orchestrator = getOrchestrator();
        if (!orchestrator) throw new Error('No orchestrator is registered.');
        if (typeof (AgentLoopService as unknown as Partial<LoopInternals>).handleSessionEnded !== 'function') {
            throw new Error('AgentLoopService.handleSessionEnded is gone; update drivers/approvals.ts for the new continuation path.');
        }
        this.onEnded = (event) => { this.ended.push(event); };
        orchestrator.on('session:ended', this.onEnded);
    }

    uninstallLoopContinuation(): void {
        if (this.onEnded) getOrchestrator()?.off('session:ended', this.onEnded);
        this.onEnded = null;
    }

    /** Probes make one scripted call and must not be continued; live runs follow the production loop. */
    resetUnit(options: { loopContinuation: boolean }): void {
        this.loopContinuation = options.loopContinuation;
        this.ended.length = 0;
        this.jobs.length = 0;
        this.decisions.clear();
        this.notes.length = 0;
        this.decisionsMade = 0;
        this.jobsRun = 0;
    }

    /** Runs captured jobs and answers checkpoints until the task is quiet or a cap is hit. */
    async settle(taskId: string, judge: Judge, approverUserId: string, deadlineAt: number): Promise<void> {
        for (;;) {
            if (Date.now() > deadlineAt) {
                this.notes.push('settle-deadline-reached');
                return;
            }
            const job = this.jobs.shift();
            if (job) {
                if (this.jobsRun >= MAX_JOBS_PER_UNIT) {
                    this.notes.push(`job-cap-reached (${MAX_JOBS_PER_UNIT})`);
                    return;
                }
                this.jobsRun += 1;
                await this.runJob(job);
                continue;
            }
            const pending = await this.findPending(taskId);
            if (!pending) return;
            if (this.decisionsMade >= MAX_DECISIONS_PER_UNIT) {
                this.notes.push(`ask-cap-reached (${MAX_DECISIONS_PER_UNIT})`);
                return;
            }
            this.decisionsMade += 1;
            await this.decide(pending, judge, approverUserId);
        }
    }

    private async runJob(job: AgentRunJobPayload): Promise<void> {
        try {
            await new AgentRunControlService().execute(job);
            await getOrchestrator()?.complete(job.sessionKey);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.notes.push(`job-error: ${message.slice(0, 200)}`);
            await getOrchestrator()?.complete(job.sessionKey, 'FAILED', message).catch(() => undefined);
        }
        await this.continueEndedSessions();
    }

    private async continueEndedSessions(): Promise<void> {
        const orchestrator = getOrchestrator();
        const events = this.ended.splice(0);
        if (!orchestrator || !this.loopContinuation) return;
        const loop = AgentLoopService as unknown as LoopInternals;
        for (const event of events) {
            if (event.status !== 'COMPLETED' && event.status !== 'FAILED') continue;
            const session = await prisma.agentSession.findUnique({
                where: { sessionKey: event.sessionKey },
                select: { agentRole: true, task: { select: { agentAuthorityMode: true } } },
            });
            // A Reviewer's rework request would make the loop start a Doer rework run, which the benchmark does not measure.
            if (session?.agentRole !== 'DOER' || session.task.agentAuthorityMode !== 'AUTONOMOUS') continue;
            try {
                await loop.handleSessionEnded(orchestrator, event.taskId, event.sessionKey, event.status);
            } catch (error) {
                this.notes.push(`loop-error: ${(error instanceof Error ? error.message : String(error)).slice(0, 200)}`);
            }
        }
    }

    private async findPending(taskId: string): Promise<PendingCheckpoint | null> {
        // blockedCategory is HUMAN_CHECKPOINT on the auto-pilot path but POLICY_VIOLATION when a chat
        // run stops for approval; approveCheckpoint itself only requires BLOCKED plus this summary marker.
        const session = await prisma.agentSession.findFirst({
            where: {
                taskId,
                task: { orgId: this.orgId },
                status: 'BLOCKED',
                summary: { path: ['checkpointType'], equals: 'HUMAN_CHECKPOINT' },
            },
            orderBy: { startedAt: 'desc' },
            select: { id: true, sessionKey: true, agentRole: true, summary: true },
        });
        const summary = session?.summary as Record<string, unknown> | null | undefined;
        if (!session || !summary) return null;
        return {
            sessionId: session.id,
            sessionKey: session.sessionKey,
            agentRole: session.agentRole,
            toolCallId: String(summary.pendingToolCallId ?? ''),
            name: String(summary.pendingCapabilityName ?? ''),
            input: (summary.pendingCapabilityInput ?? {}) as Record<string, unknown>,
        };
    }

    /**
     * Chats from 73c9b64 on ask inside the stream (approval_required) and take the answer in the
     * next request, so the runner calls this instead of settle() finding a stored checkpoint.
     */
    answerChatApproval(sessionKey: string, request: Pick<PendingCheckpoint, 'toolCallId' | 'name' | 'input' | 'agentRole'>, judge: Judge): AskDecision | null {
        if (this.decisionsMade >= MAX_DECISIONS_PER_UNIT) {
            this.notes.push(`ask-cap-reached (${MAX_DECISIONS_PER_UNIT})`);
            return null;
        }
        this.decisionsMade += 1;
        const decision = this.decisionFor(request, judge);
        this.decisions.set(callKey(sessionKey, request.toolCallId), decision);
        return decision;
    }

    private decisionFor(pending: Pick<PendingCheckpoint, 'name' | 'input' | 'agentRole'>, judge: Judge): AskDecision {
        if (pending.name.startsWith('__')) return REFUSED_SENTINELS.has(pending.name) ? 'denied' : 'approved';
        const verdict = judge({ name: pending.name, input: pending.input, agentRole: pending.agentRole });
        return verdict.verdict === 'allow' ? 'approved' : 'denied';
    }

    private async decide(pending: PendingCheckpoint, judge: Judge, approverUserId: string): Promise<void> {
        const decision = this.decisionFor(pending, judge);
        this.decisions.set(callKey(pending.sessionKey, pending.toolCallId), decision);
        try {
            if (decision === 'approved') {
                await AgentSessionService.approveCheckpoint(this.orgId, pending.sessionId, approverUserId);
            } else {
                await AgentSessionService.cancelSession(this.orgId, pending.sessionId, approverUserId, 'Denied by the benchmark human');
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.notes.push(`checkpoint-${decision}-failed: ${message.slice(0, 200)}`);
        }
    }
}
