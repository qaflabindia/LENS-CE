import prisma from '../../lib/prisma.js';
import { AppError } from '../../lib/app-error.js';
import { Prisma } from '@prisma/client';
import { randomUUID, createHash } from 'node:crypto';
import { TaskSequenceService } from '../task-sequence.service.js';
import { VeramoService } from '../veramo.service.js';
import { TrustAnchorProviderRegistry } from '../../ledger/trust-anchor-provider.js';
import { TaskSequenceOpsService } from './task-sequence-ops.service.js';
import { TaskCursorService } from './task-cursor.service.js';
import { TaskAgentDispatchService } from './task-agent-dispatch.service.js';
import { TaskAgentExecutionService } from './task-agent-execution.service.js';
import { TaskService } from '../task.service.js';
import { type AgentContext, AGENT_RECLAIMABLE_STATUSES } from './task-types.js';
import {
    findUserDid,
    getLastLedgerTxId,
    recordAudit,
    notifyAgentPickup,
} from './task-common-helpers.js';

export class TaskAgentClaimService {
    static async prepareAgentReclaim(
        agent: AgentContext,
        taskId: string,
        requestedMode: 'RESTART' | 'RESUME' | undefined,
    ): Promise<{
        reopened: boolean;
        executionMode: 'RESTART' | 'RESUME';
        runId: string | null;
        previousRunId: string | null;
        startingStep: string | null;
    }> {
        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId: agent.orgId },
            select: {
                id: true,
                status: true,
                assignedTo: true,
                sequenceId: true,
                originTaskId: true,
                scheduledDate: true,
                reviewerId: true,
            },
        });
        if (!task) {
            throw new AppError('Task not found', 404);
        }

        if (!AGENT_RECLAIMABLE_STATUSES.has(task.status)) {
            const active = await TaskCursorService.resolveActiveRunStep(agent.orgId, taskId, 'DOER');
            return {
                reopened: false,
                executionMode: 'RESUME',
                runId: active.run?.id || null,
                previousRunId: null,
                startingStep: active.stepExecution?.sequenceStep?.title || null,
            };
        }
        if (task.assignedTo !== agent.userId) {
            throw new AppError('Only the assigned doer can reclaim this task.', 403);
        }

        const effectiveMode: 'RESTART' | 'RESUME' = requestedMode
            ?? (task.status === 'IN_PROGRESS' ? 'RESUME' : 'RESTART');

        const effectiveSequenceId = await TaskSequenceOpsService.resolveEffectiveSequenceId(agent.orgId, task);
        if (!effectiveSequenceId) {
            throw new AppError('Configure workflow steps before reclaiming this task.', 409);
        }

        const result = await prisma.$transaction(async (tx) => {
            const changed = await tx.task.updateMany({
                where: {
                    id: taskId,
                    orgId: agent.orgId,
                    assignedTo: agent.userId,
                    status: task.status,
                },
                data: {
                    status: 'PENDING',
                    queueState: 'ASSIGNEE_QUEUE',
                    completedAt: null,
                    holdReason: null,
                    pickedUpAt: null,
                    pickedUpById: null,
                    checkoutSessionId: null,
                    executionLockedAt: null,
                },
            });
            if (changed.count !== 1) {
                throw new AppError('Task reclaim state changed concurrently. Refresh and retry.', 409);
            }

            const previousRun = await tx.taskRun.findFirst({
                where: { taskId, orgId: agent.orgId },
                orderBy: { createdAt: 'desc' },
                select: { id: true },
            });

            let runId = previousRun?.id || null;
            let startingStep: string | null = null;
            if (effectiveMode === 'RESTART') {
                const now = new Date();
                await tx.taskRun.updateMany({
                    where: {
                        taskId,
                        orgId: agent.orgId,
                        status: { in: ['PENDING', 'READY', 'RUNNING'] },
                    },
                    data: { status: 'CANCELLED', completedAt: now },
                });
                await tx.taskExecutionDelegation.updateMany({
                    where: { taskId, orgId: agent.orgId, status: { in: ['PENDING', 'ACTIVE'] } },
                    data: { status: 'REVOKED', revokedAt: now },
                });
                await tx.agentSession.updateMany({
                    where: {
                        taskId,
                        status: { in: ['QUEUED', 'RUNNING', 'WAITING_FOR_TOOL', 'BLOCKED'] },
                        NOT: { sessionKey: agent.sessionKey },
                    },
                    data: { status: 'CANCELLED', cancelledAt: now, endedAt: now },
                });

                const freshRun = await new TaskSequenceService(tx).createFreshRunForTask({
                    orgId: agent.orgId,
                    taskId,
                    sequenceId: effectiveSequenceId,
                    scheduledAt: task.scheduledDate,
                    triggeredBy: 'REOPEN',
                    selectedUserId: agent.userId,
                    assignedTo: task.assignedTo,
                    reviewerId: task.reviewerId,
                    restartedFromRunId: previousRun?.id || null,
                });
                runId = freshRun.id;
                const firstStep = await tx.taskRunStepExecution.findFirst({
                    where: { runId: freshRun.id, status: 'READY' },
                    include: { sequenceStep: { select: { title: true } } },
                    orderBy: { sequenceStep: { orderIndex: 'asc' } },
                });
                startingStep = firstStep?.sequenceStep.title || null;
            } else {
                const activeRun = await tx.taskRun.findFirst({
                    where: {
                        taskId,
                        orgId: agent.orgId,
                        status: { in: ['PENDING', 'READY', 'RUNNING'] },
                    },
                    include: {
                        stepExecutions: {
                            where: {
                                status: { in: ['PENDING', 'READY', 'ACTIVE', 'BLOCKED'] },
                                sequenceStep: { actorRole: 'DOER' },
                            },
                            include: { sequenceStep: { select: { title: true, orderIndex: true } } },
                            orderBy: { sequenceStep: { orderIndex: 'asc' } },
                            take: 1,
                        },
                    },
                    orderBy: { createdAt: 'desc' },
                });
                runId = activeRun?.id || runId;
                startingStep = activeRun?.stepExecutions[0]?.sequenceStep.title || null;
                if (!startingStep) {
                    throw new AppError(
                        'The previous run has no incomplete DOER step to resume. Reclaim with mode RESTART to begin again from Step 1.',
                        409,
                    );
                }
            }

            await tx.auditLog.create({
                data: {
                    userId: agent.userId,
                    action: 'AGENT_TASK_RECLAIMED',
                    entityType: 'TASK',
                    entityId: taskId,
                    newValue: {
                        previousStatus: task.status,
                        executionMode: effectiveMode,
                        previousRunId: previousRun?.id || null,
                        runId,
                        startingStep,
                    },
                },
            });
            if (effectiveMode === 'RESTART') {
                await tx.workflowConversation.updateMany({
                    where: { taskId },
                    data: {
                        agentMessages: [],
                        chatHistory: Prisma.DbNull,
                    },
                });
            }

            return {
                reopened: true,
                executionMode: effectiveMode,
                runId,
                previousRunId: previousRun?.id || null,
                startingStep,
            };
        });
        return result;
    }

    static async agentClaim(agent: AgentContext, taskId: string) {
        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId: agent.orgId }
        });

        if (!task) {
            throw new AppError('Task not found', 404);
        }

        if (task.status !== 'PENDING' && task.status !== 'IN_PROGRESS') {
            throw new AppError('Task is not claimable', 409);
        }

        await TaskSequenceOpsService.requireConfiguredSteps(agent.orgId, taskId, task as any);

        const activeDelegation = prisma.taskExecutionDelegation?.findFirst
            ? await prisma.taskExecutionDelegation.findFirst({
                where: { taskId, targetAgentRole: 'DOER', status: 'ACTIVE' },
                select: { id: true, personaId: true, metadata: true },
            })
            : null;
        const activeRunStep = await TaskCursorService.resolveActiveRunStep(agent.orgId, taskId, 'DOER');
        const existingSession = await TaskAgentDispatchService.ensureAgentSession(agent, taskId, {
            taskRunId: activeRunStep.run?.id || null,
            stepExecutionId: activeRunStep.stepExecution?.id || null,
            personaId: activeDelegation?.personaId || null,
            heartbeatRunId: (activeDelegation?.metadata as any)?.dispatch?.heartbeatRunId || null,
            revive: true,
        });
        let priorTerminalCheckoutSessionId: string | null = null;
        if (task.checkoutSessionId && task.checkoutSessionId !== existingSession.id) {
            const checkoutOwner = await prisma.agentSession.findFirst({
                where: {
                    id: task.checkoutSessionId,
                    taskId,
                    agentUserId: agent.userId,
                    status: { in: ['COMPLETED', 'FAILED', 'CANCELLED', 'STALE'] },
                },
                select: { id: true },
            });
            priorTerminalCheckoutSessionId = checkoutOwner?.id ?? null;
        }
        const lockedAt = new Date();
        const claimData = {
            status: 'IN_PROGRESS',
            queueState: 'PICKED_UP',
            ...(task.pickedUpAt ? {} : { pickedUpAt: lockedAt }),
            ...(task.pickedUpById ? {} : { pickedUpById: task.assignedTo || agent.userId }),
            checkoutSessionId: existingSession.id,
            executionLockedAt: lockedAt,
        };
        const claimResult = prisma.task.updateMany
            ? await prisma.task.updateMany({
                where: {
                    id: taskId,
                    orgId: agent.orgId,
                    status: { in: ['PENDING', 'IN_PROGRESS'] },
                    OR: [
                        { checkoutSessionId: null, executionLockedAt: null },
                        { checkoutSessionId: existingSession.id },
                        ...(priorTerminalCheckoutSessionId
                            ? [{ checkoutSessionId: priorTerminalCheckoutSessionId }]
                            : []),
                    ],
                },
                data: claimData as any,
            })
            : await prisma.task.update({
                where: { id: taskId },
                data: claimData as any,
            }).then(() => ({ count: 1 }));

        if (claimResult.count === 0) {
            throw new AppError('Task is already claimed by another session', 409);
        }

        const session = await prisma.agentSession.update({
            where: { id: existingSession.id },
            data: {
                checkoutSessionId: existingSession.id,
                executionLockedAt: lockedAt,
            },
        });
        const updatedTask = prisma.task.findUnique
            ? await prisma.task.findUnique({
                where: { id: taskId },
                include: { organization: true, assignee: true, reviewer: true },
            })
            : await prisma.task.findFirst({
                where: { id: taskId, orgId: agent.orgId },
                include: { organization: true, assignee: true, reviewer: true },
            });
        if (!updatedTask) {
            throw new AppError('Task not found', 404);
        }

        await TaskService.progressRunStepForTask(agent.orgId, taskId, 'DOER', 'START', {
            selectedUserId: agent.userId,
            selectedMode: 'AGENT',
            selectedCandidateKind: 'AI_AGENT',
        });

        let trustReceipt = null;
        let ledgerTxId = null;
        let trustAnchorProvider = null;
        try {
            const agentUser = await findUserDid(agent.userId);
            if (agentUser?.did) {
                const step = await TaskCursorService.resolveActiveRunStep(agent.orgId, taskId, 'DOER');
                if (step.stepExecution) {
                    const evidenceHash = createHash('sha256')
                        .update(JSON.stringify({
                            taskId,
                            previousState: task.status,
                            newState: 'IN_PROGRESS',
                            pickedUpById: (updatedTask as any).pickedUpById || agent.userId,
                        }))
                        .digest('hex');

                    trustReceipt = await VeramoService.issueStepReceiptVC(
                        agentUser.did,
                        step.stepExecution.id,
                        taskId,
                        'CLAIMED: Task accepted for execution',
                        evidenceHash
                    );

                    const delegationClient = prisma.taskExecutionDelegation;
                    const delegation = delegationClient?.findFirst
                        ? await delegationClient.findFirst({
                            where: { taskId, targetAgentRole: 'DOER', status: 'ACTIVE' }
                        })
                        : null;
                    const sessionHex = (session as any).summary?.sessionHex || `0x${taskId.slice(0, 8).toUpperCase()}`;
                    const parentHash = await getLastLedgerTxId(taskId);

                    const anchorReceipt = await TrustAnchorProviderRegistry.anchorStateTransition({
                        id: randomUUID(),
                        orgId: agent.orgId,
                        taskId,
                        sessionHex,
                        delegationId: delegation?.id || 'DIRECT_ASSIGNMENT',
                        previousState: task.status,
                        newState: 'IN_PROGRESS',
                        eventType: 'MAKER_CLAIM',
                        parentHash,
                        makerAgent: agentUser.did,
                        checkerAgent: '',
                        authorityScope: ['claim_task', 'execute_workflow'],
                        riskLevel: 'MEDIUM',
                        policyVersion: (updatedTask.organization as any).policyVersion || 'V1.0',
                        policyHash: (session as any).promptContextHash || createHash('sha256').update(JSON.stringify((updatedTask.organization as any).settings || 'DEFAULT_POLICY')).digest('hex'),
                        datasetHash: evidenceHash,
                        modelVersion: (session as any).modelId || 'CLAUDE_3_5_SONNET',
                        confidenceScore: 1,
                        actor: 'AI_AGENT',
                        signatures: [agentUser.did]
                    });
                    ledgerTxId = anchorReceipt.transactionId;
                    trustAnchorProvider = anchorReceipt.provider;

                    const stepClient = prisma.taskRunStepExecution;
                    if (stepClient?.update) {
                        await stepClient.update({
                            where: { id: step.stepExecution.id },
                            data: {
                                metadata: {
                                    ...(step.stepExecution.metadata as Record<string, unknown> || {}),
                                    trustReceipt,
                                    ledgerTxId,
                                    trustAnchorProvider,
                                },
                            },
                        });
                    }
                }
            }
        } catch (e) {
            console.error('Failed to generate claim trust receipt or anchor to ledger:', e);
        }

        await TaskAgentExecutionService.logAgentEvent(agent, taskId, 'TASK_CLAIMED', {
            status: 'IN_PROGRESS',
            trustReceipt: !!trustReceipt,
            ledgerTxId,
            trustAnchorProvider,
        });
        await recordAudit(agent.userId, 'AGENT_TASK_CLAIMED', taskId, {
            status: 'IN_PROGRESS',
            trustReceipt: !!trustReceipt,
            ledgerTxId,
            trustAnchorProvider,
        });
        await notifyAgentPickup(task as any, updatedTask as any, agent);

        return updatedTask;
    }
}
