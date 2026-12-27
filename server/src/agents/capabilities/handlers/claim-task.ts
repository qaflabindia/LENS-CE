import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok } from '../helpers.js';
import { anchorToolInvocation } from '../helpers.js';
import { TaskService } from '../../../services/task.service.js';
import { AgentSignatureService } from '../../../services/agent-signature.service.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.CLAIM_TASK,
        description:
            'Claim the assigned LENS task before execution. Only call this when binding a session to the task for the ' +
            'first time, or when the user explicitly asked to restart or resume the workflow — never for read-only ' +
            'requests like showing a file or a log. In SUPERVISED chat, reclaiming a pending-review or terminal task ' +
            'starts a fresh audited run from Step 1 unless mode RESUME is given. Reclaiming a task that is actively ' +
            'IN_PROGRESS never starts fresh unless mode RESTART is explicitly given — omitting mode there resumes the ' +
            'existing run and does not touch completed work.',
        inputSchema: {
            type: 'object',
            properties: {
                mode: {
                    type: 'string',
                    enum: ['RESTART', 'RESUME'],
                    description: 'RESTART discards the current run and starts fresh from Step 1 — only pass this ' +
                        'when the user explicitly asked to restart, redo, or reopen the workflow. RESUME continues ' +
                        'the existing run. If omitted: defaults to RESUME on an IN_PROGRESS task (safe — no data is ' +
                        'lost), or RESTART on a terminal (pending-review/completed/cancelled) task.',
                },
            },
            required: [],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: true,
        riskLevel: 'WRITE',
        toolset: 'lifecycle',
    },
    async (call, ctx) => {
        const agent = {
            userId: ctx.agentUserId,
            orgId: call.orgId,
            taskId: call.taskId,
            role: call.agentRole as 'DOER' | 'REVIEWER',
            email: ctx.agentEmail,
            sessionKey: ctx.sessionKey,
        };

        // Do not default a missing mode to RESTART here — prepareAgentReclaim picks
        // the safe default once it knows the task's actual status. A task with real
        // work in flight (IN_PROGRESS) must not be silently wiped by a claim_task
        // call that reached for this tool without specifying a mode.
        const requestedMode = (call.input as { mode?: 'RESTART' | 'RESUME' }).mode;
        let reclaim: {
            reopened: boolean;
            executionMode: 'RESTART' | 'RESUME';
            runId: string | null;
            previousRunId: string | null;
            startingStep: string | null;
        } = {
            reopened: false,
            executionMode: 'RESUME',
            runId: null,
            previousRunId: null,
            startingStep: null,
        };
        if (ctx.sessionKey.startsWith('chat:')) {
            reclaim = await TaskService.prepareAgentReclaim(agent, call.taskId, requestedMode);
        }

        const executionAgent = reclaim.reopened && reclaim.executionMode === 'RESTART' && reclaim.runId
            ? {
                ...agent,
                sessionKey: `chat:${ctx.agentUserId}:${call.taskId}:run:${reclaim.runId}`,
            }
            : agent;
        const toolInvocationHash = await anchorToolInvocation(call, ctx);
        const credential = await AgentSignatureService.signAction(ctx.agentDid, call.name, call.input);
        const task = await TaskService.agentClaim(executionAgent, call.taskId);
        await TaskService.logAgentEvent(executionAgent, call.taskId, 'AGENT_SIGNED_ACTION', {
            action: call.name,
            credential,
            toolInvocationHash,
        });
        return ok({
            taskId: task.id,
            status: task.status,
            ...reclaim,
            freshExecutionSessionRequired: executionAgent.sessionKey !== agent.sessionKey,
        }, true, credential);
    },
);
