import prisma from '../../lib/prisma.js';
import { TenantSecretVaultService } from '../../services/tenant-secret-vault.service.js';
import { defaultProviderAuthReference, defaultProviderModel } from '../../utils/provider-auth.js';
import { ANTHROPIC_PROVIDER_KEY } from '../../agents/constants.js';
import { deriveStepAcceptanceCriteria, type StepAcceptanceCriterion } from '../../agents/governance/step-acceptance.service.js';
import { sanitizeConversationHistory } from '../../agents/context/conversation-history.js';
import { redactAgentValue } from '../../agents/cognition/error-grounding.js';
import type { ConversationMessage, PendingToolApproval } from '../../agents/types.js';

export const GLOBAL_SESSION_KEY = 'global';

export type ProviderConfigRecord = {
    providerKey: string;
    model: string | null;
    enabled: boolean;
    settings: unknown;
    secretReference: string | null;
};

export type ResolvedCreds = {
    apiKey: string;
    model: string;
    providerKey: string;
    settings: Record<string, unknown>;
    allowedModels: Set<string>;
};

export type ResolvedProviderConfig = {
    config: ProviderConfigRecord;
    apiKey: string;
};

export function providerModel(config: ProviderConfigRecord): string {
    return config.model || defaultProviderModel(config.providerKey);
}

export async function resolveUsableProviderConfigs(orgId: string): Promise<ResolvedProviderConfig[]> {
    const vault = new TenantSecretVaultService();
    const configs = await prisma.agentProviderConfig.findMany({
        where: { orgId, enabled: true },
        orderBy: { providerKey: 'asc' },
    }) as ProviderConfigRecord[];

    const usable: ResolvedProviderConfig[] = [];
    for (const config of configs) {
        const secretRef = config.secretReference || defaultProviderAuthReference(config.providerKey);
        if (!secretRef) continue;
        const resolved = await vault.resolveSecret(orgId, secretRef);
        if (resolved?.value) {
            usable.push({
                config: {
                    ...config,
                    providerKey: config.providerKey.toLowerCase(),
                    secretReference: secretRef,
                },
                apiKey: resolved.value,
            });
        }
    }
    return usable;
}

export async function resolveCredentials(orgId: string, modelOverride?: string): Promise<ResolvedCreds | null> {
    const usableConfigs = await resolveUsableProviderConfigs(orgId);
    if (usableConfigs.length === 0) return null;

    const allowedModels = new Set<string>(usableConfigs.map(({ config }) => providerModel(config)));

    const targetConfig = (modelOverride && allowedModels.has(modelOverride))
        ? (usableConfigs.find(({ config }) => providerModel(config) === modelOverride) ?? null)
        : null;

    const primaryConfig = usableConfigs.find(({ config }) => config.providerKey === ANTHROPIC_PROVIDER_KEY) ?? usableConfigs[0];
    const { config, apiKey } = targetConfig ?? primaryConfig;

    return {
        apiKey,
        model: providerModel(config),
        providerKey: config.providerKey,
        settings: (config.settings ?? {}) as Record<string, unknown>,
        allowedModels,
    };
}

export type ChatMessage = {
    role: 'user' | 'assistant';
    content: string;
};

export function isChatMessage(value: unknown): value is ChatMessage {
    if (!value || typeof value !== 'object') return false;
    const candidate = value as Partial<ChatMessage>;
    return (
        (candidate.role === 'user' || candidate.role === 'assistant') &&
        typeof candidate.content === 'string' &&
        candidate.content.trim().length > 0
    );
}

export type TaskContextStep = {
    title: string;
    stepMode: string;
    actorType: string;
    actorRole: string;
    locked: boolean;
    runStatus: string;
    hasExecution: boolean;
    acceptanceCriteria: StepAcceptanceCriterion[];
};

export type TaskContext = {
    taskId?: string;
    runId?: string | null;
    title?: string;
    description?: string;
    narration?: string;
    taskStatus?: string;
    authorityMode?: string;
    taskType?: string;
    priority?: string;
    steps?: TaskContextStep[];
    sequenceUpdatedAt?: string | null;
    runStartedAt?: string | null;
    sequenceChangedAfterRunStarted?: boolean;
    addedSteps?: string[];
    changedSteps?: string[];
    missingRunExecutions?: string[];
    nextRunnableStep?: string | null;
};

export async function extractAndResolveTaskContext(
    orgId: string,
    existingContext?: TaskContext,
): Promise<TaskContext | undefined> {
    const taskId = existingContext?.taskId;
    if (!taskId) return existingContext;

    const task = await prisma.task.findFirst({
        where: { id: taskId, orgId },
        include: {
            sequence: {
                include: {
                    steps: { orderBy: { orderIndex: 'asc' } },
                },
            },
            originTask: {
                include: {
                    sequence: {
                        include: {
                            steps: { orderBy: { orderIndex: 'asc' } },
                        },
                    },
                },
            },
            runs: {
                orderBy: { createdAt: 'desc' },
                take: 1,
                include: {
                    stepExecutions: {
                        orderBy: { sequenceStep: { orderIndex: 'asc' } },
                        include: { sequenceStep: true },
                    },
                },
            },
        },
    });

    if (!task) return existingContext;

    const latestRun = (task as any).runs[0] ?? null;
    const effectiveSequence: any = (task as any).sequence ?? (task as any).originTask?.sequence ?? null;
    const savedSteps: any[] = effectiveSequence?.steps ?? [];
    const sequenceUpdatedAt: Date | null = effectiveSequence?.updatedAt ?? null;
    const runStartedAt: Date | null = latestRun?.startedAt ?? latestRun?.createdAt ?? null;
    const sequenceChangedAfterRunStarted = !!(
        sequenceUpdatedAt && runStartedAt && sequenceUpdatedAt > runStartedAt
    );

    const execByStepId = new Map<string, any>(
        (latestRun?.stepExecutions ?? []).map((e: any) => [e.sequenceStepId, e]),
    );

    let steps: TaskContextStep[];
    const addedSteps: string[] = [];
    const changedSteps: string[] = [];
    const missingRunExecutions: string[] = [];

    if (savedSteps.length > 0) {
        for (const step of savedSteps) {
            const exec = execByStepId.get(step.id);
            if (!exec) {
                missingRunExecutions.push(step.title);
                if (runStartedAt) addedSteps.push(step.title);
            } else if (runStartedAt && step.updatedAt > runStartedAt) {
                changedSteps.push(step.title);
            }
        }
        steps = savedSteps.map((step: any) => {
            const exec = execByStepId.get(step.id);
            const runStatus: string = exec?.status ?? 'NO_EXECUTION';
            return {
                title: step.title,
                stepMode: step.stepMode,
                actorType: step.actorType,
                actorRole: step.actorRole ?? 'DOER',
                locked: ['COMPLETED', 'SKIPPED'].includes(runStatus),
                runStatus,
                hasExecution: !!exec,
                acceptanceCriteria: deriveStepAcceptanceCriteria(step),
            };
        });
    } else if (latestRun?.stepExecutions?.length) {
        steps = latestRun.stepExecutions.map((exec: any) => {
            const runStatus: string = exec.status;
            return {
                title: exec.sequenceStep?.title ?? 'Step',
                stepMode: exec.sequenceStep?.stepMode ?? 'EXECUTE',
                actorType: exec.sequenceStep?.actorType ?? 'AGENT',
                actorRole: exec.sequenceStep?.actorRole ?? 'DOER',
                locked: ['COMPLETED', 'SKIPPED'].includes(runStatus),
                runStatus,
                hasExecution: true,
                acceptanceCriteria: deriveStepAcceptanceCriteria(exec.sequenceStep ?? {}),
            };
        });
    } else {
        steps = [];
    }

    const hasRun = !!latestRun;
    const nextRunnableStep = hasRun
        ? (steps.find((s) => ['ACTIVE', 'READY'].includes(s.runStatus))?.title ?? null)
        : (steps.find((s) => s.runStatus === 'NO_EXECUTION' && !s.locked)?.title ?? null);

    return {
        taskId: task.id,
        runId: latestRun?.id ?? null,
        title: task.title,
        description: task.description || undefined,
        narration: task.narration || undefined,
        taskStatus: task.status,
        authorityMode: task.agentAuthorityMode,
        taskType: task.type,
        priority: task.priority,
        steps,
        sequenceUpdatedAt: sequenceUpdatedAt?.toISOString() ?? null,
        runStartedAt: runStartedAt?.toISOString() ?? null,
        sequenceChangedAfterRunStarted,
        addedSteps: addedSteps.length > 0 ? addedSteps : undefined,
        changedSteps: changedSteps.length > 0 ? changedSteps : undefined,
        missingRunExecutions: missingRunExecutions.length > 0 ? missingRunExecutions : undefined,
        nextRunnableStep,
    };
}

export function defaultWorkflowObjective(taskContext: TaskContext): string {
    const task = taskContext.title ? `task "${taskContext.title}"` : 'the current task';
    const start = taskContext.nextRunnableStep
        ? ` from workflow step "${taskContext.nextRunnableStep}"`
        : '';
    return `Complete ${task}${start} through every remaining DOER step and submit it for review.`;
}

export function approvalCard(approval: Pick<PendingToolApproval, 'toolCallId' | 'capabilityName' | 'input' | 'message'>) {
    return {
        toolCallId: approval.toolCallId,
        capabilityName: approval.capabilityName,
        input: redactAgentValue(approval.input) as Record<string, unknown>,
        message: approval.message,
    };
}

export const stripMentionsText = (text: string) => text.replace(/@[A-Za-z]+(?:\s+[A-Za-z]+)*/g, '').replace(/\s{2,}/g, ' ').trim();

export function restoreHistoryFromStorage(
    storedHistory: ConversationMessage[] | null | undefined,
    validMessages: ChatMessage[],
    answersApproval = false,
): ConversationMessage[] {
    if (Array.isArray(storedHistory) && storedHistory.length > 0) {
        const lastUserMsg = answersApproval ? undefined : validMessages.slice().reverse().find((m) => m.role === 'user');
        const latestUserText = lastUserMsg ? stripMentionsText(lastUserMsg.content) : '';
        return sanitizeConversationHistory([
            ...storedHistory,
            ...(latestUserText ? [{
                role: 'user' as const,
                content: [{ type: 'text' as const, text: latestUserText }],
            }] : []),
        ]);
    }
    return sanitizeConversationHistory(validMessages.map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: [{ type: 'text' as const, text: m.role === 'user' ? stripMentionsText(m.content) : m.content }],
    })));
}
