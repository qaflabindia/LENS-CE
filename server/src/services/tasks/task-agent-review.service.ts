import prisma from '../../lib/prisma.js';
import { AppError } from '../../lib/app-error.js';
import { randomUUID, createHash } from 'node:crypto';
import { VeramoService } from '../veramo.service.js';
import { TrustAnchorProviderRegistry } from '../../ledger/trust-anchor-provider.js';
import { TaskStatusService } from './task-status.service.js';
import { TaskCursorService } from './task-cursor.service.js';
import { TaskAgentDispatchService } from './task-agent-dispatch.service.js';
import { TaskAgentExecutionService } from './task-agent-execution.service.js';
import { TaskService } from '../task.service.js';
import type { AgentContext, AgentReviewPayload } from './task-types.js';
import {
    findUserDid,
    getLastLedgerTxId,
    recordAudit,
    notifyAgentApproval,
    notifyAgentReworkRequested,
} from './task-common-helpers.js';

export class TaskAgentReviewService {
    static async agentApprove(agent: AgentContext, taskId: string, payload?: AgentReviewPayload) {
        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId: agent.orgId }
        });

        if (!task) {
            throw new AppError('Task not found', 404);
        }

        if (task.status !== 'PENDING_REVIEW') {
            throw new AppError('Task is not ready for review', 409);
        }

        const updatedTask = await prisma.task.update({
            where: { id: taskId },
            data: {
                status: 'COMPLETED',
                queueState: TaskStatusService.deriveQueueState('COMPLETED', task.status),
                reviewerId: agent.userId,
                completedAt: new Date(),
            },
            include: { organization: true, assignee: true, reviewer: true }
        });

        const session = await TaskAgentDispatchService.ensureAgentSession(agent, taskId);

        let trustReceipt = null;
        let ledgerTxId = null;
        let reviewerAttestationVC = null;
        try {
            const agentUser = await findUserDid(agent.userId);
            if (agentUser?.did) {
                const feedbackHash = createHash('sha256').update(JSON.stringify(payload || {})).digest('hex');
                const step = await TaskCursorService.resolveActiveRunStep(agent.orgId, taskId, 'REVIEWER');
                if (step.stepExecution) {
                    trustReceipt = await VeramoService.issueStepReceiptVC(
                        agentUser.did,
                        step.stepExecution.id,
                        taskId,
                        `APPROVED: ${payload?.feedback || 'No feedback provided'}`,
                        feedbackHash
                    );

                    const sessionHex = (session as any).summary?.sessionHex || `0x${taskId.slice(0, 8).toUpperCase()}`;
                    const makerUser = await findUserDid(task.assignedTo);
                    const delegation = await prisma.taskExecutionDelegation.findFirst({
                        where: { taskId, targetAgentRole: 'REVIEWER', status: 'ACTIVE' }
                    });
                    const parentHash = await getLastLedgerTxId(taskId);

                    const anchorReceipt = await TrustAnchorProviderRegistry.anchorStateTransition({
                        id: randomUUID(),
                        orgId: agent.orgId,
                        taskId,
                        sessionHex,
                        delegationId: delegation?.id || 'DIRECT_ASSIGNMENT',
                        previousState: 'PENDING_REVIEW',
                        newState: 'COMPLETED',
                        eventType: 'CHECKER_APPROVAL',
                        parentHash,
                        makerAgent: makerUser?.did || 'UNKNOWN_MAKER',
                        checkerAgent: agentUser.did,
                        authorityScope: ['validate_governance', 'release_execution'],
                        riskLevel: 'HIGH',
                        policyVersion: (updatedTask.organization as any).policyVersion || 'V1.0',
                        policyHash: (session as any).promptContextHash || createHash('sha256').update(JSON.stringify((updatedTask.organization as any).settings || 'DEFAULT_POLICY')).digest('hex'),
                        datasetHash: feedbackHash,
                        modelVersion: (session as any).modelId || 'CLAUDE_3_5_SONNET',
                        confidenceScore: payload?.confidence || 0.98,
                        actor: 'AI_AGENT',
                        signatures: [makerUser?.did || '', agentUser.did].filter(Boolean)
                    });
                    ledgerTxId = anchorReceipt.transactionId;

                    reviewerAttestationVC = await VeramoService.issueReviewerAttestationVC(
                        agentUser.did,
                        ledgerTxId || '',
                        taskId,
                        'APPROVED',
                        feedbackHash,
                    );
                }
            }
        } catch (e) {
            console.error('Failed to generate trust receipt or anchor to ledger for approval:', e);
        }

        await TaskAgentExecutionService.logAgentEvent(agent, taskId, 'TASK_APPROVED', {
            ...payload,
            trustReceipt: !!trustReceipt,
            ledgerTxId,
        });
        await TaskService.progressRunStepForTask(agent.orgId, taskId, 'REVIEWER', 'APPROVE', {
            selectedUserId: agent.userId,
            selectedMode: 'AGENT',
            selectedCandidateKind: 'AI_AGENT',
            outputSummary: payload?.feedback || 'Approved by agent',
            metadata: {
                ...(trustReceipt ? { trustReceipt } : {}),
                ...(ledgerTxId ? { ledgerTxId } : {}),
                ...(reviewerAttestationVC ? { reviewerAttestationVC } : {}),
            },
        });
        await recordAudit(agent.userId, 'AGENT_TASK_APPROVED', taskId, {
            status: 'COMPLETED',
            trustReceipt: !!trustReceipt,
            ledgerTxId,
            reviewerAttestationVC: reviewerAttestationVC || undefined,
        });
        await notifyAgentApproval(task as any, updatedTask as any, agent);

        return await TaskCursorService.advanceWorkflowCursor(agent.orgId, taskId, agent.userId) || updatedTask;
    }

    static async agentReject(agent: AgentContext, taskId: string, payload?: AgentReviewPayload) {
        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId: agent.orgId }
        });

        if (!task) {
            throw new AppError('Task not found', 404);
        }

        if (task.status !== 'PENDING_REVIEW') {
            throw new AppError('Task is not ready for review', 409);
        }

        const narration = payload?.feedback
            ? [task.narration, `Reviewer feedback: ${payload.feedback}`].filter(Boolean).join('\n\n')
            : task.narration;

        const updatedTask = await prisma.task.update({
            where: { id: taskId },
            data: {
                status: 'IN_PROGRESS',
                queueState: TaskStatusService.deriveQueueState('IN_PROGRESS', task.status),
                reviewerId: agent.userId,
                errorType: 'CLIENT_REPORTED',
                narration,
            },
            include: { organization: true, assignee: true, reviewer: true }
        });

        const session = await TaskAgentDispatchService.ensureAgentSession(agent, taskId);

        let trustReceipt = null;
        let ledgerTxId = null;
        let reviewerAttestationVC = null;
        try {
            const agentUser = await findUserDid(agent.userId);
            if (agentUser?.did) {
                const feedbackHash = createHash('sha256').update(JSON.stringify(payload || {})).digest('hex');
                const step = await TaskCursorService.resolveActiveRunStep(agent.orgId, taskId, 'REVIEWER');
                if (step.stepExecution) {
                    trustReceipt = await VeramoService.issueStepReceiptVC(
                        agentUser.did,
                        step.stepExecution.id,
                        taskId,
                        `REJECTED: ${payload?.feedback || 'No feedback provided'}`,
                        feedbackHash
                    );

                    const sessionHex = (session as any).summary?.sessionHex || `0x${taskId.slice(0, 8).toUpperCase()}`;
                    const makerUser = await findUserDid(task.assignedTo);
                    const delegation = await prisma.taskExecutionDelegation.findFirst({
                        where: { taskId, targetAgentRole: 'REVIEWER', status: 'ACTIVE' }
                    });
                    const parentHash = await getLastLedgerTxId(taskId);

                    const anchorReceipt = await TrustAnchorProviderRegistry.anchorStateTransition({
                        id: randomUUID(),
                        orgId: agent.orgId,
                        taskId,
                        sessionHex,
                        delegationId: delegation?.id || 'DIRECT_ASSIGNMENT',
                        previousState: 'PENDING_REVIEW',
                        newState: 'IN_PROGRESS',
                        eventType: 'CHECKER_REJECTION',
                        parentHash,
                        makerAgent: makerUser?.did || 'UNKNOWN_MAKER',
                        checkerAgent: agentUser.did,
                        authorityScope: ['validate_governance', 'reject_proposal'],
                        riskLevel: 'HIGH',
                        policyVersion: (updatedTask.organization as any).policyVersion || 'V1.0',
                        policyHash: (session as any).promptContextHash || createHash('sha256').update(JSON.stringify((updatedTask.organization as any).settings || 'DEFAULT_POLICY')).digest('hex'),
                        datasetHash: feedbackHash,
                        modelVersion: (session as any).modelId || 'CLAUDE_3_5_SONNET',
                        confidenceScore: payload?.confidence || 0.85,
                        actor: 'AI_AGENT',
                        signatures: [makerUser?.did || '', agentUser.did].filter(Boolean)
                    });
                    ledgerTxId = anchorReceipt.transactionId;

                    reviewerAttestationVC = await VeramoService.issueReviewerAttestationVC(
                        agentUser.did,
                        ledgerTxId || '',
                        taskId,
                        'REJECTED',
                        feedbackHash,
                    );
                }
            }
        } catch (e) {
            console.error('Failed to generate trust receipt or anchor to ledger for rejection:', e);
        }

        await TaskAgentExecutionService.logAgentEvent(agent, taskId, 'TASK_REJECTED', {
            ...payload,
            trustReceipt: !!trustReceipt,
            ledgerTxId,
        });
        await TaskService.progressRunStepForTask(agent.orgId, taskId, 'REVIEWER', 'REJECT', {
            selectedUserId: agent.userId,
            selectedMode: 'AGENT',
            selectedCandidateKind: 'AI_AGENT',
            outputSummary: payload?.feedback || 'Rejected by agent',
            metadata: {
                ...(trustReceipt ? { trustReceipt } : {}),
                ...(ledgerTxId ? { ledgerTxId } : {}),
                ...(reviewerAttestationVC ? { reviewerAttestationVC } : {}),
            },
        });
        await recordAudit(agent.userId, 'AGENT_TASK_REJECTED', taskId, {
            status: 'IN_PROGRESS',
            trustReceipt: !!trustReceipt,
            ledgerTxId,
            reviewerAttestationVC: reviewerAttestationVC || undefined,
        });
        await notifyAgentReworkRequested(task as any, updatedTask as any, agent, payload?.feedback);

        return updatedTask;
    }
}
