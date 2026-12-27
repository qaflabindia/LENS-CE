import { randomUUID } from 'node:crypto';
import prisma from '../../lib/prisma.js';
import { createAgentProvider } from '../providers/provider.factory.js';
import { CAPABILITY_NAMES } from '../constants.js';
import { taskCapabilityRegistry } from '../capabilities/capability.registry.js';
import { discoverCapabilityHandlers } from '../capabilities/handler-discovery.js';
import { LensCapabilityExecutorService } from '../collaboration/lens-capability-executor.service.js';
import { AgentEventPublisherService, type PublishContext } from '../collaboration/agent-event-publisher.service.js';
import { ToolCallLoopRunner, type ToolCallLoopRunContext } from '../cognition/tool-call-loop.js';
import { SkillService } from '../../services/skill.service.js';
import type { AgentRunInput, ConversationMessage } from '../types.js';
import type { AgentCapabilityResult } from '../capabilities/capability.types.js';

// ── Config ────────────────────────────────────────────────────────────────────

type SelfEvolutionConfig = {
    orgId: string;
    userId: string;
    userEmail: string;
    taskId: string;
    parentSessionKey: string;
    providerKey: string;
    apiKey: string;
    model: string;
    settings: Record<string, unknown>;
    transcript: ConversationMessage[];
};

const REVIEW_PROMPT = [
    'Review the conversation above and update the LENS skill library only when there is a durable procedural lesson.',
    '',
    'Act only on reusable class-level learning: operator corrections, missing workflow steps, reusable debugging paths, or a skill that proved wrong or incomplete.',
    'Prefer patching an existing broad skill after using skills_list and skill_view. Create a new skill only when no existing skill covers the class of work.',
    'Do not create task-specific skills, one-off incident notes, credentials, or private transcript dumps.',
    'If there is no reusable lesson, reply exactly: Nothing to save.',
].join('\n');

// Minimum interval between skill evolution runs per org (30 minutes).
const RATE_LIMIT_MS = 30 * 60 * 1000;

// Maximum LLM turns per self-evolution run.
// Three turns is sufficient for: skills_list → skill_view → skill_manage.
const MAX_ITER = 3;

// ── Silent publisher ──────────────────────────────────────────────────────────
// No-op AgentEventPublisherService for use in background sub-loops that do not
// need a DB session row or Socket.io events. Also collects successful
// skill_manage calls so the caller can emit the audit trail entry.

class SelfEvolutionPublisher extends AgentEventPublisherService {
    private readonly pendingSkillManage = new Map<string, { action?: string; name?: string }>();
    readonly completedSkillManages: Array<{ action?: string; name?: string }> = [];

    override async publishStatus(): Promise<void> { /* no-op */ }
    override async publishTextDelta(): Promise<void> { /* no-op */ }
    override async publishGovernanceAllowed(): Promise<void> { /* no-op */ }
    override async publishToolBlocked(): Promise<void> { /* no-op */ }
    override async publishHumanCheckpointRequired(): Promise<void> { /* no-op */ }
    override async publishCompaction(): Promise<void> { /* no-op */ }
    override async publishContextTruncated(): Promise<void> { /* no-op */ }
    override async publishProgress(): Promise<void> { /* no-op */ }
    override async publishDone(): Promise<void> { /* no-op */ }
    override async publishError(): Promise<void> { /* no-op */ }
    override async forwardProviderEvent(): Promise<void> { /* no-op */ }
    override async persistCheckpointState(): Promise<void> { /* no-op */ }

    override async publishToolRequested(
        _ctx: PublishContext,
        toolCallId: string,
        capabilityName: string,
        input: Record<string, unknown>,
    ): Promise<void> {
        if (capabilityName === CAPABILITY_NAMES.SKILL_MANAGE) {
            this.pendingSkillManage.set(toolCallId, input as { action?: string; name?: string });
        }
    }

    override async publishToolCompleted(
        _ctx: PublishContext,
        toolCallId: string,
        capabilityName: string,
        result: AgentCapabilityResult,
    ): Promise<void> {
        if (capabilityName === CAPABILITY_NAMES.SKILL_MANAGE && result.ok) {
            const pending = this.pendingSkillManage.get(toolCallId);
            if (pending) this.completedSkillManages.push(pending);
        }
        this.pendingSkillManage.delete(toolCallId);
    }
}

// ── Service ───────────────────────────────────────────────────────────────────

export class SelfEvolutionService {
    private readonly executor = new LensCapabilityExecutorService();

    runBackgroundSkillReview(config: SelfEvolutionConfig): void {
        this.runSkillReview(config).catch((err) => {
            console.warn('[SelfEvolution] skill review failed:', err instanceof Error ? err.message : err);
        });
    }

    private async runSkillReview(config: SelfEvolutionConfig): Promise<void> {
        // ── Rate limit: one run per org per 30 minutes ────────────────────────
        const cutoff = new Date(Date.now() - RATE_LIMIT_MS);
        const recentRun = await prisma.agentEvent.findFirst({
            where: {
                eventType: 'SKILL_EVOLUTION_APPLIED',
                timestamp: { gte: cutoff },
                agentSession: { task: { orgId: config.orgId } },
            },
            select: { id: true },
        }).catch(() => null);

        if (recentRun) {
            console.log(`[SelfEvolution] Rate-limited for org ${config.orgId} — skipping review.`);
            return;
        }

        await discoverCapabilityHandlers();

        const allowedNames = new Set<string>([
            CAPABILITY_NAMES.SKILLS_LIST,
            CAPABILITY_NAMES.SKILL_VIEW,
            CAPABILITY_NAMES.SKILL_MANAGE,
        ]);
        const capabilities = Array.from(allowedNames)
            .map((name) => taskCapabilityRegistry.get(name))
            .filter((capability) => capability !== null);

        if (capabilities.length !== allowedNames.size) return;

        const provider = createAgentProvider(config.providerKey, config.apiKey, config.settings);
        const sessionKey = `${config.parentSessionKey}:self-evolve`;

        const history: ConversationMessage[] = [
            ...config.transcript,
            { role: 'user', content: [{ type: 'text', text: REVIEW_PROMPT }] },
        ];

        const evPublisher = new SelfEvolutionPublisher();

        const runner = new ToolCallLoopRunner({
            provider,
            executor: this.executor,
            publisher: evPublisher,
            runtimeMode: 'chat',
            maxToolTurns: MAX_ITER,
            budgetGuard: null,
            turnStore: null,
            governance: {
                evaluateTool: async (call) => {
                    // ── Capability allowlist ──────────────────────────────────
                    if (!allowedNames.has(call.name)) {
                        return {
                            kind: 'deny',
                            reason: `Capability ${call.name} is not available to the self-evolution review.`,
                            userHint: 'The self-evolution review can only list, view and manage skills.',
                        };
                    }
                    // ── Scope gate: block writes to system skills ─────────────
                    if (call.name === CAPABILITY_NAMES.SKILL_MANAGE) {
                        const { action, name: skillName = '' } = call.input as { action?: string; name?: string };
                        const isWrite = action === 'create' || action === 'edit' || action === 'patch' || action === 'delete';
                        if (isWrite && skillName && action !== 'create') {
                            const isOwned = SkillService.isAgentOwnedSkill(skillName, config.orgId);
                            if (!isOwned) {
                                console.warn(`[SelfEvolution] Blocked ${action} on system skill "${skillName}" for org ${config.orgId}.`);
                                return {
                                    kind: 'deny',
                                    reason: `Self-evolution may only modify agent-created skills. "${skillName}" is a system skill.`,
                                    userHint: 'System skills can only be changed outside the self-evolution review.',
                                };
                            }
                        }
                    }
                    return { kind: 'allow' };
                },
            },
        });

        const runInput: AgentRunInput = {
            runId: randomUUID(),
            orgId: config.orgId,
            taskId: config.taskId,
            agentRole: 'DOER',
            sessionKey,
            prompt: REVIEW_PROMPT,
            systemPrompt: 'You are a background self-evolution reviewer. You may only inspect and update LENS skills using the provided skill capabilities.',
            capabilities,
            providerConfig: {
                providerKey: config.providerKey,
                model: config.model,
                settings: config.settings,
            },
            messages: history,
        };

        const runCtx: ToolCallLoopRunContext = {
            agentUserId: config.userId,
            agentEmail: config.userEmail,
            agentDid: `did:lens:self-evolve:${config.userId}`,
            orgId: config.orgId,
            taskId: config.taskId,
            agentRole: 'DOER',
            sessionKey,
            anchoringFailureMode: 'queue_for_retry',
            sandboxed: false,
        };

        await runner.run(runInput, runCtx);

        // ── Audit trail: emit SKILL_EVOLUTION_APPLIED for each successful write ──
        for (const { action, name } of evPublisher.completedSkillManages) {
            await this.emitEvolutionEvent(config, sessionKey, action, name);
        }
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private async emitEvolutionEvent(
        config: SelfEvolutionConfig,
        sessionKey: string,
        action?: string,
        skillName?: string,
    ): Promise<void> {
        try {
            // Look up the parent session to attach the event to a real session row.
            const session = await prisma.agentSession.findFirst({
                where: { sessionKey: config.parentSessionKey },
                select: { id: true },
            });
            if (!session) return;

            await prisma.agentEvent.create({
                data: {
                    agentSession: { connect: { id: session.id } },
                    eventType: 'SKILL_EVOLUTION_APPLIED',
                    payload: {
                        action,
                        skillName,
                        parentSessionKey: config.parentSessionKey,
                        evolveSessionKey: sessionKey,
                        orgId: config.orgId,
                    },
                },
            });
        } catch (err) {
            console.warn('[SelfEvolution] Failed to emit audit event:', err instanceof Error ? err.message : err);
        }
    }
}
