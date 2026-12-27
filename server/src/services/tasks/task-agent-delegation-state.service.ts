import prisma from '../../lib/prisma.js';
import { emitToUser } from '../../lib/socket.js';
import { AppError } from '../../lib/app-error.js';
import { TaskCursorService } from './task-cursor.service.js';
import { TaskAgentDelegationService } from './task-agent-delegation.service.js';
import { deriveDelegationEffectiveStatus } from './task-types.js';
import { recordAudit } from './task-common-helpers.js';

export class TaskAgentDelegationStateService {
    static async buildAgentDelegationState(orgId: string, taskId: string, delegation: any) {
        const dispatch = delegation.metadata?.dispatch || null;
        const dispatchSessionId = dispatch?.agentSessionId || null;
        const dispatchSessionKey = dispatch?.sessionKey || null;

        const [agentSession, stepExecution, taskRun] = await Promise.all([
            dispatchSessionId || dispatchSessionKey || delegation.stepExecutionId
                ? prisma.agentSession.findFirst({
                    where: {
                        task: { orgId },
                        taskId,
                        ...(dispatchSessionId
                            ? { id: dispatchSessionId }
                            : dispatchSessionKey
                                ? { sessionKey: dispatchSessionKey }
                                : { stepExecutionId: delegation.stepExecutionId }),
                    },
                    orderBy: { startedAt: 'desc' },
                    select: {
                        id: true,
                        taskId: true,
                        taskRunId: true,
                        stepExecutionId: true,
                        sessionKey: true,
                        agentRole: true,
                        status: true,
                        modelId: true,
                        startedAt: true,
                        endedAt: true,
                        lastHeartbeatAt: true,
                        errorMessage: true,
                        blockedCategory: true,
                        blockedReason: true,
                        summary: true,
                    },
                })
                : null,
            delegation.stepExecutionId
                ? prisma.taskRunStepExecution.findFirst({
                    where: {
                        id: delegation.stepExecutionId,
                        run: { orgId, taskId },
                    },
                    select: {
                        id: true,
                        runId: true,
                        sequenceStepId: true,
                        status: true,
                        selectedMode: true,
                        selectedCandidateKind: true,
                        externalRunRef: true,
                        startedAt: true,
                        completedAt: true,
                        outputSummary: true,
                        evidence: true,
                        metadata: true,
                        sequenceStep: {
                            select: {
                                id: true,
                                title: true,
                                description: true,
                                orderIndex: true,
                                actorRole: true,
                                actorType: true,
                                stepMode: true,
                            },
                        },
                    },
                })
                : null,
            delegation.taskRunId
                ? prisma.taskRun.findFirst({
                    where: { id: delegation.taskRunId, orgId, taskId },
                    select: {
                        id: true,
                        status: true,
                        startedAt: true,
                        completedAt: true,
                    },
                })
                : null,
        ]);

        const latestDoneEvent = agentSession?.id
            ? await prisma.agentEvent.findFirst({
                where: {
                    agentSessionId: agentSession.id,
                    eventType: { in: ['DONE', 'ERROR', 'STATUS_CHANGE'] },
                },
                orderBy: { timestamp: 'desc' },
                select: {
                    id: true,
                    eventType: true,
                    payload: true,
                    timestamp: true,
                },
            })
            : null;
        const recentEvents = agentSession?.id
            ? await prisma.agentEvent.findMany({
                where: {
                    agentSessionId: agentSession.id,
                    eventType: { in: ['STATUS_CHANGE', 'PROGRESS', 'HEARTBEAT', 'TOOL_REQUESTED', 'TOOL_COMPLETED', 'TOOL_BLOCKED', 'GOVERNANCE_ALLOWED', 'HUMAN_CHECKPOINT_REQUIRED', 'ERROR', 'DONE'] },
                },
                orderBy: { timestamp: 'desc' },
                take: 20,
                select: {
                    id: true,
                    eventType: true,
                    payload: true,
                    timestamp: true,
                },
            })
            : [];

        const effectiveStatus = deriveDelegationEffectiveStatus({
            delegationStatus: delegation.status,
            stepStatus: stepExecution?.status || null,
            sessionStatus: agentSession?.status || null,
            dispatchStatus: dispatch?.promptDispatch?.status || dispatch?.status || null,
        });

        return {
            delegationId: delegation.id,
            status: delegation.status,
            effectiveStatus,
            isTerminal: ['COMPLETED', 'FAILED', 'CANCELLED', 'STALE', 'SKIPPED', 'REVOKED', 'REJECTED'].includes(effectiveStatus),
            agentSession: agentSession ? {
                ...agentSession,
                status: agentSession.status,
            } : null,
            stepExecution,
            taskRun,
            outputSummary: stepExecution?.outputSummary
                || (latestDoneEvent?.payload as any)?.output
                || (agentSession?.summary as any)?.output
                || null,
            recentEvents,
        };
    }

    static async listAgentDelegations(orgId: string, taskId: string) {
        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId }
        });

        if (!task) {
            throw new AppError('Task not found', 404);
        }

        const delegations = await prisma.taskExecutionDelegation.findMany({
            where: { taskId, orgId },
            orderBy: { createdAt: 'desc' },
        });

        return Promise.all(
            delegations.map(async (delegation: any) => {
                const execution = await this.buildAgentDelegationState(orgId, taskId, delegation);
                return {
                    ...delegation,
                    effectiveStatus: execution.effectiveStatus,
                    isTerminal: execution.isTerminal,
                    linkedAgentSession: execution.agentSession,
                    stepExecutionState: execution.stepExecution,
                    taskRunState: execution.taskRun,
                    outputSummary: execution.outputSummary,
                    recentEvents: execution.recentEvents,
                };
            }),
        );
    }

    static async getAgentDelegationState(orgId: string, taskId: string, delegationId: string) {
        const delegation = await prisma.taskExecutionDelegation.findFirst({
            where: { id: delegationId, taskId, orgId },
        });

        if (!delegation) {
            throw new AppError('Delegation not found', 404);
        }

        const state = await this.buildAgentDelegationState(orgId, taskId, delegation);

        const TERMINAL_STATUSES = new Set(['COMPLETED', 'FAILED', 'CANCELLED', 'STALE', 'SKIPPED', 'REVOKED', 'REJECTED']);
        if (delegation.status === 'ACTIVE' && TERMINAL_STATUSES.has(state.effectiveStatus)) {
            await prisma.taskExecutionDelegation.updateMany({
                where: { id: delegationId, status: 'ACTIVE' },
                data: { status: state.effectiveStatus as any, updatedAt: new Date() },
            });
        }

        return state;
    }

    static async controlAgentDelegation(
        orgId: string,
        actor: { userId: string; role: string },
        taskId: string,
        delegationId: string,
        action: 'pause' | 'resume' | 'stop',
    ) {
        const task = await prisma.task.findFirst({ where: { id: taskId, orgId } });
        if (!task) throw new AppError('Task not found', 404);

        const delegation = await prisma.taskExecutionDelegation.findFirst({
            where: { id: delegationId, taskId, orgId },
        });
        if (!delegation) throw new AppError('Delegation not found', 404);

        const stepExecution = delegation.stepExecutionId
            ? await prisma.taskRunStepExecution.findFirst({
                where: { id: delegation.stepExecutionId },
                select: { selectedUserId: true },
            })
            : null;

        const stepOwner = stepExecution?.selectedUserId;
        const isAdmin = actor.role === 'ADMIN';
        const isStepOwner = Boolean(stepOwner && actor.userId === stepOwner);

        if (!isAdmin && !isStepOwner) {
            throw new AppError('Only the step owner or Admin can control this agent', 403);
        }

        if (action === 'pause') {
            await prisma.task.update({
                where: { id: taskId },
                data: { status: 'ON_HOLD', queueState: 'ON_HOLD' },
            });
            await recordAudit(actor.userId, 'AGENT_PAUSED', taskId, { delegationId });
            { const p = new Set([task.createdById, task.assignedTo, task.reviewerId, actor.userId].filter(Boolean) as string[]); for (const uid of p) emitToUser(uid, 'TASK_UPDATED', { taskId, status: 'ON_HOLD' }); }
            return { action: 'pause', taskStatus: 'ON_HOLD' };
        }

        if (action === 'resume') {
            const lane = delegation.targetAgentRole as string;
            const status = lane === 'REVIEWER' ? 'PENDING_REVIEW' : 'IN_PROGRESS';
            const queueState = lane === 'REVIEWER' ? 'IN_REVIEW' : 'PICKED_UP';
            await prisma.task.update({
                where: { id: taskId },
                data: { status, queueState },
            });
            await TaskCursorService.advanceWorkflowCursor(orgId, taskId, actor.userId);
            await recordAudit(actor.userId, 'AGENT_RESUMED', taskId, { delegationId });
            { const p = new Set([task.createdById, task.assignedTo, task.reviewerId, actor.userId].filter(Boolean) as string[]); for (const uid of p) emitToUser(uid, 'TASK_UPDATED', { taskId, status }); }
            return { action: 'resume', taskStatus: status };
        }

        if (action === 'stop') {
            await prisma.task.update({
                where: { id: taskId },
                data: { status: 'CANCELLED', queueState: 'ASSIGNEE_QUEUE' },
            });
            await prisma.taskExecutionDelegation.update({
                where: { id: delegationId },
                data: { status: 'REVOKED', revokedAt: new Date() },
            });
            if ((delegation as any).linkedAgentSessionId) {
                await prisma.agentSession.update({
                    where: { id: (delegation as any).linkedAgentSessionId },
                    data: { status: 'CANCELLED' },
                }).catch(() => {});
            }
            await recordAudit(actor.userId, 'AGENT_STOPPED', taskId, { delegationId });
            { const p = new Set([task.createdById, task.assignedTo, task.reviewerId, actor.userId].filter(Boolean) as string[]); for (const uid of p) emitToUser(uid, 'TASK_UPDATED', { taskId, status: 'CANCELLED' }); }
            return { action: 'stop', taskStatus: 'CANCELLED' };
        }

        throw new AppError(`Unknown control action "${action}"`, 400);
    }

    static async resumeSessionFromCheckpoint(
        orgId: string,
        actor: { userId: string; role: string },
        taskId: string,
        delegationId: string,
    ) {
        const task = await prisma.task.findFirst({ where: { id: taskId, orgId } });
        if (!task) throw new AppError('Task not found', 404);

        const delegation = await prisma.taskExecutionDelegation.findFirst({
            where: { id: delegationId, taskId, orgId },
        });
        if (!delegation) throw new AppError('Delegation not found', 404);

        const dispatch = (delegation.metadata as any)?.dispatch || {};
        const blockedSession = await prisma.agentSession.findFirst({
            where: {
                taskId,
                task: { orgId },
                status: 'BLOCKED',
                ...(dispatch.agentSessionId ? { id: dispatch.agentSessionId } : {}),
                blockedCategory: 'SKILL_POOL_RESTRICTION' as any,
            },
            orderBy: { startedAt: 'desc' },
            select: { id: true, agentRole: true, summary: true, personaId: true },
        });

        if (!blockedSession) {
            throw new AppError('No skill pool restriction checkpoint found for this session', 404);
        }

        const checkpoint = blockedSession.summary as any;
        const messages = Array.isArray(checkpoint?.conversationHistory) ? checkpoint.conversationHistory : null;
        if (!messages?.length) {
            throw new AppError('Checkpoint has no conversation history — cannot resume', 409);
        }

        await prisma.agentSession.update({
            where: { id: blockedSession.id },
            data: { status: 'CANCELLED', endedAt: new Date() },
        }).catch(() => {});

        return TaskAgentDelegationService.delegateTaskToAgent(orgId, actor, taskId, {
            targetAgentRole: blockedSession.agentRole as 'DOER' | 'REVIEWER',
            candidateKind: (delegation.candidateKind as any) || 'AI_AGENT',
            candidateLabel: (delegation as any).candidateLabel || 'LENS AI Agent',
            personaId: blockedSession.personaId || null,
            sequenceStepId: null,
            metadata: {
                resumedFrom: blockedSession.id,
                resumeReason: 'skill_pool_restriction_resolved',
                checkpointMessages: messages,
            },
        });
    }
}
