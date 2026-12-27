import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { createPairingCode, listDevices, updatePolicy } from './device-trust.controller.js';

const mocks = vi.hoisted(() => ({
    createPairingCode: vi.fn(),
    updatePolicy: vi.fn(),
    listDevices: vi.fn(),
    auditLog: vi.fn(),
}));

vi.mock('../services/device-trust.service.js', () => ({
    DeviceTrustService: {
        createPairingCode: mocks.createPairingCode,
        updatePolicy: mocks.updatePolicy,
        listDevices: mocks.listDevices,
    },
}));

vi.mock('../services/audit.service.js', () => ({
    AuditService: {
        log: mocks.auditLog,
    },
}));

function createResponse() {
    const response: Partial<Response> = {};
    response.status = vi.fn().mockReturnValue(response);
    response.json = vi.fn().mockReturnValue(response);
    return response as Response;
}

function createRequest(role: string, query: Record<string, string> = {}) {
    return {
        user: {
            id: 'user-1',
            orgId: 'org-1',
            email: 'user@lens.com',
            role,
            isSovereignAdmin: role === 'SOVEREIGN_ADMIN',
        },
        body: {},
        query,
    } as unknown as Request;
}

describe('Device trust controller access', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.createPairingCode.mockResolvedValue({
            pairingUri: 'lens://pair?code=test-code',
            expiresAt: '2026-07-01T12:00:00.000Z',
        });
    });

    it('allows an authenticated user to create a pairing code from their profile', async () => {
        const response = createResponse();
        const next = vi.fn() as NextFunction;

        await createPairingCode(createRequest('DOER'), response, next);

        expect(mocks.createPairingCode).toHaveBeenCalledWith('org-1', 'user-1');
        expect(response.status).toHaveBeenCalledWith(201);
        expect(response.json).toHaveBeenCalledWith({
            status: 'success',
            data: {
                pairingUri: 'lens://pair?code=test-code',
                expiresAt: '2026-07-01T12:00:00.000Z',
            },
        });
        expect(next).not.toHaveBeenCalled();
    });

    it('keeps device policy changes restricted to admins', async () => {
        const response = createResponse();
        const next = vi.fn() as NextFunction;

        await updatePolicy(createRequest('DOER'), response, next);

        expect(mocks.updatePolicy).not.toHaveBeenCalled();
        expect(next).toHaveBeenCalledWith(expect.objectContaining({
            message: 'Admin access required',
            statusCode: 403,
        }));
    });

    it('keeps device listing org-scoped for a non-Sovereign Admin even if scope=platform is requested', async () => {
        mocks.listDevices.mockResolvedValue([]);
        const response = createResponse();
        const next = vi.fn() as NextFunction;

        await listDevices(createRequest('ADMIN', { scope: 'platform' }), response, next);

        expect(mocks.listDevices).toHaveBeenCalledWith('org-1', false);
        expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ scope: 'org' }));
    });

    it('grants platform-scoped device listing to a Sovereign Admin requesting scope=platform', async () => {
        mocks.listDevices.mockResolvedValue([]);
        const response = createResponse();
        const next = vi.fn() as NextFunction;

        await listDevices(createRequest('SOVEREIGN_ADMIN', { scope: 'platform' }), response, next);

        expect(mocks.listDevices).toHaveBeenCalledWith('org-1', true);
        expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ scope: 'platform' }));
    });
});
