import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    teamCount: vi.fn(),
    projectCount: vi.fn(),
    userFindUnique: vi.fn(),
    transaction: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
    default: {
        team: { count: mocks.teamCount },
        project: { count: mocks.projectCount },
        user: { findUnique: mocks.userFindUnique },
        $transaction: mocks.transaction,
    },
}));

const { UserService } = await import('./user.service.js');

describe('user mapping scope', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.teamCount.mockResolvedValue(1);
        mocks.projectCount.mockResolvedValue(1);
    });

    it('rejects a Cluster mapping outside the target user Hub', async () => {
        mocks.teamCount.mockResolvedValue(0);

        await expect(UserService.updateUser('user-1', 'org-1', {
            teamMappings: [{ teamId: 'foreign-cluster', isReviewer: true }],
        })).rejects.toMatchObject({
            message: 'Project and Cluster mappings must belong to the user Hub',
            statusCode: 400,
        });

        expect(mocks.teamCount).toHaveBeenCalledWith({
            where: { id: { in: ['foreign-cluster'] }, orgId: 'org-1' },
        });
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it('rejects a Project mapping outside the target user Hub', async () => {
        mocks.projectCount.mockResolvedValue(0);

        await expect(UserService.updateUser('user-1', 'org-1', {
            projectIds: ['foreign-project'],
        })).rejects.toMatchObject({
            message: 'Project and Cluster mappings must belong to the user Hub',
            statusCode: 400,
        });

        expect(mocks.projectCount).toHaveBeenCalledWith({
            where: { id: { in: ['foreign-project'] }, orgId: 'org-1' },
        });
        expect(mocks.transaction).not.toHaveBeenCalled();
    });
});
