import prisma from '../../lib/prisma.js';
import { emitToUser } from '../../lib/socket.js';
import { AppError } from '../../lib/app-error.js';
import { getOrchestrator } from '../orchestrator-registry.js';
import { AgentProvisioningService } from '../../agents/control/agent-provisioning.service.js';
import { ProviderUsageService } from '../provider-usage.service.js';
import { sanitizeAgentConfigSnapshot } from '../../agents/control/agent-session-lifecycle.js';
import { TaskCreationService } from './task-creation.service.js';
import { randomUUID, createHash } from 'node:crypto';
import type { AgentContext } from './task-types.js';
import { getAgentRole } from './task-delegation-prompt.js';
import { findUserDid } from './task-common-helpers.js';
import type { ConversationMessage } from '../../agents/types.js';

export class TaskAgentDispatchService {
    private static provisioner = new AgentProvisioningService(prisma);

    static async ensureAgentSession(
        agent: AgentContext,
        taskId: string,
        context?: {
            taskRunId?: string | null;
            stepExecutionId?: string | null;
            personaId?: string | null;
            checkoutSessionId?: string | null;
            executionLockedAt?: Date | null;
            runtimeConfigSnapshot?: unknown;
            providerConfigSnapshot?: unknown;
            heartbeatRunId?: string | null;
            revive?: boolean;
        },
    ) {
        const existing = await prisma.agentSession.findUnique({
            where: { sessionKey: agent.sessionKey }
        });

        if (existing) {
            if (existing.taskId !== taskId) {
                throw new AppError('Agent session key already bound to another task', 409);
            }

            const shouldRevive = context?.revive === true
                && ['COMPLETED', 'FAILED', 'CANCELLED', 'STALE'].includes(existing.status);
            const patch = {
                ...(shouldRevive ? {
                    status: 'RUNNING' as const,
                    endedAt: null,
                    cancelledAt: null,
                    blockedCategory: null,
                    blockedReason: null,
                    errorMessage: null,
                } : {}),
                ...(context?.taskRunId ? { taskRunId: context.taskRunId } : {}),
                ...(context?.stepExecutionId ? { stepExecutionId: context.stepExecutionId } : {}),
                ...(context?.personaId && !(existing as any).personaId ? { personaId: context.personaId } : {}),
                ...(context?.checkoutSessionId ? { checkoutSessionId: context.checkoutSessionId } : {}),
                ...(context?.executionLockedAt ? { executionLockedAt: context.executionLockedAt } : {}),
                ...(context?.runtimeConfigSnapshot ? { runtimeConfigSnapshot: context.runtimeConfigSnapshot } : {}),
                ...(context?.providerConfigSnapshot ? { providerConfigSnapshot: context.providerConfigSnapshot } : {}),
                ...(context?.heartbeatRunId && !(existing as any).heartbeatRunId ? { heartbeatRunId: context.heartbeatRunId } : {}),
                ...(!(existing as any).agentUserId ? { agentUserId: agent.userId } : {}),
            };

            if (Object.keys(patch).length > 0) {
                return prisma.agentSession.update({
                    where: { id: existing.id },
                    data: patch,
                });
            }

            return existing;
        }

        const agentUser = await findUserDid(agent.userId);
        const nonce = randomUUID();
        const sessionHex = createHash('sha256')
            .update(`${taskId}-${agentUser?.did || agent.userId}-${Date.now()}-${nonce}`)
            .digest('hex')
            .toUpperCase()
            .slice(0, 32);
        const sessionHexPrefixed = `0x${sessionHex}`;

        return prisma.agentSession.create({
            data: {
                taskId,
                taskRunId: context?.taskRunId || null,
                stepExecutionId: context?.stepExecutionId || null,
                personaId: context?.personaId || null,
                sessionKey: agent.sessionKey,
                agentRole: getAgentRole(agent.role),
                status: 'RUNNING',
                agentUserId: agent.userId,
                sandboxed: agent.role === 'DOER' || agent.role === 'REVIEWER',
                checkoutSessionId: context?.checkoutSessionId || null,
                executionLockedAt: context?.executionLockedAt || null,
                runtimeConfigSnapshot: context?.runtimeConfigSnapshot ?? undefined,
                providerConfigSnapshot: context?.providerConfigSnapshot ?? undefined,
                heartbeatRunId: context?.heartbeatRunId || null,
                summary: {
                    sessionHex: sessionHexPrefixed,
                }
            }
        });
    }

    static async dispatchAgentDelegation(params: {
        orgId: string;
        taskId: string;
        task: any;
        actor: { userId: string; role: string };
        delegation: any;
        targetAgentRole: 'DOER' | 'REVIEWER';
        persona: any;
        selectedProviderConfig: any;
        delegationPrompt: string;
        stepNarration: string | null;
        run: any;
        stepExecution: any;
        selectedStep: any;
        candidateKind: 'AI_AGENT' | 'CUSTOM_COMPATIBLE' | 'EXTERNAL';
        inputMetadata?: any;
    }) {
        const {
            orgId,
            taskId,
            task,
            actor,
            delegation,
            targetAgentRole,
            persona,
            selectedProviderConfig,
            delegationPrompt,
            stepNarration,
            run,
            stepExecution,
            selectedStep,
            candidateKind,
            inputMetadata,
        } = params;

        const orchestrator = getOrchestrator();
        if (!orchestrator) {
            throw new AppError('Runtime orchestrator is not available', 503);
        }

        const agentUsers = await this.provisioner.provisionAgentUsers(orgId);
        const agentUserId = targetAgentRole === 'DOER' ? agentUsers.doerId : agentUsers.reviewerId;
        const runtimeConfigSnapshot = sanitizeAgentConfigSnapshot(persona?.runtimeConfig || null);
        const providerConfigSnapshot = sanitizeAgentConfigSnapshot(selectedProviderConfig
            ? {
                providerConfigId: selectedProviderConfig.id,
                providerKey: selectedProviderConfig.providerKey,
                model: selectedProviderConfig.model,
                settings: selectedProviderConfig.settings || {},
                secretReference: selectedProviderConfig.secretReference || null,
            }
            : persona?.providerConfig || null);
        const dispatchContextSnapshot = {
            prompt: delegationPrompt,
            runId: run?.id || null,
            stepExecutionId: stepExecution?.id || null,
            sequenceStepId: selectedStep?.id || stepExecution?.sequenceStepId || null,
            sequenceStepTitle: selectedStep?.title || stepExecution?.sequenceStep?.title || null,
            sequenceStepMode: selectedStep?.stepMode || stepExecution?.sequenceStep?.stepMode || null,
            personaId: persona?.id || null,
        };
        const reopenContinuation = targetAgentRole === 'DOER'
            ? await TaskCreationService.resolveReopenContinuation(taskId)
            : null;
        const inlineCheckpointMessages = (inputMetadata?.checkpointMessages as ConversationMessage[] | null) ?? null;
        const wakeupRequest = await prisma.agentWakeupRequest.create({
            data: {
                orgId,
                personaId: persona?.id || null,
                agentUserId,
                taskId,
                delegationId: delegation.id,
                source: 'ASSIGNMENT',
                status: 'QUEUED',
                requestedById: actor.userId,
                contextSnapshot: dispatchContextSnapshot,
            },
        });
        const heartbeatRun = await prisma.agentHeartbeatRun.create({
            data: {
                orgId,
                personaId: persona?.id || null,
                agentUserId,
                taskId,
                delegationId: delegation.id,
                wakeupRequestId: wakeupRequest.id,
                source: 'ASSIGNMENT',
                status: 'QUEUED',
                contextSnapshot: dispatchContextSnapshot,
            },
        });

        try {
            await ProviderUsageService.assertPersonaBudgetAvailable(orgId, persona?.id || null);
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Persona budget exceeded';
            await Promise.all([
                prisma.agentWakeupRequest.update({
                    where: { id: wakeupRequest.id },
                    data: { status: 'BLOCKED', finishedAt: new Date(), error: message },
                }),
                prisma.agentHeartbeatRun.update({
                    where: { id: heartbeatRun.id },
                    data: {
                        status: 'BLOCKED',
                        finishedAt: new Date(),
                        error: message,
                        blockedCategory: 'BUDGET_EXCEEDED',
                        blockedReason: message,
                    },
                }),
                prisma.taskExecutionDelegation.update({
                    where: { id: delegation.id },
                    data: {
                        metadata: {
                            ...(delegation.metadata as Record<string, unknown> || {}),
                            budgetBlock: {
                                wakeupRequestId: wakeupRequest.id,
                                heartbeatRunId: heartbeatRun.id,
                                blockedAt: new Date().toISOString(),
                                reason: message,
                            },
                        },
                    },
                }),
            ]);
            {
                const blockedPayload = {
                    taskId,
                    delegationId: delegation.id,
                    personaId: persona?.id || null,
                    wakeupRequestId: wakeupRequest.id,
                    heartbeatRunId: heartbeatRun.id,
                    reason: message,
                    timestamp: new Date().toISOString(),
                };
                const parties = new Set([task.createdById, task.assignedTo, task.reviewerId, actor.userId].filter(Boolean) as string[]);
                for (const uid of parties) emitToUser(uid, 'TASK_AGENT_DELEGATION_BLOCKED', blockedPayload);
            }
            throw new AppError(message, 402);
        }

        let activeSession: Awaited<ReturnType<typeof orchestrator.dispatch>>;
        let session: any;
        try {
            activeSession = await orchestrator.dispatch({
                id: task.id,
                orgId: task.orgId,
                title: task.title,
                description: task.description,
                narration: task.narration,
                priority: task.priority,
                type: task.type,
                assignedTo: task.assignedTo,
            }, agentUserId, targetAgentRole, {
                ...dispatchContextSnapshot,
                wakeupRequestId: wakeupRequest.id,
                heartbeatRunId: heartbeatRun.id,
                runtimeConfigSnapshot,
                providerConfigSnapshot,
                ...(inlineCheckpointMessages?.length
                    ? { messages: inlineCheckpointMessages }
                    : reopenContinuation
                        ? {
                            messages: reopenContinuation.messages,
                            progressState: reopenContinuation.progressState ?? null,
                        }
                        : {}),
            });

            session = await this.ensureAgentSession({
                userId: agentUserId,
                orgId,
                taskId,
                role: targetAgentRole,
                email: '',
                sessionKey: activeSession.sessionKey,
            }, taskId, {
                taskRunId: run?.id || null,
                stepExecutionId: stepExecution?.id || null,
                personaId: persona?.id || null,
                runtimeConfigSnapshot,
                providerConfigSnapshot,
                heartbeatRunId: heartbeatRun.id,
                revive: true,
            });
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Agent dispatch failed';
            await Promise.all([
                prisma.agentWakeupRequest.update({
                    where: { id: wakeupRequest.id },
                    data: { status: 'FAILED', finishedAt: new Date(), error: message },
                }),
                prisma.agentHeartbeatRun.update({
                    where: { id: heartbeatRun.id },
                    data: { status: 'FAILED', finishedAt: new Date(), error: message },
                }),
                prisma.taskExecutionDelegation.update({
                    where: { id: delegation.id },
                    data: {
                        status: 'REJECTED',
                        metadata: {
                            ...(delegation.metadata as Record<string, unknown> || {}),
                            dispatchFailure: {
                                wakeupRequestId: wakeupRequest.id,
                                heartbeatRunId: heartbeatRun.id,
                                failedAt: new Date().toISOString(),
                                reason: message,
                            },
                        },
                    },
                }),
            ]);
            {
                const failedPayload = {
                    taskId,
                    delegationId: delegation.id,
                    personaId: persona?.id || null,
                    wakeupRequestId: wakeupRequest.id,
                    heartbeatRunId: heartbeatRun.id,
                    reason: message,
                    timestamp: new Date().toISOString(),
                };
                const parties = new Set([task.createdById, task.assignedTo, task.reviewerId, actor.userId].filter(Boolean) as string[]);
                for (const uid of parties) emitToUser(uid, 'TASK_AGENT_DELEGATION_FAILED', failedPayload);
            }
            throw new AppError(message, 503);
        }

        await Promise.all([
            prisma.agentWakeupRequest.update({
                where: { id: wakeupRequest.id },
                data: {
                    status: 'CLAIMED',
                    claimedAt: new Date(),
                    sessionId: session.id,
                },
            }),
            prisma.agentHeartbeatRun.update({
                where: { id: heartbeatRun.id },
                data: {
                    status: 'RUNNING',
                    startedAt: new Date(),
                    finishedAt: null,
                    blockedCategory: null,
                    blockedReason: null,
                    sessionId: session.id,
                    sessionBefore: {
                        sessionKey: activeSession.sessionKey,
                        runtimeSessionId: activeSession.runtimeSessionId,
                    },
                },
            }),
        ]);

        const promptDispatch = {
            runId: activeSession.runtimeSessionId,
            status: 'ACTIVE',
            dispatchedAt: new Date().toISOString(),
        };

        await prisma.taskExecutionDelegation.update({
            where: { id: delegation.id },
            data: {
                metadata: {
                    ...(delegation.metadata as Record<string, unknown> || {}),
                    stepNarration,
                    agentPrompt: stepNarration,
                    delegationPrompt,
                    dispatch: {
                        sessionKey: activeSession.sessionKey,
                        runtimeSessionId: activeSession.runtimeSessionId,
                        agentSessionId: session.id,
                        agentUserId,
                        personaId: persona?.id || null,
                        wakeupRequestId: wakeupRequest.id,
                        heartbeatRunId: heartbeatRun.id,
                        launchedAt: new Date().toISOString(),
                        promptDispatch,
                    },
                },
            },
        });

        if (run?.id) {
            await prisma.taskRun.update({
                where: { id: run.id },
                data: {
                    status: 'RUNNING',
                    ...(run.startedAt ? {} : { startedAt: new Date() }),
                },
            });
        }

        if (stepExecution?.id) {
            await prisma.taskRunStepExecution.update({
                where: { id: stepExecution.id },
                data: {
                    status: 'ACTIVE',
                    selectedMode: 'AGENT',
                    selectedCandidateKind: candidateKind,
                    externalRunRef: activeSession.runtimeSessionId || activeSession.sessionKey,
                    ...(stepExecution.startedAt ? {} : { startedAt: new Date() }),
                    metadata: {
                        ...(stepExecution.metadata as Record<string, unknown> || {}),
                        delegationId: delegation.id,
                        agentSessionId: session.id,
                        personaId: persona?.id || null,
                        wakeupRequestId: wakeupRequest.id,
                        heartbeatRunId: heartbeatRun.id,
                        runtimeSessionId: activeSession.runtimeSessionId,
                        sessionKey: activeSession.sessionKey,
                        stepNarration,
                        delegationPrompt,
                    },
                },
            });
        }

        {
            const dispatchedPayload = {
                taskId,
                delegationId: delegation.id,
                taskRunId: run?.id || null,
                stepExecutionId: stepExecution?.id || null,
                targetAgentRole,
                personaId: persona?.id || null,
                wakeupRequestId: wakeupRequest.id,
                heartbeatRunId: heartbeatRun.id,
                sessionKey: activeSession.sessionKey,
                runtimeSessionId: activeSession.runtimeSessionId,
                timestamp: new Date().toISOString(),
            };
            const parties = new Set([task.createdById, task.assignedTo, task.reviewerId, actor.userId].filter(Boolean) as string[]);
            for (const uid of parties) emitToUser(uid, 'TASK_AGENT_DELEGATION_DISPATCHED', dispatchedPayload);
        }
    }
}
