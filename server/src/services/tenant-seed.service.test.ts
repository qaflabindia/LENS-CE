import bcrypt from 'bcryptjs';
import type { PrismaClient } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./agent-persona.service.js', () => ({
    agentPersonaService: {
        ensureDefaultPersonas: vi.fn().mockResolvedValue({ doer: { id: 'p-doer' }, reviewer: { id: 'p-reviewer' } }),
    },
}));

import { seedTenantDefaults } from './tenant-seed.service.js';

const DOMAIN = 'acme.test';
const EMAILS = ['admin', 'doer', 'reviewer', 'client'].map((name) => `${name}@${DOMAIN}`);

interface UserUpsert {
    where: { email: string };
    update: Record<string, unknown>;
    create: { email: string; passwordHash: string };
}

const upsertUser = vi.fn(async ({ create }: UserUpsert) => ({ id: create.email, email: create.email }));
const findUsers = vi.fn();
const upsertNamed = vi.fn(async ({ create }: { create: { id: string; name: string } }) => create);

const prisma = {
    project: { upsert: upsertNamed },
    team: { upsert: upsertNamed },
    executionPolicyProfile: { upsert: upsertNamed },
    user: { findMany: findUsers, upsert: upsertUser },
    teamMember: { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn() },
} as unknown as PrismaClient;

const seed = () => seedTenantDefaults(prisma, 'org-1', DOMAIN, 'creator');

describe('seedTenantDefaults credentials', () => {
    beforeEach(() => {
        upsertUser.mockClear();
        findUsers.mockResolvedValue([]);
    });

    it('returns a distinct password for each new user that matches the stored hash', async () => {
        const { newCredentials } = await seed();

        expect(newCredentials.map(({ email }) => email)).toEqual(EMAILS);
        expect(new Set(newCredentials.map(({ password }) => password)).size).toBe(4);
        for (const { email, password } of newCredentials) {
            expect(password.length).toBeGreaterThanOrEqual(24);
            const stored = upsertUser.mock.calls.find(([args]) => args.where.email === email)![0].create.passwordHash;
            expect(await bcrypt.compare(password, stored)).toBe(true);
        }
    });

    it('generates different passwords for each Hub', async () => {
        const first = await seed();
        const second = await seed();
        const firstPasswords = first.newCredentials.map(({ password }) => password);
        for (const { password } of second.newCredentials) expect(firstPasswords).not.toContain(password);
    });

    it('omits existing users and leaves their password alone', async () => {
        findUsers.mockResolvedValue([{ email: EMAILS[0] }]);
        const { newCredentials } = await seed();

        expect(newCredentials.map(({ email }) => email)).toEqual(EMAILS.slice(1));
        for (const [args] of upsertUser.mock.calls) expect(args.update).not.toHaveProperty('passwordHash');
    });
});
