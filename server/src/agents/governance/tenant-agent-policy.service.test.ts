import { describe, expect, it, vi } from 'vitest';
import { ANTHROPIC_PROVIDER_KEY, DEFAULT_ANTHROPIC_MODEL } from '../constants.js';
import { TenantAgentPolicyService } from './tenant-agent-policy.service.js';

const makeConfig = (overrides: Record<string, unknown> = {}) => ({
    id: 'provider-config-1',
    orgId: 'org-1',
    providerKey: ANTHROPIC_PROVIDER_KEY,
    model: DEFAULT_ANTHROPIC_MODEL,
    enabled: true,
    settings: {},
    secretReference: 'ANTHROPIC_API_KEY',
    ...overrides,
});

const makePrisma = (
    config: Record<string, unknown> | null = makeConfig(),
    configs: Record<string, unknown>[] = config ? [config] : [],
    orgSettings: unknown = null,
) => ({
    agentProviderConfig: {
        findFirst: vi.fn().mockResolvedValue(config),
        findMany: vi.fn().mockResolvedValue(configs),
    },
    organization: {
        findUnique: vi.fn().mockResolvedValue(orgSettings ? { settings: orgSettings } : null),
    },
});

const makeVault = (secret: { value: string; source: 'tenant-vault' | 'default-org-env' | 'global-env' } | null = {
    value: 'sk-ant-test',
    source: 'tenant-vault',
}) => ({
    resolveSecret: vi.fn().mockResolvedValue(secret),
});

describe('TenantAgentPolicyService', () => {
    it('resolves default Doer policy from AgentProviderConfig', async () => {
        const prisma = makePrisma();
        const service = new TenantAgentPolicyService({ prisma, vault: makeVault() });

        const policy = await service.resolvePolicy({
            orgId: 'org-1',
            agentRole: 'DOER',
        });

        expect(policy).toMatchObject({
            orgId: 'org-1',
            providerKey: ANTHROPIC_PROVIDER_KEY,
            providerConfigId: 'provider-config-1',
            model: DEFAULT_ANTHROPIC_MODEL,
            modelTier: 'OPUS',
            maxToolTurns: 20,
            maxRuntimeMs: 600000,
            maxRepeatedFailures: 3,
            humanCheckpointRequired: false,
            trustReceiptRequired: true,
            anchoringFailureMode: 'queue_for_retry',
            allowedModels: [DEFAULT_ANTHROPIC_MODEL],
        });
    });

    it('requires human checkpoint by default for Reviewer policy', async () => {
        const service = new TenantAgentPolicyService({
            prisma: makePrisma(),
            vault: makeVault(),
        });

        const policy = await service.resolvePolicy({
            orgId: 'org-1',
            agentRole: 'REVIEWER',
        });

        expect(policy.humanCheckpointRequired).toBe(true);
        expect(policy.maxToolTurns).toBe(10);
    });

    it('applies tenant settings overrides and strips secret-like settings', async () => {
        const service = new TenantAgentPolicyService({
            prisma: makePrisma(makeConfig({
                model: 'claude-3-5-haiku-20241022',
                settings: {
                    allowedModels: ['claude-3-5-haiku-20241022', 'claude-sonnet-4-6'],
                    modelTier: 'HAIKU',
                    maxToolTurns: 5,
                    maxRuntimeMs: 120000,
                    maxRepeatedFailures: 2,
                    humanCheckpointRequired: true,
                    trustReceiptRequired: false,
                    anchoringFailureMode: 'merkle_fallback',
                    apiKey: 'do-not-return',
                },
            })),
            vault: makeVault(),
        });

        const policy = await service.resolvePolicy({
            orgId: 'org-1',
            agentRole: 'DOER',
            requestedModel: 'claude-sonnet-4-6',
        });

        expect(policy).toMatchObject({
            model: 'claude-sonnet-4-6',
            modelTier: 'HAIKU',
            maxToolTurns: 5,
            maxRuntimeMs: 120000,
            maxRepeatedFailures: 2,
            humanCheckpointRequired: true,
            trustReceiptRequired: false,
            anchoringFailureMode: 'merkle_fallback',
        });
        expect(policy.settings).not.toHaveProperty('apiKey');
    });

    it('rejects missing or disabled provider config', async () => {
        const service = new TenantAgentPolicyService({
            prisma: makePrisma(null),
            vault: makeVault(),
        });

        await expect(service.resolvePolicy({
            orgId: 'org-1',
            agentRole: 'DOER',
        })).rejects.toThrow('No enabled agent provider config');
    });

    it('rejects requested models outside tenant allowlist', async () => {
        const service = new TenantAgentPolicyService({
            prisma: makePrisma(makeConfig({
                settings: {
                    allowedModels: [DEFAULT_ANTHROPIC_MODEL],
                },
            })),
            vault: makeVault(),
        });

        await expect(service.resolvePolicy({
            orgId: 'org-1',
            agentRole: 'DOER',
            requestedModel: 'claude-opus-4-1',
        })).rejects.toThrow('not allowed by tenant agent policy');
    });

    it('resolves provider credentials through the tenant vault', async () => {
        const vault = makeVault({ value: 'sk-ant-tenant', source: 'tenant-vault' });
        const service = new TenantAgentPolicyService({
            prisma: makePrisma(),
            vault,
        });

        const resolved = await service.resolveProviderCredentials({
            orgId: 'org-1',
            agentRole: 'DOER',
        });

        expect(vault.resolveSecret).toHaveBeenCalledWith('org-1', 'ANTHROPIC_API_KEY');
        expect(resolved).toMatchObject({
            apiKey: 'sk-ant-tenant',
            secretReference: 'ANTHROPIC_API_KEY',
            source: 'tenant-vault',
            providerConfig: {
                providerKey: ANTHROPIC_PROVIDER_KEY,
                model: DEFAULT_ANTHROPIC_MODEL,
                providerConfigId: 'provider-config-1',
            },
        });
    });

    it('uses the provider default secret reference when config omits one', async () => {
        const vault = makeVault({ value: 'sk-ant-default', source: 'global-env' });
        const service = new TenantAgentPolicyService({
            prisma: makePrisma(makeConfig({ secretReference: null })),
            vault,
        });

        const resolved = await service.resolveProviderCredentials({
            orgId: 'org-1',
            agentRole: 'DOER',
        });

        expect(vault.resolveSecret).toHaveBeenCalledWith('org-1', 'ANTHROPIC_API_KEY');
        expect(resolved.secretReference).toBe('ANTHROPIC_API_KEY');
        expect(resolved.apiKey).toBe('sk-ant-default');
    });

    it('rejects missing provider secrets', async () => {
        const service = new TenantAgentPolicyService({
            prisma: makePrisma(),
            vault: makeVault(null),
        });

        await expect(service.resolveProviderCredentials({
            orgId: 'org-1',
            agentRole: 'DOER',
        })).rejects.toThrow('Provider secret "ANTHROPIC_API_KEY" is not configured');
    });

    it('only falls back to enabled providers with resolvable secrets', async () => {
        const openAiConfig = makeConfig({
            id: 'provider-openai',
            providerKey: 'openai',
            model: 'gpt-4o',
            secretReference: 'OPENAI_API_KEY',
        });
        const openRouterConfig = makeConfig({
            id: 'provider-openrouter',
            providerKey: 'openrouter',
            model: 'anthropic/claude-sonnet-4-6',
            secretReference: 'OPENROUTER_API_KEY',
        });
        const anthropicConfig = makeConfig({
            id: 'provider-anthropic',
            providerKey: 'anthropic',
            secretReference: 'ANTHROPIC_API_KEY',
        });
        const prisma = makePrisma(openAiConfig, [openRouterConfig, anthropicConfig]);
        const vault = {
            resolveSecret: vi.fn().mockImplementation((_orgId: string, secretKey: string) =>
                Promise.resolve(secretKey === 'ANTHROPIC_API_KEY'
                    ? { value: 'sk-ant-test', source: 'tenant-vault' as const }
                    : null),
            ),
        };
        const service = new TenantAgentPolicyService({ prisma, vault });

        await expect(service.resolveFallbackProviderKey('org-1', 'openai')).resolves.toBe('anthropic');
    });
});
