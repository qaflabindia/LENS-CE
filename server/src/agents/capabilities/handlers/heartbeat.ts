import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok } from '../helpers.js';
import { TaskService } from '../../../services/task.service.js';
import { getOrchestrator } from '../../../services/orchestrator-registry.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.HEARTBEAT,
        description: 'Record liveness and progress without changing task status.',
        inputSchema: {
            type: 'object',
            properties: {
                message: { type: 'string', description: 'Brief progress or liveness message.' },
                progressPct: { type: 'number', description: 'Optional percent progress from 0 to 100.' },
                workingMemory: {
                    type: 'string',
                    description: 'Optional continuation notes for future turns or resumed sessions. Max 500 characters.',
                    maxLength: 500,
                },
            },
            additionalProperties: false,
        },
        allowedRoles: ['RECEIVER', 'DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        toolset: 'observability',
    },
    async (call, ctx) => {
        const input = call.input as { message?: string; progressPct?: number; workingMemory?: string };
        const workingMemory = typeof input.workingMemory === 'string'
            ? input.workingMemory.slice(0, 500)
            : undefined;
        const agent = {
            userId: ctx.agentUserId,
            orgId: call.orgId,
            taskId: call.taskId,
            role: (call.agentRole === 'DOER' || call.agentRole === 'REVIEWER')
                ? call.agentRole
                : 'DOER' as const,
            email: ctx.agentEmail,
            sessionKey: ctx.sessionKey,
        };
        await TaskService.logAgentEvent(agent, call.taskId, 'HEARTBEAT', {
            message: input.message,
            progressPct: input.progressPct,
            workingMemory,
        });
        getOrchestrator()?.touchByKey(ctx.sessionKey);
        return ok({ acknowledged: true, lastHeartbeatAt: new Date().toISOString(), workingMemory }, false);
    },
);
