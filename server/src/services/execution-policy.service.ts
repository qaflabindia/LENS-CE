import type { Prisma, Priority, TaskType } from '@prisma/client';
import { createHash } from 'node:crypto';
import prisma from '../lib/prisma.js';
import type { AgentRole } from '../agents/types.js';
import { PolicyCatalogService } from './policy-catalog.service.js';

const PLATFORM_PROTECTED_EXTENSIONS = ['.xlsx', '.xlsm', '.xls', '.csv', '.tsv'] as const;

export interface ManagedExecutionPolicySettings {
    additionalProtectedExtensions: string[];
    requireRoundTripCheck: boolean;
    requireValidatorExitCodeZero: boolean;
    requireSeparateValidatedOutput: boolean;
    requireVisualEvidence: boolean;
}

export interface EffectiveExecutionPolicy {
    enabled: true;
    profileId: string | null;
    profileName: string;
    version: number;
    source: 'platform-default' | 'hub-profile';
    protectedExtensions: string[];
    requireDiscoveryBeforeMutation: true;
    denyProtectedInputOverwrite: true;
    restoreProtectedInputsOnMutation: true;
    verifyProtectedInputsAtCompletion: true;
    settings: ManagedExecutionPolicySettings;
    policyPrompt: string;
}

export interface ExecutionPolicyProfileInput {
    name: string;
    agentRole: AgentRole;
    taskType?: TaskType | null;
    priority?: Priority | null;
    isActive?: boolean;
    isDefault?: boolean;
    rationale?: string | null;
    settings: Partial<ManagedExecutionPolicySettings>;
}

const DEFAULT_SETTINGS: ManagedExecutionPolicySettings = {
    additionalProtectedExtensions: [],
    requireRoundTripCheck: true,
    requireValidatorExitCodeZero: true,
    requireSeparateValidatedOutput: true,
    requireVisualEvidence: false,
};

function record(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {};
}

function normalizedExtension(value: string): string | null {
    const trimmed = value.trim().toLowerCase();
    if (!/^\.[a-z0-9]{1,12}$/.test(trimmed)) return null;
    return trimmed;
}

function settingsFrom(value: unknown): ManagedExecutionPolicySettings {
    const input = record(value);
    const additionalProtectedExtensions = Array.isArray(input.additionalProtectedExtensions)
        ? input.additionalProtectedExtensions
            .filter((item): item is string => typeof item === 'string')
            .map(normalizedExtension)
            .filter((item): item is string => Boolean(item))
        : [];

    return {
        additionalProtectedExtensions: [...new Set(additionalProtectedExtensions)],
        requireRoundTripCheck: typeof input.requireRoundTripCheck === 'boolean'
            ? input.requireRoundTripCheck
            : DEFAULT_SETTINGS.requireRoundTripCheck,
        requireValidatorExitCodeZero: typeof input.requireValidatorExitCodeZero === 'boolean'
            ? input.requireValidatorExitCodeZero
            : DEFAULT_SETTINGS.requireValidatorExitCodeZero,
        requireSeparateValidatedOutput: typeof input.requireSeparateValidatedOutput === 'boolean'
            ? input.requireSeparateValidatedOutput
            : DEFAULT_SETTINGS.requireSeparateValidatedOutput,
        requireVisualEvidence: typeof input.requireVisualEvidence === 'boolean'
            ? input.requireVisualEvidence
            : DEFAULT_SETTINGS.requireVisualEvidence,
    };
}

async function effectivePolicy(
    profile: { id: string; name: string; version: number; allowedPolicyPresets: unknown } | null,
): Promise<EffectiveExecutionPolicy> {
    const settings = settingsFrom(profile?.allowedPolicyPresets);
    const policy: Omit<EffectiveExecutionPolicy, 'policyPrompt'> = {
        enabled: true,
        profileId: profile?.id ?? null,
        profileName: profile?.name ?? 'Platform spreadsheet protection',
        version: profile?.version ?? 1,
        source: profile ? 'hub-profile' : 'platform-default',
        protectedExtensions: [
            ...new Set([...PLATFORM_PROTECTED_EXTENSIONS, ...settings.additionalProtectedExtensions]),
        ],
        requireDiscoveryBeforeMutation: true,
        denyProtectedInputOverwrite: true,
        restoreProtectedInputsOnMutation: true,
        verifyProtectedInputsAtCompletion: true,
        settings,
    };
    const policyPrompt = await PolicyCatalogService.buildRuntimePrompt({
        profileName: policy.profileName,
        profileVersion: String(policy.version),
        profileSource: policy.source,
        protectedExtensions: policy.protectedExtensions.join(', '),
        requireRoundTripCheck: settings.requireRoundTripCheck ? 'yes' : 'no',
        requireValidatorExitCodeZero: settings.requireValidatorExitCodeZero ? 'yes' : 'no',
        requireSeparateValidatedOutput: settings.requireSeparateValidatedOutput ? 'yes' : 'no',
        requireVisualEvidence: settings.requireVisualEvidence ? 'yes' : 'no',
    });
    return { ...policy, policyPrompt };
}

function isEffectiveExecutionPolicy(value: unknown): value is EffectiveExecutionPolicy {
    const input = record(value);
    return input.enabled === true
        && typeof input.profileName === 'string'
        && typeof input.version === 'number'
        && Array.isArray(input.protectedExtensions)
        && Boolean(input.settings)
        && typeof input.policyPrompt === 'string';
}

function logResolution(
    event: 'snapshot_reused' | 'snapshot_created',
    sessionKey: string,
    orgId: string,
    agentRole: AgentRole,
    taskType: string | null | undefined,
    priority: string | null | undefined,
    policy: EffectiveExecutionPolicy,
): void {
    const policyDocuments = [...policy.policyPrompt.matchAll(/<policy_document id="([^"]+)" version="([^"]+)"/g)]
        .map((match) => ({ id: match[1], version: match[2] }));
    console.log('[PolicyResolution]', JSON.stringify({
        event,
        sessionKey: sessionKey.slice(-16),
        orgId: orgId.slice(0, 8),
        agentRole,
        taskType: taskType ?? null,
        priority: priority ?? null,
        profileId: policy.profileId,
        profileName: policy.profileName,
        profileVersion: policy.version,
        profileSource: policy.source,
        promptSha256: createHash('sha256').update(policy.policyPrompt).digest('hex'),
        policyDocuments,
    }));
}

export class ExecutionPolicyService {
    static async resolve(
        orgId: string,
        agentRole: AgentRole,
        taskType?: string | null,
        priority?: string | null,
    ): Promise<EffectiveExecutionPolicy> {
        const profiles = await prisma.executionPolicyProfile.findMany({
            where: { orgId, agentRole, isActive: true },
            orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
        });
        const compatible = profiles.filter((profile) =>
            (!profile.taskType || profile.taskType === taskType)
            && (!profile.priority || profile.priority === priority),
        );
        const selected = compatible.sort((left, right) => {
            const score = (profile: typeof left) =>
                (profile.taskType ? 4 : 0)
                + (profile.priority ? 2 : 0)
                + (profile.isDefault ? 1 : 0);
            return score(right) - score(left);
        })[0] ?? null;
        return await effectivePolicy(selected);
    }

    static buildPromptBlock(policy: EffectiveExecutionPolicy): string {
        return policy.policyPrompt;
    }

    static async resolveForSession(
        orgId: string,
        agentRole: AgentRole,
        sessionKey: string,
        taskType?: string | null,
        priority?: string | null,
    ): Promise<EffectiveExecutionPolicy> {
        const session = await prisma.agentSession.findUnique({
            where: { sessionKey },
            select: { runtimeConfigSnapshot: true },
        });
        const snapshot = record(session?.runtimeConfigSnapshot);
        if (isEffectiveExecutionPolicy(snapshot.effectiveExecutionPolicy)) {
            logResolution('snapshot_reused', sessionKey, orgId, agentRole, taskType, priority, snapshot.effectiveExecutionPolicy);
            return snapshot.effectiveExecutionPolicy;
        }
        const policy = await this.resolve(orgId, agentRole, taskType, priority);
        await prisma.agentSession.updateMany({
            where: { sessionKey },
            data: {
                runtimeConfigSnapshot: {
                    ...snapshot,
                    effectiveExecutionPolicy: policy,
                } as unknown as Prisma.InputJsonValue,
            },
        });
        logResolution('snapshot_created', sessionKey, orgId, agentRole, taskType, priority, policy);
        return policy;
    }

    static async list(orgId: string) {
        return prisma.executionPolicyProfile.findMany({
            where: { orgId },
            orderBy: [{ isActive: 'desc' }, { isDefault: 'desc' }, { updatedAt: 'desc' }],
        });
    }

    static async create(orgId: string, createdById: string, input: ExecutionPolicyProfileInput) {
        const settings = settingsFrom(input.settings);
        if (input.isDefault) {
            await prisma.executionPolicyProfile.updateMany({
                where: { orgId, agentRole: input.agentRole, isDefault: true },
                data: { isDefault: false },
            });
        }
        return prisma.executionPolicyProfile.create({
            data: {
                orgId,
                name: input.name.trim(),
                agentRole: input.agentRole,
                taskType: input.taskType || null,
                priority: input.priority || null,
                profile: 'LENS_RUNTIME_FILE_PROTECTION_V1',
                riskLevel: 'HIGH',
                humanJudgmentRequired: settings.requireVisualEvidence,
                humanOverrideAllowed: false,
                networkAccess: 'RESTRICTED',
                filesystemAccess: 'SANDBOX_WRITE',
                allowedPolicyPresets: settings as unknown as Prisma.InputJsonValue,
                rationale: input.rationale?.trim() || null,
                isActive: input.isActive ?? true,
                isDefault: input.isDefault ?? false,
                createdById,
            },
        });
    }

    static async update(
        orgId: string,
        id: string,
        input: ExecutionPolicyProfileInput,
    ) {
        const existing = await prisma.executionPolicyProfile.findFirst({ where: { id, orgId } });
        if (!existing) throw new Error('Runtime policy profile not found.');
        const settings = settingsFrom(input.settings);
        if (input.isDefault) {
            await prisma.executionPolicyProfile.updateMany({
                where: { orgId, agentRole: input.agentRole, isDefault: true, id: { not: id } },
                data: { isDefault: false },
            });
        }
        return prisma.executionPolicyProfile.update({
            where: { id },
            data: {
                name: input.name.trim(),
                agentRole: input.agentRole,
                taskType: input.taskType || null,
                priority: input.priority || null,
                humanJudgmentRequired: settings.requireVisualEvidence,
                allowedPolicyPresets: settings as unknown as Prisma.InputJsonValue,
                rationale: input.rationale?.trim() || null,
                isActive: input.isActive ?? true,
                isDefault: input.isDefault ?? false,
                version: { increment: 1 },
            },
        });
    }

    static async deactivate(orgId: string, id: string) {
        const existing = await prisma.executionPolicyProfile.findFirst({ where: { id, orgId } });
        if (!existing) throw new Error('Runtime policy profile not found.');
        return prisma.executionPolicyProfile.update({
            where: { id },
            data: { isActive: false, isDefault: false, version: { increment: 1 } },
        });
    }

    static normalizeSettings(value: unknown): ManagedExecutionPolicySettings {
        return settingsFrom(value);
    }
}
