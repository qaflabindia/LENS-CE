import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TenantSecretVaultService } from './tenant-secret-vault.service.js';

const createDb = () => {
    const vaultEntries = new Map<string, { orgId: string; secretKey: string; cipherText: string; iv: string; authTag: string; createdById?: string | null }>();
    const orgs = new Map<string, { id: string; domain: string }>([
        ['org-default', { id: 'org-default', domain: 'lens.com' }],
        ['org-tenant', { id: 'org-tenant', domain: 'acme.example' }],
    ]);

    return {
        tenantSecretVaultEntry: {
            upsert: async ({ where, create, update }: any) => {
                const key = `${where.orgId_secretKey.orgId}:${where.orgId_secretKey.secretKey}`;
                const next = vaultEntries.has(key)
                    ? { ...vaultEntries.get(key)!, ...update, orgId: where.orgId_secretKey.orgId, secretKey: where.orgId_secretKey.secretKey }
                    : create;
                vaultEntries.set(key, next);
                return { id: key, ...next };
            },
            findFirst: async ({ where }: any) => {
                const key = `${where.orgId}:${where.secretKey}`;
                const value = vaultEntries.get(key);
                return value ? { id: key, ...value } : null;
            },
        },
        organization: {
            findFirst: async ({ where }: any) => orgs.get(where.id) || null,
        },
    };
};

describe('TenantSecretVaultService', () => {
    const clearSecretEnv = () => {
        delete process.env.LENS_SECRET_VAULT_KEY;
        delete process.env.LENS_ALLOW_GLOBAL_PROVIDER_KEYS;
        delete process.env.JWT_SECRET;
        delete process.env.ANTHROPIC_API_KEY;
        delete process.env.LENS_GATEWAY_TOKEN;
    };

    beforeEach(clearSecretEnv);
    afterEach(clearSecretEnv);

    it('encrypts tenant secrets and resolves them only inside the same org scope', async () => {
        process.env.LENS_SECRET_VAULT_KEY = 'vault-master-key';
        const db = createDb();
        const service = new TenantSecretVaultService(db as any);

        const stored = await service.upsertSecret('org-tenant', 'ANTHROPIC_API_KEY', 'tenant-secret-value', 'user-1');
        const resolved = await service.resolveSecret('org-tenant', 'ANTHROPIC_API_KEY');
        const foreign = await service.resolveSecret('org-default', 'ANTHROPIC_API_KEY');

        expect(stored.cipherText).not.toBe('tenant-secret-value');
        expect(stored.iv).toBeTruthy();
        expect(stored.authTag).toBeTruthy();
        expect(resolved).toEqual({
            value: 'tenant-secret-value',
            source: 'tenant-vault',
        });
        expect(foreign).toBeNull();
    });

    it('falls back to env-backed default credentials only for the lens.com org', async () => {
        process.env.LENS_SECRET_VAULT_KEY = 'vault-master-key';
        process.env.ANTHROPIC_API_KEY = 'default-lens-key';
        const db = createDb();
        const service = new TenantSecretVaultService(db as any);

        const defaultOrgSecret = await service.resolveSecret('org-default', 'ANTHROPIC_API_KEY');
        const tenantSecret = await service.resolveSecret('org-tenant', 'ANTHROPIC_API_KEY');

        expect(defaultOrgSecret).toEqual({
            value: 'default-lens-key',
            source: 'default-org-env',
        });
        expect(tenantSecret).toBeNull();
    });

    it('allows explicit global provider key fallback for non-default tenants', async () => {
        process.env.LENS_SECRET_VAULT_KEY = 'vault-master-key';
        process.env.LENS_ALLOW_GLOBAL_PROVIDER_KEYS = 'true';
        process.env.ANTHROPIC_API_KEY = 'shared-platform-key';
        const db = createDb();
        const service = new TenantSecretVaultService(db as any);

        const tenantSecret = await service.resolveSecret('org-tenant', 'ANTHROPIC_API_KEY');

        expect(tenantSecret).toEqual({
            value: 'shared-platform-key',
            source: 'global-env',
        });
    });

    it('does not use the global provider fallback for non-provider control tokens', async () => {
        process.env.LENS_SECRET_VAULT_KEY = 'vault-master-key';
        process.env.LENS_ALLOW_GLOBAL_PROVIDER_KEYS = 'true';
        process.env.LENS_GATEWAY_TOKEN = 'shared-gateway-token';
        const db = createDb();
        const service = new TenantSecretVaultService(db as any);

        const tenantSecret = await service.resolveSecret('org-tenant', 'LENS_GATEWAY_TOKEN');

        expect(tenantSecret).toBeNull();
    });

    it('returns null and logs an error when a vault entry cannot be decrypted (master key rotated)', async () => {
        // S1-B: decryption failure now hard-fails (returns null + console.error) instead of
        // silently falling through to the process.env fallback. This prevents a rotated key
        // from degrading to plaintext credential exposure.
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const db = createDb();
        const service = new TenantSecretVaultService(db as any);

        process.env.LENS_SECRET_VAULT_KEY = 'old-vault-master-key';
        await service.upsertSecret('org-tenant', 'ANTHROPIC_API_KEY', 'stale-secret-value', 'user-1');

        process.env.LENS_SECRET_VAULT_KEY = 'new-vault-master-key';
        const resolved = await service.resolveSecret('org-tenant', 'ANTHROPIC_API_KEY');

        expect(resolved).toBeNull();
        expect(error).toHaveBeenCalledWith(expect.stringContaining('Decryption failed'));

        error.mockRestore();
    });
});
