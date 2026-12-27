import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { AGENT_PROVIDER_CATALOG } from '../agents/constants.js';
import { getAgentProviderMetadata } from './admin.controller.js';

describe('admin provider metadata controller', () => {
    it('returns the canonical provider catalogue', () => {
        const res = {
            status: vi.fn(),
            json: vi.fn(),
        } as unknown as Response;
        vi.mocked(res.status).mockReturnValue(res);

        getAgentProviderMetadata({} as Request, res);

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith({
            status: 'success',
            data: AGENT_PROVIDER_CATALOG,
        });
    });
});
