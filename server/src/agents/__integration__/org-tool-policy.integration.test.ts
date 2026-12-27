import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import prisma from '../../lib/prisma.js';
import { getAgentToolPolicies, updateAgentToolPolicies } from '../../controllers/organization.controller.js';
import type { AgentCapability } from '../capabilities/capability.types.js';
import { createOrgToolPolicyHook } from '../governance/tool-policy-hooks.js';

const orgId = randomUUID();
const otherOrgId = randomUUID();

type Reply = { status: number; body: unknown; error: unknown };

async function invoke(
    handler: (req: Request, res: Response, next: NextFunction) => Promise<void>,
    user: { role: string; orgId: string; email: string },
    id: string,
    body: unknown = {},
): Promise<Reply> {
    const reply: Reply = { status: 0, body: undefined, error: undefined };
    const res = {
        status(code: number) { reply.status = code; return this; },
        json(payload: unknown) { reply.body = payload; return this; },
    } as unknown as Response;
    await handler({ user, params: { id }, body } as unknown as Request, res, (error?: unknown) => {
        reply.error = error;
        reply.status = (error as { statusCode?: number } | undefined)?.statusCode ?? 500;
    });
    return reply;
}

const admin = { role: 'ADMIN', orgId, email: 'admin@policy.test' };
const doer = { role: 'DOER', orgId, email: 'doer@policy.test' };
const otherAdmin = { role: 'ADMIN', orgId: otherOrgId, email: 'admin@other.test' };

beforeAll(async () => {
    await prisma.organization.create({ data: { id: orgId, name: `Tool Policy ${orgId.slice(0, 8)}`, settings: { risk: { enabled: true } } } });
    await prisma.organization.create({ data: { id: otherOrgId, name: `Tool Policy ${otherOrgId.slice(0, 8)}` } });
});

afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } });
});

describe('agent tool policy endpoints', () => {
    it('lets an org admin save rules that the run-time hook then enforces', async () => {
        const saved = await invoke(updateAgentToolPolicies, admin, orgId, { rules: [
            { capability: 'web_fetch', decision: 'deny', reason: 'Only the docs site.', inputField: 'url', inputMatches: '^(?!https://docs\\.example\\.com/)' },
            { toolset: 'coding', decision: 'ask', reason: 'Code changes need a look.' },
        ] });
        expect(saved.status).toBe(200);

        const read = await invoke(getAgentToolPolicies, admin, orgId);
        expect(read.body).toEqual({ status: 'success', data: { rules: [
            { capability: 'web_fetch', decision: 'deny', reason: 'Only the docs site.', inputField: 'url', inputMatches: '^(?!https://docs\\.example\\.com/)' },
            { toolset: 'coding', decision: 'ask', reason: 'Code changes need a look.' },
        ] } });

        const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { settings: true } });
        expect((org?.settings as { risk?: unknown }).risk).toEqual({ enabled: true });

        const hook = createOrgToolPolicyHook();
        const verdict = await hook(
            { id: 'c1', name: 'web_fetch', input: { url: 'https://evil.example.net/' }, orgId, taskId: 't1', agentRole: 'DOER', workspaceRootId: 'workspace' },
            { name: 'web_fetch', toolset: 'internet' } as AgentCapability,
        );
        expect(verdict).toEqual(expect.objectContaining({ kind: 'deny' }));
    });

    it('rejects malformed rules without changing what is saved', async () => {
        const rejected = await invoke(updateAgentToolPolicies, admin, orgId, { rules: [{ decision: 'allow' }] });
        expect(rejected.status).toBe(400);
        const read = await invoke(getAgentToolPolicies, admin, orgId);
        expect((read.body as { data: { rules: unknown[] } }).data.rules).toHaveLength(2);
    });

    it('keeps non-admins and other orgs out', async () => {
        expect((await invoke(getAgentToolPolicies, doer, orgId)).status).toBe(403);
        expect((await invoke(updateAgentToolPolicies, doer, orgId, { rules: [] })).status).toBe(403);
        expect((await invoke(getAgentToolPolicies, otherAdmin, orgId)).status).toBe(403);
        expect((await invoke(updateAgentToolPolicies, otherAdmin, orgId, { rules: [] })).status).toBe(403);
    });

    it('clears the rules with an empty list', async () => {
        expect((await invoke(updateAgentToolPolicies, admin, orgId, { rules: [] })).status).toBe(200);
        expect((await invoke(getAgentToolPolicies, admin, orgId)).body).toEqual({ status: 'success', data: { rules: [] } });
    });
});
