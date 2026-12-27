import { createHash, randomUUID } from 'node:crypto';
import { EventEmitter } from 'events';
import prisma from '../lib/prisma.js';
import { emitToOrganization } from '../lib/socket.js';
import { AgentProvisioningService } from '../agents/control/agent-provisioning.service.js';
import { AgentPromptService, type ManagedAgentRole } from './agent-prompt.service.js';
import { QueueService, type RecoveryJobPayload } from './queue.service.js';
import { getTaskCapabilitiesForRole } from '../agents/index.js';
import { discoverCapabilityHandlers } from '../agents/capabilities/handler-discovery.js';
import { buildCapabilityIndexPrompt } from '../agents/capabilities/capability-index.js';
import { MemoryService } from '../agents/memory/index.js';
import { AgenticLedgerService } from '../ledger/agentic-ledger.service.js';
import { VeramoService } from './veramo.service.js';
import { TrustAnchorProviderRegistry } from '../ledger/trust-anchor-provider.js';
import {
    isTerminalBlockedCategory,
    releaseTaskCheckoutForSession,
    sanitizeAgentConfigSnapshot,
} from '../agents/control/agent-session-lifecycle.js';
import { agentPersonaService } from './agent-persona.service.js';
import { agentWakeupService } from './agent-wakeup.service.js';
import { leaseManagerService } from './lease-manager.service.js';
import { SkillService } from './skill.service.js';
import type { AgentLoopProgressState } from '../agents/types.js';

interface DispatchableTask {
    id: string;
    orgId: string;
    title: string;
    description?: string | null;
    narration?: string | null;
    priority?: string | null;
    type?: string | null;
    assignedTo?: string | null;
    sequenceId?: string | null;
}

interface DelegationDispatchContext {
    prompt?: string | null;
    runId?: string | null;
    stepExecutionId?: string | null;
    sequenceStepId?: string | null;
    sequenceStepTitle?: string | null;
    sequenceStepMode?: string | null;
    personaId?: string | null;
    wakeupRequestId?: string | null;
    heartbeatRunId?: string | null;
    runtimeConfigSnapshot?: unknown;
    providerConfigSnapshot?: unknown;
    /** Spawn-tree lineage — populated for sub-agent spawns */
    parentSessionId?: string | null;
    parentAgentDid?: string | null;
    spawnDepth?: number | null;
    /**
     * Pre-seeded conversation history for session continuations.
     * When provided, the ToolCallLoopRunner resumes from this context
     * instead of starting from the rendered prompt.
     */
    messages?: import('../agents/types.js').ConversationMessage[] | null;
    progressState?: AgentLoopProgressState | null;
}

interface ProviderDispatchConfig {
    providerKey?: string;
    model?: string;
}

function extractProviderDispatchConfig(snapshot: unknown): ProviderDispatchConfig | null {
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
        return null;
    }

    const config = snapshot as Record<string, unknown>;
    return {
        providerKey: typeof config.providerKey === 'string' ? config.providerKey : undefined,
        model: typeof config.model === 'string' ? config.model : undefined,
    };
}

/** Options accepted by spawnSubagent() and spawnStepAgents(). */
export interface SpawnSubagentOptions {
    prompt?:          string;
    taskRunId?:       string | null;
    stepExecutionId?: string;
    personaId?:       string | null;
    heartbeatRunId?:  string | null;
    runtimeConfigSnapshot?: unknown;
    providerConfigSnapshot?: unknown;
    parentSessionId?: string;
    parentAgentDid?:  string;
    spawnDepth?:      number;
    /** Pre-seeded conversation history for session continuations. */
    messages?:        import('../agents/types.js').ConversationMessage[];
    progressState?:   AgentLoopProgressState | null;
}

function canonicalKeyFromSessionKey(sessionKey: string): string {
    const runIndex = sessionKey.lastIndexOf(':run-');
    return runIndex >= 0 ? sessionKey.slice(0, runIndex) : sessionKey;
}

/** Per-step spec for spawnStepAgents() parallel fan-out. */
export interface StepSpawnSpec {
    role:             ManagedAgentRole;
    stepExecutionId:  string;
    prompt?:          string;
}

export interface ActiveSession {
    taskId: string;
    orgId: string;
    sessionKey: string;
    /** Stable key (no run-suffix) used for in-memory dedup across continuations. */
    canonicalKey: string;
    agentRole: ManagedAgentRole;
    agentUserId: string;
    personaId?: string | null;
    heartbeatRunId?: string | null;
    runtimeSessionId: string;
    startedAt: number;
    lastHeartbeatAt: number;
}

export class AgentOrchestratorService extends EventEmitter {
    /** Keyed by sessionKey — unique per agent session (including step sessions). */
    private sessions = new Map<string, ActiveSession>();
    /** Reverse index: taskId → grand-session sessionKey (non-step sessions only). */
    private taskToSessionKey = new Map<string, string>();
    /**
     * Dedup index: canonicalKey → active sessionKey.
     * Prevents concurrent dispatches for the same task+role+step combination
     * while still giving each dispatch a unique sessionKey for DB isolation.
     */
    private canonicalKeyToSessionKey = new Map<string, string>();
    private watchdog?: NodeJS.Timeout;

    constructor(
        private provisioner: AgentProvisioningService,
        private prompts = new AgentPromptService(),
        /**
         * Soft threshold: max gap between heartbeats before a RUNNING session
         * is considered silent. Default 15 min.
         */
        private readonly heartbeatGapMs = 15 * 60 * 1000,
        /**
         * Hard ceiling: max total wall-clock time from startedAt regardless
         * of heartbeat activity. Default 60 min.
         */
        private readonly hardCeilingMs = 60 * 60 * 1000,
        private readonly watchdogIntervalMs = 5 * 60 * 1000,
        private readonly dispatchRecovery: (payload: RecoveryJobPayload) => Promise<void> = (payload) =>
            QueueService.addRecoveryJob(payload),
    ) {
        super();
    }

    async dispatch(
        task: DispatchableTask,
        agentUserId: string,
        agentRole: ManagedAgentRole = 'DOER',
        delegationContext?: DelegationDispatchContext,
    ) {
        const tenantAgentId = `lens-agent-${task.orgId.slice(0, 8)}`;
        const stepSuffix = delegationContext?.stepExecutionId
            ? `:step-${delegationContext.stepExecutionId.slice(0, 8)}`
            : '';
        // Stable canonical key — used only for in-memory dedup to prevent concurrent
        // duplicate dispatches for the same task+role. Each dispatch gets a unique
        // sessionKey (with :run-<uuid> suffix) so DB rows never collide and the
        // doerAttempts counter accumulates correctly across continuations.
        const canonicalKey = `agent:${tenantAgentId}:${agentRole.toLowerCase()}:task-${task.id.slice(0, 8)}${stepSuffix}`;
        const sessionKey = `${canonicalKey}:run-${randomUUID().slice(0, 8)}`;

        const existingSessionKey = this.canonicalKeyToSessionKey.get(canonicalKey);
        if (existingSessionKey) {
            const existing = this.sessions.get(existingSessionKey);
            if (existing) {
                existing.lastHeartbeatAt = Date.now();
                return existing;
            }
            // Session was removed from map (completed) but canonical entry lingered — clean up.
            this.canonicalKeyToSessionKey.delete(canonicalKey);
        }

        // ── Persona budget gate + skill pool resolution ──────────────────
        // Block dispatch before any expensive work if the persona is paused
        // or its budget is exhausted. Also resolve the ASI skill pool so it
        // can be threaded through to the capability handlers.
        let resolvedAllowedSkills: string[] | null = null;
        if (delegationContext?.personaId) {
            const budgetCheck = await agentPersonaService.checkBudget(
                delegationContext.personaId,
                task.orgId,
            );
            if (!budgetCheck.allowed) {
                throw new Error(`Persona budget gate: ${budgetCheck.reason}`);
            }
            // Resolve skill pool: null = AGI (built-in, unrestricted).
            // Custom ASI personas carry an explicit allowedSkills list.
            const personaRow = await prisma.agentPersona.findFirst({
                where: { id: delegationContext.personaId, orgId: task.orgId },
                select: { capabilities: true },
            });
            const caps = personaRow?.capabilities as Record<string, unknown> | null;
            if (caps && !caps['defaultPersona'] && Array.isArray(caps['allowedSkills'])) {
                resolvedAllowedSkills = caps['allowedSkills'] as string[];
            }
        }

        // ── Wakeup request ───────────────────────────────────────────────
        // Create a durable wakeup record unless the caller already supplied
        // one (e.g. from a scheduled cron or approval-resolution flow).
        let resolvedWakeupRequestId = delegationContext?.wakeupRequestId ?? null;
        let resolvedHeartbeatRunId  = delegationContext?.heartbeatRunId  ?? null;

        if (!resolvedWakeupRequestId) {
            try {
                const wakeup = await agentWakeupService.create({
                    orgId:         task.orgId,
                    source:        'ASSIGNMENT',
                    taskId:        task.id,
                    personaId:     delegationContext?.personaId  ?? null,
                    agentUserId,
                    delegationId:  delegationContext?.runId      ?? null,
                    contextSnapshot: { agentRole, sessionKey },
                });
                resolvedWakeupRequestId = wakeup.id;

                // Open a HeartbeatRun immediately so the run lifecycle is durable.
                const heartbeatRun = await agentWakeupService.openHeartbeatRun(wakeup.id, task.orgId);
                resolvedHeartbeatRunId = heartbeatRun.id;
            } catch (err) {
                // Non-fatal — wakeup tracking is best-effort; dispatch continues.
                console.warn('[Orchestrator] Failed to create wakeup/heartbeat record:', err);
            }
        }

        // Fetch child DID up-front so it's available for the ledger call below.
        const agentDid = (await prisma.user.findUnique({ where: { id: agentUserId }, select: { did: true } }))?.did ?? null;

        const sandboxProfile = 'lens-agent-governed';
        await discoverCapabilityHandlers();
        const capabilities = getTaskCapabilitiesForRole(agentRole);
        const [memories, skillIndex] = await Promise.all([
            MemoryService.prefetch({
                orgId: task.orgId,
                agentRole,
                taskDescription: [task.title, task.description].filter(Boolean).join(' — '),
            }),
            SkillService.buildRelevantIndexPrompt(
                task.orgId,
                [
                    task.title,
                    task.description,
                    task.narration,
                    delegationContext?.prompt,
                    delegationContext?.sequenceStepTitle,
                ].filter(Boolean).join(' '),
            ),
        ]);
        const renderedPrompt = await this.prompts.render(agentRole, {
            task,
            orgId: task.orgId,
            sessionKey,
            agentDid,
            makerCheckerPolicy: 'A maker cannot check its own work. LENS remains the final governance authority and human override is always allowed.',
            sandboxProfile,
            toolIndex: buildCapabilityIndexPrompt(capabilities),
            skillIndex,
            delegation: delegationContext ? {
                prompt: delegationContext.prompt || null,
                runId: delegationContext.runId || null,
                stepExecutionId: delegationContext.stepExecutionId || null,
                sequenceStepId: delegationContext.sequenceStepId || null,
                sequenceStepTitle: delegationContext.sequenceStepTitle || null,
                sequenceStepMode: delegationContext.sequenceStepMode || null,
                targetAgentRole: agentRole,
            } : null,
        });

        // ── Session persistence context ──────────────────────────────────
        // Inject budget awareness so the agent knows its turn limit and
        // whether this is a continuation of prior work.
        const isContinuation = !!delegationContext?.messages?.length;
        const sessionAttempt = await prisma.agentSession.count({
            where: { taskId: task.id, agentRole, status: { in: ['COMPLETED', 'FAILED'] } },
        }) + 1;

        let persistenceContext = '';
        if (agentRole === 'DOER' || agentRole === 'REVIEWER') {
            const completionInstruction = agentRole === 'REVIEWER'
                ? '- CRITICAL: You have a limited turn budget. Plan your review to call `approve_task`, `reject_task`, or `request_rework` BEFORE you run out of turns.'
                : '- CRITICAL: You have a limited turn budget. Plan your work to call `submit_task` BEFORE you run out of turns.';
            const lines: string[] = [
                '',
                '## Session Awareness',
                `- This is session attempt ${sessionAttempt}.`,
                completionInstruction,
                `- If you cannot complete all work in one session, prioritize the most impactful actions first and submit partial results rather than running out of turns.`,
            ];
            if (isContinuation) {
                lines.push(
                    `- This is a CONTINUATION session — your prior conversation history has been preserved. You are resuming from where you left off.`,
                    `- Do NOT repeat work you already completed. Review the conversation history and continue from the last point of progress.`,
                );
            }
            persistenceContext = lines.join('\n');
        }

        const systemPrompt = renderedPrompt + MemoryService.formatForPrompt(memories) + persistenceContext;
        const prompt = delegationContext?.prompt?.trim()
            || [task.title, task.description].filter(Boolean).join(' — ');

        const runtimeSessionId = delegationContext?.stepExecutionId
            ? `job-${task.id.slice(0, 8)}-step-${delegationContext.stepExecutionId.slice(0, 8)}`
            : `job-${task.id.slice(0, 8)}`;
        // Compute a skill library fingerprint for SkillOpt trajectory correlation.
        const skillFingerprint = await (async () => {
            try {
                const skills = await SkillService.listSkills(task.orgId);
                const versions = skills.map(s => `${s.name}:${s.version ?? '0'}`).sort().join('|');
                return createHash('sha256').update(versions).digest('hex').slice(0, 12);
            } catch {
                return null;
            }
        })();

        const runtimeConfigSnapshot = sanitizeAgentConfigSnapshot({
            ...(delegationContext?.runtimeConfigSnapshot || {}),
            ...(skillFingerprint ? { skillVersion: skillFingerprint } : {}),
        });
        const providerConfigSnapshot = sanitizeAgentConfigSnapshot(delegationContext?.providerConfigSnapshot || null);
        const providerDispatchConfig = extractProviderDispatchConfig(providerConfigSnapshot);
        const safeDelegationContext = delegationContext
            ? {
                ...delegationContext,
                runtimeConfigSnapshot,
                providerConfigSnapshot,
            }
            : null;

        // Create the AgentSession as QUEUED before enqueuing — the worker will
        // transition it to RUNNING when execution begins.
        // Each dispatch generates a unique sessionKey so this is always a fresh row;
        // no upsert needed. Multiple sessions per task accumulate in DB so the
        // doerAttempts counter in AgentLoopService works correctly.
        const dbSession = await prisma.agentSession.create({
            data: {
                taskId: task.id,
                sessionKey,
                agentRole,
                status: 'QUEUED',
                modelId: runtimeSessionId,
                agentUserId,
                personaId: delegationContext?.personaId || null,
                runtimeConfigSnapshot,
                providerConfigSnapshot,
                heartbeatRunId: resolvedHeartbeatRunId || null,
                taskRunId: delegationContext?.runId || null,
                sandboxed: false,
                injectedMemoryIds: memories.map((m) => m.id),
                ...(delegationContext?.stepExecutionId  && { stepExecutionId:  delegationContext.stepExecutionId }),
                ...(delegationContext?.parentSessionId  && { parentSessionId:  delegationContext.parentSessionId }),
                ...(delegationContext?.parentAgentDid   && { parentAgentDid:   delegationContext.parentAgentDid }),
                ...(delegationContext?.spawnDepth != null && { spawnDepth: delegationContext.spawnDepth }),
            }
        } as any);

        await leaseManagerService.createForSession({
            orgId: task.orgId,
            workflowId: delegationContext?.runId ?? task.sequenceId ?? task.id,
            taskId: task.id,
            sessionId: dbSession.id,
        });

        // Anchor AGENT_SPAWNED to the ledger when this session has a parent.
        if (delegationContext?.parentSessionId && delegationContext?.parentAgentDid && agentDid) {
            const depth = delegationContext.spawnDepth ?? 1;
            AgenticLedgerService.recordStateTransition({
                id: createHash('sha256').update(`${sessionKey}-spawn`).digest('hex').slice(0, 32),
                orgId: task.orgId,
                taskId: task.id,
                sessionHex: sessionKey,
                delegationId: delegationContext.parentSessionId,
                previousState: 'IDLE',
                newState: 'QUEUED',
                eventType: 'AGENT_SPAWNED',
                parentHash: '',
                makerAgent: delegationContext.parentAgentDid,
                checkerAgent: agentDid,
                authorityScope: [],
                riskLevel: 'LOW',
                policyVersion: '1.0',
                policyHash: '',
                datasetHash: '',
                modelVersion: '',
                confidenceScore: 1.0,
                actor: 'AI_AGENT',
                signatures: [],
                parentAgentDid: delegationContext.parentAgentDid,
                childAgentDid: agentDid,
                spawnDepth: depth,
            }).catch(err => {
                console.warn('[AgentOrchestrator] AGENT_SPAWNED ledger record failed (non-fatal):', err);
            });
        }

        // Queue the task for reliable execution via ToolCallLoopRunner.
        await QueueService.addAgentTask(task.id, {
            orgId: task.orgId,
            agentUserId,
            agentRole,
            sessionKey,
            prompt,
            systemPrompt,
            capabilities,
            workspaceRootId: dbSession.workspaceRootId,
            personaId: delegationContext?.personaId || null,
            allowedSkills: resolvedAllowedSkills,
            heartbeatRunId: resolvedHeartbeatRunId || null,
            providerKey: providerDispatchConfig?.providerKey || null,
            requestedModel: providerDispatchConfig?.model || null,
            // Session continuation: pre-seed history so the agent resumes
            // from prior context instead of starting fresh.
            ...(delegationContext?.messages ? { messages: delegationContext.messages } : {}),
            ...(delegationContext?.progressState ? { metadata: { progressState: delegationContext.progressState } } : {}),
        });

        await prisma.agentEvent.create({
            data: {
                agentSession: { connect: { sessionKey } },
                eventType: 'THINKING',
                payload: {
                    phase: 'dispatch',
                    agentRole,
                    agentUserId,
                    taskTitle: task.title,
                    runtimeMode: 'queued',
                    runtimeSessionId,
                    personaId: delegationContext?.personaId || null,
                    wakeupRequestId: resolvedWakeupRequestId || null,
                    heartbeatRunId: resolvedHeartbeatRunId || null,
                    delegationContext: safeDelegationContext ? JSON.parse(JSON.stringify(safeDelegationContext)) : null,
                    sandboxProfile,
                }
            }
        });

        const session: ActiveSession = {
            taskId: task.id,
            orgId: task.orgId,
            sessionKey,
            canonicalKey,
            agentRole,
            agentUserId,
            personaId: delegationContext?.personaId || null,
            heartbeatRunId: resolvedHeartbeatRunId || null,
            runtimeSessionId,
            startedAt: Date.now(),
            lastHeartbeatAt: Date.now(),
        };

        this.sessions.set(sessionKey, session);
        this.canonicalKeyToSessionKey.set(canonicalKey, sessionKey);
        // Grand sessions (not step-scoped) go into the reverse index for
        // taskId-based lookups (touch / terminate / forceComplete).
        if (!delegationContext?.stepExecutionId) {
            this.taskToSessionKey.set(task.id, sessionKey);
        }

        this.emit('dispatch', {
            taskId: task.id,
            orgId: task.orgId,
            sessionKey,
            agentRole,
            agentUserId,
            personaId: delegationContext?.personaId || null,
            heartbeatRunId: resolvedHeartbeatRunId || null,
            runtimeMode: 'queued',
            runtimeSessionId,
        });
        emitToOrganization(task.orgId, 'AGENT_SESSION', {
            type: 'session-started',
            taskId: task.id,
            taskTitle: task.title,
            sessionKey,
            agentRole,
            runtimeSessionId,
            startedAt: new Date().toISOString(),
        });

        return session;
    }

    /** Refresh liveness by taskId — only works for grand (non-step) sessions. */
    touch(taskId: string) {
        const key = this.taskToSessionKey.get(taskId);
        if (key) this.touchByKey(key);
    }

    /**
     * Refresh liveness by sessionKey — works for all session types including
     * step-scoped sub-agent sessions that are not in taskToSessionKey.
     * Updates both the in-memory timestamp and the DB column so the watchdog
     * always has an accurate picture regardless of server restarts.
     */
    touchByKey(sessionKey: string) {
        const session = this.sessions.get(sessionKey);
        if (session) {
            session.lastHeartbeatAt = Date.now();
        }
        leaseManagerService.renewBySessionKey(sessionKey).catch(() => { /* best-effort */ });
    }

    /**
     * Mark a session COMPLETED or FAILED.
     *
     * The BullMQ worker calls this with `sessionKey` (which it already has in
     * the job payload) so the sessions map no longer needs to be keyed by taskId.
     */
    async complete(sessionKey: string, status: 'COMPLETED' | 'FAILED' = 'COMPLETED', errorMessage?: string) {
        let session = this.sessions.get(sessionKey);
        if (!session) {
            // P1a: BullMQ can resume a job after a server restart; the in-memory
            // session map is empty but the DB record still exists. Reconstruct a
            // minimal ActiveSession so teardown (events, seal) can proceed.
            const dbSession = await prisma.agentSession.findUnique({
                where: { sessionKey },
                select: {
                    id: true,
                    taskId: true,
                    agentRole: true,
                    agentUserId: true,
                    personaId: true,
                    heartbeatRunId: true,
                    task: { select: { orgId: true } },
                },
            });
            if (!dbSession) return;
            session = {
                taskId: dbSession.taskId,
                orgId: dbSession.task?.orgId ?? '',
                sessionKey,
                canonicalKey: canonicalKeyFromSessionKey(sessionKey),
                agentRole: dbSession.agentRole as ManagedAgentRole,
                agentUserId: dbSession.agentUserId ?? '',
                personaId: dbSession.personaId ?? null,
                heartbeatRunId: dbSession.heartbeatRunId ?? null,
                runtimeSessionId: '',
                startedAt: 0,
                lastHeartbeatAt: 0,
            };
        }
        if (!session) return;

        const task = await prisma.task.findUnique({
            where: { id: session.taskId },
            select: { orgId: true, title: true },
        });

        await prisma.agentSession.updateMany({
            where: {
                sessionKey,
                // Terminal states are write-once. BLOCKED = awaiting human
                // checkpoint; must stay until approved/rejected. FAILED and
                // COMPLETED must never overwrite each other — a duplicate queue
                // delivery flipping FAILED → COMPLETED would trigger a spurious
                // continuation spawn in AgentLoopService.
                status: { notIn: ['CANCELLED', 'STALE', 'BLOCKED', 'FAILED', 'COMPLETED'] },
            } as any,
            data: {
                status,
                endedAt: new Date(),
                errorMessage: errorMessage || null,
                ...(status !== 'FAILED'
                    ? { blockedCategory: null, blockedReason: null }
                    : {}),
            }
        });

        // P1b: updateMany may have been a no-op (BLOCKED/CANCELLED/STALE guard above).
        // Read the actual persisted status so events and the capsule seal reflect
        // what is really in DB rather than the caller's assumed terminal status.
        const actualRecord = await prisma.agentSession.findUnique({
            where: { sessionKey },
            select: { id: true, status: true, heartbeatRunId: true, checkoutSessionId: true, blockedCategory: true },
        });
        const actualStatus = (actualRecord?.status ?? status) as string;
        const blockedCategory = actualRecord?.blockedCategory ?? null;
        const terminalBlocked = actualStatus === 'BLOCKED' && isTerminalBlockedCategory(blockedCategory);
        const terminalSession = actualStatus !== 'BLOCKED' || terminalBlocked;
        if (terminalSession) {
            await leaseManagerService.settleBySessionKey(
                sessionKey,
                actualStatus === 'COMPLETED' ? 'COMPLETED' : 'FAILED',
            );
        }

        const heartbeatRunId = actualRecord?.heartbeatRunId || session.heartbeatRunId || null;
        if (heartbeatRunId) {
            const heartbeatStatus =
                actualStatus === 'COMPLETED' ? 'COMPLETED' :
                actualStatus === 'CANCELLED' ? 'CANCELLED' :
                actualStatus === 'BLOCKED'   ? 'BLOCKED'   :
                'FAILED';
            await agentWakeupService.settleHeartbeatRun(heartbeatRunId, session.orgId, {
                status: heartbeatStatus,
                terminal: terminalSession,
                error: errorMessage || null,
                blockedCategory: blockedCategory || null,
                blockedReason: errorMessage || null,
                sessionAfter: {
                    sessionKey,
                    status: actualStatus,
                    completedAt: terminalSession ? new Date().toISOString() : null,
                },
            });
        }

        if (actualRecord?.id && terminalSession) {
            await releaseTaskCheckoutForSession(session.taskId, actualRecord.id);
        }

        this.sessions.delete(sessionKey);
        if (this.canonicalKeyToSessionKey.get(session.canonicalKey) === sessionKey) {
            this.canonicalKeyToSessionKey.delete(session.canonicalKey);
        }
        // Only remove the task→key reverse index if this session owns it.
        // Step sub-agent sessions share the grand session's taskId; deleting
        // unconditionally here would evict the grand session's lookup entry.
        if (this.taskToSessionKey.get(session.taskId) === sessionKey) {
            this.taskToSessionKey.delete(session.taskId);
        }

        if (!terminalSession) {
            return;
        }

        // Reconcile any TaskExecutionDelegation rows that are still ACTIVE but
        // whose linked agent session has just reached a terminal state.
        this.reconcileDelegationForSession(session.taskId, sessionKey, actualStatus).catch(err =>
            console.warn('[DelegationReconcile] Non-fatal:', err)
        );

        this.emit('session:ended', { taskId: session.taskId, sessionKey, status: actualStatus, errorMessage });
        if (task?.orgId) {
            emitToOrganization(task.orgId, 'AGENT_SESSION', {
                type: 'session-ended',
                taskId: session.taskId,
                taskTitle: task.title,
                sessionKey,
                agentRole: session.agentRole,
                runtimeSessionId: session.runtimeSessionId,
                status: actualStatus,
                errorMessage: errorMessage || null,
                endedAt: new Date().toISOString(),
            });
        }

        // ── P6e — Cognitive Execution Capsule (non-blocking, non-fatal) ────────
        // Issue a sealed VC + SESSION_SEALED Fabric anchor at terminal state.
        // `session` is already captured above before sessions.delete() so it's safe.
        this.sealExecutionCapsule(session, actualStatus).catch(err =>
            console.warn('[CapsuleSeal] Non-fatal failure:', err)
        );

        // ── Persona spend tracking ───────────────────────────────────────────
        // Roll up actual cost from AgentRunMetrics for this session and record it
        // against the persona so the budget gate reflects real spend.
        if (session.personaId && task?.orgId) {
            prisma.agentRunMetrics.aggregate({
                where: { sessionKey },
                _sum: { estimatedCost: true },
            }).then((agg: any) => {
                const totalCost = agg?._sum?.estimatedCost ?? 0;
                if (totalCost > 0) {
                    agentPersonaService.recordSpend(session!.personaId!, task!.orgId, totalCost);
                }
            }).catch((err: unknown) =>
                console.warn('[PersonaSpend] Non-fatal:', err)
            );
        }
    }

    /**
     * Reconciles TaskExecutionDelegation rows that are still ACTIVE but whose
     * linked agent session has just terminated. Matches by sessionKey stored in
     * delegation.metadata.dispatch.sessionKey (or agentSessionId resolved via DB).
     */
    private async reconcileDelegationForSession(
        taskId: string,
        sessionKey: string,
        finalStatus: string,
    ): Promise<void> {
        const TERMINAL = new Set(['COMPLETED', 'FAILED', 'CANCELLED', 'STALE', 'BLOCKED']);
        if (!TERMINAL.has(finalStatus)) return;

        if (finalStatus === 'COMPLETED') return;

        const delegationFinalStatus =
            finalStatus === 'CANCELLED' || finalStatus === 'STALE'
                ? 'REVOKED'
                : 'REJECTED';

        // Find all ACTIVE delegations for this task whose dispatch references this session.
        const activeDelegations = await prisma.taskExecutionDelegation.findMany({
            where: { taskId, status: 'ACTIVE' },
            select: { id: true, metadata: true },
        });

        const toReconcile = activeDelegations.filter((d: any) => {
            const dispatch = d.metadata?.dispatch;
            if (!dispatch) return false;
            return dispatch.sessionKey === sessionKey ||
                   dispatch.agentSessionKey === sessionKey;
        });

        if (toReconcile.length === 0) return;

        const ids = toReconcile.map((d: any) => d.id);
        await prisma.taskExecutionDelegation.updateMany({
            where: { id: { in: ids } },
            data: {
                status: delegationFinalStatus,
                updatedAt: new Date(),
            },
        });

        // ── Sync failed step execution status and task narration ─────────────
        // When a step-scoped agent session fails, its TaskRunStepExecution stays
        // ACTIVE unless we write the failure back here. Without this, the
        // workflow cursor sees an eternal ACTIVE step and stalls.
        try {
            const failedSession = await prisma.agentSession.findUnique({
                where: { sessionKey },
                select: { stepExecutionId: true, errorMessage: true },
            });
            if (failedSession?.stepExecutionId) {
                const updated = await prisma.taskRunStepExecution.updateMany({
                    where: { id: failedSession.stepExecutionId, status: 'ACTIVE' },
                    data: {
                        status: 'FAILED',
                        outputSummary: failedSession.errorMessage
                            ? `Agent session failed: ${failedSession.errorMessage.slice(0, 500)}`
                            : 'Agent session ended unexpectedly.',
                    },
                });
                if (updated.count > 0) {
                    const stepRow = await (prisma as any).taskRunStepExecution.findUnique({
                        where: { id: failedSession.stepExecutionId },
                        include: { sequenceStep: { select: { title: true } } },
                    });
                    const stepTitle = stepRow?.sequenceStep?.title ?? 'step';
                    const taskRecord = await prisma.task.findUnique({
                        where: { id: taskId },
                        select: { narration: true },
                    });
                    if (taskRecord !== null) {
                        const failureNote = `\n\n⚠️ **${stepTitle}** — agent session failed.\n${failedSession.errorMessage?.slice(0, 400) ?? 'Session ended unexpectedly.'}`;
                        await prisma.task.update({
                            where: { id: taskId },
                            data: { narration: (taskRecord.narration ?? '') + failureNote },
                        });
                    }
                }
            }
        } catch (err) {
            console.warn('[StepExecutionSync] Non-fatal failure writing back step status:', err);
        }
    }

    /**
     * Issues the Cognitive Execution Capsule VC and anchors it to Fabric as
     * SESSION_SEALED. Called non-blocking from complete() — must never throw
     * (all errors are swallowed by the .catch() at the call site).
     */
    private async sealExecutionCapsule(
        session: ActiveSession,
        finalStatus: string,
    ): Promise<void> {
        // ── 1. Query DB session for promptContextHash, spawnDepth, id ────────
        // Cast: promptContextHash + spawnDepth added via migration; Prisma client
        // is stale until `prisma generate` runs.
        const dbSession = await prisma.agentSession.findUnique({
            where: { sessionKey: session.sessionKey },
            select: { id: true, promptContextHash: true, parentAgentDid: true, spawnDepth: true },
        });
        if (!dbSession) return;

        // ── 2. Resolve agent DID ──────────────────────────────────────────────
        const agentUser = await prisma.user.findUnique({
            where: { id: session.agentUserId },
            select: { did: true },
        });
        if (!agentUser?.did) return;

        // ── 3. Collect toolInvocationHashes from AgentEvents ─────────────────
        const toolEvents = await prisma.agentEvent.findMany({
            where: {
                agentSessionId: dbSession.id,
                eventType: { in: ['AGENT_SIGNED_ACTION', 'AGENT_SIGNED_SUBMISSION'] },
            },
            select: { payload: true },
        });
        const toolInvocationHashes: string[] = toolEvents
            .map((e: any) => (e.payload as any)?.toolInvocationHash)
            .filter(Boolean);

        // ── 4. Get reviewer attestation from AuditLog ─────────────────────────
        const reviewerAudit = await prisma.auditLog.findFirst({
            where: {
                entityId: session.taskId,
                action: { in: ['AGENT_TASK_APPROVED', 'AGENT_TASK_REJECTED'] },
            },
            orderBy: { timestamp: 'desc' },
            select: { newValue: true },
        });
        const reviewerAttestationVC = (reviewerAudit?.newValue as any)?.reviewerAttestationVC || null;
        const reviewerDid: string = reviewerAttestationVC?.issuer?.id || '';

        // ── 5. Compute finalOutputHash ────────────────────────────────────────
        const finalOutputHash = createHash('sha256')
            .update(JSON.stringify({
                taskId: session.taskId,
                status: finalStatus,
                sessionKey: session.sessionKey,
            }))
            .digest('hex');

        // ── 6. Issue Cognitive Execution Capsule VC ───────────────────────────
        const capsuleVC = await VeramoService.issueExecutionCapsuleVC({
            agentDid: agentUser.did,
            taskId: session.taskId,
            promptContextHash: (dbSession as any).promptContextHash || '',
            toolInvocationHashes,
            finalOutputHash,
            parentSessionId: dbSession.id,
            spawnDepth: (dbSession as any).spawnDepth ?? 0,
            reviewerDid,
            reviewerAttestationJwt: reviewerAttestationVC?.proof?.jwt || null,
        });

        // ── 7. Store capsule VC as SESSION_SEALED AgentEvent ──────────────────
        await prisma.agentEvent.create({
            data: {
                agentSessionId: dbSession.id,
                eventType: 'SESSION_SEALED',
                payload: { capsuleVC, finalStatus, toolInvocationHashes },
            },
        });

        // ── 8. Anchor SESSION_SEALED to Fabric ────────────────────────────────
        const capsuleHash = createHash('sha256').update(JSON.stringify(capsuleVC)).digest('hex');
        await TrustAnchorProviderRegistry.anchorStateTransition({
            id: randomUUID(),
            orgId: session.orgId,
            taskId: session.taskId,
            sessionHex: session.sessionKey,
            delegationId: 'SESSION_SEAL',
            previousState: 'RUNNING',
            newState: finalStatus,
            eventType: 'SESSION_SEALED',
            parentHash: '',
            makerAgent: agentUser.did,
            checkerAgent: reviewerDid,
            authorityScope: ['session_seal'],
            riskLevel: 'HIGH',
            policyVersion: 'V1.0',
            policyHash: (dbSession as any).promptContextHash || '',
            datasetHash: capsuleHash,
            modelVersion: 'AGENT_RUNTIME',
            confidenceScore: 1,
            actor: 'AI_AGENT',
            signatures: [agentUser.did, reviewerDid].filter(Boolean),
        });
    }

    async markStale(taskId: string, reason: string) {
        const key = this.taskToSessionKey.get(taskId);
        if (!key) {
            return;
        }
        await this.markStaleByKey(key, reason);
    }

    async markStaleByKey(sessionKey: string, reason: string) {
        const session = this.sessions.get(sessionKey);
        if (!session) {
            return;
        }

        const task = await prisma.task.findUnique({
            where: { id: session.taskId },
            select: { orgId: true }
        });

        await prisma.agentSession.updateMany({
            where: { sessionKey: session.sessionKey },
            data: {
                status: 'STALE',
                endedAt: new Date(),
                errorMessage: reason,
            }
        });

        await leaseManagerService.settleBySessionKey(session.sessionKey, 'EXPIRED');

        await prisma.agentEvent.create({
            data: {
                agentSession: { connect: { sessionKey: session.sessionKey } },
                eventType: 'ERROR',
                payload: {
                    reason,
                    stale: true,
                }
            }
        });

        this.sessions.delete(session.sessionKey);
        if (this.canonicalKeyToSessionKey.get(session.canonicalKey) === session.sessionKey) {
            this.canonicalKeyToSessionKey.delete(session.canonicalKey);
        }
        if (this.taskToSessionKey.get(session.taskId) === session.sessionKey) {
            this.taskToSessionKey.delete(session.taskId);
        }
        this.emit('stale', { taskId: session.taskId, sessionKey: session.sessionKey, reason });
        if (task?.orgId) {
            emitToOrganization(task.orgId, 'AGENT_SESSION', {
                type: 'session-stale',
                taskId: session.taskId,
                sessionKey: session.sessionKey,
                agentRole: session.agentRole,
                runtimeSessionId: session.runtimeSessionId,
                reason,
                endedAt: new Date().toISOString(),
            });
        }
    }

    /** Remove a session from the in-memory map without side effects. Used by the cancel path. */
    removeSession(taskId: string) {
        const key = this.taskToSessionKey.get(taskId);
        if (key) {
            const session = this.sessions.get(key);
            this.sessions.delete(key);
            if (session && this.canonicalKeyToSessionKey.get(session.canonicalKey) === key) {
                this.canonicalKeyToSessionKey.delete(session.canonicalKey);
            }
            this.taskToSessionKey.delete(taskId);
        }
    }

    /** Remove an exact sessionKey from memory; works for grand and step sessions. */
    removeSessionByKey(sessionKey: string) {
        const session = this.sessions.get(sessionKey);
        this.sessions.delete(sessionKey);
        if (session && this.canonicalKeyToSessionKey.get(session.canonicalKey) === sessionKey) {
            this.canonicalKeyToSessionKey.delete(session.canonicalKey);
        }
        if (session && this.taskToSessionKey.get(session.taskId) === sessionKey) {
            this.taskToSessionKey.delete(session.taskId);
        }
    }

    getSession(sessionKey: string) {
        return this.sessions.get(sessionKey) ?? null;
    }

    listActiveSessions() {
        return Array.from(this.sessions.values()).map((session) => ({
            ...session,
            startedAtIso: new Date(session.startedAt).toISOString(),
            lastHeartbeatAtIso: new Date(session.lastHeartbeatAt).toISOString(),
        }));
    }

    async terminate(taskId: string, reason: string, userId: string) {
        const key = this.taskToSessionKey.get(taskId);
        const session = key ? this.sessions.get(key) : undefined;
        if (!session) {
            throw new Error('No active session found for task');
        }

        // BullMQ job termination is handled by cancelling the queued/active job.
        // For now, we record the termination event and let the run fail naturally.
        await prisma.task.update({
            where: { id: taskId },
            data: { status: 'PENDING' },
        });

        await prisma.agentEvent.create({
            data: {
                agentSession: { connect: { sessionKey: session.sessionKey } },
                eventType: 'ERROR',
                payload: {
                    reason,
                    terminatedBy: userId,
                    operatorAction: 'terminate',
                }
            }
        });

        await prisma.auditLog.create({
            data: {
                userId,
                action: 'RUNTIME_SESSION_TERMINATED',
                entityType: 'TASK',
                entityId: taskId,
                newValue: { status: 'PENDING', reason },
            }
        });

        await this.complete(session.sessionKey, 'FAILED', reason);
    }

    /**
     * Spawn a sub-agent session for a task.
     *
     * Options:
     *   prompt          — override prompt for this sub-agent
     *   stepExecutionId — scope the session to a specific step execution;
     *                     allows parallel sessions per task (one per step)
     *   parentSessionId — AgentSession.id of the spawning session; written to
     *                     the spawn-tree FK and anchored to the ledger
     *   parentAgentDid  — DID of the spawning agent; denormalised for ledger
     *   spawnDepth      — depth in the spawn tree (0 = root); auto-incremented
     *                     when parentSessionId is provided and spawnDepth is omitted
     */
    async spawnSubagent(taskId: string, role: ManagedAgentRole, options?: SpawnSubagentOptions) {
        const task = await prisma.task.findUnique({
            where: { id: taskId },
            select: {
                id: true, orgId: true, title: true, description: true,
                narration: true, priority: true, type: true, assignedTo: true,
                sequenceId: true,
                agentAuthorityMode: true,
            },
        });
        if (!task) throw new Error(`Task ${taskId} not found for subagent spawn`);

        // Safety net: refuse any background autonomous spawn for non-AUTONOMOUS tasks.
        // The interactive chat path (agentChat controller) is the only legitimate
        // entry point for SUPERVISED and DEFAULT tasks.
        const authorityMode = (task as any).agentAuthorityMode as string | null | undefined;
        if (authorityMode && authorityMode !== 'AUTONOMOUS') {
            const err = `[SpawnGuard] Task ${taskId} is ${authorityMode} — background spawn refused. Use Agent Chat for supervised tasks.`;
            console.warn(err);
            throw new Error(err);
        }

        const { doerId, reviewerId } = await this.provisioner.provisionAgentUsers(task.orgId);
        const agentUserId = role === 'REVIEWER' ? reviewerId : doerId;

        return this.dispatch(task, agentUserId, role, {
            prompt:           options?.prompt ?? null,
            runId:            options?.taskRunId ?? null,
            stepExecutionId:  options?.stepExecutionId ?? null,
            personaId:        options?.personaId ?? null,
            heartbeatRunId:   options?.heartbeatRunId ?? null,
            runtimeConfigSnapshot: options?.runtimeConfigSnapshot ?? null,
            providerConfigSnapshot: options?.providerConfigSnapshot ?? null,
            parentSessionId:  options?.parentSessionId ?? null,
            parentAgentDid:   options?.parentAgentDid  ?? null,
            spawnDepth:       options?.spawnDepth       ?? null,
            // Forward conversation history for session continuations
            messages:         options?.messages ?? null,
            progressState:    options?.progressState ?? null,
        });
    }

    /**
     * Parallel fan-out: spawn one agent session per step spec.
     *
     * All sessions are dispatched concurrently via Promise.all.
     * Each step gets its own sessionKey so there is no Map collision.
     *
     * @param taskId           - parent task
     * @param steps            - array of per-step specs
     * @param parentSessionId  - AgentSession.id of the grand (DOER) session
     * @param parentAgentDid   - DID of the spawning (grand) agent
     * @param baseSpawnDepth   - depth of the parent; each step session is +1
     */
    async spawnStepAgents(
        taskId:          string,
        steps:           StepSpawnSpec[],
        parentSessionId: string,
        parentAgentDid:  string,
        baseSpawnDepth = 0,
    ): Promise<ActiveSession[]> {
        return Promise.all(
            steps.map(spec =>
                this.spawnSubagent(taskId, spec.role, {
                    prompt:          spec.prompt,
                    stepExecutionId: spec.stepExecutionId,
                    parentSessionId,
                    parentAgentDid,
                    spawnDepth: baseSpawnDepth + 1,
                }),
            ),
        );
    }

    async retryTask(taskId: string, userId: string) {
        const task = await prisma.task.findUnique({
            where: { id: taskId },
            select: {
                id: true,
                orgId: true,
                title: true,
                description: true,
                narration: true,
                priority: true,
                type: true,
                assignedTo: true,
            }
        });

        if (!task) {
            throw new Error('Task not found');
        }

        await prisma.task.update({
            where: { id: taskId },
            data: { status: 'PENDING' },
        });

        await prisma.auditLog.create({
            data: {
                userId,
                action: 'RUNTIME_TASK_RETRY',
                entityType: 'TASK',
                entityId: taskId,
                newValue: { status: 'PENDING' },
            }
        });

        if (!task.assignedTo) {
            return null;
        }

        return this.dispatch(task, task.assignedTo, 'DOER');
    }

    async reopenTask(taskId: string, userId: string, reason: string) {
        const task = await prisma.task.findUnique({
            where: { id: taskId },
            select: {
                id: true,
                orgId: true,
                assignedTo: true,
                status: true,
            }
        });

        if (!task) {
            throw new Error('Task not found');
        }

        await prisma.task.update({
            where: { id: taskId },
            data: {
                status: 'IN_PROGRESS',
                completedAt: null,
                errorType: 'CLIENT_REPORTED',
            }
        });

        await prisma.auditLog.create({
            data: {
                userId,
                action: 'RUNTIME_TASK_REOPEN',
                entityType: 'TASK',
                entityId: taskId,
                newValue: { status: 'IN_PROGRESS', reason },
            }
        });

        emitToOrganization(task.orgId, 'AGENT_SESSION', {
            type: 'task-reopened',
            taskId,
            reason,
            actorId: userId,
            timestamp: new Date().toISOString(),
        });

        return task;
    }

    async forceCompleteTask(taskId: string, userId: string, reason: string) {
        const task = await prisma.task.findUnique({
            where: { id: taskId },
            select: {
                id: true,
                orgId: true,
            }
        });

        if (!task) {
            throw new Error('Task not found');
        }

        await prisma.task.update({
            where: { id: taskId },
            data: {
                status: 'COMPLETED',
                completedAt: new Date(),
            }
        });

        await prisma.auditLog.create({
            data: {
                userId,
                action: 'RUNTIME_TASK_FORCE_COMPLETED',
                entityType: 'TASK',
                entityId: taskId,
                newValue: { status: 'COMPLETED', reason },
            }
        });

        emitToOrganization(task.orgId, 'AGENT_SESSION', {
            type: 'task-force-completed',
            taskId,
            reason,
            actorId: userId,
            timestamp: new Date().toISOString(),
        });

        const key = this.taskToSessionKey.get(taskId);
        if (key) {
            await this.complete(key, 'COMPLETED');
        }

        return task;
    }

    startWatchdog() {
        if (this.watchdog) {
            return;
        }

        this.watchdog = setInterval(async () => {
            const now = Date.now();
            const heartbeatCutoff = now - this.heartbeatGapMs;
            const ceilingCutoff = now - this.hardCeilingMs;

            // ── In-memory sessions ───────────────────────────────────────────
            for (const [sessionKey, session] of this.sessions) {
                if (session.startedAt < ceilingCutoff) {
                    await this.markStaleByKey(sessionKey, `Watchdog: hard ceiling of ${this.hardCeilingMs / 60_000}min exceeded`);
                } else if (session.lastHeartbeatAt < heartbeatCutoff) {
                    await this.markStaleByKey(sessionKey, `Watchdog: no heartbeat for ${this.heartbeatGapMs / 60_000}min`);
                }
            }

            // ── Orphaned DB sessions (RUNNING but not in memory) ─────────────
            // Primary: execution_lease has expired or been marked EXPIRED.
            // Fallback: no lease at all (pre-lease sessions), use heartbeat timestamps.
            try {
                const orphans = await prisma.agentSession.findMany({
                    where: {
                        status: 'RUNNING',
                        OR: [
                            // Primary: execution_lease exists and has expired
                            {
                                executionLease: {
                                    OR: [
                                        { leaseUntil: { lt: new Date() } },
                                        { status: 'EXPIRED' },
                                    ],
                                },
                            },
                            // Fallback: no execution_lease (pre-lease rows), use heartbeat
                            {
                                executionLease: { is: null },
                                OR: [
                                    { lastHeartbeatAt: null, startedAt: { lt: new Date(heartbeatCutoff) } },
                                    { lastHeartbeatAt: { lt: new Date(heartbeatCutoff) } },
                                ],
                            },
                        ],
                    },
                    select: {
                        id: true,
                        sessionKey: true,
                        taskId: true,
                        agentRole: true,
                        summary: true,
                        taskRunId: true,
                        stepExecutionId: true,
                        personaId: true,
                        heartbeatRunId: true,
                        runtimeConfigSnapshot: true,
                        providerConfigSnapshot: true,
                        task: {
                            select: {
                                orgId: true,
                                status: true,
                                agentAuthorityMode: true,
                            },
                        },
                    },
                });

                for (const orphan of orphans) {
                    if (!this.sessions.has(orphan.sessionKey)) {
                        await prisma.agentSession.update({
                            where: { id: orphan.id },
                            data: {
                                status: 'STALE',
                                endedAt: new Date(),
                                errorMessage: 'Watchdog: orphaned RUNNING session — process may have restarted',
                            },
                        }).catch(() => { /* best-effort */ });
                        await leaseManagerService.expireBySessionId(orphan.id)
                            .catch(() => { /* best-effort */ });
                        // Release the task checkout lock held by this session.
                        // complete() is never called for cross-pod orphans so the
                        // lock must be released here or the task stays locked indefinitely.
                        await releaseTaskCheckoutForSession(orphan.taskId, orphan.id)
                            .catch(() => { /* best-effort */ });
                        if (
                            orphan.task.agentAuthorityMode === 'AUTONOMOUS'
                            && orphan.task.status === 'IN_PROGRESS'
                        ) {
                            const checkpoint = orphan.summary as Record<string, unknown> | null;
                            await this.dispatchRecovery({
                                orgId: orphan.task.orgId,
                                workflowId: orphan.taskRunId ?? orphan.taskId,
                                taskId: orphan.taskId,
                                sourceSessionId: orphan.id,
                                agentRole: orphan.agentRole,
                                priorMessages: checkpoint?.conversationHistory as import('../agents/types.js').ConversationMessage[] | undefined,
                                taskRunId: orphan.taskRunId,
                                stepExecutionId: orphan.stepExecutionId,
                                personaId: orphan.personaId,
                                heartbeatRunId: orphan.heartbeatRunId,
                                runtimeConfigSnapshot: orphan.runtimeConfigSnapshot,
                                providerConfigSnapshot: orphan.providerConfigSnapshot,
                                progressState: checkpoint?.progressState as AgentLoopProgressState | undefined,
                            }).catch((error: unknown) => {
                                console.warn(`[Watchdog] Failed to enqueue recovery for ${orphan.sessionKey}:`, error);
                            });
                        }
                    }
                }
            } catch {
                // DB scan is best-effort — never let it crash the watchdog tick
            }
        }, this.watchdogIntervalMs);
    }

    stopWatchdog() {
        if (this.watchdog) {
            clearInterval(this.watchdog);
            this.watchdog = undefined;
        }
    }
}
