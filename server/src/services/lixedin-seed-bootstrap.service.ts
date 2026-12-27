import { createPublicKey } from 'node:crypto';
import { createRequire } from 'node:module';
import prisma from '../lib/prisma.js';
import { lixedinOutboxService } from './lixedin-outbox.service.js';

const LIXEDIN_TENANT_DID = process.env.LIXEDIN_TENANT_DID ?? 'did:lens:sovereign:tenant';
const LIXEDIN_TRUSTED_SCOPES = [
    'HUMAN_PROFILE_PUBLISH',
    'HUMAN_PROFILE_UPDATE',
    'AGENT_PROFILE_PUBLISH',
    'AGENT_PROFILE_UPDATE',
    'UNPUBLISH',
];

interface PgClientLike {
    connect(): Promise<void>;
    query(sql: string, params?: readonly unknown[]): Promise<{ rowCount: number | null }>;
    end(): Promise<void>;
}

interface PgModuleLike {
    Client: new (config: { connectionString: string }) => PgClientLike;
}

interface SeedReadinessOptions {
    publisherName: string;
    drainOutbox?: boolean;
}

const normalizePem = (value: string) => value
    .trim()
    .replace(/^"(.*)"$/s, '$1')
    .replace(/^'(.*)'$/s, '$1')
    .replace(/\\n/g, '\n')
    .trim();

const lixedinDatabaseUrl = () => {
    if (process.env.LIXEDIN_DATABASE_URL) return process.env.LIXEDIN_DATABASE_URL;
    if ((process.env.LIXEDIN_API_URL ?? '').includes('lixedin_api')) {
        return 'postgresql://lixedin:lixedin@lixedin_postgres:5432/lixedin_db';
    }
    return 'postgresql://lixedin:lixedin@localhost:5434/lixedin_db';
};

const loadPg = (): PgModuleLike => {
    const require = createRequire(import.meta.url);
    const mod = require('pg') as unknown as PgModuleLike;
    return mod;
};

export async function ensureLixedinSeedReadiness(options: SeedReadinessOptions) {
    const trusted = await ensureLixedinTrustedPublisher(options.publisherName);
    if (!trusted) return { trusted: false, recoveredOutboxRows: 0 };

    const recoveredOutboxRows = await recoverLixedinOutboxDrift();
    if (options.drainOutbox) {
        await lixedinOutboxService.drain();
    }

    return { trusted: true, recoveredOutboxRows };
}

async function ensureLixedinTrustedPublisher(publisherName: string): Promise<boolean> {
    const privateKeyPem = process.env.LIXEDIN_PRIVATE_KEY_PEM;
    if (!privateKeyPem) {
        console.warn('⚠️ LIXEDIN_PRIVATE_KEY_PEM is not set; skipping Lixedin publisher bootstrap.');
        return false;
    }

    const publicKeyPem = createPublicKey(normalizePem(privateKeyPem)).export({
        type: 'spki',
        format: 'pem',
    }).toString();

    const { Client } = loadPg();
    const client = new Client({ connectionString: lixedinDatabaseUrl() });
    await client.connect();
    try {
        await client.query(
            `
            INSERT INTO trusted_publishers (
                id,
                "tenantDid",
                name,
                "publicKeyPem",
                status,
                "trustedScopes"
            )
            VALUES (
                'lens-sovereign-tenant',
                $1,
                $2,
                $3,
                'ACTIVE',
                $4
            )
            ON CONFLICT ("tenantDid") DO UPDATE SET
                name = EXCLUDED.name,
                "publicKeyPem" = EXCLUDED."publicKeyPem",
                status = 'ACTIVE',
                "trustedScopes" = EXCLUDED."trustedScopes"
            `,
            [LIXEDIN_TENANT_DID, publisherName, publicKeyPem, LIXEDIN_TRUSTED_SCOPES],
        );
        console.log(`  ✓ Lixedin trusted publisher ensured: ${LIXEDIN_TENANT_DID}`);
        return true;
    } finally {
        await client.end();
    }
}

async function recoverLixedinOutboxDrift() {
    const result = await prisma.lixedinPublicationOutbox.updateMany({
        where: {
            status: 'FAILED',
            OR: [
                { lastError: { contains: 'Unknown or inactive publisher' } },
                { lastError: { contains: 'Invalid package signature' } },
                { lastError: { contains: 'Publisher is not authorised for event type' } },
            ],
        },
        data: {
            status: 'PENDING',
            retryCount: 0,
            lastError: null,
            scheduledAt: new Date(),
        },
    });

    if (result.count > 0) {
        console.log(`  ✓ Recovered ${result.count} Lixedin outbox row(s) after trust drift.`);
    }
    return result.count;
}
