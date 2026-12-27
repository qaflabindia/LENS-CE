import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok } from '../helpers.js';
import { TaskService } from '../../../services/task.service.js';

const LOG_EVENT_TYPES = new Set([
    'NOTE', 'PROGRESS', 'BLOCKED', 'STATUS_CHANGE', 'ERROR', 'DONE', 'HEARTBEAT',
]);

function normalizeLogEventType(raw?: string): string {
    const candidate = String(raw || 'NOTE').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    return LOG_EVENT_TYPES.has(candidate) ? candidate : 'NOTE';
}

registerCapability(
    {
        name: CAPABILITY_NAMES.LOG_EVENT,
        description: 'Append an auditable agent event to the task timeline.',
        inputSchema: {
            type: 'object',
            properties: {
                eventType: { type: 'string', description: 'Event type, such as PROGRESS, BLOCKED, or NOTE.' },
                message: { type: 'string', description: 'Human-readable event message.' },
                payload: {
                    type: 'object',
                    description: 'Optional structured event payload.',
                    additionalProperties: true,
                },
            },
            required: ['eventType'],
            additionalProperties: false,
        },
        allowedRoles: ['RECEIVER', 'DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'READ',
        toolset: 'observability',
    },
    async (call, ctx) => {
        const input = call.input as {
            eventType?: string;
            message?: string;
            payload?: Record<string, unknown>;
        };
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
        const eventType = normalizeLogEventType(input.eventType);
        const requestedEventType = input.eventType?.trim();
        await TaskService.logAgentEvent(agent, call.taskId, eventType, {
            message: input.message,
            ...(input.payload || {}),
            ...(requestedEventType && requestedEventType.toUpperCase() !== eventType
                ? { requestedEventType }
                : {}),
        });
        return ok({ logged: true }, false);
    },
);
