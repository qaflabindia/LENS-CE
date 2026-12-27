import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

// A dedicated client, independent of the app's lib/prisma singleton, so
// integration tests never accidentally share state/connection lifecycle with
// application code under test.
export const testDb = new PrismaClient();

export interface OrgFixture {
    orgId: string;
}

/** Bare Hub with the risk module flag on — enough for any Grc*-only test. */
export async function createOrgFixture(riskEnabled = true): Promise<OrgFixture> {
    const org = await testDb.organization.create({
        data: {
            id:       randomUUID(),
            name:     `Test Hub ${randomUUID().slice(0, 8)}`,
            settings: { risk: { enabled: riskEnabled } },
        },
    });
    return { orgId: org.id };
}

export interface UserFixture {
    id: string;
    role: string;
}

/** A real User row, needed wherever Task.assignedTo/reviewerId FK applies. */
export async function createUserFixture(orgId: string, role: string = 'DOER'): Promise<UserFixture> {
    const user = await testDb.user.create({
        data: {
            id:           randomUUID(),
            orgId,
            email:        `${randomUUID()}@example.test`,
            passwordHash: 'x',
            role:         role as never,
        },
    });
    return { id: user.id, role: user.role };
}

export interface ProjectFixture {
    id: string;
}

export async function createProjectFixture(orgId: string): Promise<ProjectFixture> {
    const project = await testDb.project.create({
        data: { id: randomUUID(), orgId, name: 'Test Project' },
    });
    return { id: project.id };
}

/** Full org with a project and three distinct workforce users, for flows that dispatch real Missions. */
export async function createDispatchFixture() {
    const { orgId } = await createOrgFixture();
    const project = await createProjectFixture(orgId);
    const admin = await createUserFixture(orgId, 'ADMIN');
    const owner = await createUserFixture(orgId, 'DOER');
    const verifier = await createUserFixture(orgId, 'REVIEWER');
    const assignee = await createUserFixture(orgId, 'DOER');
    return { orgId, projectId: project.id, admin, owner, verifier, assignee };
}

/** Truncate every grc_* table between tests — cheap, and keeps tests order-independent. */
export async function truncateGrcTables(): Promise<void> {
    await testDb.$transaction([
        testDb.grcAuditRequestMessage.deleteMany(),
        testDb.grcAuditRequestEvidence.deleteMany(),
        testDb.grcAuditRequest.deleteMany(),
        testDb.grcEngagement.deleteMany(),
        testDb.grcRiskAssessment.deleteMany(),
        testDb.grcRiskControlLink.deleteMany(),
        testDb.grcRisk.deleteMany(),
        testDb.grcControlTest.deleteMany(),
        testDb.grcFinding.deleteMany(),
        testDb.grcEvidence.deleteMany(),
        testDb.grcControlRequirementMap.deleteMany(),
        testDb.grcRequirement.deleteMany(),
        testDb.grcFrameworkVersion.deleteMany(),
        testDb.grcDispatch.deleteMany(),
        testDb.grcControl.deleteMany(),
    ]);
}

/** Delete every fixture row this test run created — orgs cascade to users/projects/tasks. */
export async function cleanupOrgs(orgIds: string[]): Promise<void> {
    if (orgIds.length === 0) return;
    await testDb.notification.deleteMany({ where: { orgId: { in: orgIds } } });
    await testDb.task.deleteMany({ where: { orgId: { in: orgIds } } });
    await testDb.team.deleteMany({ where: { orgId: { in: orgIds } } });
    await testDb.project.deleteMany({ where: { orgId: { in: orgIds } } });
    await testDb.user.deleteMany({ where: { orgId: { in: orgIds } } });
    await testDb.organization.deleteMany({ where: { id: { in: orgIds } } });
}
