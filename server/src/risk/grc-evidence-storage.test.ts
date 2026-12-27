import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const scratchRoot = path.join('/tmp', `grc-evidence-store-test-${randomUUID()}`);
process.env.GRC_EVIDENCE_LOCAL_ROOT = scratchRoot;
delete process.env.GRC_EVIDENCE_BUCKET;

const { evidenceObjectKey, GrcEvidenceStorageService, hashBuffer } = await import('./grc-evidence-storage.js');

afterAll(async () => { await rm(scratchRoot, { recursive: true, force: true }); });

describe('evidenceObjectKey', () => {
    it('builds a content-addressable key from a valid sha256', () => {
        const hash = hashBuffer(Buffer.from('hello world'));
        expect(evidenceObjectKey('org-1', hash)).toBe(`orgs/org-1/evidence/sha256/${hash}`);
    });

    it('rejects a malformed hash', () => {
        expect(() => evidenceObjectKey('org-1', 'not-a-hash')).toThrow(RangeError);
        expect(() => evidenceObjectKey('org-1', 'a'.repeat(63))).toThrow(RangeError);
        expect(() => evidenceObjectKey('org-1', 'A'.repeat(64))).toThrow(RangeError); // must be lowercase
    });

    it('rejects an org id that could escape the tenant prefix', () => {
        const hash = hashBuffer(Buffer.from('x'));
        expect(() => evidenceObjectKey('../other-org', hash)).toThrow();
        expect(() => evidenceObjectKey('org/1', hash)).toThrow();
    });
});

describe('GrcEvidenceStorageService — local dev mode (no GRC_EVIDENCE_BUCKET set)', () => {
    beforeAll(() => {
        expect(GrcEvidenceStorageService.isCloudBacked()).toBe(false);
    });

    it('createUploadTarget returns the fixed local upload endpoint, no pre-committed key required', async () => {
        const target = await GrcEvidenceStorageService.createUploadTarget('org-1');
        expect(target).toEqual({ mode: 'local', objectKey: null, uploadUrl: '/grc/evidence/upload', expiresAt: null });
    });

    it('writeLocalObject rejects content that does not match the claimed key, and never leaves a partial file', async () => {
        const body = Buffer.from('genuine evidence bytes');
        const wrongKey = evidenceObjectKey('org-1', hashBuffer(Buffer.from('different content')));
        await expect(GrcEvidenceStorageService.writeLocalObject(wrongKey, body)).rejects.toThrow(/does not match/);
        expect(await GrcEvidenceStorageService.objectExists(wrongKey)).toBe(false);
    });

    it('writeLocalObject persists content addressed by its own hash, then reads it back byte-identical', async () => {
        const body = Buffer.from('the quarterly access review export');
        const hash = hashBuffer(body);
        const key = evidenceObjectKey('org-2', hash);

        expect(await GrcEvidenceStorageService.objectExists(key)).toBe(false);
        await GrcEvidenceStorageService.writeLocalObject(key, body);
        expect(await GrcEvidenceStorageService.objectExists(key)).toBe(true);

        const readBack = await GrcEvidenceStorageService.readLocalObjectBuffer(key);
        expect(readBack.equals(body)).toBe(true);
    });

    it('re-uploading identical bytes under the same key is idempotent, not an overwrite of different content', async () => {
        const body = Buffer.from('idempotent artifact');
        const key = evidenceObjectKey('org-3', hashBuffer(body));
        await GrcEvidenceStorageService.writeLocalObject(key, body);
        await expect(GrcEvidenceStorageService.writeLocalObject(key, body)).resolves.not.toThrow();
        expect((await GrcEvidenceStorageService.readLocalObjectBuffer(key)).equals(body)).toBe(true);
    });

    it('two different orgs uploading the same bytes get distinct, non-colliding keys', async () => {
        const body = Buffer.from('shared template text');
        const hash = hashBuffer(body);
        const keyA = evidenceObjectKey('org-a', hash);
        const keyB = evidenceObjectKey('org-b', hash);
        expect(keyA).not.toBe(keyB);
        await GrcEvidenceStorageService.writeLocalObject(keyA, body);
        expect(await GrcEvidenceStorageService.objectExists(keyB)).toBe(false);
    });
});
