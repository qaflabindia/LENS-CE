import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';

import { TaskSequenceService } from '../task-sequence.service.js';

const db = new PrismaClient();
const service = new TaskSequenceService(db);
const orgId = randomUUID();
const projectId = randomUUID();
const userId = randomUUID();
const scheduleIds: string[] = [];
const taskIds: string[] = [];

const humanStep = (title: string, id?: string) => ({
    id,
    title,
    actorType: 'HUMAN' as const,
    actorRole: 'DOER' as const,
    stepMode: 'EXECUTE' as const,
    metadata: {},
});

async function createScheduleFamily(occurrenceCount: number) {
    const scheduleId = randomUUID();
    scheduleIds.push(scheduleId);
    await db.scheduleRequest.create({
        data: {
            id: scheduleId,
            orgId,
            projectId,
            title: 'Daily Sales MIS',
            type: 'SLA',
            priority: 'MEDIUM',
            standardQty: 1,
            standardTime: 30,
            frequency: 'DAILY',
            startDate: new Date('2026-11-01T00:00:00.000Z'),
            endDate: new Date('2026-12-31T00:00:00.000Z'),
            createdById: userId,
        },
    });
    const originTaskId = randomUUID();
    const ids = [originTaskId, ...Array.from({ length: occurrenceCount }, () => randomUUID())];
    for (const id of ids) {
        taskIds.push(id);
        await db.task.create({
            data: {
                id,
                orgId,
                projectId,
                scheduleId,
                originTaskId,
                title: 'Daily Sales MIS',
                type: 'SLA',
                status: 'PENDING',
                assignedTo: userId,
                createdById: userId,
            },
        });
    }
    return { originTaskId, occurrenceIds: ids.slice(1) };
}

async function createTemplate(originTaskId: string) {
    const template = await service.saveTaskSequence({
        orgId,
        taskId: originTaskId,
        steps: [humanStep('Collect'), humanStep('Reconcile'), humanStep('Publish')],
    });
    const [collect, reconcile, publish]: Array<{ id: string; sequenceId: string }> = template!.steps;
    return { collect, reconcile, publish };
}

beforeAll(async () => {
    await db.organization.create({ data: { id: orgId, name: `Template Retention ${orgId.slice(0, 8)}` } });
    await db.user.create({
        data: { id: userId, orgId, email: `${userId}@example.test`, passwordHash: 'x', role: 'ADMIN' },
    });
    await db.project.create({ data: { id: projectId, orgId, name: 'Template Retention Project' } });
});

afterAll(async () => {
    await db.taskRunStepExecution.deleteMany({ where: { run: { orgId } } });
    await db.taskRun.deleteMany({ where: { orgId } });
    await db.task.updateMany({ where: { orgId }, data: { sequenceId: null } });
    await db.taskSequenceStep.deleteMany({ where: { sequence: { orgId } } });
    await db.taskSequence.deleteMany({ where: { orgId } });
    await db.task.deleteMany({ where: { id: { in: taskIds } } });
    await db.scheduleRequest.deleteMany({ where: { id: { in: scheduleIds } } });
    await db.project.deleteMany({ where: { id: projectId } });
    await db.user.deleteMany({ where: { id: userId } });
    await db.organization.deleteMany({ where: { id: orgId } });
    await db.$disconnect();
});

describe('recurring template step removal (real Postgres)', () => {
    it('drops a step removed from the template from future occurrences while keeping past run history', async () => {
        const { originTaskId, occurrenceIds: [pastOccurrenceId, nextOccurrenceId] } = await createScheduleFamily(2);
        const { collect, reconcile, publish } = await createTemplate(originTaskId);

        const pastRun = await service.ensureRunForTask({ orgId, taskId: pastOccurrenceId, assignedTo: userId });
        await db.taskRunStepExecution.updateMany({ where: { runId: pastRun.id }, data: { status: 'COMPLETED' } });
        await db.taskRun.update({ where: { id: pastRun.id }, data: { status: 'COMPLETED' } });

        const edited = await service.saveTaskSequence({
            orgId,
            taskId: pastOccurrenceId,
            steps: [humanStep('Collect', collect.id), humanStep('Publish', publish.id)],
        });
        const editedSteps: Array<{ orderIndex: number; title: string }> = edited!.steps;
        expect(editedSteps.map((step) => `${step.orderIndex}:${step.title}`)).toEqual(['1:Collect', '2:Publish']);

        const pastRunSteps = await db.taskRunStepExecution.findMany({
            where: { runId: pastRun.id },
            include: { sequenceStep: { select: { title: true } } },
        });
        expect(pastRunSteps.map((entry) => entry.sequenceStep.title).sort()).toEqual(['Collect', 'Publish', 'Reconcile']);

        const retiredStep = await db.taskSequenceStep.findUniqueOrThrow({
            where: { id: reconcile.id },
            include: { sequence: { select: { status: true } } },
        });
        expect(retiredStep.sequenceId).not.toBe(collect.sequenceId);
        expect(retiredStep.sequence.status).toBe('ARCHIVED');

        const nextRun = await service.ensureRunForTask({ orgId, taskId: nextOccurrenceId, assignedTo: userId });
        const nextRunSteps = await db.taskRunStepExecution.findMany({
            where: { runId: nextRun.id },
            include: { sequenceStep: { select: { title: true, orderIndex: true } } },
            orderBy: { sequenceStep: { orderIndex: 'asc' } },
        });
        expect(nextRunSteps.map((entry) => entry.sequenceStep.title)).toEqual(['Collect', 'Publish']);
    });

    it('skips a step retired mid-run so the occurrence can still finish', async () => {
        const { originTaskId, occurrenceIds: [occurrenceId] } = await createScheduleFamily(1);
        const { collect, reconcile, publish } = await createTemplate(originTaskId);

        const run = await service.ensureRunForTask({ orgId, taskId: occurrenceId, assignedTo: userId });
        const statusOf = async (stepId: string) =>
            (await db.taskRunStepExecution.findFirstOrThrow({ where: { runId: run.id, sequenceStepId: stepId } })).status;

        await db.taskRunStepExecution.updateMany({ where: { runId: run.id, sequenceStepId: collect.id }, data: { status: 'COMPLETED' } });
        await service.reconcileRunStepReadiness(run.id);
        expect(await statusOf(reconcile.id)).toBe('READY');
        expect(await statusOf(publish.id)).toBe('BLOCKED');

        await service.saveTaskSequence({
            orgId,
            taskId: occurrenceId,
            steps: [humanStep('Collect', collect.id), humanStep('Publish', publish.id)],
        });
        await service.reconcileRunStepReadiness(run.id);
        expect(await statusOf(collect.id)).toBe('COMPLETED');
        expect(await statusOf(reconcile.id)).toBe('SKIPPED');
        expect(await statusOf(publish.id)).toBe('READY');

        await db.taskRunStepExecution.updateMany({ where: { runId: run.id, sequenceStepId: publish.id }, data: { status: 'COMPLETED' } });
        const { allTerminalSuccess } = await service.reconcileRunStepReadiness(run.id);
        expect(allTerminalSuccess).toBe(true);
    });
});
