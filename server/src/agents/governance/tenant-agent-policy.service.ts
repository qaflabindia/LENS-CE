import type {
    AgentModelTier,
    AgentProviderConfig as RuntimeAgentProviderConfig,
    AgentRole,
} from '../types.js';
import prisma from '../../lib/prisma.js';
import {
    TenantSecretVaultService,
    type TenantSecretSource,
} from '../../services/tenant-secret-vault.service.js';
import {
    defaultProviderAuthReference,
    defaultProviderModel,
    normalizeProviderKey,
} from '../../utils/provider-auth.js';

type ProviderConfigRecord = {
    id: string;
    orgId: string;
    providerKey: string;
    model: string;
    enabled: boolean;
    settings: unknown;
    secretReference: string | null;
};

interface PolicyPrisma {
    agentProviderConfig: {
        findFirst(args: unknown): Promise<ProviderConfigRecord | null>;
        findMany(args: unknown): Promise<ProviderConfigRecord[]>;
    };
    organization: {
        findUnique(args: unknown): Promise<{ settings: unknown } | null>;
    };
}

interface SecretVaultLike {
    resolveSecret(
        orgId: string,
        secretKey: string,
    ): Promise<{ value: string; source: TenantSecretSource } | null>;
}

export type AnchoringFailureMode = 'block' | 'queue_for_retry' | 'merkle_fallback';

export interface TenantAgentPolicyContext {
    orgId: string;
    agentRole: AgentRole;
    providerKey?: string | null;
    requestedModel?: string | null;
}

export interface TenantAgentPolicy {
    orgId: string;
    providerKey: string;
    providerConfigId: string;
    model: string;
    modelTier: AgentModelTier;
    secretReference: string | null;
    maxToolTurns: number;
    maxRuntimeMs: number;
    maxRepeatedFailures: number;
    humanCheckpointRequired: boolean;
    trustReceiptRequired: boolean;
    anchoringFailureMode: AnchoringFailureMode;
    fallbackProviderKey: string | null;
    allowedModels: string[];
    settings: Record<string, unknown>;
    source: 'agent-provider-config';
}

export interface ResolvedAgentProviderCredentials {
    providerConfig: RuntimeAgentProviderConfig;
    apiKey: string;
    secretReference: string;
    source: TenantSecretSource;
    /** Full resolved policy — use for maxToolTurns, maxRuntimeMs, etc. */
    policy: TenantAgentPolicy;
}

export interface TenantAgentPolicyServiceConfig {
    prisma?: PolicyPrisma;
    vault?: SecretVaultLike;
}

const DEFAULT_MAX_RUNTIME_MS = 10 * 60 * 1000;

const DEFAULT_MAX_TOOL_TURNS_BY_ROLE: Record<AgentRole, number> = {
    RECEIVER: 8,
    DOER: 20,
    REVIEWER: 10,
};

const DEFAULT_MAX_REPEATED_FAILURES = 3;

export class TenantAgentPolicyService {
    private readonly prisma: PolicyPrisma;
    private readonly vault: SecretVaultLike;

    constructor(config: TenantAgentPolicyServiceConfig = {}) {
        this.prisma = config.prisma ?? (prisma as unknown as PolicyPrisma);
        this.vault = config.vault ?? new TenantSecretVaultService(prisma);
    }

    async resolvePolicy(context: TenantAgentPolicyContext): Promise<TenantAgentPolicy> {
        const providerKey = this.normalizeProviderKey(context.providerKey);
        const [config, orgLoopTurns] = await Promise.all([
            this.findEnabledProviderConfig(context.orgId, providerKey),
            this.resolveOrgLoopMaxToolTurns(context.orgId),
        ]);

        if (!config) {
            throw new Error(`No enabled agent provider config for provider "${providerKey}".`);
        }

        const settings = this.asRecord(config.settings);
        const allowedModels = this.resolveAllowedModels(settings, config.model, config.providerKey);
        const model = this.resolveModel(context.requestedModel, config.model, allowedModels, config.providerKey);

        return {
            orgId: context.orgId,
            providerKey: config.providerKey,
            providerConfigId: config.id,
            model,
            modelTier: this.resolveModelTier(settings, model),
            secretReference: config.secretReference,
            maxToolTurns: this.numberSetting(
                settings,
                'maxToolTurns',
                orgLoopTurns ?? DEFAULT_MAX_TOOL_TURNS_BY_ROLE[context.agentRole],
            ),
            maxRuntimeMs: this.numberSetting(settings, 'maxRuntimeMs', DEFAULT_MAX_RUNTIME_MS),
            maxRepeatedFailures: this.numberSetting(
                settings,
                'maxRepeatedFailures',
                DEFAULT_MAX_REPEATED_FAILURES,
            ),
            humanCheckpointRequired: this.booleanSetting(
                settings,
                'humanCheckpointRequired',
                context.agentRole === 'REVIEWER',
            ),
            trustReceiptRequired: this.booleanSetting(settings, 'trustReceiptRequired', true),
            anchoringFailureMode: this.resolveAnchoringFailureMode(settings),
            fallbackProviderKey: this.resolveFallbackProviderKeyFromSettings(settings),
            allowedModels,
            settings: this.safeSettings(settings),
            source: 'agent-provider-config',
        };
    }

    async resolveProviderCredentials(
        context: TenantAgentPolicyContext,
    ): Promise<ResolvedAgentProviderCredentials> {
        const policy = await this.resolvePolicy(context);
        const secretReference = policy.secretReference || this.defaultSecretReference(policy.providerKey);

        if (!secretReference) {
            throw new Error(`No secret reference configured for provider "${policy.providerKey}".`);
        }

        const secret = await this.vault.resolveSecret(context.orgId, secretReference);
        if (!secret) {
            throw new Error(`Provider secret "${secretReference}" is not configured for this organization.`);
        }

        return {
            providerConfig: this.toRuntimeProviderConfig(policy),
            apiKey: secret.value,
            secretReference,
            source: secret.source,
            policy,
        };
    }

    async resolveFallbackProviderKey(orgId: string, failedProviderKey: string): Promise<string | null> {
        // First check if the (possibly absent) primary config names a fallback in its settings JSON.
        const primaryConfig = await this.prisma.agentProviderConfig.findFirst({
            where: { orgId, providerKey: failedProviderKey, enabled: true },
            select: { settings: true },
        });
        if (primaryConfig) {
            const key = this.resolveFallbackProviderKeyFromSettings(this.asRecord(primaryConfig.settings));
            if (key && await this.providerHasResolvableSecret(orgId, key)) return key;
        }
        // Otherwise fall back to any other enabled config for the org.
        const otherConfigs = await this.prisma.agentProviderConfig.findMany({
            where: { orgId, providerKey: { not: failedProviderKey }, enabled: true },
            orderBy: { createdAt: 'asc' },
        });
        for (const config of otherConfigs) {
            if (await this.configHasResolvableSecret(config)) {
                return config.providerKey;
            }
        }
        return null;
    }

    toRuntimeProviderConfig(policy: TenantAgentPolicy): RuntimeAgentProviderConfig {
        return {
            providerKey: policy.providerKey,
            model: policy.model,
            modelTier: policy.modelTier,
            enabled: true,
            secretReference: policy.secretReference,
            settings: policy.settings,
            providerConfigId: policy.providerConfigId,
        };
    }

    private async findEnabledProviderConfig(orgId: string, providerKey: string) {
        return await this.prisma.agentProviderConfig.findFirst({
            where: {
                orgId,
                providerKey,
                enabled: true,
            },
        });
    }

    private async providerHasResolvableSecret(orgId: string, providerKey: string) {
        const config = await this.findEnabledProviderConfig(orgId, providerKey);
        if (!config) return false;
        return this.configHasResolvableSecret(config);
    }

    private async configHasResolvableSecret(config: ProviderConfigRecord) {
        const secretReference = config.secretReference || this.defaultSecretReference(config.providerKey);
        if (!secretReference) return false;
        const secret = await this.vault.resolveSecret(config.orgId, secretReference);
        return Boolean(secret);
    }

    private normalizeProviderKey(providerKey?: string | null) {
        return normalizeProviderKey(providerKey);
    }

    private defaultModelForProvider(providerKey: string): string {
        return defaultProviderModel(providerKey);
    }

    private resolveAllowedModels(
        settings: Record<string, unknown>,
        configuredModel: string,
        providerKey: string,
    ) {
        const allowedModels = this.stringArraySetting(settings, 'allowedModels');
        return allowedModels.length > 0
            ? allowedModels
            : [configuredModel || this.defaultModelForProvider(providerKey)];
    }

    private resolveModel(
        requestedModel: string | null | undefined,
        configuredModel: string,
        allowedModels: string[],
        providerKey: string,
    ) {
        const requested = requestedModel?.trim();
        if (!requested) {
            return configuredModel || allowedModels[0] || this.defaultModelForProvider(providerKey);
        }

        if (!allowedModels.includes(requested)) {
            throw new Error(`Model "${requested}" is not allowed by tenant agent policy.`);
        }

        return requested;
    }

    private resolveModelTier(settings: Record<string, unknown>, model: string): AgentModelTier {
        const configured = String(settings.modelTier || '').trim().toUpperCase();
        if (configured === 'HAIKU' || configured === 'SONNET' || configured === 'OPUS') {
            return configured;
        }

        const normalizedModel = model.toLowerCase();
        if (normalizedModel.includes('haiku')) return 'HAIKU';
        if (normalizedModel.includes('opus')) return 'OPUS';
        return 'SONNET';
    }

    private resolveAnchoringFailureMode(settings: Record<string, unknown>): AnchoringFailureMode {
        const configured = String(settings.anchoringFailureMode || '').trim();
        if (
            configured === 'block' ||
            configured === 'queue_for_retry' ||
            configured === 'merkle_fallback'
        ) {
            return configured;
        }

        return 'queue_for_retry';
    }

    private resolveFallbackProviderKeyFromSettings(settings: Record<string, unknown>): string | null {
        const v = String(settings.fallbackProviderKey || '').trim().toLowerCase();
        return v || null;
    }

    private defaultSecretReference(providerKey: string) {
        return defaultProviderAuthReference(providerKey);
    }

    private async resolveOrgLoopMaxToolTurns(orgId: string): Promise<number | null> {
        const org = await this.prisma.organization.findUnique({
            where: { id: orgId },
            select: { settings: true },
        });
        if (!org) return null;
        const loop = this.asRecord(this.asRecord(org.settings).agentLoop);
        const v = loop.maxToolTurns;
        return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
    }

    private asRecord(value: unknown): Record<string, unknown> {
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            return {};
        }
        return value as Record<string, unknown>;
    }

    private safeSettings(settings: Record<string, unknown>) {
        const blockedKeys = new Set(['apiKey', 'secret', 'token', 'password', 'credential']);
        return Object.fromEntries(
            Object.entries(settings).filter(([key]) => !blockedKeys.has(key)),
        );
    }

    private numberSetting(
        settings: Record<string, unknown>,
        key: string,
        fallback: number,
    ) {
        const value = settings[key];
        return typeof value === 'number' && Number.isFinite(value) && value > 0
            ? value
            : fallback;
    }

    private booleanSetting(
        settings: Record<string, unknown>,
        key: string,
        fallback: boolean,
    ) {
        const value = settings[key];
        return typeof value === 'boolean' ? value : fallback;
    }

    private stringArraySetting(settings: Record<string, unknown>, key: string) {
        const value = settings[key];
        if (!Array.isArray(value)) {
            return [];
        }

        return value
            .map((entry) => String(entry || '').trim())
            .filter(Boolean);
    }
}
