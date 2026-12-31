/**
 * AgentRunControlService
 *
 * The control layer's execution entry point. Called by the BullMQ worker for
 * every queued agent run. Responsibilities:
 *
 *   1. Resolve the agent user's email from their user ID.
 *   2. Resolve provider credentials + policy from the tenant vault.
 *   3. Construct the service stack:
 *        AgentProvider (Anthropic / OpenAI / OpenRouter) → provider
 *        LensCapabilityExecutorService → executor
 *        AgentEventPublisherService → publisher
 *        AgentGovernanceService → governance
 *   4. Mark the AgentSession as RUNNING.
 *   5. Execute ToolCallLoopRunner.run().
 *   6. On pre-flight failure, mark AgentSession as FAILED.
 *
 * The orchestrator owns session creation (QUEUED) and final status update
 * (COMPLETED). This service owns the RUNNING state and pre-flight failures.
 */

import { createHash, randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import prisma from '../../lib/prisma.js';
import {
    ToolCallLoopRunner,
    type ToolCallLoopRunContext,
    type TurnStore,
    type AgentTurnData,
    type AgentRuntimeCheckpointData,
} from '../cognition/tool-call-loop.js';
import { PrismaAgentActionJournal } from '../cognition/agent-action-journal.service.js';
import { createAgentProvider } from '../providers/provider.factory.js';
import { LensCapabilityExecutorService } from '../collaboration/lens-capability-executor.service.js';
import { AgentEventPublisherService } from '../collaboration/agent-event-publisher.service.js';
import { AgentGovernanceService } from '../governance/agent-governance.service.js';
import { TenantAgentPolicyService } from '../governance/tenant-agent-policy.service.js';
import { getOrBuildCompressor } from '../context/compression.service.js';
import { releaseTaskCheckoutForSession } from './agent-session-lifecycle.js';
import { agentWakeupService } from '../../services/agent-wakeup.service.js';
import { leaseManagerService } from '../../services/lease-manager.service.js';
import { ProviderUsageService } from '../../services/provider-usage.service.js';
import { getHubEntitlement } from '../../services/hub-entitlement.service.js';
import { ExecutionPolicyService } from '../../services/execution-policy.service.js';
import type { ContextCompressor } from '../context/types.js';
import type { AgentRole, AgentRunInput, ConversationMessage } from '../types.js';
import type { AgentCapability } from '../capabilities/capability.types.js';
import { guardrailConfigForAuthorityMode } from '../governance/tool-loop-guardrail.js';
import { createOrgToolPolicyHook } from '../governance/tool-policy-hooks.js';

// ── Minimal Prisma surface ────────────────────────────────────────────────────

interface ControlPrisma {
    user: {
        findUnique(args: unknown): Promise<{ email: string; did: string | null } | null>;
    };
    agentSession: {
        updateMany(args: unknown): Promise<unknown>;
    };
    task?: {
        findFirst(args: unknown): Promise<{ type: string; priority: string } | null>;
    };
}

// ── Job payload — serialized into BullMQ ─────────────────────────────────────

export interface AgentRunJobPayload {
    /** Unique identifier for this run — generated if omitted. */
    runId?: string | null;
    taskId: string;
    orgId: string;
    agentRole: AgentRole;
    agentUserId: string;
    personaId?: string | null;
    /** ASI skill pool resolved from the persona at dispatch time. null = AGI (unrestricted). */
    allowedSkills?: string[] | null;
    /**
     * Workspace scope for file I/O capabilities. Defaults to "workspace" (tenant).
     * Set from AgentSession.workspaceRootId at dispatch time.
     */
    workspaceRootId?: string | null;
    heartbeatRunId?: string | null;
    sessionKey: string;
    prompt: string;
    systemPrompt?: string | null;
    capabilities: AgentCapability[];
    /** Provider key to override the org default. */
    providerKey?: string | null;
    /** Model to use, must be in the tenant allowlist. */
    requestedModel?: string | null;
    /**
     * Pre-seeded conversation history. Set by checkpoint resume flows to continue
     * a run from where it was blocked. When present, overrides the prompt-based
     * first-turn seed in ToolCallLoopRunner.
     */
    messages?: ConversationMessage[] | null;
    metadata?: Record<string, unknown> | null;
}

// ── Factory type ──────────────────────────────────────────────────────────────

/**
 * Optional factory for ToolCallLoopRunner. Enables constructor injection for
 * testing — the default factory wires the full production service stack.
 */
export type LoopRunnerFactory = (
    apiKey: string,
    providerKey: string,
    settings?: Record<string, unknown>,
    compressor?: ContextCompressor | null,
) => ToolCallLoopRunner;

type CompressorFactory = (
    orgId: string,
    fallback?: { providerKey: string; apiKey: string; model: string },
) => Promise<ContextCompressor | null>;
type ControlLeaseManager = {
    activateBySessionKey(sessionKey: string, now?: Date): Promise<void>;
};

class PrismaTurnStore implements TurnStore {
    async persist(turn: AgentTurnData, checkpoint?: AgentRuntimeCheckpointData): Promise<void> {
        const turnData = {
            assistantText: turn.assistantText,
            toolCalls: turn.toolCalls ? JSON.parse(JSON.stringify(turn.toolCalls)) as Prisma.InputJsonValue : undefined,
            toolResults: turn.toolResults ? JSON.parse(JSON.stringify(turn.toolResults)) as Prisma.InputJsonValue : undefined,
            inputTokens: turn.inputTokens,
            outputTokens: turn.outputTokens,
        };
        await prisma.$transaction(async (tx) => {
            await tx.agentTurn.upsert({
                where: {
                    sessionKey_turnIndex: {
                        sessionKey: turn.sessionKey,
                        turnIndex: turn.turnIndex,
                    },
                },
                create: {
                    sessionKey: turn.sessionKey,
                    turnIndex: turn.turnIndex,
                    ...turnData,
                },
                update: turnData,
            });
            if (checkpoint) {
                await tx.agentSession.update({
                    where: { sessionKey: turn.sessionKey },
                    data: {
                        summary: JSON.parse(JSON.stringify({
                            checkpointType: 'RUNTIME_PROGRESS',
                            ...checkpoint,
                            checkpointedAt: new Date().toISOString(),
                        })) as Prisma.InputJsonValue,
                    },
                });
            }
        });
    }

    async getStartingTurnIndex(sessionKey: string): Promise<number> {
        const aggregate = await prisma.agentTurn.aggregate({
            where: { sessionKey },
            _max: { turnIndex: true },
        });
        const maxIndex = aggregate._max?.turnIndex;
        return maxIndex !== null && maxIndex !== undefined ? maxIndex + 1 : 0;
    }
}

const buildDefaultRunner: LoopRunnerFactory = (apiKey, providerKey, settings, compressor) =>
    new ToolCallLoopRunner({
        provider: createAgentProvider(providerKey, apiKey, settings),
        executor: new LensCapabilityExecutorService(),
        publisher: new AgentEventPublisherService(),
        governance: new AgentGovernanceService(),
        contextCompressor: compressor,
        turnStore: new PrismaTurnStore(),
        actionJournal: new PrismaAgentActionJournal(),
        capabilityTimeoutMs: numberSetting(settings, 'capabilityTimeoutMs', 600_000),
        runtimeMode: 'task',
        lazyToolLoading: true,
        guardrail: guardrailConfigForAuthorityMode('AUTONOMOUS'),
        policyHooks: [createOrgToolPolicyHook()],
        budgetGuard: {
            getSnapshot: (_input, ctx) => ProviderUsageService.getBudgetSnapshot(ctx.orgId, ctx.sessionKey),
        },
        maxHistoryTokens: numberSetting(settings, 'maxHistoryTokens', 24_000),
        maxToolResultChars: numberSetting(settings, 'maxToolResultChars', 30_000),
    });

function numberSetting(settings: Record<string, unknown> | undefined, key: string, fallback: number): number {
    const value = settings?.[key];
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

// ── Service config ────────────────────────────────────────────────────────────

export interface AgentRunControlServiceConfig {
    prisma?: ControlPrisma;
    policyService?: TenantAgentPolicyService;
    runnerFactory?: LoopRunnerFactory;
    compressorFactory?: CompressorFactory;
    leaseManager?: ControlLeaseManager;
}

// ── Service ───────────────────────────────────────────────────────────────────

export class AgentRunControlService {
    private static abortControllers: Map<string, AbortController> = new Map();

    /**
     * Halts an active agent session immediately.
     */
    static async cancelSession(sessionKey: string) {
        const now = new Date();

        // Write to DB first — this is the cross-pod signal.
        // The running loop polls for status='CANCELLED' at turn start.
        await prisma.agentSession.updateMany({
            where: { sessionKey, status: { notIn: ['CANCELLED', 'COMPLETED', 'FAILED', 'STALE'] } } as any,
            data: { status: 'CANCELLED', cancelledAt: now } as any,
        });

        // Fast-path: also abort the same-pod AbortController if present.
        const controller = this.abortControllers.get(sessionKey);
        if (controller) {
            controller.abort();
            this.abortControllers.delete(sessionKey);
        }

        console.log(`[AgentRun] Session ${sessionKey} cancelled.`);
    }
    private readonly prisma: ControlPrisma;
    private readonly policyService: TenantAgentPolicyService;
    private readonly runnerFactory: LoopRunnerFactory;
    private readonly compressorFactory: CompressorFactory;
    private readonly leaseManager: ControlLeaseManager;

    constructor(config: AgentRunControlServiceConfig = {}) {
        this.prisma = config.prisma ?? (prisma as unknown as ControlPrisma);
        this.policyService = config.policyService ?? new TenantAgentPolicyService();
        this.runnerFactory = config.runnerFactory ?? buildDefaultRunner;
        this.compressorFactory = config.compressorFactory ?? (config.runnerFactory ? async () => null : getOrBuildCompressor);
        this.leaseManager = config.leaseManager ?? leaseManagerService;
    }

    async execute(payload: AgentRunJobPayload): Promise<void> {
        const runId = payload.runId ?? randomUUID();

        // ── 0. Hub Entitlement Gate ───────────────────────────────────────
        const entitlement = await getHubEntitlement(payload.orgId);
        if (!entitlement.hasAgenticAccess) {
            const reason = `Organization ${payload.orgId} does not have agentic access (${entitlement.tier}).`;
            await this.failSession(payload.sessionKey, reason);
            throw new Error(reason);
        }

        // ── 0.5 Persona Budget Capacity Gate ──────────────────────────────
        if (payload.personaId) {
            try {
                await ProviderUsageService.assertPersonaBudgetAvailable(payload.orgId, payload.personaId);
            } catch (budgetErr) {
                const message = budgetErr instanceof Error ? budgetErr.message : 'Persona budget exceeded';
                await this.failSession(payload.sessionKey, message);
                throw budgetErr;
            }
        }

        // ── 1. Resolve agent identity ─────────────────────────────────────
        const user = await this.prisma.user.findUnique({
            where: { id: payload.agentUserId } as any,
            select: { email: true, did: true },
        });
        if (!user) {
            await this.failSession(
                payload.sessionKey,
                `Agent user ${payload.agentUserId} not found.`,
            );
            throw new Error(`Agent user ${payload.agentUserId} not found.`);
        }

        // ── 2. Resolve provider credentials + policy ──────────────────────
        let credentials;
        try {
            credentials = await this.policyService.resolveProviderCredentials({
                orgId: payload.orgId,
                agentRole: payload.agentRole,
                providerKey: payload.providerKey,
                requestedModel: payload.requestedModel,
            });
        } catch (primaryErr) {
            const fallbackKey = await this.policyService.resolveFallbackProviderKey(
                payload.orgId,
                payload.providerKey ?? '',
            );
            if (!fallbackKey) {
                const message = primaryErr instanceof Error
                    ? primaryErr.message
                    : 'Failed to resolve provider credentials.';
                await this.failSession(payload.sessionKey, message);
                throw primaryErr;
            }
            try {
                const fallbackRequestedModel = fallbackKey === payload.providerKey
                    ? payload.requestedModel
                    : null;
                credentials = await this.policyService.resolveProviderCredentials({
                    orgId: payload.orgId,
                    agentRole: payload.agentRole,
                    providerKey: fallbackKey,
                    requestedModel: fallbackRequestedModel,
                });
                console.log(`[AgentRun] Primary provider "${payload.providerKey ?? 'default'}" unavailable — failing over to "${fallbackKey}".`);
            } catch (fallbackErr) {
                const message = fallbackErr instanceof Error
                    ? fallbackErr.message
                    : 'Failed to resolve fallback provider credentials.';
                await this.failSession(payload.sessionKey, message);
                throw fallbackErr;
            }
        }

        const taskPolicyContext = await (this.prisma.task ?? prisma.task).findFirst({
            where: { id: payload.taskId, orgId: payload.orgId },
            select: { type: true, priority: true },
        });
        const executionPolicy = await ExecutionPolicyService.resolveForSession(
            payload.orgId,
            payload.agentRole,
            payload.sessionKey,
            taskPolicyContext?.type ?? null,
            taskPolicyContext?.priority ?? null,
        );
        const effectiveSystemPrompt = [
            payload.systemPrompt,
            ExecutionPolicyService.buildPromptBlock(executionPolicy),
        ].filter((value): value is string => Boolean(value)).join('\n\n');

        // ── 2.5 Compute promptContextHash ─────────────────────────────────
        // Cryptographic identity for this session's cognitive context.
        // Any mid-session prompt mutation becomes detectable via mismatch
        // against this hash when it appears as policyHash in Fabric anchors.
        const sessionRiskLevel = payload.agentRole === 'REVIEWER' ? 'HIGH' : 'MEDIUM';
        const promptContextHash = createHash('sha256')
            .update(
                effectiveSystemPrompt +
                (payload.prompt ?? '') +
                payload.capabilities.map((c) => c.name).join(',') +
                `V1.0:${executionPolicy.profileId ?? 'platform'}:${executionPolicy.version}` +
                sessionRiskLevel,
            )
            .digest('hex');

        // ── 3. Mark session RUNNING + persist promptContextHash ───────────
        // Guard: only QUEUED (fresh dispatch / checkpoint resume) or RUNNING
        // (same-key crash recovery) sessions may transition to RUNNING. Every
        // terminal state is excluded so a stale or duplicate queue delivery
        // can never resurrect a session that already finished or failed.
        const now = new Date();
        const updateResult = await this.prisma.agentSession.updateMany({
            where: {
                sessionKey: payload.sessionKey,
                status: { notIn: ['CANCELLED', 'STALE', 'FAILED', 'COMPLETED', 'BLOCKED'] },
            } as any,
            data: {
                status: 'RUNNING',
                promptContextHash,
                // The model policy actually resolved; ledger anchors record it.
                modelId: credentials.providerConfig.model,
                blockedCategory: null,
                blockedReason: null,
                lastHeartbeatAt: now,
                ...(payload.personaId ? { personaId: payload.personaId } : {}),
                ...(payload.heartbeatRunId ? { heartbeatRunId: payload.heartbeatRunId } : {}),
            },
        }) as { count: number };
        if (updateResult.count === 0) {
            console.log(`[AgentRun] Session ${payload.sessionKey} is already terminal or blocked — skipping execution.`);
            return;
        }
        await this.leaseManager.activateBySessionKey(payload.sessionKey, now);

        if (payload.heartbeatRunId) {
            await agentWakeupService.startHeartbeatRun(payload.heartbeatRunId, payload.orgId);
        }

        // Register AbortController
        const controller = new AbortController();
        AgentRunControlService.abortControllers.set(payload.sessionKey, controller);

        // ── 4. Build runner and input ─────────────────────────────────────
        // Resolve the per-org context compressor; fall back to a lightweight model
        // from the active provider so autonomous runs do not compact blindly.
        const compressor = await this.compressorFactory(payload.orgId, {
            providerKey: credentials.providerConfig.providerKey,
            apiKey: credentials.apiKey,
            model: credentials.providerConfig.model,
        }).catch((err) => {
            console.warn('[AgentRun] Failed to load context compressor:', err);
            return null;
        });

        const runner = this.runnerFactory(
            credentials.apiKey,
            credentials.providerConfig.providerKey,
            credentials.providerConfig.settings,
            compressor,
        );

        const input: AgentRunInput = {
            runId,
            orgId: payload.orgId,
            taskId: payload.taskId,
            agentRole: payload.agentRole,
            sessionKey: payload.sessionKey,
            prompt: payload.prompt,
            systemPrompt: effectiveSystemPrompt,
            capabilities: payload.capabilities,
            providerConfig: credentials.providerConfig,
            maxToolTurns: credentials.policy.maxToolTurns,
            signal: controller.signal,
            // Checkpoint resumes pre-seed the conversation history here.
            messages: payload.messages ?? undefined,
            metadata: payload.metadata ?? undefined,
        };

        const ctx: ToolCallLoopRunContext = {
            agentUserId: payload.agentUserId,
            agentEmail: user.email,
            agentDid: user.did || 'did:lens:unknown',
            orgId: payload.orgId,
            taskId: payload.taskId,
            agentRole: payload.agentRole,
            sessionKey: payload.sessionKey,
            anchoringFailureMode: credentials.policy.anchoringFailureMode,
            heartbeatRunId: payload.heartbeatRunId ?? null,
            sandboxed: payload.agentRole === 'DOER' || payload.agentRole === 'REVIEWER',
            allowedSkills: payload.allowedSkills ?? null,
            workspaceRootId: payload.workspaceRootId ?? 'workspace',
        };

        // ── 5. Run the loop (with wall-clock deadline) ────────────────────
        const runtimeMs = credentials.policy.maxRuntimeMs;
        const timeoutId = setTimeout(() => {
            controller.abort('MAX_RUNTIME_EXCEEDED');
        }, runtimeMs);

        try {
            await runner.run(input, ctx);
        } finally {
            clearTimeout(timeoutId);
            AgentRunControlService.abortControllers.delete(payload.sessionKey);
        }
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private async failSession(sessionKey: string, errorMessage: string) {
        try {
            const session = await (this.prisma as any).agentSession.findUnique?.({
                where: { sessionKey } as any,
                select: { id: true, taskId: true },
            } as any) as { id: string; taskId: string } | null | undefined;
            await this.prisma.agentSession.updateMany({
                where: { sessionKey } as any,
                data: {
                    status: 'FAILED',
                    endedAt: new Date(),
                    errorMessage,
                },
            });
            if (session) {
                await releaseTaskCheckoutForSession(session.taskId, session.id);
            }
        } catch {
            // best-effort — never mask the original error
        }
    }
}
