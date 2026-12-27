import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    events: [] as Array<any>,
    sessionUpdates: [] as Array<any>,
    emissions: [] as Array<any>,
    touches: [] as string[],
}));

vi.mock('../../lib/prisma.js', () => ({
    default: {
        agentSession: {
            findFirst: vi.fn(async ({ where }: any) => {
                if (where?.sessionKey === 'session-1') {
                    return { id: 'agent-session-1' };
                }
                return null;
            }),
            updateMany: vi.fn(async ({ where, data }: any) => {
                state.sessionUpdates.push({ where, data });
                return { count: where?.sessionKey === 'session-1' ? 1 : 0 };
            }),
        },
        agentEvent: {
            create: vi.fn(async ({ data }: any) => {
                const created = {
                    id: `event-${state.events.length + 1}`,
                    ...data,
                };
                state.events.push(created);
                return created;
            }),
        },
        task: {
            findFirst: vi.fn(async () => ({
                createdById: 'user-1',
                assignedTo: null,
                reviewerId: null,
                teamId: null,
            })),
        },
        user: {
            findMany: vi.fn(async () => []),
        },
    },
}));

vi.mock('../../lib/socket.js', () => ({
    emitToOrganization: vi.fn(),
    emitToUser: vi.fn((userId: string, eventName: string, payload: any) => {
        state.emissions.push({ userId, eventName, payload });
    }),
}));

vi.mock('../../services/orchestrator-registry.js', () => ({
    getOrchestrator: vi.fn(() => ({
        touchByKey: (sessionKey: string) => state.touches.push(sessionKey),
    })),
}));

const { AgentEventPublisherService } = await import('./agent-event-publisher.service.js');

const ctx = {
    orgId: 'org-1',
    taskId: 'task-1',
    sessionKey: 'session-1',
    agentRole: 'DOER',
};

describe('AgentEventPublisherService', () => {
    beforeEach(() => {
        state.events.length = 0;
        state.sessionUpdates.length = 0;
        state.emissions.length = 0;
        state.touches.length = 0;
    });

    it('persists session status when publishing a lifecycle status event', async () => {
        const publisher = new AgentEventPublisherService();

        await publisher.publishStatus(ctx, 'BLOCKED', 'Human approval required.');

        expect(state.sessionUpdates).toHaveLength(1);
        expect(state.sessionUpdates[0]).toMatchObject({
            where: { sessionKey: 'session-1' },
            data: { status: 'BLOCKED' },
        });
        expect(state.sessionUpdates[0].data.lastHeartbeatAt).toBeInstanceOf(Date);
        expect(state.events[0]).toMatchObject({
            agentSessionId: 'agent-session-1',
            eventType: 'STATUS_CHANGE',
            payload: {
                status: 'BLOCKED',
                message: 'Human approval required.',
            },
        });
        expect(state.emissions[0]).toMatchObject({
            eventName: 'AGENT_RUN',
            payload: {
                type: 'status',
                status: 'BLOCKED',
            },
        });
    });

    it('persists provider text deltas for the Command Center timeline', async () => {
        const publisher = new AgentEventPublisherService();

        await publisher.publishTextDelta(ctx, 'Streaming text');

        expect(state.events[0]).toMatchObject({
            agentSessionId: 'agent-session-1',
            eventType: 'TEXT_DELTA',
            payload: { text: 'Streaming text' },
        });
        expect(state.emissions[0]).toMatchObject({
            eventName: 'AGENT_RUN',
            payload: {
                type: 'text_delta',
                text: 'Streaming text',
            },
        });
    });

    it('refreshes orchestrator liveness when a tool completes', async () => {
        const publisher = new AgentEventPublisherService();

        await publisher.publishToolCompleted(ctx, 'tool-call-1', 'claim_task', {
            ok: true,
            output: { taskId: 'task-1', status: 'IN_PROGRESS' },
            stateChanged: true,
        });

        expect(state.touches).toEqual(['session-1']);
        expect(state.events[0]).toMatchObject({
            agentSessionId: 'agent-session-1',
            eventType: 'TOOL_COMPLETED',
            payload: {
                toolCallId: 'tool-call-1',
                capabilityName: 'claim_task',
                ok: true,
                stateChanged: true,
            },
        });
    });

    it('persists structured diagnostics and redacts tool credentials', async () => {
        const publisher = new AgentEventPublisherService();

        await publisher.publishToolRequested(ctx, 'tool-call-1', 'use_connector', {
            apiKey: 'secret-value',
            endpoint: '/sales',
        });
        await publisher.publishToolCompleted(ctx, 'tool-call-1', 'use_connector', {
            ok: false,
            safeMessage: 'HTTP 401 from connector',
            error: { code: 'AUTH_FAILED', message: 'HTTP 401 from connector', retryable: false },
            diagnostic: {
                schemaVersion: 1,
                code: 'AUTH_FAILED',
                category: 'AUTHENTICATION',
                stage: 'TOOL_EXECUTION',
                capabilityName: 'use_connector',
                toolCallId: 'tool-call-1',
                summary: 'HTTP 401 from connector',
                rootCause: 'HTTP 401 from connector',
                retryable: false,
                stateChanged: false,
                externalStateUnknown: false,
                fingerprint: 'abcdef1234567890',
                diagnosticRef: 'diagnostic123',
                occurredAt: new Date().toISOString(),
            },
            stateChanged: false,
        });

        expect(state.events[0].payload.input).toEqual({
            apiKey: '[REDACTED]',
            endpoint: '/sales',
        });
        expect(state.events[1].payload).toMatchObject({
            error: { code: 'AUTH_FAILED' },
            diagnostic: {
                rootCause: 'HTTP 401 from connector',
                diagnosticRef: 'diagnostic123',
            },
        });
    });

});
