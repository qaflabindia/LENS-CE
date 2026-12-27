import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok } from '../helpers.js';
import { anchorToolInvocation } from '../helpers.js';
import { TaskService } from '../../../services/task.service.js';
import { AgentSignatureService } from '../../../services/agent-signature.service.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.HOLD_TASK,
        description: 'Place the task on hold when execution cannot proceed without human intervention or external clarification.',
        inputSchema: {
            type: 'object',
            properties: {
                reason: { type: 'string', description: 'Concise reason why the task is being placed on hold.' },
            },
            required: ['reason'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: true,
        riskLevel: 'WRITE',
        toolset: 'lifecycle',
    },
    async (call, ctx) => {
        const input = call.input as { reason: string };
        const agent = {
            userId: ctx.agentUserId,
            orgId: call.orgId,
            taskId: call.taskId,
            role: call.agentRole as 'DOER' | 'REVIEWER',
            email: ctx.agentEmail,
            sessionKey: ctx.sessionKey,
        };
        const toolInvocationHash = await anchorToolInvocation(call, ctx);
        const credential = await AgentSignatureService.signAction(ctx.agentDid, call.name, input);
        const task = await TaskService.agentHold(agent, input.reason);
        await TaskService.logAgentEvent(agent, call.taskId, 'AGENT_SIGNED_ACTION', {
            action: call.name,
            credential,
            toolInvocationHash,
        });
        return ok({ taskId: task.id, status: task.status, onHold: true }, true, credential);
    },
);
