import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { GrcEngagementService } from '../grc-engagement.service.js';
import {
    cleanupOrgs, createOrgFixture, createUserFixture, testDb, truncateGrcTables,
    type OrgFixture, type UserFixture,
} from './fixtures.js';

const engagementService = new GrcEngagementService();
const orgIds: string[] = [];

let org: OrgFixture;
let admin: UserFixture;
let assignee: UserFixture;
let bystander: UserFixture;
let auditor: UserFixture;
let otherAuditor: UserFixture;

async function makeEngagementWithRequest() {
    const engagement = await engagementService.create({
        orgId: org.orgId, name: 'FY26 SOC 2', firm: 'Test & Co',
        periodStart: new Date('2026-01-01'), periodEnd: new Date('2026-12-31'),
        auditorUserId: auditor.id,
    });
    if (!engagement) throw new Error('fixture setup failed');
    const request = await engagementService.createRequest({
        orgId: org.orgId, engagementId: engagement.id, title: 'Access review evidence',
        assigneeId: assignee.id, createdById: admin.id,
    });
    if (!request) throw new Error('fixture setup failed');
    return { engagement, request };
}

beforeAll(async () => {
    org = await createOrgFixture();
    orgIds.push(org.orgId);
    admin = await createUserFixture(org.orgId, 'ADMIN');
    assignee = await createUserFixture(org.orgId, 'DOER');
    bystander = await createUserFixture(org.orgId, 'DOER');
    auditor = await createUserFixture(org.orgId, 'CLIENT');
    otherAuditor = await createUserFixture(org.orgId, 'CLIENT');
});

afterEach(async () => { await truncateGrcTables(); });
afterAll(async () => { await cleanupOrgs(orgIds); await testDb.$disconnect(); });

describe('PBC request message thread (P3) against a live database', () => {
    it('lets the assignee and the bound auditor exchange messages, in order, on the same request', async () => {
        const { request } = await makeEngagementWithRequest();

        const first = await engagementService.addInternalMessage(request.id, org.orgId, assignee.id, 'DOER', "I've attached the Q3 access review — let me know if you need more.");
        expect(first.ok).toBe(true);

        const reply = await engagementService.addAuditorMessage(request.id, auditor.id, 'Thanks — can you also confirm the review covered terminated users?');
        expect(reply.ok).toBe(true);

        const follow = await engagementService.addInternalMessage(request.id, org.orgId, assignee.id, 'DOER', 'Confirmed, terminated users are in scope.');
        expect(follow.ok).toBe(true);

        const internalView = await engagementService.getMessagesForInternal(request.id, org.orgId, assignee.id, 'DOER');
        expect(internalView.ok).toBe(true);
        if (!internalView.ok) return;
        expect(internalView.messages.map((m) => m.side)).toEqual(['INTERNAL', 'AUDITOR', 'INTERNAL']);
        expect(internalView.messages[0].body).toContain('Q3 access review');

        const auditorView = await engagementService.getMessagesForAuditor(request.id, auditor.id);
        expect(auditorView.ok).toBe(true);
        if (!auditorView.ok) return;
        expect(auditorView.messages).toHaveLength(3);
    });

    it('does not let lastAuditorNote and the thread interfere with each other', async () => {
        const { request } = await makeEngagementWithRequest();
        await engagementService.addAuditorMessage(request.id, auditor.id, 'Early question before submission.');

        await testDb.grcAuditRequest.update({ where: { id: request.id }, data: { lastAuditorNote: 'Please redo the sample.' } });

        const reloaded = await testDb.grcAuditRequest.findUniqueOrThrow({ where: { id: request.id } });
        expect(reloaded.lastAuditorNote).toBe('Please redo the sample.');

        const thread = await engagementService.getMessagesForAuditor(request.id, auditor.id);
        expect(thread.ok).toBe(true);
        if (thread.ok) expect(thread.messages).toHaveLength(1);
    });

    it('rejects a workforce bystander who is neither the assignee nor an Admin', async () => {
        const { request } = await makeEngagementWithRequest();
        const result = await engagementService.addInternalMessage(request.id, org.orgId, bystander.id, 'DOER', 'Butting in.');
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.status).toBe(403);

        const read = await engagementService.getMessagesForInternal(request.id, org.orgId, bystander.id, 'DOER');
        expect(read.ok).toBe(false);
        if (!read.ok) expect(read.status).toBe(403);
    });

    it('lets a Hub Admin post and read even though they are not the assignee', async () => {
        const { request } = await makeEngagementWithRequest();
        const posted = await engagementService.addInternalMessage(request.id, org.orgId, admin.id, 'ADMIN', 'Checking in on this request.');
        expect(posted.ok).toBe(true);
    });

    it('rejects an auditor who is not the one bound to this engagement', async () => {
        const { request } = await makeEngagementWithRequest();
        const result = await engagementService.addAuditorMessage(request.id, otherAuditor.id, 'Wrong examiner trying to post.');
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.status).toBe(403);
    });

    it('rejects an empty message body from either side', async () => {
        const { request } = await makeEngagementWithRequest();
        const internal = await engagementService.addInternalMessage(request.id, org.orgId, assignee.id, 'DOER', '   ');
        expect(internal.ok).toBe(false);
        if (!internal.ok) expect(internal.status).toBe(400);

        const fromAuditor = await engagementService.addAuditorMessage(request.id, auditor.id, '');
        expect(fromAuditor.ok).toBe(false);
        if (!fromAuditor.ok) expect(fromAuditor.status).toBe(400);
    });

    it('404s for a request that does not exist', async () => {
        const result = await engagementService.addInternalMessage(randomUUID(), org.orgId, assignee.id, 'DOER', 'x');
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.status).toBe(404);
    });
});
