import { PostStatus, UserRole } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    internalPostFindFirst: vi.fn(),
    internalPostUpdate: vi.fn(),
    corporateProfileFindFirst: vi.fn(),
    targetProfileFindFirst: vi.fn(),
    connectionUpsert: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
    default: {
        internalPost: {
            findFirst: mocks.internalPostFindFirst,
            update: mocks.internalPostUpdate,
        },
        corporateProfile: {
            findFirst: mocks.corporateProfileFindFirst,
        },
        professionalIdentityObject: {
            findFirst: mocks.targetProfileFindFirst,
        },
        pIOConnection: {
            upsert: mocks.connectionUpsert,
        },
    },
}));

vi.mock('./lixedin-outbox.service.js', () => ({
    lixedinOutboxService: {
        enqueueUpdateIfPublished: vi.fn(),
    },
}));

const { lixProfileService } = await import('./lix-profile.service.js');

const sovereign = {
    id: 'sovereign-1',
    orgId: 'org-1',
    role: UserRole.SOVEREIGN_ADMIN,
};

describe('LIX resource permission boundaries', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('does not update an internal post outside the Hub in the route', async () => {
        mocks.internalPostFindFirst.mockResolvedValue(null);

        await expect(lixProfileService.updateInternalPost(
            sovereign,
            'org-1',
            'post-from-org-2',
            { title: 'Changed' },
        )).rejects.toThrow('Internal post not found');

        expect(mocks.internalPostFindFirst).toHaveBeenCalledWith({
            where: { id: 'post-from-org-2', orgId: 'org-1' },
        });
        expect(mocks.internalPostUpdate).not.toHaveBeenCalled();
    });

    it('cancels only a post resolved inside the active Hub', async () => {
        mocks.internalPostFindFirst.mockResolvedValue({
            id: 'post-1',
            orgId: 'org-1',
        });
        mocks.internalPostUpdate.mockResolvedValue({
            id: 'post-1',
            status: PostStatus.CANCELLED,
        });

        await lixProfileService.cancelInternalPost(sovereign, 'org-1', 'post-1');

        expect(mocks.internalPostUpdate).toHaveBeenCalledWith({
            where: { id: 'post-1' },
            data: { status: PostStatus.CANCELLED },
        });
    });

    it('does not let Sovereign alumni reads escape the active Hub', async () => {
        mocks.corporateProfileFindFirst.mockResolvedValue(null);

        await expect(lixProfileService.listAlumniMembers(
            sovereign,
            'did:lens:org:org-2',
        )).rejects.toThrow('not found in this tenant');

        expect(mocks.corporateProfileFindFirst).toHaveBeenCalledWith({
            where: {
                orgDid: 'did:lens:org:org-2',
                orgId: 'org-1',
            },
            select: { id: true },
        });
    });

    it('allows connection requests only to published profiles', async () => {
        const service = lixProfileService as unknown as {
            ensureLensProfile: (orgId: string, userId: string) => Promise<{ did: string }>;
            requestConnection: typeof lixProfileService.requestConnection;
        };
        const originalEnsure = service.ensureLensProfile;
        service.ensureLensProfile = vi.fn(async () => ({ did: 'did:lens:user:requester' }));
        mocks.targetProfileFindFirst.mockResolvedValue(null);

        try {
            await expect(service.requestConnection(
                { id: 'requester-1', orgId: 'org-1', role: UserRole.DOER },
                'did:lens:user:private',
            )).rejects.toThrow('Target LENS Profile not found');
        } finally {
            service.ensureLensProfile = originalEnsure;
        }

        expect(mocks.targetProfileFindFirst).toHaveBeenCalledWith({
            where: {
                did: 'did:lens:user:private',
                publishedToExchange: true,
            },
        });
        expect(mocks.connectionUpsert).not.toHaveBeenCalled();
    });
});
