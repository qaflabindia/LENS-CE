import type { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    getUserById: vi.fn(),
    updateUser: vi.fn(),
}));

vi.mock('../services/user.service.js', () => ({
    UserService: {
        getUserById: mocks.getUserById,
        updateUser: mocks.updateUser,
    },
}));

const { updateUser } = await import('./user.controller.js');

function request(body: Record<string, unknown>) {
    return {
        body,
        params: { id: 'user-1' },
        user: { id: 'admin-1', orgId: 'org-1', role: 'ADMIN' },
    } as unknown as Request;
}

function response() {
    const res = {
        status: vi.fn(),
        json: vi.fn(),
    } as unknown as Response;
    vi.mocked(res.status).mockReturnValue(res);
    return res;
}

describe('user update controller', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.getUserById.mockResolvedValue({ id: 'user-1', orgId: 'org-1' });
        mocks.updateUser.mockResolvedValue({ id: 'user-1', orgId: 'org-1' });
    });

    it('normalizes and dispatches the full edit contract in the requester Hub', async () => {
        const res = response();
        const next = vi.fn() as NextFunction;

        await updateUser(request({
            firstName: ' Ada ',
            lastName: ' Lovelace ',
            email: ' ADA@EXAMPLE.COM ',
            phone: ' ',
            role: 'REVIEWER',
            emailVerified: true,
            phoneVerified: false,
            verificationRequired: true,
            isActive: true,
            projectIds: ['project-1'],
            teamMappings: [{ teamId: 'cluster-1', isReviewer: true }],
        }), res, next);

        expect(mocks.updateUser).toHaveBeenCalledWith('user-1', 'org-1', {
            firstName: 'Ada',
            lastName: 'Lovelace',
            email: 'ada@example.com',
            phone: null,
            role: 'REVIEWER',
            emailVerified: true,
            phoneVerified: false,
            verificationRequired: true,
            isActive: true,
            projectIds: ['project-1'],
            teamMappings: [{ teamId: 'cluster-1', isReviewer: true }],
        });
        expect(res.status).toHaveBeenCalledWith(200);
        expect(next).not.toHaveBeenCalled();
    });

    it('rejects unknown mass-assignment fields', async () => {
        const res = response();
        const next = vi.fn() as NextFunction;

        await updateUser(request({
            firstName: 'Ada',
            orgId: 'org-2',
            passwordHash: 'injected',
        }), res, next);

        expect(mocks.updateUser).not.toHaveBeenCalled();
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    });

    it('rejects duplicate Project and Cluster mappings', async () => {
        const res = response();
        const next = vi.fn() as NextFunction;

        await updateUser(request({
            projectIds: ['project-1', 'project-1'],
            teamMappings: [
                { teamId: 'cluster-1', isReviewer: false },
                { teamId: 'cluster-1', isReviewer: true },
            ],
        }), res, next);

        expect(mocks.updateUser).not.toHaveBeenCalled();
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    });
});
