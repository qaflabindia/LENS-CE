import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';

const mocks = vi.hoisted(() => ({
    listProviders: vi.fn(),
    aggregate: vi.fn(),
    groupBy: vi.fn(),
    queryRaw: vi.fn(),
    orgFindMany: vi.fn(),
    eventFindMany: vi.fn(),
}));

vi.mock('../services/admin-provider.service.js', () => ({
    AdminProviderService: class {
        listProviders = mocks.listProviders;
    },
}));

vi.mock('../services/provider-usage.service.js', () => ({
    ProviderUsageService: { getPricingTable: vi.fn().mockReturnValue({}) },
}));

vi.mock('../lib/prisma.js', () => ({
    default: {
        agentRunMetrics: {
            aggregate: mocks.aggregate,
            groupBy: mocks.groupBy,
        },
        organization: { findMany: mocks.orgFindMany },
        agentEvent: { findMany: mocks.eventFindMany },
        $queryRaw: mocks.queryRaw,
    },
}));

import { getAgentProviders, getUsageAnalytics, getEvidenceRecords } from './admin.controller.js';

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
        query,
        params: {},
    } as unknown as Request;
}

describe('Admin controller Sovereign platform-scope gating', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.listProviders.mockResolvedValue([]);
        mocks.aggregate.mockResolvedValue({ _sum: {}, _count: { id: 0 } });
        mocks.groupBy.mockResolvedValue([]);
        mocks.queryRaw.mockResolvedValue([]);
        mocks.orgFindMany.mockResolvedValue([]);
        mocks.eventFindMany.mockResolvedValue([]);
    });

    it('keeps provider listing org-scoped for a non-Sovereign Admin even if scope=platform is requested', async () => {
        const response = createResponse();
        await getAgentProviders(createRequest('ADMIN', { scope: 'platform' }), response, vi.fn() as NextFunction);

        expect(mocks.listProviders).toHaveBeenCalledWith('org-1', false);
        expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ scope: 'org' }));
    });

    it('grants platform-scoped provider listing to a Sovereign Admin requesting scope=platform', async () => {
        const response = createResponse();
        await getAgentProviders(createRequest('SOVEREIGN_ADMIN', { scope: 'platform' }), response, vi.fn() as NextFunction);

        expect(mocks.listProviders).toHaveBeenCalledWith('org-1', true);
        expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ scope: 'platform' }));
    });

    it('keeps usage analytics org-filtered for a non-Sovereign Admin', async () => {
        const response = createResponse();
        await getUsageAnalytics(createRequest('ADMIN', { scope: 'platform' }), response, vi.fn() as NextFunction);

        expect(mocks.aggregate).toHaveBeenCalledWith(expect.objectContaining({
            where: expect.objectContaining({ orgId: 'org-1' }),
        }));
        expect(mocks.groupBy).toHaveBeenCalledTimes(1);
        expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ scope: 'org' }));
    });

    it('drops the org filter and adds a byOrg breakdown for a Sovereign Admin platform request', async () => {
        const response = createResponse();
        await getUsageAnalytics(createRequest('SOVEREIGN_ADMIN', { scope: 'platform' }), response, vi.fn() as NextFunction);

        expect(mocks.aggregate).toHaveBeenCalledWith(expect.objectContaining({
            where: expect.not.objectContaining({ orgId: expect.anything() }),
        }));
        expect(mocks.groupBy).toHaveBeenCalledTimes(2);
        expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ scope: 'platform' }));
    });

    it('keeps evidence records org-filtered for a non-Sovereign Admin', async () => {
        const response = createResponse();
        await getEvidenceRecords(createRequest('ADMIN', { scope: 'platform' }), response, vi.fn() as NextFunction);

        expect(mocks.eventFindMany).toHaveBeenCalledWith(expect.objectContaining({
            where: expect.objectContaining({
                agentSession: expect.objectContaining({ task: expect.objectContaining({ orgId: 'org-1' }) }),
            }),
        }));
        expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ scope: 'org' }));
    });

    it('drops the org filter on evidence records for a Sovereign Admin platform request', async () => {
        const response = createResponse();
        await getEvidenceRecords(createRequest('SOVEREIGN_ADMIN', { scope: 'platform' }), response, vi.fn() as NextFunction);

        expect(mocks.eventFindMany).toHaveBeenCalledWith(expect.objectContaining({
            where: expect.objectContaining({
                agentSession: expect.objectContaining({ task: expect.not.objectContaining({ orgId: expect.anything() }) }),
            }),
        }));
        expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ scope: 'platform' }));
    });
});
