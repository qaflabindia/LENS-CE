import { createSign, randomUUID } from 'node:crypto';
import prisma from '../lib/prisma.js';
import { lixedinProjectionService } from './lixedin-projection.service.js';

// ── Config ────────────────────────────────────────────────────────────────

const LIXEDIN_API_URL   = process.env.LIXEDIN_API_URL   ?? 'http://localhost:4001';
const TENANT_DID        = process.env.LIXEDIN_TENANT_DID ?? 'did:lens:sovereign:tenant';
const PRIVATE_KEY_PEM   = (process.env.LIXEDIN_PRIVATE_KEY_PEM ?? '')
    .trim()
    .replace(/^"(.*)"$/s, '$1')
    .replace(/^'(.*)'$/s, '$1')
    .replace(/\\n/g, '\n')
    .trim();

interface LixedinIngestResult {
    handle: string;
    packageId: string;
}

interface LixedinIngestResponse {
    data?: {
        handle?: unknown;
        packageId?: unknown;
    };
}

// ── Canonical JSON (sorted keys, excludes `signature`) ────────────────────

function canonicalJson(obj: Record<string, unknown>): string {
    const replacer = (val: unknown): unknown => {
        // Date objects have no own enumerable keys — must convert to ISO string
        // before the generic object branch would serialize them as {}.
        if (val instanceof Date) return val.toISOString();
        if (Array.isArray(val)) return val.map(replacer);
        if (val !== null && typeof val === 'object') {
            const sorted: Record<string, unknown> = {};
            for (const key of Object.keys(val as object).sort()) {
                if (key === 'signature') continue;
                sorted[key] = replacer((val as Record<string, unknown>)[key]);
            }
            return sorted;
        }
        return val;
    };
    return JSON.stringify(replacer(obj));
}

function signRS256(payload: Record<string, unknown>): string {
    if (!PRIVATE_KEY_PEM) {
        console.warn('[LixedinPublisher] LIXEDIN_PRIVATE_KEY_PEM not set — skipping signature');
        return 'unsigned';
    }
    const canonical = canonicalJson(payload);
    const signer = createSign('SHA256');
    signer.update(canonical, 'utf8');
    return signer.sign(PRIVATE_KEY_PEM, 'base64url');
}

async function parseIngestResult(res: Response, label: string): Promise<LixedinIngestResult> {
    if (!res.ok) {
        const body = await res.text();
        throw new Error(`${label} failed ${res.status}: ${body}`);
    }

    const body = await res.json() as LixedinIngestResponse;
    const handle = body.data?.handle;
    const packageId = body.data?.packageId;
    if (typeof handle !== 'string' || typeof packageId !== 'string') {
        throw new Error(`${label} returned an invalid response`);
    }
    return { handle, packageId };
}

// ── Publisher ─────────────────────────────────────────────────────────────

export class LixedinPublisherService {

    async publishHumanProfile(pioDid: string): Promise<{ packageId: string }> {
        const payload = await lixedinProjectionService.buildHumanPayload(pioDid);
        if (!payload) throw new Error(`PIO not found: ${pioDid}`);

        const pio = await prisma.professionalIdentityObject.findUnique({
            where: { did: pioDid },
            select: { exchangeHandle: true, profileDltHash: true, profileDltAnchorTxId: true },
        });
        if (!pio?.exchangeHandle) throw new Error(`No exchangeHandle for PIO ${pioDid}`);

        const packageId = randomUUID();
        const nonce     = randomUUID();
        const issuedAt  = new Date().toISOString();

        const pkg: Record<string, unknown> = {
            schemaVersion: '1.0',
            packageId,
            eventType: 'HUMAN_PROFILE_PUBLISH',
            sourceTenantDid: TENANT_DID,
            subjectDid: pioDid,
            subjectType: 'HUMAN',
            proposedHandle: pio.exchangeHandle,
            publicPayload: payload,
            dltProof: pio.profileDltHash
                ? { hash: pio.profileDltHash, chainId: 'lens-fabric', blockNumber: 0, anchoredAt: issuedAt }
                : null,
            issuedAt,
            nonce,
            signature: '',
        };

        pkg.signature = signRS256(pkg);

        const res = await fetch(`${LIXEDIN_API_URL}/api/ingest/v1/human-profile`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(pkg),
        });

        const result = await parseIngestResult(res, 'Lixedin ingest');
        await prisma.professionalIdentityObject.update({
            where: { did: pioDid },
            data: { exchangeHandle: result.handle },
        });

        return { packageId: result.packageId };
    }

    async updateHumanProfile(pioDid: string): Promise<{ packageId: string }> {
        // Same as publish but eventType UPDATE — Lixedin upserts on subjectDid
        const payload = await lixedinProjectionService.buildHumanPayload(pioDid);
        if (!payload) throw new Error(`PIO not found: ${pioDid}`);

        const pio = await prisma.professionalIdentityObject.findUnique({
            where: { did: pioDid },
            select: { exchangeHandle: true, profileDltHash: true, profileDltAnchorTxId: true },
        });
        if (!pio?.exchangeHandle) throw new Error(`No exchangeHandle for PIO ${pioDid}`);

        const packageId = randomUUID();
        const nonce     = randomUUID();
        const issuedAt  = new Date().toISOString();

        const pkg: Record<string, unknown> = {
            schemaVersion: '1.0',
            packageId,
            eventType: 'HUMAN_PROFILE_UPDATE',
            sourceTenantDid: TENANT_DID,
            subjectDid: pioDid,
            subjectType: 'HUMAN',
            proposedHandle: pio.exchangeHandle,
            publicPayload: payload,
            dltProof: pio.profileDltHash
                ? { hash: pio.profileDltHash, chainId: 'lens-fabric', blockNumber: 0, anchoredAt: issuedAt }
                : null,
            issuedAt,
            nonce,
            signature: '',
        };

        pkg.signature = signRS256(pkg);

        const res = await fetch(`${LIXEDIN_API_URL}/api/ingest/v1/human-profile`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(pkg),
        });

        const result = await parseIngestResult(res, 'Lixedin ingest');
        await prisma.professionalIdentityObject.update({
            where: { did: pioDid },
            data: { exchangeHandle: result.handle },
        });

        return { packageId: result.packageId };
    }

    async publishAgentProfile(subjectDid: string): Promise<{ packageId: string }> {
        return this.sendAgentProfile(subjectDid, 'AGENT_PROFILE_PUBLISH');
    }

    async updateAgentProfile(subjectDid: string): Promise<{ packageId: string }> {
        return this.sendAgentProfile(subjectDid, 'AGENT_PROFILE_UPDATE');
    }

    private async sendAgentProfile(
        subjectDid: string,
        eventType: 'AGENT_PROFILE_PUBLISH' | 'AGENT_PROFILE_UPDATE',
    ): Promise<{ packageId: string }> {
        const payload = await lixedinProjectionService.buildPersonaPayload(subjectDid);
        if (!payload) throw new Error(`Persona Passport not found: ${subjectDid}`);

        const profile = await prisma.agenticPersonaProfile.findUnique({
            where: { did: subjectDid },
            select: { lixedinHandle: true, profileDltHash: true, profileDltAnchorTxId: true },
        });
        if (!profile?.lixedinHandle) throw new Error(`No lixedinHandle for Persona ${subjectDid}`);

        const packageId = randomUUID();
        const nonce     = randomUUID();
        const issuedAt  = new Date().toISOString();

        const pkg: Record<string, unknown> = {
            schemaVersion: '1.0',
            packageId,
            eventType,
            sourceTenantDid: TENANT_DID,
            subjectDid,
            subjectType: 'PERSONA',
            proposedHandle: profile.lixedinHandle,
            publicPayload: payload,
            dltProof: profile.profileDltHash
                ? { hash: profile.profileDltHash, chainId: 'lens-fabric', blockNumber: 0, anchoredAt: issuedAt }
                : null,
            issuedAt,
            nonce,
            signature: '',
        };

        pkg.signature = signRS256(pkg);

        const res = await fetch(`${LIXEDIN_API_URL}/api/ingest/v1/agent-profile`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(pkg),
        });

        const result = await parseIngestResult(res, 'Lixedin agent ingest');
        await prisma.agenticPersonaProfile.update({
            where: { did: subjectDid },
            data: { lixedinHandle: result.handle },
        });

        return { packageId: result.packageId };
    }

    async unpublishProfile(pioDid: string, reason: 'OWNER_REQUEST' | 'TENANT_UNPUBLISH' = 'OWNER_REQUEST'): Promise<void> {
        const packageId = randomUUID();
        const nonce     = randomUUID();
        const issuedAt  = new Date().toISOString();

        const pkg: Record<string, unknown> = {
            packageId,
            sourceTenantDid: TENANT_DID,
            subjectDid: pioDid,
            reason,
            issuedAt,
            nonce,
            signature: '',
        };

        pkg.signature = signRS256(pkg);

        const res = await fetch(`${LIXEDIN_API_URL}/api/ingest/v1/unpublish`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(pkg),
        });

        if (!res.ok) {
            const body = await res.text();
            throw new Error(`Lixedin unpublish failed ${res.status}: ${body}`);
        }
    }
}

export const lixedinPublisherService = new LixedinPublisherService();
