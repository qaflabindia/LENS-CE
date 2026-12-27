/**
 * Proves the assumption the injectedMemoryIds migration rests on: rows that
 * predate the migration carry SQL NULL in the new array column, and Prisma
 * must surface that as [] rather than null or a read error.
 *
 * The migration adds `"injectedMemoryIds" TEXT[]` with no DEFAULT and no NOT
 * NULL — matching existing repo precedent (mediaUrls, skillsUsed) — so every
 * pre-existing agent_sessions row is NULL until it is next written. If Prisma
 * surfaced null here, AgentSession reads would break for every historical
 * session, and MemoryExtractionService would throw on `session.injectedMemoryIds`.
 *
 * Requires a live Postgres with migrations applied. Run: npm run test:integration
 */

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';

const db = new PrismaClient();

let orgId: string;
let projectId: string;
let taskId: string;
const sessionKeys: string[] = [];

beforeAll(async () => {
    const org = await db.organization.create({
        data: { id: randomUUID(), name: `Memory Column Test ${randomUUID().slice(0, 8)}` },
    });
    orgId = org.id;

    const project = await db.project.create({
        data: { id: randomUUID(), orgId, name: 'Memory Column Test Project' },
    });
    projectId = project.id;

    const task = await db.task.create({
        data: {
            id: randomUUID(),
            orgId,
            projectId,
            title: 'Memory column regression',
            type: 'ADHOC',
            status: 'PENDING',
        },
    });
    taskId = task.id;
});

afterAll(async () => {
    await db.agentSession.deleteMany({ where: { sessionKey: { in: sessionKeys } } });
    await db.task.deleteMany({ where: { orgId } });
    await db.project.deleteMany({ where: { orgId } });
    await db.organization.deleteMany({ where: { id: orgId } });
    await db.$disconnect();
});

async function createSession(): Promise<string> {
    const sessionKey = randomUUID();
    sessionKeys.push(sessionKey);
    await db.agentSession.create({
        data: { taskId, sessionKey, agentRole: 'DOER', status: 'QUEUED' },
    });
    return sessionKey;
}

describe('agent_sessions.injectedMemoryIds', () => {
    it('reads SQL NULL as an empty array, so pre-migration rows stay readable', async () => {
        const sessionKey = await createSession();

        // Simulate a row written before the migration ran.
        await db.$executeRawUnsafe(
            'UPDATE "agent_sessions" SET "injectedMemoryIds" = NULL WHERE "sessionKey" = $1',
            sessionKey,
        );

        const row = await db.agentSession.findUnique({
            where: { sessionKey },
            select: { injectedMemoryIds: true },
        });

        expect(row).not.toBeNull();
        expect(row!.injectedMemoryIds).toEqual([]);
    });

    it('defaults to an empty array when a session is created without memories', async () => {
        const sessionKey = await createSession();

        const row = await db.agentSession.findUnique({
            where: { sessionKey },
            select: { injectedMemoryIds: true },
        });

        expect(row!.injectedMemoryIds).toEqual([]);
    });

    it('round-trips injected memory ids', async () => {
        const sessionKey = randomUUID();
        sessionKeys.push(sessionKey);
        const ids = [randomUUID(), randomUUID()];

        await db.agentSession.create({
            data: { taskId, sessionKey, agentRole: 'DOER', status: 'QUEUED', injectedMemoryIds: ids },
        });

        const row = await db.agentSession.findUnique({
            where: { sessionKey },
            select: { injectedMemoryIds: true },
        });

        expect(row!.injectedMemoryIds).toEqual(ids);
    });
});
