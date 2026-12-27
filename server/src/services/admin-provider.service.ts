import prisma from '../lib/prisma.js';
import { TenantSecretVaultService } from './tenant-secret-vault.service.js';
import { AppError } from '../lib/app-error.js';
import { defaultProviderAuthReference, normalizeProviderKey } from '../utils/provider-auth.js';
import { assertSafeProviderBaseUrl } from '../utils/provider-base-url.js';
import { AGENT_PROVIDER_KEYS, isAgentProviderKey } from '../agents/constants.js';
import type { Prisma } from '@prisma/client';

export interface ProviderUpsertInput {
    providerKey: string;
    model: string;
    enabled?: boolean;
    settings?: Prisma.InputJsonObject;
    secretReference?: string;
    secretValue?: string;
}

export class AdminProviderService {
    private vault: TenantSecretVaultService;

    constructor() {
        this.vault = new TenantSecretVaultService();
    }

    async listProviders(orgId: string, platformScope = false) {
        const configs = await prisma.agentProviderConfig.findMany({
            where: platformScope ? {} : { orgId },
            orderBy: { providerKey: 'asc' }
        });

        // Map configs to include a flag if the secret exists
        const result = await Promise.all(configs.map(async (config) => {
            const hasSecret = config.secretReference
                ? await this.vault.hasSecret(config.orgId, config.secretReference)
                : false;

            return {
                ...config,
                hasSecret,
            };
        }));

        return result;
    }

    async upsertProvider(orgId: string, userId: string, input: ProviderUpsertInput) {
        const { model, enabled, settings, secretValue } = input;
        const providerKey = normalizeProviderKey(input.providerKey);

        if (!isAgentProviderKey(providerKey)) {
            throw new AppError(
                `Unsupported provider "${input.providerKey}". Supported: ${AGENT_PROVIDER_KEYS.join(', ')}`,
                400,
            );
        }

        assertSafeProviderBaseUrl(providerKey, (settings as Record<string, unknown> | undefined)?.baseUrl as string | undefined);

        // 1. Handle secret if provided
        const secretReference = input.secretReference?.trim()
            || defaultProviderAuthReference(providerKey)
            || `${providerKey.toUpperCase()}_API_KEY`;

        if (secretValue) {
            await this.vault.upsertSecret(orgId, secretReference, secretValue, userId);
        }

        // 2. Upsert config
        const config = await prisma.agentProviderConfig.upsert({
            where: {
                orgId_providerKey: {
                    orgId,
                    providerKey,
                }
            },
            update: {
                model,
                enabled: enabled ?? true,
                settings: settings || {},
                secretReference,
            },
            create: {
                orgId,
                providerKey,
                model,
                enabled: enabled ?? true,
                settings: settings || {},
                secretReference,
            }
        });

        return config;
    }

    async deleteProvider(orgId: string, providerKey: string) {
        const normalizedProviderKey = normalizeProviderKey(providerKey);
        if (!isAgentProviderKey(normalizedProviderKey)) {
            throw new AppError(
                `Unsupported provider "${providerKey}". Supported: ${AGENT_PROVIDER_KEYS.join(', ')}`,
                400,
            );
        }
        return await prisma.agentProviderConfig.delete({
            where: {
                orgId_providerKey: {
                    orgId,
                    providerKey: normalizedProviderKey,
                }
            }
        });
    }
}
