import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Storage } from '@google-cloud/storage';

// Dual-mode object store for evidence artifacts (docs/risk-module-lens-adaptation.md
// §5, extended by the "Discuss" evidence-object-store design pass): GCS in
// production, local-disk fallback in dev — the same env-gated shape as the
// ledger's ENABLE_LEDGER_MOCK. Keys are content-addressable
// (orgs/<orgId>/evidence/sha256/<hash>): the key IS the artifact hash, so
// overwriting existing content under a stable identifier is structurally
// impossible. That's what makes governance-mode retention (not S3/GCS
// compliance-mode WORM) sufficient — tamper-evidence comes from the key
// scheme plus the ledger anchor, not from the storage provider's lock.

const LOCAL_EVIDENCE_ROOT = process.env.GRC_EVIDENCE_LOCAL_ROOT
    ? path.resolve(process.env.GRC_EVIDENCE_LOCAL_ROOT)
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../evidence-store');

const SIGNED_URL_TTL_MS = 5 * 60 * 1000;
const HASH_PATTERN = /^[a-f0-9]{64}$/;

function safeOrgSegment(orgId: string): string {
    const normalized = orgId.trim();
    if (!normalized || normalized.includes('/') || normalized.includes('\\') || normalized.includes('\0')) {
        throw new Error('Invalid organization id for evidence storage');
    }
    return normalized;
}

function assertValidHash(hash: string): void {
    if (!HASH_PATTERN.test(hash)) {
        throw new RangeError('artifact hash must be a lowercase 64-character sha256 hex digest');
    }
}

export function evidenceObjectKey(orgId: string, sha256: string): string {
    assertValidHash(sha256);
    return `orgs/${safeOrgSegment(orgId)}/evidence/sha256/${sha256}`;
}

function localObjectPath(key: string): string {
    return path.join(LOCAL_EVIDENCE_ROOT, key);
}

export interface UploadTarget {
    mode:      'gcs' | 'local';
    /** Set only in GCS mode, where the client pre-commits to the key before uploading. Local mode derives the key from the uploaded bytes server-side. */
    objectKey: string | null;
    /** GCS mode: a signed PUT URL the client uploads to directly. Local mode: the fixed API endpoint the client PUTs the file body to. */
    uploadUrl: string;
    expiresAt: Date | null;
}

export interface DownloadTarget {
    mode:        'gcs';
    downloadUrl: string;
    expiresAt:   Date;
}

// Local mode has no signed-URL mechanism of its own — downloads are served by
// re-checking auth on every request and streaming bytes directly (see
// downloadEvidence / auditorDownloadEvidence in grc.controller.ts), not by
// minting a URL. createDownloadTarget below is GCS-only for that reason.
export const LOCAL_UPLOAD_ENDPOINT = '/grc/evidence/upload';

export class GrcEvidenceStorageService {
    private static gcsClient: Storage | null = null;

    static isCloudBacked(): boolean {
        return !!process.env.GRC_EVIDENCE_BUCKET;
    }

    private static bucket() {
        const bucketName = process.env.GRC_EVIDENCE_BUCKET;
        if (!bucketName) throw new Error('GRC_EVIDENCE_BUCKET is not set');
        if (!this.gcsClient) this.gcsClient = new Storage();
        return this.gcsClient.bucket(bucketName);
    }

    /**
     * Mint an upload target. GCS mode requires the caller to already know the
     * artifact's sha256 (client-hashed before upload) so it can pre-commit to
     * the content-addressable key; local mode has no such requirement — the
     * server computes the hash from the bytes it receives at the fixed
     * endpoint and returns the resulting key from that call instead.
     * Content-addressing makes uploading the same hash twice idempotent,
     * never an overwrite of different bytes under one key.
     */
    static async createUploadTarget(orgId: string, sha256?: string, contentType?: string): Promise<UploadTarget> {
        if (this.isCloudBacked()) {
            if (!sha256) throw new RangeError('sha256 is required to mint a cloud upload target');
            const objectKey = evidenceObjectKey(orgId, sha256);
            const expiresAt = new Date(Date.now() + SIGNED_URL_TTL_MS);
            const [uploadUrl] = await this.bucket().file(objectKey).getSignedUrl({
                version: 'v4',
                action:  'write',
                expires: expiresAt,
                contentType,
            });
            return { mode: 'gcs', objectKey, uploadUrl, expiresAt };
        }
        return { mode: 'local', objectKey: null, uploadUrl: LOCAL_UPLOAD_ENDPOINT, expiresAt: null };
    }

    /** GCS mode only — callers on local mode should stream bytes directly instead (see the module doc comment above). */
    static async createDownloadTarget(objectKey: string): Promise<DownloadTarget> {
        const expiresAt = new Date(Date.now() + SIGNED_URL_TTL_MS);
        const [downloadUrl] = await this.bucket().file(objectKey).getSignedUrl({
            version: 'v4',
            action:  'read',
            expires: expiresAt,
        });
        return { mode: 'gcs', downloadUrl, expiresAt };
    }

    static async objectExists(objectKey: string): Promise<boolean> {
        if (this.isCloudBacked()) {
            const [exists] = await this.bucket().file(objectKey).exists();
            return exists;
        }
        return stat(localObjectPath(objectKey)).then(() => true).catch(() => false);
    }

    // ── Local-mode body handlers (used only when GRC_EVIDENCE_BUCKET is unset) ──

    /** Writes the uploaded body to disk, verifying it hashes to the key's claimed sha256 before committing. */
    static async writeLocalObject(objectKey: string, body: Buffer): Promise<void> {
        const actualHash = createHash('sha256').update(body).digest('hex');
        const claimedHash = objectKey.split('/sha256/')[1];
        if (actualHash !== claimedHash) {
            throw new Error(`Uploaded content hash ${actualHash} does not match the declared key ${claimedHash}`);
        }
        const target = localObjectPath(objectKey);
        await mkdir(path.dirname(target), { recursive: true });
        const tmpTarget = `${target}.part-${Date.now()}`;
        await writeFile(tmpTarget, body);
        await rename(tmpTarget, target).catch(async (err) => {
            await rm(tmpTarget, { force: true });
            throw err;
        });
    }

    static readLocalObjectStream(objectKey: string): NodeJS.ReadableStream {
        return createReadStream(localObjectPath(objectKey));
    }

    static async readLocalObjectBuffer(objectKey: string): Promise<Buffer> {
        return readFile(localObjectPath(objectKey));
    }
}

/** Test/tooling helper — sha256 of an in-memory buffer, same digest the upload path verifies against. */
export function hashBuffer(buffer: Buffer): string {
    return createHash('sha256').update(buffer).digest('hex');
}
