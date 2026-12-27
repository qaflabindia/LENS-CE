import prisma from '../lib/prisma.js';
import { createAgentProvider } from '../agents/providers/provider.factory.js';
import type { AgentProvider } from '../agents/cognition/agent-provider.js';
import type { AgentRunInput } from '../agents/types.js';
import { ANTHROPIC_PROVIDER_KEY } from '../agents/constants.js';
import { defaultProviderAuthReference, defaultProviderModel, normalizeProviderKey } from '../utils/provider-auth.js';
import { TenantSecretVaultService } from './tenant-secret-vault.service.js';

type ProviderConfigRecord = {
    providerKey: string;
    model: string | null;
    enabled: boolean;
    settings: unknown;
    secretReference: string | null;
};

type ResolvedProvider = {
    provider: AgentProvider;
    providerKey: string;
    model: string;
    settings: Record<string, unknown>;
};

export class LixProviderService {
    private readonly vault = new TenantSecretVaultService();

    async resolve(orgId: string, providerKey?: string | null): Promise<ResolvedProvider> {
        const requestedProvider = providerKey ? normalizeProviderKey(providerKey) : null;
        const configs = await prisma.agentProviderConfig.findMany({
            where: {
                orgId,
                enabled: true,
                ...(requestedProvider ? { providerKey: requestedProvider } : {}),
            },
            orderBy: { providerKey: 'asc' },
        }) as ProviderConfigRecord[];

        const preferred = configs.find((config) => normalizeProviderKey(config.providerKey) === ANTHROPIC_PROVIDER_KEY) ?? configs[0];
        if (!preferred) {
            throw new Error('No enabled agent provider config is available for this Hub.');
        }

        const normalizedProviderKey = normalizeProviderKey(preferred.providerKey);
        const secretReference = preferred.secretReference || defaultProviderAuthReference(normalizedProviderKey);
        if (!secretReference) {
            throw new Error(`No secret reference configured for provider "${normalizedProviderKey}".`);
        }

        const secret = await this.vault.resolveSecret(orgId, secretReference);
        if (!secret?.value) {
            throw new Error(`Provider secret "${secretReference}" is not configured for this Hub.`);
        }

        const settings = isSettingsRecord(preferred.settings) ? preferred.settings : {};
        const model = preferred.model || defaultProviderModel(normalizedProviderKey);

        return {
            provider: createAgentProvider(normalizedProviderKey, secret.value, settings),
            providerKey: normalizedProviderKey,
            model,
            settings,
        };
    }

    async complete(params: {
        orgId: string;
        prompt: string;
        systemPrompt?: string | null;
        providerKey?: string | null;
        runId: string;
    }): Promise<{ text: string; providerKey: string; model: string }> {
        const resolved = await this.resolve(params.orgId, params.providerKey);
        const input: AgentRunInput = {
            runId: params.runId,
            orgId: params.orgId,
            taskId: params.runId,
            agentRole: 'DOER',
            prompt: params.prompt,
            systemPrompt: params.systemPrompt,
            capabilities: [],
            providerConfig: {
                providerKey: resolved.providerKey,
                model: resolved.model,
                settings: resolved.settings,
            },
        };

        let text = '';
        for await (const event of resolved.provider.run(input)) {
            if (event.type === 'text_delta') text += event.text;
            if (event.type === 'error') throw new Error(event.error.message);
        }

        return {
            text: text.trim(),
            providerKey: resolved.providerKey,
            model: resolved.model,
        };
    }
}

function isSettingsRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
