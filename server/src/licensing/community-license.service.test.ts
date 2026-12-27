import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
    orgLicense: { upsert: vi.fn() },
    user: { count: vi.fn() },
    organization: { findMany: vi.fn() },
}));
vi.mock('../lib/prisma.js', () => ({ default: db, prisma: db }));

import { communityLicenseService as service } from './community-license.service.js';

describe('Community Edition licence', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        db.orgLicense.upsert.mockResolvedValue({ id: 'l1', orgId: 'o1', plan: 'COMMUNITY', maxMembers: 10 });
    });

    it('allows a tenth person', async () => {
        db.user.count.mockResolvedValue(9);
        await expect(service.checkMemberAllowed('o1')).resolves.toBeUndefined();
    });

    it('refuses an eleventh person', async () => {
        db.user.count.mockResolvedValue(10);
        await expect(service.checkMemberAllowed('o1')).rejects.toMatchObject({ statusCode: 402 });
    });

    it('keeps the limit when the stored row names a larger plan', async () => {
        db.orgLicense.upsert.mockResolvedValue({ id: 'l1', orgId: 'o1', plan: 'ENTERPRISE', maxMembers: -1 });
        db.user.count.mockResolvedValue(10);
        const result = await service.describe('o1');
        expect(result.license).toMatchObject({ plan: 'COMMUNITY', maxMembers: 10 });
        expect(result.isAtLimit).toBe(true);
    });

    it('counts active people in the Hub, not built-in agents', async () => {
        db.user.count.mockResolvedValue(1);
        await service.describe('o1');
        expect(db.user.count).toHaveBeenCalledWith({
            where: { orgId: 'o1', isActive: true, NOT: { email: { startsWith: 'agent-' } } },
        });
    });
});
