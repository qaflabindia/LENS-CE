/**
 * AgentLoopService
 *
 * Fires post-session side effects on orchestrator 'session:ended' events
 * and, when the org has opted into autonomous delegation, advances the
 * DOER → REVIEWER → DOER rework cycle automatically.
 *
 * Loop policy (read from org.settings.agentLoop):
 *
 *   enabled          — master switch; when false nothing runs (default: true)
 *
 *   autoDelegate     — when true the service spawns the next agent role
 *                      automatically after each completion:
 *                        DOER done      → spawn REVIEWER
 *                        REVIEWER rejects → spawn DOER (up to maxReworkCycles)
 *                      when false (default) every delegation requires explicit
 *                      human action via TaskService.delegateTaskToAgent().
 *
 *   maxReworkCycles  — max DOER attempts before the task is left for human
 *                      review; only applies when autoDelegate is true (default: 3)
 *
 * Regardless of autoDelegate, memory extraction always fires after a
 * completed session (best-effort, non-blocking).
 *
 * G5 — Step aggregation: when a step-scoped session ends, check whether all
 * TaskRunStepExecutions under the same TaskRun have reached a terminal state.
 * If so, mark the TaskRun COMPLETED and emit a WebSocket event.
 */

import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { emitToTaskParticipants } from '../lib/task-participants.js';
import type { AgentOrchestratorService } from './agent-orchestrator.service.js';
import { MemoryService } from '../agents/memory/index.js';
import { SelfEvolutionService } from '../agents/self-evolution/self-evolution.service.js';
import { SkillOptTrajectoryService } from '../agents/self-evolution/skillopt-trajectory.service.js';
import { TenantSecretVaultService } from './tenant-secret-vault.service.js';
import { QueueService } from './queue.service.js';
import { getTaskCapabilitiesForRole } from '../agents/index.js';
import { discoverCapabilityHandlers } from '../agents/capabilities/handler-discovery.js';
import type { AgentLoopProgressState, ConversationMessage, ConversationContentPart, AgentRole } from '../agents/types.js';
import { isDeadProcess } from '../agents/control/dead-session-detector.js';
import { defaultProviderModel } from '../utils/provider-auth.js';

interface AgentLoopPolicy {
    enabled:          boolean;
    autoDelegate:     boolean;
    /**
     * Maximum times a DOER session can be re-queued for turn-exhaustion
     * continuations (AUTONOMOUS_CONTINUATION checkpoints). Generous because
     * continuations are not logical retries — they are the same logical attempt
     * split across multiple sessions due to the turn budget.
     */
    maxContinuations: number;
    /**
     * Maximum REVIEWER-rejection rework cycles (REVIEWER rejects → new DOER).
     * Separate from maxContinuations so continuation runs don't consume the
     * rework budget prematurely.
     */
    maxReworkCycles:  number;
}

const DEFAULT_POLICY: AgentLoopPolicy = {
    enabled:          true,
    autoDelegate:     true,
    maxContinuations: 10,
    maxReworkCycles:  3,
};

type ManagedAgentRole = 'DOER' | 'REVIEWER';
type ContinuableSession = {
    agentRole: string;
    status: string;
    taskRunId: string | null;
    stepExecutionId: string | null;
    personaId: string | null;
    heartbeatRunId: string | null;
    runtimeConfigSnapshot: Prisma.JsonValue | null;
    providerConfigSnapshot: Prisma.JsonValue | null;
    summary: Prisma.JsonValue | null;
    errorMessage?: string | null;
    blockedCategory?: string | null;
    blockedReason?: string | null;
};

// BLOCKED is intentionally excluded: a blocked step is still awaiting human action.
const TERMINAL_STEP_STATUSES = new Set(['COMPLETED', 'SKIPPED', 'FAILED', 'CANCELLED']);

export class AgentLoopService {
    static initialize(orchestrator: AgentOrchestratorService) {
        orchestrator.on('session:ended', ({ taskId, sessionKey, status }: { taskId: string; sessionKey: string; status: string }) => {
            if (status !== 'COMPLETED' && status !== 'FAILED') return;

            this.handleSessionEnded(orchestrator, taskId, sessionKey, status).catch((err) => {
                console.error(`[AgentLoop] Error handling session:ended for task ${taskId}:`, err);
            });

            // G5: aggregate step completions to parent TaskRun (best-effort)
            this.checkStepAggregation(orchestrator, taskId, sessionKey).catch(() => {});

            // Memory extraction is independent of delegation mode — always fires
            this.extractMemory(taskId).catch(() => {});

            // Self-evolution: review completed DOER sessions for durable skill improvements
            if (status === 'COMPLETED') {
                this.triggerSelfEvolution(taskId, sessionKey).catch(() => {});
            }
            SkillOptTrajectoryService.recordTrajectory(
                sessionKey,
                status === 'COMPLETED' ? 'success' : 'failure',
            ).catch(() => {});
        });

        // G6: resume the parent DOER session once all its delegated steps complete.
        orchestrator.on('steps:aggregated', ({
            runId,
            runStatus,
            parentSessionKey,
        }: {
            runId: string;
            taskId: string;
            orgId: string;
            runStatus: string;
            parentSessionKey: string | null;
        }) => {
            if (!parentSessionKey) return;
            this.resumeParentSession(parentSessionKey, runId, runStatus).catch((err) => {
                console.error(
                    `[AgentLoop] steps:aggregated resume failed for session ${parentSessionKey}:`, err,
                );
            });
        });
    }

    private static async handleSessionEnded(
        orchestrator: AgentOrchestratorService,
        taskId: string,
        sessionKey: string,
        sessionStatus: string = 'COMPLETED',
    ): Promise<void> {
        const task = await prisma.task.findUnique({
            where: { id: taskId },
            select: { status: true, orgId: true, agentAuthorityMode: true },
        });
        if (!task) return;

        const endedSession = await prisma.agentSession.findUnique({
            where: { sessionKey },
            select: {
                agentRole: true,
                status: true,
                taskRunId: true,
                stepExecutionId: true,
                personaId: true,
                heartbeatRunId: true,
                runtimeConfigSnapshot: true,
                providerConfigSnapshot: true,
                summary: true,
                errorMessage: true,
                blockedCategory: true,
                blockedReason: true,
            },
        }) as ContinuableSession | null;
        if (!endedSession) return;

        // ── Single authoritative dead-process check ──────────────────────────
        // Covers all 8 terminal failure situations in one place. If the process
        // is dead, we log the reason and return immediately — no CPR.
        const dead = isDeadProcess({
            taskStatus:         task.status,
            agentAuthorityMode: (task as any).agentAuthorityMode as string | null | undefined,
            sessionStatus,
            blockedCategory:    (endedSession as any).blockedCategory as string | null | undefined,
            blockedReason:      (endedSession as any).blockedReason   as string | null | undefined,
            errorMessage:       endedSession.errorMessage,
        });
        if (dead.dead) {
            console.log(
                `[AgentLoop] Task ${taskId}: process is terminal (${dead.reason}) — ` +
                `no successor session will be spawned. ${dead.detail ?? ''}`,
            );
            return;
        }

        const org = await prisma.organization.findUnique({
            where: { id: task.orgId },
            select: { settings: true },
        });

        const policy = this.resolvePolicy(org?.settings);
        if (!policy.enabled) return;

        // ── Handle FAILED sessions — auto-retry the same role if within budget ──
        // All permanent failures (auth, governance, tools, skills, MCP, input)
        // are already caught by isDeadProcess above and never reach this block.
        // Only transient failures (network glitch, turn exhaustion) arrive here.
        if (sessionStatus === 'FAILED' && policy.autoDelegate) {
            if (endedSession) {
                const failedRole = endedSession.agentRole as ManagedAgentRole;
                // Count only FAILED sessions — COMPLETED sessions are continuations
                // or successful runs and must not consume the transient-failure retry budget.
                const failureCount = await prisma.agentSession.count({
                    where: { taskId, agentRole: failedRole, status: 'FAILED' },
                });
                if (failureCount <= policy.maxReworkCycles) {
                    const checkpoint = endedSession.summary as Record<string, unknown> | null;
                    const priorHistory = (checkpoint?.conversationHistory as ConversationMessage[] | undefined) ?? undefined;
                    const historyLabel = priorHistory
                        ? ` with ${priorHistory.length} checkpoint messages`
                        : '';
                    console.log(`[AgentLoop] Task ${taskId}: ${failedRole} failed (failure ${failureCount}/${policy.maxReworkCycles}) → auto-retrying${historyLabel}`);
                    await orchestrator.spawnSubagent(
                        taskId,
                        failedRole,
                        this.spawnOptionsFromSession(endedSession, priorHistory),
                    );
                } else {
                    console.warn(`[AgentLoop] Task ${taskId}: ${failedRole} failure limit (${policy.maxReworkCycles}) reached — escalating to human`);
                }
            }
            return;
        }

        // ── Handle COMPLETED sessions — advance the DOER↔REVIEWER cycle ──
        const { status: taskStatus } = task;
        const completedRole = endedSession.agentRole as ManagedAgentRole;

        if (completedRole === 'DOER' && taskStatus === 'PENDING_REVIEW') {
            // Only spawn a REVIEWER agent if the sequence has an explicit REVIEWER-role step.
            // If there is no reviewer step in the sequence, the task was submitted directly
            // to PENDING_REVIEW because a human reviewer is assigned — that reviewer acts
            // manually. Auto-spawn is only appropriate when the sequence defines reviewer work.
            const activeRun = await prisma.taskRun.findFirst({
                where: { taskId, status: { not: 'COMPLETED' } },
                include: {
                    stepExecutions: {
                        include: { sequenceStep: true },
                        where: { status: { in: ['READY', 'ACTIVE'] } },
                    },
                },
                orderBy: { createdAt: 'desc' },
            });
            const hasReviewerStep = activeRun?.stepExecutions?.some(
                (se: any) => se.sequenceStep?.actorRole === 'REVIEWER',
            ) ?? false;

            if (hasReviewerStep && policy.autoDelegate) {
                console.log(`[AgentLoop] Task ${taskId}: DOER submitted → reviewer step in sequence → auto-spawning REVIEWER`);
                await orchestrator.spawnSubagent(taskId, 'REVIEWER');
            } else if (hasReviewerStep) {
                console.log(`[AgentLoop] Task ${taskId}: DOER submitted → reviewer step in sequence → awaiting human Reviewer delegation`);
            } else {
                console.log(`[AgentLoop] Task ${taskId}: DOER submitted → no reviewer step in sequence → human reviewer will act manually`);
            }
            return;
        }

        // ── DOER completed but task still IN_PROGRESS — turn-exhausted continuation ──
        // The DOER ran out of turns before calling submit_task. Load the saved
        // checkpoint (conversation history) and re-dispatch so it can continue
        // from where it left off. This is the core agent persistence mechanism.
        if (completedRole === 'DOER' && taskStatus === 'IN_PROGRESS' && policy.autoDelegate) {
            // Count all DOER sessions (COMPLETED + FAILED) against the continuation
            // budget. This covers turn-exhaustion re-queues plus any failed continuations.
            // Uses maxContinuations (default 10), not maxReworkCycles, because these
            // are the same logical attempt split across sessions — not true rework cycles.
            const continuationCount = await prisma.agentSession.count({
                where: { taskId, agentRole: 'DOER', status: { in: ['COMPLETED', 'FAILED'] } },
            });

            if (continuationCount <= policy.maxContinuations) {
                const checkpoint = endedSession.summary as Record<string, unknown> | null;
                const priorHistory = (checkpoint?.conversationHistory as ConversationMessage[] | undefined) ?? null;

                const historyLabel = priorHistory
                    ? `with ${priorHistory.length} prior messages`
                    : 'from scratch (no checkpoint found)';

                console.log(
                    `[AgentLoop] Task ${taskId}: DOER exhausted turns ` +
                    `(continuation ${continuationCount}/${policy.maxContinuations}) → auto-continuing ${historyLabel}`,
                );
                await orchestrator.spawnSubagent(
                    taskId,
                    'DOER',
                    this.spawnOptionsFromSession(endedSession, priorHistory ?? undefined),
                );
            } else {
                console.warn(
                    `[AgentLoop] Task ${taskId}: DOER continuation limit ` +
                    `(${policy.maxContinuations}) reached — escalating to human`,
                );
            }
            return;
        }

        if (completedRole === 'REVIEWER' && taskStatus === 'IN_PROGRESS') {
            if (policy.autoDelegate) {
                // Count REVIEWER COMPLETED sessions as the rework cycle counter.
                // Using DOER counts would conflate continuation runs with true rework cycles —
                // a DOER that ran 10 continuations would exhaust maxReworkCycles=3 before
                // any real rework happened. Each REVIEWER rejection IS exactly one rework cycle.
                const reworkCycles = await prisma.agentSession.count({
                    where: { taskId, agentRole: 'REVIEWER', status: 'COMPLETED' },
                });

                if (reworkCycles <= policy.maxReworkCycles) {
                    console.log(`[AgentLoop] Task ${taskId}: REVIEWER rejected (cycle ${reworkCycles}/${policy.maxReworkCycles}) → auto-spawning DOER`);
                    await orchestrator.spawnSubagent(taskId, 'DOER');
                } else {
                    console.warn(`[AgentLoop] Task ${taskId}: rework limit (${policy.maxReworkCycles}) reached — escalating to human review`);
                }
            } else {
                console.log(`[AgentLoop] Task ${taskId}: REVIEWER rejected → awaiting human Doer re-delegation`);
            }
            return;
        }

        if (completedRole === 'REVIEWER' && taskStatus === 'COMPLETED') {
            console.log(`[AgentLoop] Task ${taskId}: REVIEWER approved — cycle complete`);
        }
    }

    private static spawnOptionsFromSession(
        session: ContinuableSession,
        messages?: ConversationMessage[],
    ) {
        return {
            taskRunId: session.taskRunId,
            ...(session.stepExecutionId ? { stepExecutionId: session.stepExecutionId } : {}),
            personaId: session.personaId,
            heartbeatRunId: session.heartbeatRunId,
            runtimeConfigSnapshot: session.runtimeConfigSnapshot ?? null,
            providerConfigSnapshot: session.providerConfigSnapshot ?? null,
            ...(messages ? { messages } : {}),
            ...(((session.summary as Record<string, unknown> | null)?.progressState)
                ? { progressState: (session.summary as Record<string, unknown>).progressState as AgentLoopProgressState }
                : {}),
        };
    }


    /**
     * G5 — Step completion aggregator.
     *
     * When all TaskRunStepExecutions under a TaskRun reach a terminal state:
     *   1. Mark the TaskRun COMPLETED in the DB.
     *   2. Emit a WebSocket notification to the org (for the client).
     *   3. Emit 'steps:aggregated' on the orchestrator with the parent session key
     *      so the spawning agent session (the grand DOER) can be signalled.
     */
    private static async checkStepAggregation(
        orchestrator: AgentOrchestratorService,
        _taskId: string,
        sessionKey: string,
    ): Promise<void> {
        // Only act on step-scoped sessions (have stepExecutionId set).
        const agentSess = await prisma.agentSession.findUnique({
            where: { sessionKey },
            select: { stepExecutionId: true },
        });
        if (!agentSess?.stepExecutionId) return;

        const stepExec = await prisma.taskRunStepExecution.findUnique({
            where: { id: agentSess.stepExecutionId },
            select: { runId: true },
        });
        if (!stepExec?.runId) return;

        const allSteps = await prisma.taskRunStepExecution.findMany({
            where: { runId: stepExec.runId },
            select: { status: true },
        });

        const allTerminal = allSteps.every(s => TERMINAL_STEP_STATUSES.has(s.status));
        if (!allTerminal) return;

        // Derive the correct aggregate run status from step outcomes.
        const stepStatuses = allSteps.map(s => String(s.status));
        const runStatus: 'COMPLETED' | 'FAILED' | 'CANCELLED' =
            stepStatuses.some(s => s === 'FAILED')    ? 'FAILED'    :
            stepStatuses.some(s => s === 'CANCELLED') ? 'CANCELLED' :
            'COMPLETED';

        // Guard against double-completion — only update if still non-terminal.
        const taskRun = await prisma.taskRun.update({
            where: {
                id: stepExec.runId,
                status: { notIn: ['COMPLETED', 'FAILED', 'CANCELLED'] },
            },
            data: { status: runStatus, completedAt: new Date() },
            select: { orgId: true, taskId: true },
        }).catch(() => null);

        if (!taskRun) return;

        console.log(`[AgentLoop] TaskRun ${stepExec.runId} fully aggregated — status: ${runStatus}`);

        // ── Signal the parent (grand) session ────────────────────────────────
        // Step sessions store the spawning session's id in parentSessionId.
        // Find any step session under this run that carries that FK.
        const parentRef = await prisma.agentSession.findFirst({
            where: {
                stepExecution: { runId: stepExec.runId },
                parentSessionId: { not: null },
            },
            select: { parentSessionId: true },
        });

        let parentSessionKey: string | null = null;
        if (parentRef?.parentSessionId) {
            const parentSess = await prisma.agentSession.findUnique({
                where: { id: parentRef.parentSessionId },
                select: { sessionKey: true },
            });
            parentSessionKey = parentSess?.sessionKey ?? null;
        }

        // Emit on the orchestrator so the parent agent's tool loop can react.
        orchestrator.emit('steps:aggregated', {
            runId:            stepExec.runId,
            taskId:           taskRun.taskId,
            orgId:            taskRun.orgId,
            runStatus,
            parentSessionKey,
        });

        // Emit over WebSocket only to the task's participants (creator, assignee,
        // reviewer, team admins) — not the entire org.
        await emitToTaskParticipants(taskRun.taskId, taskRun.orgId, 'TASK_RUN_UPDATED', {
            type: 'task-run-updated',
            taskId: taskRun.taskId,
            runId: stepExec.runId,
            runStatus,
            parentSessionKey,
            completedAt: new Date().toISOString(),
        });
    }

    /**
     * G6 — Resume a parent session that suspended itself with delegate_steps.
     *
     * Loads the stored conversation history from AgentSession.summary, appends a
     * synthetic tool_result containing the step outcomes, and re-queues the parent
     * session via BullMQ so it can continue reasoning with the aggregated results.
     */
    private static async resumeParentSession(
        parentSessionKey: string,
        runId: string,
        runStatus: string,
    ): Promise<void> {
        const session = await prisma.agentSession.findUnique({
            where: { sessionKey: parentSessionKey },
            select: { id: true, taskId: true, status: true, summary: true, agentRole: true, heartbeatRunId: true },
        });

        if (!session || session.status !== 'BLOCKED') return;

        const cp = session.summary as any;
        if (!cp || cp.checkpointType !== 'STEPS_DELEGATED') return;

        // Fetch step outcomes to build an informative tool result.
        const steps = await prisma.taskRunStepExecution.findMany({
            where: { runId },
            select: {
                id: true,
                status: true,
                outputSummary: true,
                sequenceStep: { select: { title: true } },
            },
        });

        const stepLines = steps.map(s => {
            const label = s.sequenceStep?.title ?? s.id;
            const suffix = s.outputSummary ? ` — ${s.outputSummary}` : '';
            return `- ${label}: ${s.status}${suffix}`;
        }).join('\n');

        const toolResultContent =
            `Delegated step execution complete.\n` +
            `Overall run status: ${runStatus}\n\n` +
            `Step outcomes:\n${stepLines || '(no step records found)'}`;

        const storedHistory: ConversationMessage[] = cp.conversationHistory ?? [];
        const runCtx = cp.runContext as {
            orgId: string;
            agentRole: AgentRole;
            agentUserId: string;
            sessionKey: string;
            prompt: string;
            systemPrompt?: string | null;
            providerKey?: string | null;
            requestedModel?: string | null;
            heartbeatRunId?: string | null;
        };
        const heartbeatRunId = runCtx.heartbeatRunId ?? session.heartbeatRunId ?? null;

        const resumeMessages: ConversationMessage[] = [
            ...storedHistory,
            {
                role: 'user',
                content: [{
                    type: 'tool_result',
                    toolCallId: cp.pendingToolCallId,
                    content: toolResultContent,
                    isError: runStatus === 'FAILED',
                }],
            },
        ];

        // Transition BLOCKED → QUEUED and clear checkpoint state before re-queuing
        // so that a double-fire of steps:aggregated (if it ever happens) is a no-op.
        await prisma.agentSession.update({
            where: { id: session.id },
            data: {
                status: 'QUEUED',
                blockedCategory: null,
                blockedReason: null,
                summary: Prisma.DbNull,
            } as any,
        });

        await discoverCapabilityHandlers();

        await QueueService.addAgentTask(session.taskId, {
            orgId: runCtx.orgId,
            agentUserId: runCtx.agentUserId,
            agentRole: runCtx.agentRole,
            sessionKey: runCtx.sessionKey,
            prompt: runCtx.prompt,
            systemPrompt: runCtx.systemPrompt ?? null,
            capabilities: getTaskCapabilitiesForRole(runCtx.agentRole),
            providerKey: runCtx.providerKey ?? null,
            requestedModel: runCtx.requestedModel ?? null,
            heartbeatRunId,
            messages: resumeMessages,
            ...(cp.progressState ? { metadata: { progressState: cp.progressState as AgentLoopProgressState } } : {}),
        });

        console.log(
            `[AgentLoop] Parent session ${parentSessionKey} re-queued after step aggregation ` +
            `(run: ${runId}, status: ${runStatus})`,
        );
    }

    private static async extractMemory(taskId: string): Promise<void> {
        const session = await prisma.agentSession.findFirst({
            where: { taskId, status: 'COMPLETED' },
            orderBy: { endedAt: 'desc' },
            select: { id: true, agentRole: true, task: { select: { orgId: true } } },
        });
        if (!session?.task?.orgId) return;

        await MemoryService.onSessionEnd(session.id, {
            orgId: session.task.orgId,
            agentRole: session.agentRole,
        });
    }

    /**
     * Trigger self-evolution after a completed DOER session.
     *
     * Reconstructs a transcript from persisted AgentTurn records and sends it to
     * SelfEvolutionService.runBackgroundSkillReview() — the same pipeline used by
     * interactive chat, now also firing for autonomous agent runs.
     *
     * Only DOER sessions trigger evolution — REVIEWER sessions don't produce
     * procedural learning (they only approve/reject).
     */
    private static async triggerSelfEvolution(taskId: string, sessionKey: string): Promise<void> {
        const session = await prisma.agentSession.findUnique({
            where: { sessionKey },
            select: {
                id: true,
                agentRole: true,
                providerConfigSnapshot: true,
                agentUserId: true,
                task: { select: { orgId: true } },
            },
        });
        if (!session?.task?.orgId) return;

        // Only DOER sessions produce procedural learning
        if (session.agentRole !== 'DOER') return;

        // Resolve provider credentials from session's stored config snapshot
        const snapshot = session.providerConfigSnapshot as Record<string, unknown> | null;
        const providerKey = (snapshot?.providerKey ?? snapshot?.provider ?? null) as string | null;
        const secretRef = (snapshot?.secretReference ?? snapshot?.apiKeySecretName ?? null) as string | null;
        if (!providerKey || !secretRef) {
            console.log('[AgentLoop] Self-evolution skipped — no provider credentials in session snapshot');
            return;
        }

        const vault = new TenantSecretVaultService();
        const resolved = await vault.resolveSecret(session.task.orgId, secretRef);
        if (!resolved?.value) {
            console.log('[AgentLoop] Self-evolution skipped — could not resolve API key from vault');
            return;
        }

        // agentUserId can be nullable in the schema — skip if not set
        if (!session.agentUserId) {
            console.log('[AgentLoop] Self-evolution skipped — session has no agentUserId');
            return;
        }
        const agentUserId: string = session.agentUserId;

        // Load the last 24 turns from the session
        const turns = await prisma.agentTurn.findMany({
            where: { sessionKey },
            orderBy: { turnIndex: 'asc' },
            take: 24,
            select: { assistantText: true, toolCalls: true, toolResults: true },
        }).catch(() => [] as any[]);

        const transcript = this.turnsToTranscript(turns);
        if (transcript.length === 0) return;

        // Look up the agent user's email
        const agentUser = await prisma.user.findUnique({
            where: { id: agentUserId },
            select: { email: true },
        });

        console.log(`[AgentLoop] Triggering self-evolution for session ${sessionKey} (${transcript.length} messages)`);

        const selfEvolution = new SelfEvolutionService();
        selfEvolution.runBackgroundSkillReview({
            orgId: session.task.orgId,
            userId: agentUserId,
            userEmail: agentUser?.email ?? 'agent@lens.internal',
            taskId,
            parentSessionKey: sessionKey,
            providerKey,
            apiKey: resolved.value,
            model: (snapshot?.model as string) ?? defaultProviderModel(providerKey),
            settings: (snapshot?.settings as Record<string, unknown>) ?? {},
            transcript,
        });
    }

    /**
     * Reconstruct ConversationMessage[] from persisted AgentTurn records.
     */
    private static turnsToTranscript(turns: any[]): ConversationMessage[] {
        const messages: ConversationMessage[] = [];
        for (const turn of turns) {
            if (turn.assistantText || turn.toolCalls) {
                const content: ConversationContentPart[] = [];
                if (turn.assistantText) {
                    content.push({ type: 'text', text: turn.assistantText });
                }
                if (Array.isArray(turn.toolCalls)) {
                    for (const tc of turn.toolCalls) {
                        content.push({
                            type: 'tool_use',
                            toolCallId: tc.id,
                            name: tc.name,
                            input: tc.input,
                        });
                    }
                }
                if (content.length > 0) {
                    messages.push({ role: 'assistant', content });
                }
            }
            if (Array.isArray(turn.toolResults) && turn.toolResults.length > 0) {
                messages.push({ role: 'user', content: turn.toolResults });
            }
        }
        return messages;
    }

    private static resolvePolicy(settings: unknown): AgentLoopPolicy {
        if (!settings || typeof settings !== 'object') return DEFAULT_POLICY;
        const s = settings as Record<string, unknown>;
        const loop = s.agentLoop;
        if (!loop || typeof loop !== 'object') return DEFAULT_POLICY;
        const l = loop as Record<string, unknown>;
        return {
            enabled:          typeof l.enabled          === 'boolean' ? l.enabled          : DEFAULT_POLICY.enabled,
            autoDelegate:     typeof l.autoDelegate      === 'boolean' ? l.autoDelegate      : DEFAULT_POLICY.autoDelegate,
            maxContinuations: typeof l.maxContinuations  === 'number'  ? l.maxContinuations  : DEFAULT_POLICY.maxContinuations,
            maxReworkCycles:  typeof l.maxReworkCycles   === 'number'  ? l.maxReworkCycles   : DEFAULT_POLICY.maxReworkCycles,
        };
    }
}
