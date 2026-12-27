import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    tasks: [] as any[],
    sequences: [] as any[],
    sequenceSteps: [] as any[],
    runs: [] as any[],
    runStepExecutions: [] as any[],
    stepCounter: 0,
    runCounter: 0,
    executionCounter: 0,
}));

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

vi.mock('../lib/prisma.js', () => {
    const getStepsForSequence = (sequenceId: string) =>
        state.sequenceSteps
            .filter((entry) => entry.sequenceId === sequenceId)
            .sort((left, right) => left.orderIndex - right.orderIndex);

    const getRunStepExecutions = (runId: string) =>
        state.runStepExecutions
            .filter((entry) => entry.runId === runId)
            .map((entry) => ({
                ...entry,
                sequenceStep: state.sequenceSteps.find((step) => step.id === entry.sequenceStepId) || null,
            }));

    const db = {
        $transaction: vi.fn(async (callback: any) => callback(db)),
        task: {
            findFirst: vi.fn(async ({ where }: any) => {
                return clone(state.tasks.find((task) => {
                    if (where.id && task.id !== where.id) return false;
                    if (where.orgId && task.orgId !== where.orgId) return false;
                    return true;
                }) || null);
            }),
            findMany: vi.fn(async ({ where, select }: any) => {
                const rows = state.tasks.filter((task) => {
                    if (where?.orgId && task.orgId !== where.orgId) return false;
                    if (where?.scheduleId && task.scheduleId !== where.scheduleId) return false;
                    if (where?.originTaskId && task.originTaskId !== where.originTaskId) return false;
                    if (where?.id?.in && !where.id.in.includes(task.id)) return false;
                    return true;
                });
                if (select) {
                    return clone(rows.map((row) => {
                        const projected: any = {};
                        Object.keys(select).forEach((key) => {
                            projected[key] = (row as any)[key];
                        });
                        return projected;
                    }));
                }
                return clone(rows);
            }),
            updateMany: vi.fn(async ({ where, data }: any) => {
                let count = 0;
                for (const task of state.tasks) {
                    if (where?.id?.in && !where.id.in.includes(task.id)) continue;
                    Object.assign(task, data);
                    count += 1;
                }
                return { count };
            }),
            count: vi.fn(async ({ where }: any) => {
                return state.tasks.filter((task) => {
                    if (where?.orgId && task.orgId !== where.orgId) return false;
                    if (where?.sequenceId && task.sequenceId !== where.sequenceId) return false;
                    if (where?.id?.notIn && where.id.notIn.includes(task.id)) return false;
                    return true;
                }).length;
            }),
        },
        taskSequence: {
            create: vi.fn(async ({ data }: any) => {
                const created = {
                    id: `sequence-${state.sequences.length + 1}`,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                    ...data,
                };
                state.sequences.push(created);
                return clone(created);
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const sequence = state.sequences.find((entry) => entry.id === where.id);
                if (!sequence) throw new Error('sequence not found');
                Object.assign(sequence, data);
                return clone(sequence);
            }),
            findUnique: vi.fn(async ({ where, include }: any) => {
                const sequence = state.sequences.find((entry) => entry.id === where.id);
                if (!sequence) return null;
                if (include?.steps) {
                    return clone({
                        ...sequence,
                        steps: getStepsForSequence(sequence.id),
                    });
                }
                return clone(sequence);
            }),
        },
        taskSequenceStep: {
            create: vi.fn(async ({ data, select }: any) => {
                state.stepCounter += 1;
                const created = {
                    id: `step-db-${state.stepCounter}`,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                    ...data,
                };
                state.sequenceSteps.push(created);
                if (select?.id) return { id: created.id };
                return clone(created);
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const step = state.sequenceSteps.find((entry) => entry.id === where.id);
                if (!step) throw new Error('step not found');
                Object.assign(step, data);
                return clone(step);
            }),
            findMany: vi.fn(async ({ where, select }: any) => {
                const rows = state.sequenceSteps.filter((entry) => entry.sequenceId === where.sequenceId);
                if (select) {
                    return clone(rows.map((row) => {
                        const projected: any = {};
                        Object.keys(select).forEach((key) => {
                            projected[key] = (row as any)[key];
                        });
                        return projected;
                    }));
                }
                return clone(rows);
            }),
            deleteMany: vi.fn(async ({ where }: any) => {
                const before = state.sequenceSteps.length;
                state.sequenceSteps = state.sequenceSteps.filter((entry) => {
                    if (entry.sequenceId !== where.sequenceId) return true;
                    if (where.id?.notIn?.includes(entry.id)) return true;
                    return false;
                });
                return { count: before - state.sequenceSteps.length };
            }),
        },
        taskRun: {
            findFirst: vi.fn(async ({ where, include, orderBy }: any) => {
                let rows = state.runs.filter((run) => {
                    if (where?.id && run.id !== where.id) return false;
                    if (where?.taskId && run.taskId !== where.taskId) return false;
                    if (where?.sequenceId && run.sequenceId !== where.sequenceId) return false;
                    if (where?.triggeredBy && run.triggeredBy !== where.triggeredBy) return false;
                    if (where?.orgId && run.orgId !== where.orgId) return false;
                    if (where?.status?.in && !where.status.in.includes(run.status)) return false;
                    return true;
                });
                if (orderBy?.createdAt === 'desc') {
                    rows = rows.sort((left, right) => (left.createdAt < right.createdAt ? 1 : -1));
                }
                const run = rows[0];
                if (!run) return null;
                if (include?.stepExecutions) {
                    return clone({
                        ...run,
                        stepExecutions: getRunStepExecutions(run.id),
                    });
                }
                return clone(run);
            }),
            create: vi.fn(async ({ data, include }: any) => {
                state.runCounter += 1;
                const createdRun = {
                    id: `run-${state.runCounter}`,
                    createdAt: new Date().toISOString(),
                    ...data,
                };
                state.runs.push(createdRun);
                const createdStepExecutions = (data.stepExecutions?.create || []).map((entry: any) => {
                    state.executionCounter += 1;
                    const created = {
                        id: `exec-${state.executionCounter}`,
                        runId: createdRun.id,
                        createdAt: new Date().toISOString(),
                        ...entry,
                    };
                    state.runStepExecutions.push(created);
                    return created;
                });
                if (include?.stepExecutions) {
                    return clone({ ...createdRun, stepExecutions: createdStepExecutions });
                }
                return clone(createdRun);
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const run = state.runs.find((entry) => entry.id === where.id);
                if (!run) throw new Error('run not found');
                Object.assign(run, data);
                return clone(run);
            }),
        },
        taskRunStepExecution: {
            count: vi.fn(async () => 0),
            updateMany: vi.fn(async () => ({ count: 0 })),
            update: vi.fn(async ({ where, data }: any) => {
                const execution = state.runStepExecutions.find((entry) => entry.id === where.id);
                if (!execution) throw new Error('execution not found');
                Object.assign(execution, data);
                return clone(execution);
            }),
        },
    };

    return { default: db };
});

describe('TaskSequenceService recurring template + dependency readiness', async () => {
    const { TaskSequenceService } = await import('./task-sequence.service.js');

    beforeEach(() => {
        state.tasks = [
            {
                id: 'task-origin',
                orgId: 'org-1',
                scheduleId: 'schedule-1',
                originTaskId: 'task-origin',
                title: 'Daily Sales MIS',
                description: null,
                narration: 'Schedule-level context',
                assignedTo: 'doer-1',
                reviewerId: 'reviewer-1',
                sequenceId: null,
            },
            {
                id: 'task-run-2',
                orgId: 'org-1',
                scheduleId: 'schedule-1',
                originTaskId: 'task-origin',
                title: 'Daily Sales MIS',
                description: null,
                narration: null,
                assignedTo: 'doer-1',
                reviewerId: 'reviewer-1',
                sequenceId: null,
            },
        ];
        state.sequences = [];
        state.sequenceSteps = [];
        state.runs = [];
        state.runStepExecutions = [];
        state.stepCounter = 0;
        state.runCounter = 0;
        state.executionCounter = 0;
    });

    it('reuses task template across recurring runs and unlocks parallel branches only when prerequisites complete', async () => {
        const service = new TaskSequenceService();

        const sequence = await service.saveTaskSequence({
            orgId: 'org-1',
            taskId: 'task-origin',
            title: 'Recurring Canonical Flow',
            description: null,
            processNarration: 'Flow narrative',
            llmPromptInput: 'LLM draft input',
            steps: [
                { id: 'step-1', title: 'Receive attachment', actorType: 'AGENT', actorRole: 'DOER', candidateKind: 'AI_AGENT', stepMode: 'EXECUTE', metadata: {} },
                { id: 'step-2', title: 'Save attachment', actorType: 'AGENT', actorRole: 'DOER', candidateKind: 'AI_AGENT', stepMode: 'EXECUTE', metadata: { dependsOnStepIds: ['step-1'] } },
                { id: 'step-3', title: 'Run VBA A', actorType: 'AGENT', actorRole: 'DOER', candidateKind: 'AI_AGENT', stepMode: 'EXECUTE', metadata: { dependsOnStepIds: ['step-2'], executionPattern: 'PARALLEL' } },
                { id: 'step-4', title: 'Run VBA B', actorType: 'HUMAN', actorRole: 'DOER', stepMode: 'EXECUTE', metadata: { dependsOnStepIds: ['step-2'], executionPattern: 'PARALLEL' } },
                { id: 'step-5', title: 'Final review gate', actorType: 'HUMAN', actorRole: 'REVIEWER', stepMode: 'REVIEW', metadata: { dependsOnStepIds: ['step-3', 'step-4'] } },
            ],
        });

        expect(sequence?.id).toBeTruthy();
        const family = state.tasks.filter((task) => task.scheduleId === 'schedule-1');
        expect(new Set(family.map((task) => task.sequenceId)).size).toBe(1);
        expect(family[0].sequenceId).toBe(sequence?.id);
        expect(sequence?.metadata?.processNarration).toBe('Flow narrative');
        expect(family.map((task) => task.narration)).toEqual(['Schedule-level context', null]);

        const run = await service.ensureRunForTask({
            orgId: 'org-1',
            taskId: 'task-run-2',
            scheduledAt: new Date('2026-04-20T00:00:00.000Z'),
            triggeredBy: 'SCHEDULED',
            assignedTo: 'doer-1',
            reviewerId: 'reviewer-1',
        });

        const byOrder = (orderIndex: number) =>
            state.runStepExecutions.find((entry) => {
                const step = state.sequenceSteps.find((candidate) => candidate.id === entry.sequenceStepId);
                return entry.runId === run.id && step?.orderIndex === orderIndex;
            })!;

        expect(byOrder(1).status).toBe('READY');
        expect(byOrder(2).status).toBe('BLOCKED');
        expect(byOrder(3).status).toBe('BLOCKED');
        expect(byOrder(4).status).toBe('BLOCKED');
        expect(byOrder(5).status).toBe('BLOCKED');

        byOrder(1).status = 'COMPLETED';
        await service.reconcileRunStepReadiness(run.id);
        expect(byOrder(2).status).toBe('READY');

        byOrder(2).status = 'COMPLETED';
        await service.reconcileRunStepReadiness(run.id);
        expect(byOrder(3).status).toBe('READY');
        expect(byOrder(4).status).toBe('READY');

        byOrder(3).status = 'COMPLETED';
        await service.reconcileRunStepReadiness(run.id);
        expect(byOrder(5).status).toBe('BLOCKED');

        byOrder(4).status = 'COMPLETED';
        await service.reconcileRunStepReadiness(run.id);
        expect(byOrder(5).status).toBe('READY');

        for (const execution of state.runStepExecutions.filter((entry) => entry.runId === run.id)) {
            execution.status = 'COMPLETED';
        }
        state.runs.find((entry) => entry.id === run.id)!.status = 'COMPLETED';

        const nextOccurrenceRun = await service.ensureRunForTask({
            orgId: 'org-1',
            taskId: 'task-origin',
            scheduledAt: new Date('2026-04-21T00:00:00.000Z'),
            triggeredBy: 'SCHEDULED',
            assignedTo: 'doer-1',
            reviewerId: 'reviewer-1',
        });
        const nextOccurrenceExecutions = state.runStepExecutions.filter((entry) => entry.runId === nextOccurrenceRun.id);
        expect(nextOccurrenceRun.id).not.toBe(run.id);
        expect(nextOccurrenceExecutions).toHaveLength(5);
        expect(nextOccurrenceExecutions.map((entry) => entry.status)).toEqual([
            'READY',
            'BLOCKED',
            'BLOCKED',
            'BLOCKED',
            'BLOCKED',
        ]);
        expect(state.sequenceSteps.map((step) => step.status)).toEqual(['PENDING', 'PENDING', 'PENDING', 'PENDING', 'PENDING']);
    });
});
