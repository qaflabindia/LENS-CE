import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
    const tx = {
        professionalIdentityObject: { update: vi.fn() },
        educationRecord: { deleteMany: vi.fn(), createMany: vi.fn() },
        certificationRecord: { deleteMany: vi.fn(), createMany: vi.fn() },
        projectRecord: { deleteMany: vi.fn(), createMany: vi.fn() },
        languageRecord: { deleteMany: vi.fn(), createMany: vi.fn() },
        onlineProfileRecord: { deleteMany: vi.fn(), createMany: vi.fn() },
        serviceRecord: { deleteMany: vi.fn(), createMany: vi.fn() },
        workSampleRecord: { deleteMany: vi.fn(), createMany: vi.fn() },
        iTSkillRecord: { deleteMany: vi.fn(), createMany: vi.fn() },
    };
    return {
        findFirst: vi.fn(),
        transaction: vi.fn(),
        enqueueUpdateIfPublished: vi.fn(),
        tx,
    };
});

vi.mock('../lib/prisma.js', () => ({
    default: {
        professionalIdentityObject: {
            findFirst: mocks.findFirst,
        },
        $transaction: mocks.transaction,
    },
}));

vi.mock('./lixedin-outbox.service.js', () => ({
    lixedinOutboxService: {
        enqueueUpdateIfPublished: mocks.enqueueUpdateIfPublished,
    },
}));

const { lixedinPublicSyncService } = await import('./lixedin-public-sync.service.js');

describe('LixedIn public exchange reverse sync', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.findFirst.mockResolvedValue({
            did: 'did:lens:user:public',
            orgId: 'tenant-1',
            profileNonce: 'nonce-1',
            displayName: 'Existing User',
            headline: 'Existing headline',
            location: 'Chennai',
            about: 'Existing about',
            visibilitySettings: { profile: 'exchange' },
        });
        mocks.transaction.mockImplementation(async (callback: (tx: typeof mocks.tx) => Promise<void>) => callback(mocks.tx));
    });

    it('applies a public profile patch to the canonical PIO and republishes', async () => {
        await lixedinPublicSyncService.apply({
            eventId: 'evt-1',
            eventType: 'PROFILE_UPDATE',
            source: 'LIXEDIN_PUBLIC_EXCHANGE',
            subjectDid: 'did:lens:user:public',
            exchangeHandle: 'existing-user',
            actorProfileId: 'public-profile-1',
            issuedAt: new Date().toISOString(),
            profile: {
                displayName: 'Updated User',
                tagline: null,
                headline: null,
                summary: 'Updated public about.',
                location: 'Bengaluru',
                openToWork: true,
            },
        });

        expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({
            where: {
                did: 'did:lens:user:public',
                exchangeHandle: 'existing-user',
                publishedToExchange: true,
            },
        }));
        expect(mocks.tx.professionalIdentityObject.update).toHaveBeenCalledWith({
            where: { did: 'did:lens:user:public' },
            data: expect.objectContaining({
                displayName: 'Updated User',
                headline: undefined,
                about: 'Updated public about.',
                location: 'Bengaluru',
                openToWork: true,
                profileDltHash: expect.any(String),
                profileDltAnchorTxId: expect.stringContaining('gasti:profile:'),
            }),
        });
        expect(mocks.enqueueUpdateIfPublished).toHaveBeenCalledWith('did:lens:user:public');
    });

    it('replaces owner-maintained section tables from public section edits', async () => {
        await lixedinPublicSyncService.apply({
            eventId: 'evt-2',
            eventType: 'SECTION_UPSERT',
            source: 'LIXEDIN_PUBLIC_EXCHANGE',
            subjectDid: 'did:lens:user:public',
            exchangeHandle: 'existing-user',
            actorProfileId: 'public-profile-1',
            issuedAt: new Date().toISOString(),
            section: {
                sectionType: 'ONLINE_PROFILES',
                data: {
                    items: [
                        { platform: 'GitHub', profileName: 'updated-user', url: 'https://github.com/updated-user' },
                    ],
                },
            },
        });

        expect(mocks.tx.onlineProfileRecord.deleteMany).toHaveBeenCalledWith({
            where: { pioDid: 'did:lens:user:public' },
        });
        expect(mocks.tx.onlineProfileRecord.createMany).toHaveBeenCalledWith({
            data: [{
                pioDid: 'did:lens:user:public',
                orgId: 'tenant-1',
                platform: 'GitHub',
                profileName: 'updated-user',
                url: 'https://github.com/updated-user',
                displayOrder: 0,
            }],
        });
        expect(mocks.enqueueUpdateIfPublished).toHaveBeenCalledWith('did:lens:user:public');
    });
});
