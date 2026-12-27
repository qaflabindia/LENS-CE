import prisma from '../src/lib/prisma.js';
import { TenantSecretVaultService } from '../src/services/tenant-secret-vault.service.js';
import { defaultProviderAuthReference } from '../src/utils/provider-auth.js';
import { AGENT_PROVIDER_CATALOG } from '../src/agents/constants.js';

type ProviderProfileLike = {
    providerKind?: string | null;
    authReference?: string | null;
};

function normalizeRef(value: unknown): string | null {
    const normalized = String(value || '').trim();
    return normalized ? normalized : null;
}

async function main() {
    const orgIdInput = process.env.LENS_SYNC_ORG_ID?.trim() || '';
    const orgDomainInput = process.env.LENS_SYNC_ORG_DOMAIN?.trim() || 'lens.com';

    const org = orgIdInput
        ? await (prisma as any).organization.findFirst({
            where: { id: orgIdInput },
            select: { id: true, domain: true },
        })
        : await (prisma as any).organization.findFirst({
            where: { domain: orgDomainInput },
            select: { id: true, domain: true },
        });

    if (!org?.id) {
        process.stdout.write(JSON.stringify({
            ok: false,
            error: 'ORG_NOT_FOUND',
            orgId: orgIdInput || null,
            domain: orgDomainInput,
        }));
        return;
    }

    const providerProfiles: ProviderProfileLike[] = await (prisma as any).providerProfile.findMany({
        where: {
            orgId: org.id,
            isActive: true,
        },
        select: {
            providerKind: true,
            authReference: true,
        },
    });

    const referenceSet = new Set<string>([
        ...AGENT_PROVIDER_CATALOG.map((provider) => provider.defaultSecretReference),
        'AWS_ACCESS_KEY_ID',
        'AWS_SECRET_ACCESS_KEY',
        'AWS_SESSION_TOKEN',
        'AWS_REGION',
    ]);

    for (const profile of providerProfiles) {
        const explicit = normalizeRef(profile.authReference);
        if (explicit) {
            referenceSet.add(explicit);
            continue;
        }

        const fallback = normalizeRef(defaultProviderAuthReference(profile.providerKind || undefined));
        if (fallback) {
            referenceSet.add(fallback);
        }
    }

    const vault = new TenantSecretVaultService(prisma as any);
    const secrets: Record<string, string> = {};
    const resolvedKeys: string[] = [];

    for (const reference of Array.from(referenceSet.values())) {
        const resolved = await vault.resolveSecret(org.id, reference);
        const value = resolved?.value?.trim();
        if (!value) {
            continue;
        }

        secrets[reference] = Buffer.from(value, 'utf8').toString('base64');
        resolvedKeys.push(reference);
    }

    process.stdout.write(JSON.stringify({
        ok: true,
        orgId: org.id,
        domain: org.domain || null,
        providerProfileCount: providerProfiles.length,
        resolvedKeyCount: resolvedKeys.length,
        resolvedKeys,
        secrets,
    }));
}

main()
    .catch(async (error) => {
        process.stdout.write(JSON.stringify({
            ok: false,
            error: 'UNEXPECTED_ERROR',
            message: error instanceof Error ? error.message : String(error),
        }));
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
