import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import prisma from '../lib/prisma.js';
import { AppError } from '../lib/app-error.js';
import { AGENT_PROVIDER_CATALOG } from '../agents/constants.js';

type DbLike = typeof prisma;
export type TenantSecretSource = 'tenant-vault' | 'default-org-env' | 'global-env';

const PROVIDER_SECRET_KEYS = new Set(
    AGENT_PROVIDER_CATALOG.map((provider) => provider.defaultSecretReference),
);

export class TenantSecretVaultService {
    constructor(private db: DbLike = prisma) {}

    async upsertSecret(orgId: string, secretKey: string, secretValue: string, createdById?: string | null) {
        const normalizedKey = String(secretKey || '').trim();
        const normalizedValue = String(secretValue || '').trim();

        if (!normalizedKey) {
            throw new AppError('secretKey is required', 400);
        }

        if (!normalizedValue) {
            throw new AppError('secretValue is required', 400);
        }

        const encrypted = this.encrypt(normalizedValue);

        return await (this.db as any).tenantSecretVaultEntry.upsert({
            where: {
                orgId_secretKey: {
                    orgId,
                    secretKey: normalizedKey,
                },
            },
            update: {
                cipherText: encrypted.cipherText,
                iv: encrypted.iv,
                authTag: encrypted.authTag,
                createdById: createdById || null,
            },
            create: {
                orgId,
                secretKey: normalizedKey,
                cipherText: encrypted.cipherText,
                iv: encrypted.iv,
                authTag: encrypted.authTag,
                createdById: createdById || null,
            },
        });
    }

    async resolveSecret(orgId: string, secretKey: string) {
        const normalizedKey = String(secretKey || '').trim();
        if (!normalizedKey) {
            return null;
        }

        const stored = await (this.db as any).tenantSecretVaultEntry.findFirst({
            where: { orgId, secretKey: normalizedKey },
        });

        if (stored) {
            try {
                return {
                    value: this.decrypt({
                        cipherText: stored.cipherText,
                        iv: stored.iv,
                        authTag: stored.authTag,
                    }),
                    source: 'tenant-vault' as const,
                };
            } catch {
                // A vault entry exists but cannot be decrypted — this means the master key
                // has been rotated without re-encrypting this entry. Hard-fail rather than
                // silently falling through to the process.env fallback, which would expose
                // plaintext credentials in exchange for a broken ciphertext.
                console.error(
                    `[VaultService] Decryption failed for key '${normalizedKey}' (org '${orgId}'). ` +
                    `The master key may have been rotated. Re-save the secret to fix this. ` +
                    `Refusing env fallback — returning null.`,
                );
                return null;
            }
        }

        const org = await (this.db as any).organization.findFirst({
            where: { id: orgId },
            select: { domain: true },
        });

        const allowGlobalProviderKeys =
            (process.env.LENS_ALLOW_GLOBAL_PROVIDER_KEYS || 'false').trim().toLowerCase() === 'true'
            && this.isProviderSecretKey(normalizedKey);
        if (org?.domain === 'lens.com' || allowGlobalProviderKeys) {
            const fallback = process.env[normalizedKey]?.trim();
            if (fallback) {
                const source: TenantSecretSource = org?.domain === 'lens.com' ? 'default-org-env' : 'global-env';
                return {
                    value: fallback,
                    source,
                };
            }
        }

        return null;
    }

    async hasSecret(orgId: string, secretKey: string) {
        return Boolean(await this.resolveSecret(orgId, secretKey));
    }

    private encrypt(secretValue: string) {
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', this.resolveMasterKey(), iv);
        const cipherText = Buffer.concat([cipher.update(secretValue, 'utf8'), cipher.final()]);
        const authTag = cipher.getAuthTag();

        return {
            cipherText: cipherText.toString('base64'),
            iv: iv.toString('base64'),
            authTag: authTag.toString('base64'),
        };
    }

    private decrypt(input: { cipherText: string; iv: string; authTag: string }) {
        const decipher = createDecipheriv(
            'aes-256-gcm',
            this.resolveMasterKey(),
            Buffer.from(input.iv, 'base64'),
        );
        decipher.setAuthTag(Buffer.from(input.authTag, 'base64'));

        const plainText = Buffer.concat([
            decipher.update(Buffer.from(input.cipherText, 'base64')),
            decipher.final(),
        ]);

        return plainText.toString('utf8');
    }

    private resolveMasterKey() {
        const explicitVaultKey = process.env.LENS_SECRET_VAULT_KEY?.trim();
        if (!explicitVaultKey) {
            throw new AppError('LENS_SECRET_VAULT_KEY must be explicitly configured', 500);
        }

        return createHash('sha256')
            .update(`lens-secret-vault:v1:${explicitVaultKey}`)
            .digest();
    }

    private isProviderSecretKey(secretKey: string) {
        return PROVIDER_SECRET_KEYS.has(secretKey);
    }
}
