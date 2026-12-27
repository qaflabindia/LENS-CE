import prisma from '../lib/prisma.js';
import type { Prisma } from '@prisma/client';

type TaskRunContext = {
    orgId: string;
    taskId: string;
    sequenceId?: string | null;
    scheduledAt?: Date | null;
    triggeredBy?: 'SCHEDULED' | 'MANUAL' | 'RETRY' | 'REOPEN';
    selectedUserId?: string | null;
    assignedTo?: string | null;
    reviewerId?: string | null;
    restartedFromRunId?: string | null;
};

export class TaskSequenceService {
    constructor(private readonly db: typeof prisma | Prisma.TransactionClient = prisma) {}

    private static normalizeDependencyRefs(rawMetadata: any): string[] {
        if (!rawMetadata || typeof rawMetadata !== 'object') {
            return [];
        }

        const refs: string[] = [];
        const singleRef = typeof rawMetadata.dependsOnStepId === 'string' ? rawMetadata.dependsOnStepId.trim() : '';
        if (singleRef) refs.push(singleRef);

        const manyRefs = Array.isArray(rawMetadata.dependsOnStepIds) ? rawMetadata.dependsOnStepIds : [];
        for (const ref of manyRefs) {
            if (typeof ref === 'string' && ref.trim()) {
                refs.push(ref.trim());
            }
        }

        const blockedByRefs = Array.isArray(rawMetadata.blockedBy) ? rawMetadata.blockedBy : [];
        for (const ref of blockedByRefs) {
            if (typeof ref === 'string' && ref.trim()) {
                refs.push(ref.trim());
            }
        }

        return [...new Set(refs.filter((ref) => !['null', 'none', 'n/a'].includes(ref.toLowerCase())))];
    }

    private static buildMetadataWithDependencies(metadata: any, dependencyIds: string[]) {
        const source = metadata && typeof metadata === 'object' ? metadata : {};
        const blockedBy = [...dependencyIds];

        return {
            ...source,
            dependsOnStepId: dependencyIds[0] || null,
            dependsOnStepIds: dependencyIds,
            blockedBy,
        };
    }

    private static resolveDependencyIds(
        refs: string[],
        index: number,
        currentStepId: string,
        refToPersistedId: Map<string, string>,
        stepIdsInOrder: string[],
    ) {
        const dependencies: string[] = [];
        for (const ref of refs) {
            let resolvedId = refToPersistedId.get(ref) || null;
            if (!resolvedId && stepIdsInOrder.includes(ref)) {
                resolvedId = ref;
            }
            if (!resolvedId) {
                const asStepN = /^step[-_\s]?(\d+)$/i.exec(ref);
                if (asStepN) {
                    const pointer = Number(asStepN[1]);
                    if (Number.isInteger(pointer) && pointer >= 1 && pointer <= stepIdsInOrder.length) {
                        resolvedId = stepIdsInOrder[pointer - 1];
                    }
                }
            }
            if (!resolvedId) {
                const asNumber = Number(ref);
                if (Number.isInteger(asNumber) && asNumber >= 1 && asNumber <= stepIdsInOrder.length) {
                    resolvedId = stepIdsInOrder[asNumber - 1];
                }
            }
            if (resolvedId && resolvedId !== currentStepId && !dependencies.includes(resolvedId)) {
                dependencies.push(resolvedId);
            }
        }

        if (dependencies.length > 0) {
            return dependencies;
        }

        if (index > 0) {
            return [stepIdsInOrder[index - 1]];
        }

        return [];
    }

    private static resolveExecutionDependencyIds(stepExecution: any) {
        const metadata = stepExecution?.metadata && typeof stepExecution.metadata === 'object'
            ? stepExecution.metadata
            : {};

        const fromArray = Array.isArray(metadata.dependsOnStepIds)
            ? metadata.dependsOnStepIds.filter((entry: unknown) => typeof entry === 'string' && entry.trim()).map((entry: string) => entry.trim())
            : [];

        const fromSingle = typeof metadata.dependsOnStepId === 'string' && metadata.dependsOnStepId.trim()
            ? [metadata.dependsOnStepId.trim()]
            : [];

        const fromBlockedBy = Array.isArray(metadata.blockedBy)
            ? metadata.blockedBy.filter((entry: unknown) => typeof entry === 'string' && entry.trim()).map((entry: string) => entry.trim())
            : [];

        const fallback = stepExecution?.sequenceStep?.dependsOnStepId
            ? [String(stepExecution.sequenceStep.dependsOnStepId)]
            : [];

        return [...new Set([...fromArray, ...fromSingle, ...fromBlockedBy, ...fallback])];
    }

    // The template is shared by every occurrence, so a removed step must leave it or
    // future runs pick it up again. Steps that past runs executed cannot be deleted,
    // so they move to an ARCHIVED holder sequence; their executions keep pointing at them.
    private static async retireStepsWithRunHistory(
        tx: any,
        template: { id: string; orgId: string; title: string; origin: string },
        retainedStepIds: string[],
    ) {
        const retiredSteps: Array<{ id: string }> = await tx.taskSequenceStep.findMany({
            where: { sequenceId: template.id, id: { notIn: retainedStepIds } },
            select: { id: true },
        });
        if (retiredSteps.length === 0) return;

        const retiredAt = new Date().toISOString();
        const holder = await tx.taskSequence.create({
            data: {
                orgId: template.orgId,
                title: `${template.title} (retired steps)`,
                status: 'ARCHIVED',
                origin: template.origin,
                metadata: { retiredFromSequenceId: template.id, retiredAt },
            },
        });
        await tx.taskSequenceStep.updateMany({
            where: { id: { in: retiredSteps.map((step) => step.id) } },
            data: { sequenceId: holder.id },
        });
    }

    private async resolveTaskWithScheduleCanonical(
        dbClient: any,
        taskId: string,
        orgId: string,
    ) {
        const task = await dbClient.task.findFirst({
            where: { id: taskId, orgId },
            select: {
                id: true,
                orgId: true,
                scheduleId: true,
                originTaskId: true,
                title: true,
                description: true,
                assignedTo: true,
                reviewerId: true,
                sequenceId: true,
            },
        });

        if (!task) return null;

        if (!task.scheduleId || !task.originTaskId || task.originTaskId === task.id) {
            return { task, canonicalTask: task };
        }

        const originTask = await dbClient.task.findFirst({
            where: { id: task.originTaskId, orgId },
            select: {
                id: true,
                orgId: true,
                scheduleId: true,
                originTaskId: true,
                title: true,
                description: true,
                assignedTo: true,
                reviewerId: true,
                sequenceId: true,
            },
        });

        return { task, canonicalTask: originTask || task };
    }

    async getTaskSequence(taskId: string, orgId: string) {
        const context = await this.resolveTaskWithScheduleCanonical(this.db as any, taskId, orgId);
        const task = context?.task || null;
        const canonicalTask = context?.canonicalTask || null;

        if (!task) {
            throw new Error('Task not found');
        }

        const effectiveSequenceId = task.sequenceId || canonicalTask?.sequenceId || null;
        if (!effectiveSequenceId) {
            return null;
        }

        if (!task.sequenceId && effectiveSequenceId) {
            await (this.db as any).task.update({
                where: { id: task.id },
                data: { sequenceId: effectiveSequenceId },
            });
        }

        return (this.db as any).taskSequence.findUnique({
            where: { id: effectiveSequenceId },
            include: {
                steps: {
                    orderBy: { orderIndex: 'asc' },
                },
            },
        });
    }

    async ensureRunForTask(input: TaskRunContext) {
        let sequenceId = input.sequenceId || null;
        if (!sequenceId) {
            const context = await this.resolveTaskWithScheduleCanonical(this.db as any, input.taskId, input.orgId);
            const task = context?.task || null;
            const canonicalTask = context?.canonicalTask || null;

            if (!task) {
                throw new Error(`Task ${input.taskId} not found while ensuring run`);
            }

            const effectiveSequenceId = task.sequenceId || canonicalTask?.sequenceId || null;
            if (!effectiveSequenceId) {
                throw new Error(`Task ${input.taskId} does not have a configured sequence`);
            } else {
                sequenceId = effectiveSequenceId;
            }

            if (!task.sequenceId && effectiveSequenceId) {
                await (this.db as any).task.updateMany({
                    where: {
                        orgId: input.orgId,
                        id: { in: [task.id, canonicalTask?.id].filter(Boolean) as string[] },
                    },
                    data: { sequenceId: effectiveSequenceId },
                });
            }
        }

        const existingRun = await (this.db as any).taskRun.findFirst({
            where: {
                taskId: input.taskId,
                sequenceId,
                triggeredBy: input.triggeredBy || 'SCHEDULED',
                status: { in: ['PENDING', 'READY', 'RUNNING'] },
            },
            include: {
                stepExecutions: true,
            },
            orderBy: {
                createdAt: 'desc',
            },
        });

        if (existingRun?.stepExecutions?.length) {
            return existingRun;
        }

        if (!sequenceId) {
            throw new Error(`Task ${input.taskId} does not have a configured sequence`);
        }
        return this.createRunForSequence(input, sequenceId);
    }

    async createFreshRunForTask(input: TaskRunContext) {
        const sequence = await this.getTaskSequence(input.taskId, input.orgId);
        if (!sequence) {
            throw new Error(`Task ${input.taskId} does not have a configured sequence`);
        }
        return this.createRunForSequence(input, sequence.id);
    }

    private async createRunForSequence(input: TaskRunContext, sequenceId: string) {

        const sequence = await (this.db as any).taskSequence.findUnique({
            where: { id: sequenceId },
            include: {
                steps: {
                    orderBy: { orderIndex: 'asc' },
                },
            },
        });

        if (!sequence) {
            throw new Error(`Sequence ${sequenceId} not found while creating task run`);
        }
        if (!sequence.steps?.length) {
            throw new Error(`Sequence ${sequenceId} does not contain steps; human Doer must define steps before run creation`);
        }

        const runKey = `run:${input.taskId}:${Date.now()}`;
        const dependencyByStepId = new Map<string, string[]>();
        for (let index = 0; index < sequence.steps.length; index += 1) {
            const step = sequence.steps[index];
            const refs = TaskSequenceService.normalizeDependencyRefs(step.metadata);
            const deps = refs.length
                ? refs.filter((ref: string) => sequence.steps.some((candidate: any) => candidate.id === ref))
                : (step.dependsOnStepId ? [String(step.dependsOnStepId)] : (index > 0 ? [sequence.steps[index - 1]?.id].filter(Boolean) : []));
            dependencyByStepId.set(step.id, [...new Set(deps.filter((dep: string) => dep && dep !== step.id))]);
        }

        const run = await (this.db as any).taskRun.create({
            data: {
                orgId: input.orgId,
                taskId: input.taskId,
                sequenceId,
                runKey,
                status: 'READY',
                triggeredBy: input.triggeredBy || 'SCHEDULED',
                scheduledAt: input.scheduledAt || null,
                metadata: {
                    generatedBy: 'LENS_TASK_RUN_GENERATOR',
                    selectedUserId: input.selectedUserId || null,
                    restartedFromRunId: input.restartedFromRunId || null,
                },
                stepExecutions: {
                    create: sequence.steps.map((step: any) => ({
                        sequenceStepId: step.id,
                        status: (dependencyByStepId.get(step.id) || []).length === 0 ? 'READY' : 'BLOCKED',
                        selectedMode: step.actorType === 'HUMAN' ? 'HUMAN' : step.actorType === 'AGENT' ? 'AGENT' : 'HYBRID',
                        selectedUserId:
                            step.metadata?.plannedUserId || (
                                step.actorRole === 'DOER'
                                    ? (input.assignedTo || null)
                                    : step.actorRole === 'REVIEWER'
                                        ? (input.reviewerId || null)
                                        : (input.selectedUserId || null)
                            ),
                        selectedCandidateKind: step.candidateKind || null,
                        metadata: {
                            lane: step.actorRole || null,
                            stepMode: step.stepMode,
                            orderIndex: step.orderIndex,
                            plannedUserId: step.metadata?.plannedUserId || null,
                            dependsOnStepId: (dependencyByStepId.get(step.id) || [])[0] || null,
                            dependsOnStepIds: dependencyByStepId.get(step.id) || [],
                            blockedBy: dependencyByStepId.get(step.id) || [],
                        },
                    })),
                },
            },
            include: {
                stepExecutions: true,
            },
        });

        return run;
    }

    async reconcileRunStepReadiness(runId: string) {
        const run = await (this.db as any).taskRun.findFirst({
            where: { id: runId },
            include: {
                stepExecutions: {
                    include: { sequenceStep: true },
                    orderBy: { createdAt: 'asc' },
                },
            },
        });

        if (!run) {
            throw new Error(`Task run ${runId} not found while reconciling readiness`);
        }

        // ── Sync steps added to the sequence after this run was created ─────────
        // When a sequence is edited mid-run, new TaskSequenceStep rows exist but
        // have no corresponding TaskRunStepExecution. Create them now so the
        // cursor can include them in dependency resolution.
        const allSequenceSteps = await (this.db as any).taskSequenceStep.findMany({
            where: { sequenceId: run.sequenceId },
            orderBy: { orderIndex: 'asc' },
        });

        const currentStepIds = new Set<string>(allSequenceSteps.map((s: any) => s.id));

        // A step retired from the template mid-run keeps its execution as history.
        // Unfinished ones become SKIPPED so dependents unblock and the run can complete.
        const unfinishedRetiredExecutions = run.stepExecutions.filter((e: any) =>
            !currentStepIds.has(e.sequenceStepId) && !['COMPLETED', 'SKIPPED'].includes(e.status));
        if (unfinishedRetiredExecutions.length > 0) {
            const completedAt = new Date();
            await (this.db as any).taskRunStepExecution.updateMany({
                where: { id: { in: unfinishedRetiredExecutions.map((e: any) => e.id) } },
                data: { status: 'SKIPPED', completedAt },
            });
            for (const execution of unfinishedRetiredExecutions) {
                execution.status = 'SKIPPED';
                execution.completedAt = completedAt;
            }
        }

        const existingStepIds = new Set<string>(run.stepExecutions.map((e: any) => e.sequenceStepId));
        const missingSteps = allSequenceSteps.filter((s: any) => !existingStepIds.has(s.id));

        if (missingSteps.length > 0) {
            const dependencyByStepId = new Map<string, string[]>();
            for (let i = 0; i < allSequenceSteps.length; i++) {
                const step = allSequenceSteps[i];
                const refs = TaskSequenceService.normalizeDependencyRefs(step.metadata);
                const deps = refs.length
                    ? refs.filter((ref: string) => allSequenceSteps.some((s: any) => s.id === ref))
                    : step.dependsOnStepId
                        ? [String(step.dependsOnStepId)]
                        : i > 0 ? [allSequenceSteps[i - 1].id] : [];
                dependencyByStepId.set(step.id, [...new Set(deps.filter((d: string) => d && d !== step.id))]);
            }

            const taskRow = await (this.db as any).task.findFirst({
                where: { id: run.taskId },
                select: { assignedTo: true, reviewerId: true },
            });
            const assignedTo = taskRow?.assignedTo || (run.metadata as any)?.selectedUserId || null;
            const reviewerId = taskRow?.reviewerId || null;

            for (const step of missingSteps) {
                const deps = dependencyByStepId.get(step.id) || [];
                const selectedUserId = (step.metadata as any)?.plannedUserId || (
                    step.actorRole === 'REVIEWER' ? reviewerId : assignedTo
                );
                const created = await (this.db as any).taskRunStepExecution.create({
                    data: {
                        runId,
                        sequenceStepId: step.id,
                        status: 'BLOCKED',
                        selectedMode: step.actorType === 'HUMAN' ? 'HUMAN' : step.actorType === 'AGENT' ? 'AGENT' : 'HYBRID',
                        selectedUserId,
                        selectedCandidateKind: step.candidateKind || null,
                        metadata: {
                            lane: step.actorRole || null,
                            stepMode: step.stepMode,
                            orderIndex: step.orderIndex,
                            plannedUserId: (step.metadata as any)?.plannedUserId || null,
                            dependsOnStepId: deps[0] || null,
                            dependsOnStepIds: deps,
                            blockedBy: deps,
                        },
                    },
                    include: { sequenceStep: true },
                });
                run.stepExecutions.push(created);
                console.log(`[ReconcileRun] Backfilled step execution for step ${step.id} (orderIndex ${step.orderIndex}) in run ${runId}`);
            }
        }

        // ── Fix stale metadata.orderIndex caused by sequence reordering ───────
        for (const execution of run.stepExecutions) {
            const actual = execution.sequenceStep?.orderIndex;
            const stored = (execution.metadata as any)?.orderIndex;
            if (actual !== undefined && stored !== undefined && actual !== stored) {
                await (this.db as any).taskRunStepExecution.update({
                    where: { id: execution.id },
                    data: { metadata: { ...(execution.metadata as Record<string, unknown> || {}), orderIndex: actual } },
                });
                (execution.metadata as any).orderIndex = actual;
            }
        }

        const steps = run.stepExecutions || [];
        const executionByStepId = new Map<string, any>();
        for (const execution of steps) {
            executionByStepId.set(execution.sequenceStepId, execution);
        }

        const terminalSuccess = new Set(['COMPLETED', 'SKIPPED']);
        let hasFailure = false;
        let hasActive = false;
        let hasReady = false;
        let terminalCount = 0;
        const updates: Array<{ id: string; status: 'READY' | 'BLOCKED'; blockedBy: string[] }> = [];

        for (const execution of steps) {
            if (execution.status === 'FAILED') hasFailure = true;
            if (execution.status === 'ACTIVE') hasActive = true;
            if (execution.status === 'READY') hasReady = true;
            if (terminalSuccess.has(execution.status)) terminalCount += 1;

            if (!['PENDING', 'BLOCKED'].includes(execution.status)) {
                continue;
            }

            const deps = TaskSequenceService.resolveExecutionDependencyIds(execution);
            const unresolved = deps.filter((depStepId) => {
                const depExecution = executionByStepId.get(depStepId);
                if (!depExecution) return true;
                return !terminalSuccess.has(depExecution.status);
            });

            const nextStatus: 'READY' | 'BLOCKED' = unresolved.length === 0 ? 'READY' : 'BLOCKED';
            if (execution.status !== nextStatus || JSON.stringify((execution.metadata?.blockedBy || [])) !== JSON.stringify(unresolved)) {
                updates.push({ id: execution.id, status: nextStatus, blockedBy: unresolved });
            }
        }

        for (const update of updates) {
            const existing = steps.find((execution: any) => execution.id === update.id);
            await (this.db as any).taskRunStepExecution.update({
                where: { id: update.id },
                data: {
                    status: update.status,
                    metadata: {
                        ...(existing?.metadata || {}),
                        blockedBy: update.blockedBy,
                    },
                },
            });

            if (existing) {
                existing.status = update.status;
                existing.metadata = {
                    ...(existing.metadata || {}),
                    blockedBy: update.blockedBy,
                };
            }
        }

        hasActive = steps.some((execution: any) => execution.status === 'ACTIVE');
        hasReady = steps.some((execution: any) => execution.status === 'READY');
        hasFailure = steps.some((execution: any) => execution.status === 'FAILED');
        terminalCount = steps.filter((execution: any) => terminalSuccess.has(execution.status)).length;

        const allTerminalSuccess = steps.length > 0 && terminalCount === steps.length;
        const derivedRunStatus = hasFailure
            ? 'FAILED'
            : allTerminalSuccess
                ? 'COMPLETED'
                : (hasActive || hasReady ? 'RUNNING' : run.status);

        return {
            run,
            allTerminalSuccess,
            hasFailure,
            derivedRunStatus,
        };
    }

    async saveTaskSequence(input: {
        orgId: string;
        taskId: string;
        title?: string | null;
        description?: string | null;
        processNarration?: string | null;
        llmPromptInput?: string | null;
        steps: Array<{
            id?: string;
            title: string;
            description?: string | null;
            actorType: 'HUMAN' | 'AGENT' | 'MIXED';
            actorRole?: 'DOER' | 'REVIEWER' | null;
            candidateKind?: 'AI_AGENT' | 'CUSTOM_COMPATIBLE' | 'EXTERNAL' | null;
            stepMode: 'EXECUTE' | 'REVIEW' | 'APPROVAL' | 'HANDOFF';
            metadata?: {
                plannedUserId?: string | null;
                executionPattern?: 'SEQUENTIAL' | 'PARALLEL' | null;
                dependsOnStepId?: string | null;
                delegationNotes?: string | null;
                [key: string]: unknown;
            } | null;
        }>;
    }) {
        return (this.db as any).$transaction(async (tx: any) => {
            const context = await this.resolveTaskWithScheduleCanonical(tx, input.taskId, input.orgId);
            const task = context?.task || null;
            const canonicalTask = context?.canonicalTask || null;

            if (!task) {
                throw new Error('Task not found');
            }
            if (input.steps.length === 0) {
                throw new Error('Task sequence must contain at least one step');
            }

            const rootTask = canonicalTask || task;
            const familyWhere = task.scheduleId && task.originTaskId
                ? {
                    orgId: input.orgId,
                    scheduleId: task.scheduleId,
                    originTaskId: task.originTaskId,
                }
                : {
                    orgId: input.orgId,
                    id: { in: [...new Set([task.id, rootTask.id])] },
                };
            const familyTasks = await tx.task.findMany({
                where: familyWhere,
                select: { id: true },
            });
            const familyTaskIds = familyTasks.map((entry: any) => entry.id);

            const processNarration = typeof input.processNarration === 'string'
                ? input.processNarration.trim() || null
                : null;
            const baseSequenceData = {
                title: input.title || `${rootTask.title} Flow`,
                description: input.description ?? rootTask.description ?? null,
                status: 'DRAFT',
                metadata: {
                    generatedBy: 'LENS_DOER_SEQUENCE_BUILDER',
                    humanAssigned: Boolean(rootTask.assignedTo),
                    reviewerAssigned: Boolean(rootTask.reviewerId),
                    processNarration,
                    llmPromptInput: input.llmPromptInput || null,
                },
            };

            let sequence = null as any;
            const currentSequenceId = rootTask.sequenceId || task.sequenceId || null;
            let publishAsNewRevision = false;

            if (currentSequenceId) {
                publishAsNewRevision = false;
            }

            if (!currentSequenceId || publishAsNewRevision) {
                if (publishAsNewRevision && currentSequenceId) {
                    await tx.taskSequence.update({
                        where: { id: currentSequenceId },
                        data: { taskId: null },
                    });
                }

                sequence = await tx.taskSequence.create({
                    data: {
                        orgId: input.orgId,
                        taskId: rootTask.id,
                        scheduleId: rootTask.scheduleId,
                        origin: rootTask.scheduleId ? 'SCHEDULE' : 'TASK',
                        ...baseSequenceData,
                    },
                });

                await tx.task.updateMany({
                    where: { id: { in: familyTaskIds } },
                    data: { sequenceId: sequence.id },
                });

                if (currentSequenceId) {
                    const now = new Date();
                    await tx.taskRunStepExecution.updateMany({
                        where: {
                            run: {
                                taskId: { in: familyTaskIds },
                                sequenceId: currentSequenceId,
                                status: { in: ['PENDING', 'READY', 'RUNNING'] },
                            },
                            status: { in: ['PENDING', 'READY', 'ACTIVE', 'BLOCKED'] },
                        },
                        data: {
                            status: 'SKIPPED',
                            completedAt: now,
                        },
                    });

                    await tx.taskRun.updateMany({
                        where: {
                            taskId: { in: familyTaskIds },
                            sequenceId: currentSequenceId,
                            status: { in: ['PENDING', 'READY', 'RUNNING'] },
                        },
                        data: {
                            status: 'CANCELLED',
                            completedAt: now,
                        },
                    });

                    const stillAssignedCount = await tx.task.count({
                        where: {
                            orgId: input.orgId,
                            sequenceId: currentSequenceId,
                            id: { notIn: familyTaskIds },
                        },
                    });
                    if (stillAssignedCount === 0) {
                        await tx.taskSequence.update({
                            where: { id: currentSequenceId },
                            data: { status: 'ARCHIVED' },
                        });
                    }
                }
            } else {
                sequence = await tx.taskSequence.update({
                    where: { id: currentSequenceId },
                    data: baseSequenceData,
                });

                await tx.task.updateMany({
                    where: { id: { in: familyTaskIds } },
                    data: { sequenceId: sequence.id },
                });
            }

            const persistedStepIds: string[] = [];
            const stepRefToPersistedId = new Map<string, string>();

            if (publishAsNewRevision || !currentSequenceId) {
                for (let index = 0; index < input.steps.length; index += 1) {
                    const step = input.steps[index];
                    const created = await tx.taskSequenceStep.create({
                        data: {
                            sequenceId: sequence.id,
                            orderIndex: index + 1,
                            title: step.title,
                            description: step.description || null,
                            actorType: step.actorType,
                            actorRole: step.actorRole || null,
                            candidateKind: step.candidateKind || null,
                            stepMode: step.stepMode,
                            status: 'PENDING',
                            metadata: step.metadata || null,
                            dependsOnStepId: null,
                        },
                        select: { id: true },
                    });
                    persistedStepIds.push(created.id);
                    if (typeof step.id === 'string' && step.id.trim()) {
                        stepRefToPersistedId.set(step.id.trim(), created.id);
                    }
                    if (typeof step.title === 'string' && step.title.trim()) {
                        stepRefToPersistedId.set(step.title.trim(), created.id);
                    }
                    stepRefToPersistedId.set(String(index + 1), created.id);
                    stepRefToPersistedId.set(`step-${index + 1}`, created.id);
                }
            } else {
                const existingSteps = await tx.taskSequenceStep.findMany({
                    where: { sequenceId: sequence.id },
                    select: { id: true },
                });
                const existingIds = new Set(existingSteps.map((step: any) => step.id));
                const retainedStepIds: string[] = [];

                for (let index = 0; index < input.steps.length; index += 1) {
                    const step = input.steps[index];
                    const incomingStepId = step.id && existingIds.has(step.id) ? step.id : null;

                    if (incomingStepId) {
                        retainedStepIds.push(incomingStepId);
                        persistedStepIds.push(incomingStepId);
                        if (typeof step.id === 'string' && step.id.trim()) {
                            stepRefToPersistedId.set(step.id.trim(), incomingStepId);
                        }
                        if (typeof step.title === 'string' && step.title.trim()) {
                            stepRefToPersistedId.set(step.title.trim(), incomingStepId);
                        }
                        stepRefToPersistedId.set(String(index + 1), incomingStepId);
                        stepRefToPersistedId.set(`step-${index + 1}`, incomingStepId);
                        await tx.taskSequenceStep.update({
                            where: { id: incomingStepId },
                            data: {
                                orderIndex: index + 1,
                                title: step.title,
                                description: step.description || null,
                                actorType: step.actorType,
                                actorRole: step.actorRole || null,
                                candidateKind: step.candidateKind || null,
                                stepMode: step.stepMode,
                                status: 'PENDING',
                                metadata: step.metadata || null,
                                dependsOnStepId: null,
                            },
                        });
                    } else {
                        const createdStep = await tx.taskSequenceStep.create({
                            data: {
                                sequenceId: sequence.id,
                                orderIndex: index + 1,
                                title: step.title,
                                description: step.description || null,
                                actorType: step.actorType,
                                actorRole: step.actorRole || null,
                                candidateKind: step.candidateKind || null,
                                stepMode: step.stepMode,
                                status: 'PENDING',
                                metadata: step.metadata || null,
                                dependsOnStepId: null,
                            },
                            select: { id: true },
                        });
                        retainedStepIds.push(createdStep.id);
                        persistedStepIds.push(createdStep.id);
                        if (typeof step.id === 'string' && step.id.trim()) {
                            stepRefToPersistedId.set(step.id.trim(), createdStep.id);
                        }
                        if (typeof step.title === 'string' && step.title.trim()) {
                            stepRefToPersistedId.set(step.title.trim(), createdStep.id);
                        }
                        stepRefToPersistedId.set(String(index + 1), createdStep.id);
                        stepRefToPersistedId.set(`step-${index + 1}`, createdStep.id);
                    }
                }

                await tx.taskSequenceStep.deleteMany({
                    where: {
                        sequenceId: sequence.id,
                        id: { notIn: retainedStepIds },
                        runExecutions: { none: {} },
                    },
                });
                await TaskSequenceService.retireStepsWithRunHistory(tx, sequence, retainedStepIds);
            }

            for (let index = 0; index < input.steps.length; index += 1) {
                const step = input.steps[index];
                const stepId = persistedStepIds[index];
                if (!stepId) continue;

                const refs = TaskSequenceService.normalizeDependencyRefs(step.metadata);
                const dependencyIds = TaskSequenceService.resolveDependencyIds(
                    refs,
                    index,
                    stepId,
                    stepRefToPersistedId,
                    persistedStepIds,
                );

                await tx.taskSequenceStep.update({
                    where: { id: stepId },
                    data: {
                        dependsOnStepId: dependencyIds[0] || null,
                        metadata: TaskSequenceService.buildMetadataWithDependencies(step.metadata || null, dependencyIds),
                    },
                });
            }

            return tx.taskSequence.findUnique({
                where: { id: sequence.id },
                include: {
                    steps: {
                        orderBy: { orderIndex: 'asc' },
                    },
                },
            });
        });
    }
}
