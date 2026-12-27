import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok } from '../helpers.js';
import { anchorToolInvocation } from '../helpers.js';
import { TaskService } from '../../../services/task.service.js';
import { AgentSignatureService } from '../../../services/agent-signature.service.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.APPROVE_TASK,
        description: 'Approve a task that is pending review.',
        inputSchema: {
            type: 'object',
            properties: {
                feedback: { type: 'string', description: 'Optional reviewer feedback or approval note.' },
            },
            additionalProperties: false,
        },
        allowedRoles: ['REVIEWER'],
        idempotent: false,
        mutatesTask: true,
        requiresHumanCheckpoint: true,
        riskLevel: 'ADMIN',
        toolset: 'review',
    },
    async (call, ctx) => {
        const input = call.input as { feedback?: string };
        const agent = {
            userId: ctx.agentUserId,
            orgId: call.orgId,
            taskId: call.taskId,
            role: 'REVIEWER' as const,
            email: ctx.agentEmail,
            sessionKey: ctx.sessionKey,
        };
        const toolInvocationHash = await anchorToolInvocation(call, ctx);
        const credential = await AgentSignatureService.signAction(ctx.agentDid, call.name, input);
        const task = await TaskService.agentApprove(agent, call.taskId, { feedback: input.feedback });
        await TaskService.logAgentEvent(agent, call.taskId, 'AGENT_SIGNED_ACTION', {
            action: call.name,
            credential,
            toolInvocationHash,
        });
        return ok({ taskId: task.id, status: task.status }, true, credential);
    },
);
