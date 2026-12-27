import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startGrcAnchorWorker, stopGrcAnchorWorker } from '../grc-anchor.queue.js';
import { GrcFindingService, GrcVerifierConflictError } from '../grc-finding.service.js';
import { cleanupOrgs, createDispatchFixture, testDb, truncateGrcTables } from './fixtures.js';

const findingService = new GrcFindingService();
const orgIds: string[] = [];

async function waitForAnchor(findingId: string, timeoutMs = 5000): Promise<{ anchorState: string; dltTxId: string | null }> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const row = await testDb.grcFinding.findUniqueOrThrow({ where: { id: findingId } });
        if (row.anchorState !== 'PENDING') return row;
        await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`Anchor for finding ${findingId} did not resolve within ${timeoutMs}ms`);
}

beforeAll(() => { startGrcAnchorWorker(); });
afterEach(async () => { await truncateGrcTables(); });
afterAll(async () => { await cleanupOrgs(orgIds); await stopGrcAnchorWorker(); await testDb.$disconnect(); });

describe('Finding → remediation Mission → verified closure, end to end against a live database', () => {
    it('dispatches a real Task, blocks premature closure, and closes only once the verifier signs off', async () => {
        const { orgId, owner, verifier, assignee, admin } = await createDispatchFixture();
        orgIds.push(orgId);

        const control = await testDb.grcControl.create({
            data: { id: randomUUID(), orgId, name: 'Backup restore test', description: 'd', domain: 'Resilience', ownerId: owner.id },
        });

        const finding = await findingService.create({
            orgId, title: 'Backup restore failed for 2 consecutive quarters', severity: 'HIGH',
            source: 'Internal review', verifierId: verifier.id, controlId: control.id,
        });
        expect(finding).not.toBeNull();
        expect((await testDb.grcControl.findUniqueOrThrow({ where: { id: control.id } })).status).toBe('FAILING');

        // Verifier cannot be handed remediation work.
        await expect(findingService.dispatchRemediation({
            orgId, findingId: finding!.id, title: 'Fix backups', assigneeId: verifier.id, createdById: admin.id,
        })).rejects.toThrow(GrcVerifierConflictError);

        const task = await findingService.dispatchRemediation({
            orgId, findingId: finding!.id, title: 'Restore backup infrastructure', assigneeId: assignee.id, createdById: admin.id,
        });
        expect(task).not.toBeNull();
        const persistedTask = await testDb.task.findUniqueOrThrow({ where: { id: task!.id } });
        expect(persistedTask.assignedTo).toBe(assignee.id);
        expect(persistedTask.reviewerId).toBe(verifier.id);
        expect(persistedTask.orgId).toBe(orgId); // proves the project-fixture / FK path is org-correct, not a shared literal id

        expect((await testDb.grcFinding.findUniqueOrThrow({ where: { id: finding!.id } })).status).toBe('REMEDIATION');

        // Verifier tries to close while the Mission is still open.
        const tooEarly = await findingService.close(orgId, finding!.id, verifier.id);
        expect(tooEarly).toEqual({ ok: false, reason: '1 remediation task(s) are not completed' });

        // Non-verifier cannot close even once work is done.
        await testDb.task.update({ where: { id: task!.id }, data: { status: 'COMPLETED' } });
        const wrongCloser = await findingService.close(orgId, finding!.id, assignee.id);
        expect(wrongCloser).toEqual({ ok: false, reason: 'Only the assigned verifier can close a finding' });

        const closed = await findingService.close(orgId, finding!.id, verifier.id);
        expect(closed.ok).toBe(true);

        const reloadedFinding = await testDb.grcFinding.findUniqueOrThrow({ where: { id: finding!.id } });
        expect(reloadedFinding.status).toBe('CLOSED');
        expect(reloadedFinding.closedAt).not.toBeNull();

        // Control recomputes off the now-closed finding.
        const reloadedControl = await testDb.grcControl.findUniqueOrThrow({ where: { id: control.id } });
        expect(reloadedControl.status).not.toBe('FAILING');

        // Anchor-required FINDING_CLOSED actually lands via the real worker.
        const anchored = await waitForAnchor(finding!.id);
        expect(anchored.anchorState).toBe('ANCHORED');
        expect(anchored.dltTxId).toMatch(/^mock-tx-/);
    });

    it('session:ended seam advances REMEDIATION → VERIFICATION once every dispatched task completes', async () => {
        const { orgId, verifier, assignee, admin } = await createDispatchFixture();
        orgIds.push(orgId);

        const finding = await findingService.create({
            orgId, title: 'Two-task finding', severity: 'MEDIUM', source: 'Audit', verifierId: verifier.id,
        });
        const t1 = await findingService.dispatchRemediation({ orgId, findingId: finding!.id, title: 'Step 1', assigneeId: assignee.id, createdById: admin.id });
        const t2 = await findingService.dispatchRemediation({ orgId, findingId: finding!.id, title: 'Step 2', assigneeId: assignee.id, createdById: admin.id });

        await testDb.task.update({ where: { id: t1!.id }, data: { status: 'COMPLETED' } });
        await findingService.handleTaskSessionEnded(t1!.id);
        expect((await testDb.grcFinding.findUniqueOrThrow({ where: { id: finding!.id } })).status).toBe('REMEDIATION');

        await testDb.task.update({ where: { id: t2!.id }, data: { status: 'COMPLETED' } });
        await findingService.handleTaskSessionEnded(t2!.id);
        expect((await testDb.grcFinding.findUniqueOrThrow({ where: { id: finding!.id } })).status).toBe('VERIFICATION');
    });
});
