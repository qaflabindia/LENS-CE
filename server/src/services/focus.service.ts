/**
 * PlatformWatchdogService
 *
 * Runs every TICK_MS. On each tick it gathers a cross-layer snapshot of
 * every LENS org's activity and emits it over WebSocket as PLATFORM_HEARTBEAT.
 *
 * Layers observed:
 *   Sessions   — RUNNING (heartbeat age), QUEUED (wait time), recent STALE
 *   Tasks      — counts by status; stalled = IN_PROGRESS with no live session
 *   Runs/Steps — running TaskRuns, ACTIVE/BLOCKED/READY step executions
 *   Queue      — BullMQ: waiting / active / failed job counts
 *   Crons      — overdue, upcoming within 5 min, recently failed
 *   Feed       — last FEED_LIMIT high-signal AgentEvents across all sessions
 *   Anomalies  — cross-layer issues detected this tick (warn / critical)
 *   Next       — what the platform is about to do (predictions)
 *
 * Critical anomalies emit both PLATFORM_HEARTBEAT and PLATFORM_ANOMALY.
 */

import prisma from '../lib/prisma.js';
import { Prisma } from '@prisma/client';
import { emitToOrganization } from '../lib/socket.js';
import { QueueService, type RecoveryJobPayload } from './queue.service.js';
import type { AgentOrchestratorService } from './agent-orchestrator.service.js';
import { isDeadProcess } from '../agents/control/dead-session-detector.js';
import { supervisionEventService } from './supervision-event.service.js';
import { workerId } from './lease-manager.service.js';
import type { AgentLoopProgressState } from '../agents/types.js';

// ── Thresholds ────────────────────────────────────────────────────────────────

const TICK_MS               = 30_000;
const SESSION_SOFT_WARN_MS  = 10 * 60_000;   // session silent > 10 min → warn
const SESSION_CRIT_WARN_MS  = 15 * 60_000;   // session silent > 15 min → critical
const STALLED_TASK_MS       =  5 * 60_000;   // IN_PROGRESS, no session > 5 min → stalled
const CRON_OVERDUE_MS       =  5 * 60_000;   // nextRunAt missed by > 5 min → overdue
const CRON_UPCOMING_MS      =  5 * 60_000;   // nextRunAt within 5 min → upcoming
const QUEUE_BACKLOG_WARN    = 10;             // waiting jobs > 10 → warn
const QUEUE_FAILED_CRIT     =  1;            // any failed jobs in window → critical
const FEED_LIMIT            = 15;            // max AgentEvents in the live feed
const STALE_WINDOW_MS       = 10 * 60_000;   // recent STALE sessions within 10 min

// Recovery runs every RECOVERY_TICKS × TICK_MS = 4 × 30s = 2 min (not every 30s).
// This decouples the heartbeat broadcast cadence from the recovery spawn cadence.
const RECOVERY_TICKS        = 4;

// High-signal event types surfaced in the live feed
const FEED_EVENT_TYPES = ['ERROR', 'DONE', 'HEARTBEAT', 'TOOL_BLOCKED', 'HUMAN_CHECKPOINT_REQUIRED', 'STATUS_CHANGE'];

// ── Snapshot types ────────────────────────────────────────────────────────────

export interface SessionSummary {
    sessionKey:     string;
    taskId:         string;
    taskTitle:      string;
    agentRole:      string;
    status:         string;
    heartbeatAgeMs: number;      // ms since lastHeartbeatAt (or since startedAt)
    waitMs?:        number;      // for QUEUED: ms since startedAt
    reason?:        string;      // for STALE: errorMessage
    endedAt?:       string;
}

export interface TaskSummary {
    taskId:      string;
    title:       string;
    status:      string;
    assignee?:   string | null;
    stalledMs?:  number;         // for stalled tasks
}

export interface CronSummary {
    id:          string;
    name:        string;
    nextRunAt?:  string | null;
    lastStatus?: string | null;
    lastError?:  string | null;
    overdueMs?:  number;
}

export interface FeedEntry {
    sessionKey: string;
    taskId:     string;
    eventType:  string;
    payload:    unknown;
    createdAt:  string;
}

interface RecentFeedRow {
    eventType: string;
    payload: unknown;
    timestamp: Date;
    sessionKey: string;
    taskId: string;
    orgId: string;
}

interface WatchdogSessionRow {
    sessionKey: string;
    taskId: string;
    taskTitle: string;
    assignedTo: string | null;
    orgId: string;
    agentRole: string;
    status: string;
    startedAt: Date;
    lastHeartbeatAt: Date | null;
    endedAt?: Date | null;
    errorMessage?: string | null;
}

interface WatchdogTaskRow {
    id: string;
    title: string;
    orgId: string;
    status: string;
    assignedTo: string | null;
    updatedAt: Date;
    createdAt: Date;
}

interface WatchdogCronRow {
    id: string;
    name: string;
    orgId: string;
    nextRunAt: Date | null;
    lastStatus?: string | null;
    lastError?: string | null;
}

export interface Anomaly {
    level:   'warn' | 'critical';
    type:    string;
    message: string;
    ref?:    string;   // taskId / sessionKey / cronId
}

export interface NextAction {
    type:        string;
    description: string;
    eta?:        string;
    ref?:        string;
}

export interface PlatformSnapshot {
    ts:    string;
    orgId: string;

    sessions: {
        running:       SessionSummary[];
        queued:        SessionSummary[];
        recentlyStale: SessionSummary[];
    };

    tasks: {
        inProgress:    number;
        pendingReview: number;
        blocked:       number;
        onHold:        number;
        stalled:       TaskSummary[];
    };

    runs: {
        running: number;
        pending: number;
    };

    steps: {
        active:  number;
        ready:   number;
        blocked: number;
    };

    queue: {
        waiting: number;
        active:  number;
        failed:  number;
    };

    crons: {
        overdue:        CronSummary[];
        upcoming:       CronSummary[];
        recentlyFailed: CronSummary[];
    };

    feed:      FeedEntry[];
    anomalies: Anomaly[];
    next:      NextAction[];
}

// ── Service ───────────────────────────────────────────────────────────────────

export class PlatformWatchdogService {
    private static timer: NodeJS.Timeout | undefined;
    private static lastSnapshots = new Map<string, PlatformSnapshot>();
    private static lastQueueSignals = new Map<string, {
        eventType: 'QueueBacklogDetected' | 'QueueRecovered';
        waiting: number;
        active: number;
        failed: number;
    }>();
    /** Tick counter — recovery only runs every RECOVERY_TICKS ticks, not every tick. */
    private static tickCount = 0;

    static getLatestSnapshot(orgId: string): PlatformSnapshot | null {
        return this.lastSnapshots.get(orgId) ?? null;
    }

    static initialize(orchestrator: AgentOrchestratorService) {
        if (this.timer) return;
        console.log('[PlatformWatchdog] Starting — tick every', TICK_MS / 1000, 's, recovery every', (TICK_MS * RECOVERY_TICKS) / 1000, 's');
        // Run once immediately, then on interval
        this.tick(orchestrator).catch(() => {});
        this.timer = setInterval(() => {
            this.tick(orchestrator).catch((err) => {
                console.error('[PlatformWatchdog] Tick error:', err);
            });
        }, TICK_MS);
    }

    static stop() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = undefined;
        }
    }

    // ── Main tick ─────────────────────────────────────────────────────────────

    private static async tick(orchestrator: AgentOrchestratorService): Promise<void> {
        this.tickCount++;
        const shouldRecover = this.tickCount % RECOVERY_TICKS === 0;
        const now = Date.now();
        const staleCutoff  = new Date(now - STALE_WINDOW_MS);
        const stallCutoff  = new Date(now - STALLED_TASK_MS);
        const cronCutoff   = new Date(now - CRON_OVERDUE_MS);
        const cronUpcoming = new Date(now + CRON_UPCOMING_MS);

        // Bulk-fetch everything in parallel — one DB round-trip per layer
        const [
            activeSessions,
            recentStaleSessions,
            inProgressTasks,
            pendingReviewTasks,
            blockedTasks,
            onHoldTasks,
            runningRuns,
            pendingRuns,
            stepCountRows,
            overdueCrons,
            upcomingCrons,
            failedCrons,
            recentFeed,
            queueCounts,
            inMemorySessions,
        ] = await Promise.all([
            // Active sessions are read from the lease table first, then enriched
            // with the single session/task row needed for the heartbeat snapshot.
            prisma.$queryRaw<WatchdogSessionRow[]>`
                SELECT
                    s."sessionKey" AS "sessionKey",
                    s."taskId" AS "taskId",
                    t.title AS "taskTitle",
                    t."assignedTo" AS "assignedTo",
                    t."orgId" AS "orgId",
                    s."agentRole"::text AS "agentRole",
                    s.status::text AS status,
                    s."startedAt" AS "startedAt",
                    COALESCE(l.heartbeat_at, s."lastHeartbeatAt") AS "lastHeartbeatAt"
                FROM execution_leases l
                JOIN agent_sessions s ON s.id = l.session_id
                JOIN tasks t ON t.id = l.task_id
                WHERE l.status IN ('CREATED'::"ExecutionLeaseStatus", 'ACTIVE'::"ExecutionLeaseStatus")
                  AND s.status IN (
                    'RUNNING'::"AgentSessionStatus",
                    'QUEUED'::"AgentSessionStatus",
                    'WAITING_FOR_TOOL'::"AgentSessionStatus",
                    'BLOCKED'::"AgentSessionStatus"
                  )
            `,

            // Sessions that went STALE in the last window
            prisma.$queryRaw<WatchdogSessionRow[]>`
                SELECT
                    s."sessionKey" AS "sessionKey",
                    s."taskId" AS "taskId",
                    t.title AS "taskTitle",
                    t."assignedTo" AS "assignedTo",
                    t."orgId" AS "orgId",
                    s."agentRole"::text AS "agentRole",
                    s.status::text AS status,
                    s."startedAt" AS "startedAt",
                    s."lastHeartbeatAt" AS "lastHeartbeatAt",
                    s."endedAt" AS "endedAt",
                    s."errorMessage" AS "errorMessage"
                FROM agent_sessions s
                JOIN tasks t ON t.id = s."taskId"
                WHERE s.status = 'STALE'::"AgentSessionStatus"
                  AND s."endedAt" >= ${staleCutoff}
                ORDER BY s."endedAt" DESC
                LIMIT 20
            `,

            // IN_PROGRESS tasks with no active lease = stalled.
            // The execution_leases table is now the sole authority: a task is live
            // iff it has a CREATED/ACTIVE lease whose deadline has not expired.
            // Exclude tasks whose SLA dueDate has already passed — they are overdue,
            // not stalled; the watchdog cannot usefully recover them.
            prisma.$queryRaw<WatchdogTaskRow[]>`
                SELECT
                    t.id,
                    t.title,
                    t."orgId" AS "orgId",
                    t.status::text AS status,
                    t."assignedTo" AS "assignedTo",
                    t."updatedAt" AS "updatedAt",
                    t."createdAt" AS "createdAt"
                FROM tasks t
                WHERE t."staleAt" IS NULL
                  AND t.status = 'IN_PROGRESS'::"TaskStatus"
                  AND t."updatedAt" < ${stallCutoff}
                  AND (t."dueDate" IS NULL OR t."dueDate" >= ${new Date(now)})
                  AND NOT EXISTS (
                    SELECT 1
                    FROM execution_leases l
                    WHERE l.task_id = t.id
                      AND l.status IN ('CREATED'::"ExecutionLeaseStatus", 'ACTIVE'::"ExecutionLeaseStatus")
                      AND (l.lease_until IS NULL OR l.lease_until >= ${new Date(now)})
                  )
                ORDER BY t."updatedAt" ASC
                LIMIT 50
            `,

            // PENDING_REVIEW task counts per org
            prisma.task.groupBy({
                by: ['orgId'],
                where: { staleAt: null, status: 'PENDING_REVIEW' },
                _count: { id: true },
            }),

            // BLOCKED task counts per org
            prisma.task.groupBy({
                by: ['orgId'],
                where: { staleAt: null, status: 'REVIEW' },   // REVIEW maps to blocked-for-review in LENS
                _count: { id: true },
            }),

            // ON_HOLD counts per org
            prisma.task.groupBy({
                by: ['orgId'],
                where: { staleAt: null, status: 'ON_HOLD' },
                _count: { id: true },
            }),

            // Running TaskRuns per org
            prisma.taskRun.groupBy({
                by: ['orgId'],
                where: { status: 'RUNNING' },
                _count: { id: true },
            }),

            // Pending TaskRuns per org
            prisma.taskRun.groupBy({
                by: ['orgId'],
                where: { status: { in: ['PENDING', 'READY'] } },
                _count: { id: true },
            }),

            // Step execution counts per org and status — single aggregation query
            // replaces 3×200-row findMany+join pattern (was O(600 rows) per tick).
            prisma.$queryRaw<{ orgId: string; status: string; count: bigint }[]>`
                SELECT tr."orgId" AS "orgId", trs.status, COUNT(trs.id) AS count
                FROM task_run_step_executions trs
                JOIN task_runs tr ON tr.id = trs."runId"
                WHERE trs.status IN ('ACTIVE', 'READY', 'BLOCKED')
                GROUP BY tr."orgId", trs.status
            `,

            // Overdue cron jobs (enabled, nextRunAt passed by > CRON_OVERDUE_MS)
            prisma.agentCronJob.findMany({
                where: { enabled: true, nextRunAt: { lt: cronCutoff } },
                select: { id: true, name: true, orgId: true, nextRunAt: true, lastStatus: true, lastError: true },
            }),

            // Upcoming cron jobs (firing within next CRON_UPCOMING_MS)
            prisma.agentCronJob.findMany({
                where: {
                    enabled: true,
                    nextRunAt: { gte: new Date(now), lte: cronUpcoming },
                },
                select: { id: true, name: true, orgId: true, nextRunAt: true },
                orderBy: { nextRunAt: 'asc' },
            }),

            // Recently failed cron jobs
            prisma.agentCronJob.findMany({
                where: { lastStatus: 'failed', updatedAt: { gte: staleCutoff } },
                select: { id: true, name: true, orgId: true, lastError: true, nextRunAt: true },
            }),

            // Recent high-signal events for the live feed. Keep this as a narrow
            // indexed projection instead of hydrating AgentSession -> Task relations.
            prisma.$queryRaw<RecentFeedRow[]>`
                SELECT
                    e."eventType"::text AS "eventType",
                    e.payload,
                    e.timestamp,
                    s."sessionKey" AS "sessionKey",
                    s."taskId" AS "taskId",
                    t."orgId" AS "orgId"
                FROM agent_events e
                JOIN agent_sessions s ON s.id = e."agentSessionId"
                JOIN tasks t ON t.id = s."taskId"
                WHERE e."eventType" = ANY(ARRAY[${Prisma.join(FEED_EVENT_TYPES)}]::"AgentEventType"[])
                ORDER BY e.timestamp DESC
                LIMIT ${FEED_LIMIT * 4}
            `,

            // BullMQ queue job counts
            QueueService.getQueue().getJobCounts('waiting', 'active', 'failed').catch(() => ({
                waiting: 0, active: 0, failed: 0,
            })),

            // In-memory active sessions from orchestrator (for heartbeat age)
            Promise.resolve(orchestrator.listActiveSessions()),
        ]);

        // ── Build per-org snapshots ───────────────────────────────────────────

        // Collect all org IDs with any activity this tick
        const orgIds = new Set<string>();
        activeSessions.forEach(s => orgIds.add(s.orgId));
        recentStaleSessions.forEach(s => orgIds.add(s.orgId));
        inProgressTasks.forEach(t => orgIds.add(t.orgId));
        pendingReviewTasks.forEach(g => orgIds.add(g.orgId));
        blockedTasks.forEach(g => orgIds.add(g.orgId));
        onHoldTasks.forEach(g => orgIds.add(g.orgId));
        runningRuns.forEach(g => orgIds.add(g.orgId));
        pendingRuns.forEach(g => orgIds.add(g.orgId));
        stepCountRows.forEach(g => orgIds.add(g.orgId));
        overdueCrons.forEach(c => orgIds.add(c.orgId));
        upcomingCrons.forEach(c => orgIds.add(c.orgId));
        failedCrons.forEach(c => orgIds.add(c.orgId));
        recentFeed.forEach(e => orgIds.add(e.orgId));

        // Helpers for groupBy results
        const byOrg = <T extends { orgId: string; _count: { id: number } }>(
            rows: T[],
            orgId: string,
        ): number => rows.find(r => r.orgId === orgId)?._count.id ?? 0;

        // In-memory heartbeat map: sessionKey → lastHeartbeatAt (ms)
        const memHeartbeat = new Map<string, number>(
            inMemorySessions.map(s => [s.sessionKey, s.lastHeartbeatAt]),
        );

        // Flatten the raw-SQL step counts into a fast lookup: orgId+status → count
        const stepCount = (orgId: string, status: string): number => {
            const row = stepCountRows.find(r => r.orgId === orgId && r.status === status);
            return row ? Number(row.count) : 0;
        };

        for (const orgId of orgIds) {
            const snapshot = this.buildSnapshot({
                orgId, now,
                activeSessions:      activeSessions.filter(s => s.orgId === orgId),
                recentStaleSessions: recentStaleSessions.filter(s => s.orgId === orgId),
                inProgressTasks:     inProgressTasks.filter(t => t.orgId === orgId),
                pendingReview:       byOrg(pendingReviewTasks, orgId),
                blocked:             byOrg(blockedTasks, orgId),
                onHold:              byOrg(onHoldTasks, orgId),
                runningRuns:         byOrg(runningRuns, orgId),
                pendingRuns:         byOrg(pendingRuns, orgId),
                activeSteps:         stepCount(orgId, 'ACTIVE'),
                readySteps:          stepCount(orgId, 'READY'),
                blockedSteps:        stepCount(orgId, 'BLOCKED'),
                overdueCrons:        overdueCrons.filter(c => c.orgId === orgId),
                upcomingCrons:       upcomingCrons.filter(c => c.orgId === orgId),
                failedCrons:         failedCrons.filter(c => c.orgId === orgId),
                feed:                recentFeed.filter(e => e.orgId === orgId).slice(0, FEED_LIMIT),
                queueCounts:         queueCounts as { waiting: number; active: number; failed: number },
                memHeartbeat,
            });

            this.lastSnapshots.set(orgId, snapshot);
            emitToOrganization(orgId, 'PLATFORM_HEARTBEAT', snapshot);
            const queueSignal = this.nextQueueSignal(orgId, snapshot.queue);
            if (queueSignal) {
                await supervisionEventService.publish({
                    eventType: queueSignal.eventType,
                    orgId,
                    traceId: `queue:${orgId}:${Math.floor(now / TICK_MS)}`,
                    payload: {
                        queueDepth: snapshot.queue.waiting,
                        waiting: snapshot.queue.waiting,
                        active: snapshot.queue.active,
                        failed: snapshot.queue.failed,
                    },
                });
            }

            // Emit separate PLATFORM_ANOMALY events for critical issues
            for (const anomaly of snapshot.anomalies.filter(a => a.level === 'critical')) {
                emitToOrganization(orgId, 'PLATFORM_ANOMALY', anomaly);
                console.warn(`[PlatformWatchdog] CRITICAL — org=${orgId} type=${anomaly.type}: ${anomaly.message}`);
            }

            // ── Auto-recovery for stalled tasks ──────────────────────────────
            // Only runs every RECOVERY_TICKS ticks (2 min cadence, not 30s).
            // Recovery jobs are enqueued to the bounded recovery queue (concurrency=2)
            // rather than spawning directly — Level 6 supervision pattern.
            if (!shouldRecover) continue;
            const stalledAnomalies = snapshot.anomalies.filter(a => a.type === 'stalled_task' && a.ref);
            for (const anomaly of stalledAnomalies) {
                const taskId = anomaly.ref!;

                // Dead-process guard: never auto-recover SUPERVISED, ON_HOLD, CANCELLED,
                // or any task with a permanent failure (auth, tools, skills, MCP, input).
                const taskMeta = await prisma.task.findUnique({
                    where: { id: taskId },
                    select: {
                        status:                     true,
                        dueDate:                    true,
                        agentAuthorityMode:         true,
                        autonomousWindowOffsetHours: true,
                        autonomousIntervalHours:    true,
                        autonomousMaxRetries:       true,
                    },
                }).catch(() => null);
                if (!taskMeta) continue;

                const watchdogDead = isDeadProcess({
                    taskStatus:         taskMeta.status,
                    agentAuthorityMode: (taskMeta as any).agentAuthorityMode as string | null | undefined,
                    sessionStatus:      'FAILED',
                    blockedCategory:    null,
                    blockedReason:      null,
                    errorMessage:       null,
                });
                if (watchdogDead.dead) {
                    supervisionEventService.publishTransient({
                        eventType: 'RecoverySkipped',
                        orgId,
                        taskId,
                        traceId: `skip:dead:${taskId}`,
                        payload: { reason: 'dead_process', detail: watchdogDead.reason ?? null, workerId },
                    }).catch(() => {});
                    continue;
                }

                // ── Autonomous run-window enforcement ────────────────────────
                // AUTONOMOUS tasks must have a fully configured window (offsetHours + dueDate).
                // If either is missing we skip — no silent default-interval fallback.
                const offsetHours   = (taskMeta as any).autonomousWindowOffsetHours as number | null;
                const intervalHours = (taskMeta as any).autonomousIntervalHours    as number | null ?? 1;
                const maxRetries    = (taskMeta as any).autonomousMaxRetries       as number | null;
                const intervalMs    = intervalHours * 3_600_000;
                const dueDate       = (taskMeta as any).dueDate as Date | null;

                if (!offsetHours || !dueDate) {
                    console.log(`[PlatformWatchdog] Task ${taskId}: AUTONOMOUS mode but run window not fully configured — skipping`);
                    continue;
                }

                const deadlineMs   = dueDate.getTime();
                const windowOpenMs = deadlineMs - offsetHours * 3_600_000;

                if (now < windowOpenMs) {
                    supervisionEventService.publishTransient({
                        eventType: 'RecoverySkipped',
                        orgId,
                        taskId,
                        traceId: `skip:window_not_open:${taskId}`,
                        payload: { reason: 'window_not_open', windowOpensAt: new Date(windowOpenMs).toISOString(), workerId },
                    }).catch(() => {});
                    continue;
                }
                if (now > deadlineMs) {
                    supervisionEventService.publishTransient({
                        eventType: 'RecoverySkipped',
                        orgId,
                        taskId,
                        traceId: `skip:window_closed:${taskId}`,
                        payload: { reason: 'window_closed', deadline: dueDate.toISOString(), workerId },
                    }).catch(() => {});
                    continue;
                }

                // Max-retries cap — count dispatches since window opened (survives restarts)
                if (maxRetries !== null && maxRetries !== undefined) {
                    const dispatchCount = await prisma.agentSession.count({
                        where: { taskId, startedAt: { gte: new Date(windowOpenMs) } },
                    }).catch(() => 0);
                    if (dispatchCount >= maxRetries) {
                        supervisionEventService.publishTransient({
                            eventType: 'RecoverySkipped',
                            orgId,
                            taskId,
                            traceId: `skip:max_retries:${taskId}`,
                            payload: { reason: 'max_retries', dispatchCount, maxRetries, workerId },
                        }).catch(() => {});
                        continue;
                    }
                }

                // Check for FAILED/STALE sessions first (hard failure recovery)
                const failedSession = await prisma.agentSession.findFirst({
                    where: { taskId, status: { in: ['FAILED', 'STALE'] } },
                    orderBy: { endedAt: 'desc' },
                    select: {
                        id: true,
                        agentRole: true,
                        errorMessage: true,
                        summary: true,
                        taskRunId: true,
                        stepExecutionId: true,
                        personaId: true,
                        heartbeatRunId: true,
                        runtimeConfigSnapshot: true,
                        providerConfigSnapshot: true,
                    },
                }).catch(() => null);

                if (failedSession) {
                    // Don't retry if the error is a rate limit — wait for quota reset
                    const errMsg = failedSession.errorMessage ?? '';
                    const providerConfigError = errMsg.includes('Provider secret')
                        || errMsg.includes('No secret reference configured')
                        || errMsg.includes('No enabled agent provider config')
                        || errMsg.includes('Failed to resolve provider credentials');
                    if (errMsg.includes('usage limits') || errMsg.includes('rate_limit') || providerConfigError) {
                        supervisionEventService.publishTransient({
                            eventType: 'RecoverySkipped',
                            orgId,
                            taskId,
                            sessionId: failedSession.id,
                            traceId: `skip:rate_limit:${taskId}`,
                            payload: {
                                reason: providerConfigError ? 'provider_config_error' : 'rate_limit',
                                workerId,
                            },
                        }).catch(() => {});
                        continue;
                    }

                    const budgetReserved = await this.reserveRecoveryBudget({
                        orgId,
                        taskId,
                        maxRetries: maxRetries ?? 5,
                        cooldownMs: intervalMs,
                        now,
                    });
                    if (!budgetReserved) {
                        supervisionEventService.publishTransient({
                            eventType: 'RecoverySkipped',
                            orgId,
                            taskId,
                            sessionId: failedSession.id,
                            traceId: `skip:budget_exhausted:${taskId}`,
                            payload: { reason: 'budget_exhausted', recoveryKind: 'failed_session', workerId },
                        }).catch(() => {});
                        continue;
                    }
                    const checkpoint = failedSession.summary as Record<string, unknown> | null;
                    const priorHistory = checkpoint?.conversationHistory as any[] | undefined;

                    console.log(
                        `[PlatformWatchdog] Queuing recovery for stalled task ${taskId} — ` +
                        `role=${failedSession.agentRole} prior=${priorHistory?.length ?? 0} messages`,
                    );

                    const recoveryPayload: RecoveryJobPayload = {
                        orgId,
                        workflowId:             failedSession.taskRunId ?? taskId,
                        taskId,
                        sourceSessionId:        failedSession.id,
                        agentRole:              failedSession.agentRole,
                        priorMessages:          priorHistory,
                        taskRunId:              failedSession.taskRunId ?? null,
                        stepExecutionId:        failedSession.stepExecutionId,
                        personaId:              failedSession.personaId ?? null,
                        heartbeatRunId:         failedSession.heartbeatRunId ?? null,
                        runtimeConfigSnapshot:  failedSession.runtimeConfigSnapshot,
                        providerConfigSnapshot: failedSession.providerConfigSnapshot,
                        progressState:          checkpoint?.progressState as AgentLoopProgressState | undefined,
                    };
                    await supervisionEventService.publish({
                        eventType: 'RecoveryRequested',
                        orgId,
                        workflowId: recoveryPayload.workflowId,
                        taskId,
                        sessionId: failedSession.id,
                        traceId: `recovery:${taskId}:${failedSession.id}`,
                        payload: {
                            agentRole: failedSession.agentRole,
                            recoveryKind: 'failed_session',
                        },
                    });
                    QueueService.addRecoveryJob(recoveryPayload).catch(err => {
                        console.warn(`[PlatformWatchdog] Failed to enqueue recovery for ${taskId}:`, err);
                    });
                    continue;
                }

                // Check for soft stalls: last session COMPLETED but task still
                // IN_PROGRESS (DOER exhausted turns, AgentLoopService didn't continue).
                // Load the checkpoint and re-dispatch with history.
                const completedSession = await prisma.agentSession.findFirst({
                    where: { taskId, status: 'COMPLETED' },
                    orderBy: { endedAt: 'desc' },
                    select: {
                        id: true,
                        agentRole: true,
                        summary: true,
                        taskRunId: true,
                        stepExecutionId: true,
                        personaId: true,
                        heartbeatRunId: true,
                        runtimeConfigSnapshot: true,
                        providerConfigSnapshot: true,
                    },
                }).catch(() => null);

                if (completedSession) {
                    const budgetReserved = await this.reserveRecoveryBudget({
                        orgId,
                        taskId,
                        maxRetries: maxRetries ?? 5,
                        cooldownMs: intervalMs,
                        now,
                    });
                    if (!budgetReserved) {
                        supervisionEventService.publishTransient({
                            eventType: 'RecoverySkipped',
                            orgId,
                            taskId,
                            sessionId: completedSession.id,
                            traceId: `skip:budget_exhausted:${taskId}`,
                            payload: { reason: 'budget_exhausted', recoveryKind: 'soft_stall', workerId },
                        }).catch(() => {});
                        continue;
                    }
                    const checkpoint = completedSession.summary as Record<string, unknown> | null;
                    const priorHistory = checkpoint?.conversationHistory as any[] | undefined;

                    console.log(
                        `[PlatformWatchdog] Queuing soft-stall recovery for task ${taskId} — ` +
                        `role=${completedSession.agentRole} prior=${priorHistory?.length ?? 0} messages`,
                    );

                    const recoveryPayload: RecoveryJobPayload = {
                        orgId,
                        workflowId:             completedSession.taskRunId ?? taskId,
                        taskId,
                        sourceSessionId:        completedSession.id,
                        agentRole:              completedSession.agentRole,
                        priorMessages:          priorHistory,
                        taskRunId:              completedSession.taskRunId ?? null,
                        stepExecutionId:        completedSession.stepExecutionId,
                        personaId:              completedSession.personaId ?? null,
                        heartbeatRunId:         completedSession.heartbeatRunId ?? null,
                        runtimeConfigSnapshot:  completedSession.runtimeConfigSnapshot,
                        providerConfigSnapshot: completedSession.providerConfigSnapshot,
                        progressState:          checkpoint?.progressState as AgentLoopProgressState | undefined,
                    };
                    await supervisionEventService.publish({
                        eventType: 'RecoveryRequested',
                        orgId,
                        workflowId: recoveryPayload.workflowId,
                        taskId,
                        sessionId: completedSession.id,
                        traceId: `recovery:${taskId}:${completedSession.id}`,
                        payload: {
                            agentRole: completedSession.agentRole,
                            recoveryKind: 'soft_stall',
                        },
                    });
                    QueueService.addRecoveryJob(recoveryPayload).catch(err => {
                        console.warn(`[PlatformWatchdog] Failed to enqueue soft-stall recovery for ${taskId}:`, err);
                    });
                }
            }
        }
    }

    private static nextQueueSignal(
        orgId: string,
        queue: { waiting: number; active: number; failed: number },
    ): { eventType: 'QueueBacklogDetected' | 'QueueRecovered' } | null {
        const eventType = queue.waiting > QUEUE_BACKLOG_WARN ? 'QueueBacklogDetected' : 'QueueRecovered';
        const previous = this.lastQueueSignals.get(orgId);
        if (
            previous
            && previous.eventType === eventType
            && previous.waiting === queue.waiting
            && previous.active === queue.active
            && previous.failed === queue.failed
        ) {
            return null;
        }

        this.lastQueueSignals.set(orgId, {
            eventType,
            waiting: queue.waiting,
            active: queue.active,
            failed: queue.failed,
        });
        return { eventType };
    }

    private static async reserveRecoveryBudget(input: {
        orgId: string;
        taskId: string;
        maxRetries: number;
        cooldownMs: number;
        now: number;
    }): Promise<boolean> {
        const maxRetries = Math.max(0, input.maxRetries);
        if (maxRetries === 0) return false;

        const cooldownMinutes = Math.max(1, Math.ceil(input.cooldownMs / 60_000));
        const nowDate = new Date(input.now);
        const cooldownCutoff = new Date(input.now - cooldownMinutes * 60_000);
        const rows = await prisma.$queryRaw<{ retryCount: number }[]>`
            INSERT INTO recovery_budget (
                task_id,
                org_id,
                retry_count,
                max_retries,
                cooldown_minutes,
                last_recovery,
                created_at,
                updated_at
            )
            VALUES (
                ${input.taskId},
                ${input.orgId},
                1,
                ${maxRetries},
                ${cooldownMinutes},
                ${nowDate},
                ${nowDate},
                ${nowDate}
            )
            ON CONFLICT (task_id) DO UPDATE SET
                retry_count = recovery_budget.retry_count + 1,
                max_retries = EXCLUDED.max_retries,
                cooldown_minutes = EXCLUDED.cooldown_minutes,
                last_recovery = EXCLUDED.last_recovery,
                updated_at = EXCLUDED.updated_at
            WHERE recovery_budget.retry_count < recovery_budget.max_retries
              AND (
                recovery_budget.last_recovery IS NULL
                OR recovery_budget.last_recovery <= ${cooldownCutoff}
              )
            RETURNING retry_count AS "retryCount"
        `;
        return rows.length > 0;
    }

    // ── Snapshot builder ──────────────────────────────────────────────────────

    private static buildSnapshot(ctx: {
        orgId:              string;
        now:                number;
        activeSessions:     WatchdogSessionRow[];
        recentStaleSessions: WatchdogSessionRow[];
        inProgressTasks:    WatchdogTaskRow[];
        pendingReview:      number;
        blocked:            number;
        onHold:             number;
        runningRuns:        number;
        pendingRuns:        number;
        activeSteps:        number;
        readySteps:         number;
        blockedSteps:       number;
        overdueCrons:       WatchdogCronRow[];
        upcomingCrons:      WatchdogCronRow[];
        failedCrons:        WatchdogCronRow[];
        feed:               RecentFeedRow[];
        queueCounts:        { waiting: number; active: number; failed: number };
        memHeartbeat:       Map<string, number>;
    }): PlatformSnapshot {
        const { orgId, now } = ctx;
        const anomalies: Anomaly[] = [];
        const next: NextAction[]   = [];

        // ── Sessions ──────────────────────────────────────────────────────────

        const running: SessionSummary[] = ctx.activeSessions
            .filter(s => s.status === 'RUNNING' || s.status === 'WAITING_FOR_TOOL' || s.status === 'BLOCKED')
            .map(s => {
                const lastHb = ctx.memHeartbeat.get(s.sessionKey)
                    ?? (s.lastHeartbeatAt ? new Date(s.lastHeartbeatAt).getTime() : new Date(s.startedAt).getTime());
                const heartbeatAgeMs = now - lastHb;
                return {
                    sessionKey:     s.sessionKey,
                    taskId:         s.taskId,
                    taskTitle:      s.taskTitle ?? s.taskId,
                    agentRole:      s.agentRole,
                    status:         s.status,
                    heartbeatAgeMs,
                };
            });

        const queued: SessionSummary[] = ctx.activeSessions
            .filter(s => s.status === 'QUEUED')
            .map(s => ({
                sessionKey:     s.sessionKey,
                taskId:         s.taskId,
                taskTitle:      s.taskTitle ?? s.taskId,
                agentRole:      s.agentRole,
                status:         s.status,
                heartbeatAgeMs: 0,
                waitMs:         now - new Date(s.startedAt).getTime(),
            }));

        const recentlyStale: SessionSummary[] = ctx.recentStaleSessions.map(s => ({
            sessionKey:     s.sessionKey,
            taskId:         s.taskId,
            taskTitle:      s.taskTitle ?? s.taskId,
            agentRole:      s.agentRole,
            status:         'STALE',
            heartbeatAgeMs: 0,
            reason:         s.errorMessage ?? undefined,
            endedAt:        s.endedAt?.toISOString(),
        }));

        // Session anomalies
        for (const s of running) {
            if (s.heartbeatAgeMs > SESSION_CRIT_WARN_MS) {
                anomalies.push({
                    level: 'critical',
                    type: 'silent_session',
                    message: `Session ${s.sessionKey} (${s.agentRole}) silent for ${Math.round(s.heartbeatAgeMs / 60_000)}min`,
                    ref: s.sessionKey,
                });
            } else if (s.heartbeatAgeMs > SESSION_SOFT_WARN_MS) {
                anomalies.push({
                    level: 'warn',
                    type: 'silent_session',
                    message: `Session ${s.sessionKey} (${s.agentRole}) quiet for ${Math.round(s.heartbeatAgeMs / 60_000)}min`,
                    ref: s.sessionKey,
                });
            }
        }

        // ── Tasks ─────────────────────────────────────────────────────────────

        // Stalled = IN_PROGRESS, updated > STALLED_TASK_MS ago, no active session
        const stalledTasks: TaskSummary[] = ctx.inProgressTasks.map(t => ({
            taskId:    t.id,
            title:     t.title,
            status:    t.status,
            assignee:  t.assignedTo,
            stalledMs: now - new Date(t.updatedAt ?? t.createdAt).getTime(),
        }));

        for (const t of stalledTasks) {
            anomalies.push({
                level:   t.stalledMs! > 2 * STALLED_TASK_MS ? 'critical' : 'warn',
                type:    'stalled_task',
                message: `Task "${t.title}" is IN_PROGRESS but has no active session for ${Math.round(t.stalledMs! / 60_000)}min`,
                ref:     t.taskId,
            });
        }

        // ── Queue ─────────────────────────────────────────────────────────────

        const { waiting, active, failed } = ctx.queueCounts;
        if (waiting > QUEUE_BACKLOG_WARN) {
            anomalies.push({
                level:   'warn',
                type:    'queue_backlog',
                message: `BullMQ has ${waiting} waiting jobs — possible worker saturation`,
            });
        }
        if (failed >= QUEUE_FAILED_CRIT) {
            anomalies.push({
                level:   'critical',
                type:    'queue_failed_jobs',
                message: `${failed} failed job(s) in the agent task queue`,
            });
        }

        // ── Crons ─────────────────────────────────────────────────────────────

        for (const c of ctx.overdueCrons) {
            const overdueMs = now - new Date(c.nextRunAt!).getTime();
            anomalies.push({
                level:   overdueMs > 2 * CRON_OVERDUE_MS ? 'critical' : 'warn',
                type:    'overdue_cron',
                message: `Cron "${c.name}" missed its schedule by ${Math.round(overdueMs / 60_000)}min`,
                ref:     c.id,
            });
        }

        for (const c of ctx.failedCrons) {
            anomalies.push({
                level:   'critical',
                type:    'failed_cron',
                message: `Cron "${c.name}" last run failed: ${c.lastError ?? 'unknown error'}`,
                ref:     c.id,
            });
        }

        // ── What's next ───────────────────────────────────────────────────────

        for (const s of queued) {
            next.push({
                type:        'session_queued',
                description: `${s.agentRole} agent queued for "${s.taskTitle}" (waiting ${Math.round((s.waitMs ?? 0) / 1000)}s)`,
                ref:         s.taskId,
            });
        }

        for (const c of ctx.upcomingCrons) {
            const etaMs = new Date(c.nextRunAt!).getTime() - now;
            next.push({
                type:        'cron_due',
                description: `Cron "${c.name}" fires in ${Math.round(etaMs / 1000)}s`,
                eta:         c.nextRunAt!.toISOString(),
                ref:         c.id,
            });
        }

        if (ctx.pendingReview > 0) {
            next.push({
                type:        'pending_review',
                description: `${ctx.pendingReview} task(s) submitted — waiting for Reviewer delegation`,
            });
        }

        if (ctx.readySteps > 0) {
            next.push({
                type:        'steps_ready',
                description: `${ctx.readySteps} step execution(s) in READY state`,
            });
        }

        // ── Feed ──────────────────────────────────────────────────────────────

        const feed: FeedEntry[] = ctx.feed.map(e => ({
            sessionKey: e.sessionKey ?? '',
            taskId:     e.taskId ?? '',
            eventType:  e.eventType,
            payload:    e.payload,
            createdAt:  e.timestamp.toISOString(),
        }));

        return {
            ts:   new Date(now).toISOString(),
            orgId,
            sessions: { running, queued, recentlyStale },
            tasks: {
                inProgress:    ctx.inProgressTasks.length,
                pendingReview: ctx.pendingReview,
                blocked:       ctx.blocked,
                onHold:        ctx.onHold,
                stalled:       stalledTasks,
            },
            runs:  { running: ctx.runningRuns, pending: ctx.pendingRuns },
            steps: { active: ctx.activeSteps, ready: ctx.readySteps, blocked: ctx.blockedSteps },
            queue: { waiting, active, failed },
            crons: {
                overdue:        ctx.overdueCrons.map(c => ({
                    id:        c.id,
                    name:      c.name,
                    nextRunAt: c.nextRunAt?.toISOString() ?? null,
                    lastStatus: c.lastStatus,
                    lastError:  c.lastError,
                    overdueMs: now - new Date(c.nextRunAt!).getTime(),
                })),
                upcoming:       ctx.upcomingCrons.map(c => ({
                    id:       c.id,
                    name:     c.name,
                    nextRunAt: c.nextRunAt?.toISOString() ?? null,
                })),
                recentlyFailed: ctx.failedCrons.map(c => ({
                    id:        c.id,
                    name:      c.name,
                    nextRunAt: c.nextRunAt?.toISOString() ?? null,
                    lastError: c.lastError,
                })),
            },
            feed,
            anomalies,
            next,
        };
    }
}
