import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.hoisted(() => vi.fn());

vi.mock('../lib/api', () => ({ default: { get } }));

const { probeRiskModule, resetRiskModuleProbeCache } = await import('./useRiskModule');

describe('Risk module availability probe', () => {
    beforeEach(() => {
        get.mockReset();
        resetRiskModuleProbeCache();
    });

    it('does not turn a transient API failure into a session-long disabled decision', async () => {
        get.mockRejectedValueOnce(new Error('temporary network loss'));
        get.mockResolvedValueOnce({ data: [] });

        await expect(probeRiskModule('org-1')).resolves.toBe(false);
        await expect(probeRiskModule('org-1')).resolves.toBe(true);
        expect(get).toHaveBeenCalledTimes(2);
    });

    it('caches a successful availability decision for the active Hub', async () => {
        get.mockResolvedValue({ data: [] });

        await expect(probeRiskModule('org-1')).resolves.toBe(true);
        await expect(probeRiskModule('org-1')).resolves.toBe(true);
        expect(get).toHaveBeenCalledTimes(1);
    });
});
