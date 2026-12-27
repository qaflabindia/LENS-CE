import type { AgentContext, AgentReviewPayload, TaskActor } from './tasks/task-types.js';
import type { StepSipoc } from './step-sipoc.service.js';
import { TaskQueryService } from './tasks/task-query.service.js';
import { TaskCreationService } from './tasks/task-creation.service.js';
import { TaskAssignmentService } from './tasks/task-assignment.service.js';
import { TaskStatusService } from './tasks/task-status.service.js';
import { TaskSequenceOpsService } from './tasks/task-sequence-ops.service.js';
import { TaskCursorService } from './tasks/task-cursor.service.js';
import { TaskStepCompletionService } from './tasks/task-step-completion.service.js';
import { TaskAgentDispatchService } from './tasks/task-agent-dispatch.service.js';
import { TaskAgentDelegationService } from './tasks/task-agent-delegation.service.js';
import { TaskAgentClaimService } from './tasks/task-agent-claim.service.js';
import { TaskAgentExecutionService } from './tasks/task-agent-execution.service.js';
import { TaskAgentReviewService } from './tasks/task-agent-review.service.js';
import { TaskFeedbackService } from './tasks/task-feedback.service.js';
import { TaskInsightsService } from './tasks/task-insights.service.js';

export type { AgentContext, AgentReviewPayload, TaskActor };

export class TaskService {
    static async getTasks(orgId: string, role: string, userId: string, query: any) {
        return TaskQueryService.getTasks(orgId, role, userId, query);
    }

    static async ensureDefaultProject(orgId: string): Promise<string> {
        return TaskCreationService.ensureDefaultProject(orgId);
    }

    static async createRequest(orgId: string, userId: string, data: any) {
        return TaskCreationService.createRequest(orgId, userId, data);
    }

    static async createBulkRequests(orgId: string, userId: string, tasks: any[]) {
        return TaskCreationService.createBulkRequests(orgId, userId, tasks);
    }

    static async redactTask(orgId: string, userId: string, role: string, taskId: string) {
        return TaskCreationService.redactTask(orgId, userId, role, taskId);
    }

    static async markTaskStale(orgId: string, userId: string, role: string, taskId: string, reason: string) {
        return TaskCreationService.markTaskStale(orgId, userId, role, taskId, reason);
    }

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
        return TaskAgentDispatchService.ensureAgentSession(agent, taskId, context);
    }

    static async resolveActiveRunStepPublic(
        orgId: string,
        taskId: string,
        targetAgentRole: 'DOER' | 'REVIEWER',
    ) {
        return TaskCursorService.resolveActiveRunStepPublic(orgId, taskId, targetAgentRole);
    }

    static async getSequenceDriftInfo(orgId: string, taskId: string) {
        return TaskSequenceOpsService.getSequenceDriftInfo(orgId, taskId);
    }

    static async checkSequenceDrift(orgId: string, taskId: string): Promise<boolean> {
        return TaskSequenceOpsService.checkSequenceDrift(orgId, taskId);
    }

    static async agentCompleteStep(
        agent: { userId: string; orgId: string; taskId: string; role: 'DOER'; email: string; sessionKey: string },
        taskId: string,
        input: { stepExecutionId: string; outputSummary: string; evidence: object },
    ): Promise<void> {
        return TaskStepCompletionService.agentCompleteStep(agent, taskId, input);
    }

    static async progressRunStepForTask(
        orgId: string,
        taskId: string,
        targetAgentRole: 'DOER' | 'REVIEWER',
        transition: 'START' | 'SUBMIT' | 'APPROVE' | 'REJECT',
        input?: any,
    ) {
        return TaskStepCompletionService.progressRunStepForTask(orgId, taskId, targetAgentRole, transition, input);
    }

    static async agentHold(agent: AgentContext, reason: string) {
        return TaskAgentExecutionService.agentHold(agent, reason);
    }

    static async requireConfiguredSteps(
        orgId: string,
        taskId: string,
        task: { id: string; sequenceId?: string | null; originTaskId?: string | null },
    ): Promise<void> {
        return TaskSequenceOpsService.requireConfiguredSteps(orgId, taskId, task);
    }

    static async autoStartScheduledAgenticRuns(now = new Date()) {
        return TaskCursorService.autoStartScheduledAgenticRuns(now);
    }

    static async completeTaskStep(
        orgId: string,
        actor: TaskActor,
        taskId: string,
        stepExecutionId: string,
        input: { outputSummary?: string | null; evidence?: any },
    ) {
        return TaskCursorService.completeTaskStep(orgId, actor, taskId, stepExecutionId, input);
    }

    static async listAgentDelegations(orgId: string, taskId: string) {
        return TaskAgentDelegationService.listAgentDelegations(orgId, taskId);
    }

    static async getTaskSequence(orgId: string, actor: { userId: string; role: string }, taskId: string) {
        return TaskSequenceOpsService.getTaskSequence(orgId, actor, taskId);
    }

    static async getTaskDetail(orgId: string, actor: { userId: string; role: string }, taskId: string) {
        return TaskQueryService.getTaskDetail(orgId, actor, taskId);
    }

    static async saveTaskSequence(
        orgId: string,
        actor: { userId: string; role: string },
        taskId: string,
        input: {
            title?: string | null;
            description?: string | null;
            processNarration?: string | null;
            llmPromptInput?: string | null;
            windowStartAt?: string | null;
            heartbeatIntervalHours?: number | null;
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
                sipoc?: StepSipoc | null;
            }>;
        },
    ) {
        return TaskSequenceOpsService.saveTaskSequence(orgId, actor, taskId, input);
    }

    static async confirmTaskSequence(
        orgId: string,
        actor: { userId: string; role: string },
        taskId: string,
    ) {
        return TaskSequenceOpsService.confirmTaskSequence(orgId, actor, taskId);
    }

    static async listTaskFeedback(orgId: string, actor: TaskActor, taskId: string) {
        return TaskFeedbackService.listTaskFeedback(orgId, actor, taskId);
    }

    static async getTaskAgentOptions(orgId: string, actor: TaskActor, taskId: string) {
        return TaskFeedbackService.getTaskAgentOptions(orgId, actor, taskId);
    }

    static async addTaskFeedback(orgId: string, actor: TaskActor, taskId: string, message: string) {
        return TaskFeedbackService.addTaskFeedback(orgId, actor, taskId, message);
    }

    static async rateTask(orgId: string, userId: string, role: string, taskId: string, rating: number, feedback?: unknown) {
        return TaskFeedbackService.rateTask(orgId, userId, role, taskId, rating, feedback);
    }

    static async reassignTask(
        orgId: string,
        actor: TaskActor,
        taskId: string,
        input: { assignedTo: string; reviewerId?: string | null; reason: string },
    ) {
        return TaskAssignmentService.reassignTask(orgId, actor, taskId, input);
    }

    static async reassignReviewer(
        orgId: string,
        actor: TaskActor,
        taskId: string,
        input: { reviewerId: string; reason: string },
    ) {
        return TaskAssignmentService.reassignReviewer(orgId, actor, taskId, input);
    }

    static async reopenTask(
        orgId: string,
        actor: TaskActor,
        taskId: string,
        input: { reason: string; assignedTo?: string | null; reviewerId?: string | null; continueFromCheckpoint?: boolean },
    ) {
        return TaskCreationService.reopenTask(orgId, actor, taskId, input);
    }

    static async delegateTaskToAgent(
        orgId: string,
        actor: { userId: string; role: string },
        taskId: string,
        input: {
            targetAgentRole: 'DOER' | 'REVIEWER';
            sequenceStepId?: string | null;
            candidateKind: 'AI_AGENT' | 'CUSTOM_COMPATIBLE' | 'EXTERNAL';
            personaId?: string | null;
            agentProviderConfigId?: string | null;
            candidateLabel?: string | null;
            stepNarration?: string | null;
            metadata?: any;
        }
    ) {
        return TaskAgentDelegationService.delegateTaskToAgent(orgId, actor, taskId, input);
    }

    static async getAgentDelegationState(orgId: string, taskId: string, delegationId: string) {
        return TaskAgentDelegationService.getAgentDelegationState(orgId, taskId, delegationId);
    }

    static async controlAgentDelegation(
        orgId: string,
        actor: { userId: string; role: string },
        taskId: string,
        delegationId: string,
        action: 'pause' | 'resume' | 'stop',
    ) {
        return TaskAgentDelegationService.controlAgentDelegation(orgId, actor, taskId, delegationId, action);
    }

    static async resumeSessionFromCheckpoint(
        orgId: string,
        actor: { userId: string; role: string },
        taskId: string,
        delegationId: string,
    ) {
        return TaskAgentDelegationService.resumeSessionFromCheckpoint(orgId, actor, taskId, delegationId);
    }

    static async logAgentEvent(agent: AgentContext, taskId: string, eventType: string, payload?: any) {
        return TaskAgentExecutionService.logAgentEvent(agent, taskId, eventType, payload);
    }

    static async logRuntimeViolation(agent: AgentContext, taskId: string, input: {
        agentProviderConfigId?: string | null;
        category: 'NETWORK' | 'PROCESS' | 'FILESYSTEM' | 'SECRET' | 'GATEWAY' | 'PROVIDER' | 'POLICY';
        severity?: 'INFO' | 'WARN' | 'ERROR' | 'CRITICAL';
        action?: 'BLOCKED' | 'REPORTED' | 'ALLOWED';
        message: string;
        details?: any;
    }) {
        return TaskAgentExecutionService.logRuntimeViolation(agent, taskId, input);
    }

    static async prepareAgentReclaim(
        agent: AgentContext,
        taskId: string,
        requestedMode: 'RESTART' | 'RESUME' | undefined,
    ) {
        return TaskAgentClaimService.prepareAgentReclaim(agent, taskId, requestedMode);
    }

    static async agentClaim(agent: AgentContext, taskId: string) {
        return TaskAgentClaimService.agentClaim(agent, taskId);
    }

    static async agentSubmit(agent: AgentContext, taskId: string, data: {
        actualHours: number;
        actualQty: number;
        output?: string;
        narration?: string;
        errorType?: 'SELF_CORRECTION' | 'CLIENT_REPORTED';
    }) {
        return TaskAgentExecutionService.agentSubmit(agent, taskId, data);
    }

    static async agentApprove(agent: AgentContext, taskId: string, payload?: AgentReviewPayload) {
        return TaskAgentReviewService.agentApprove(agent, taskId, payload);
    }

    static async agentReject(agent: AgentContext, taskId: string, payload?: AgentReviewPayload) {
        return TaskAgentReviewService.agentReject(agent, taskId, payload);
    }

    static async updateStatus(orgId: string, role: string, userId: string, userName: string, taskId: string, data: any) {
        return TaskStatusService.updateStatus(orgId, role, userId, userName, taskId, data);
    }

    static async batchUpdateStatus(orgId: string, userId: string, ids: string[], status: any) {
        return TaskStatusService.batchUpdateStatus(orgId, userId, ids, status);
    }

    static async getTeamMissions(orgId: string, teamId: string, caller: { userId: string; role: string }) {
        return TaskQueryService.getTeamMissions(orgId, teamId, caller);
    }

    static async getTeamInsights(
        orgId: string,
        reviewer: { userId: string; role: string },
        teamId: string,
        level: 'own' | 'members' | 'team',
        days = 30,
    ) {
        return TaskInsightsService.getTeamInsights(orgId, reviewer, teamId, level, days);
    }

    static async getTaskMetrics(orgId: string, context?: { role?: string; userId?: string }, days = 7) {
        return TaskInsightsService.getTaskMetrics(orgId, context, days);
    }

    static async getInsights(
        orgId: string,
        periodDays = 30,
        context?: { role?: string; userId?: string },
        filters: {
            type?: string;
            status?: string;
            projectId?: string;
            teamId?: string;
            assigneeId?: string;
            reviewerId?: string;
            authorityMode?: string;
        } = {},
        period?: { since: Date; until: Date; label: string },
    ) {
        return TaskInsightsService.getInsights(orgId, periodDays, context, filters, period);
    }
}
