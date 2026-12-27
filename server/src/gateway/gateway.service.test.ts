import { beforeEach, describe, expect, it, vi } from 'vitest';

const agentSessionFindFirst = vi.fn();

vi.mock('../lib/prisma.js', () => ({
    default: {
        task: { findUnique: vi.fn() },
        agentSession: { findFirst: agentSessionFindFirst, findMany: vi.fn(async () => []) },
    },
}));

vi.mock('../services/agent-session.service.js', () => ({
    AgentSessionService: {
        approveCheckpoint: vi.fn(async () => ({ resumedCapability: 'noop' })),
        cancelSession: vi.fn(async () => undefined),
    },
}));

vi.mock('../services/orchestrator-registry.js', () => ({
    getOrchestrator: vi.fn(() => null),
}));

const { GatewayService } = await import('./gateway.service.js');
const { AgentSessionService } = await import('../services/agent-session.service.js');

function makeAdapter(sent: Array<{ channelId: string; text: string }>) {
    return {
        platform: 'telegram' as const,
        verify: () => true,
        parse: () => null,
        isConfigured: () => true,
        send: vi.fn(async (msg: { channelId: string; text: string }) => { sent.push(msg); }),
    };
}

describe('GatewayService — inbound control-command authorization', () => {
    let service: InstanceType<typeof GatewayService>;
    let sent: Array<{ channelId: string; text: string }>;

    beforeEach(() => {
        vi.clearAllMocks();
        service = new GatewayService();
        sent = [];
        (service as any).adapters.set('telegram', makeAdapter(sent));
    });

    it('rejects a control command from a channel that has no admin-registered binding', async () => {
        agentSessionFindFirst.mockResolvedValue({ task: { orgId: 'org-a' } });

        await service.handle({
            platform: 'telegram',
            platformMessageId: '1',
            replyTo: 'unbound-chat-id',
            platformUserId: 'stranger',
            text: 'approve session-123',
            intent: { type: 'APPROVE_CHECKPOINT', entityId: 'session-123' },
            receivedAt: new Date().toISOString(),
            raw: {},
        });

        expect(sent[0].text).toMatch(/not registered to a LENS Hub/i);
        expect(AgentSessionService.approveCheckpoint).not.toHaveBeenCalled();
    });

    it('rejects a control command when the session belongs to a different org than the bound channel', async () => {
        service.bindChannel({ orgId: 'org-a', platform: 'telegram', channelId: 'chat-1', events: [] });
        agentSessionFindFirst.mockResolvedValue({ task: { orgId: 'org-b' } }); // cross-tenant session

        await service.handle({
            platform: 'telegram',
            platformMessageId: '1',
            replyTo: 'chat-1',
            platformUserId: 'someone',
            text: 'cancel session-123',
            intent: { type: 'CANCEL_SESSION', entityId: 'session-123' },
            receivedAt: new Date().toISOString(),
            raw: {},
        });

        expect(sent[0].text).toMatch(/not found/i);
        expect(AgentSessionService.cancelSession).not.toHaveBeenCalled();
    });

    it('allows a control command when the channel is bound and the session matches that org', async () => {
        service.bindChannel({ orgId: 'org-a', platform: 'telegram', channelId: 'chat-1', events: [] });
        agentSessionFindFirst.mockResolvedValue({ task: { orgId: 'org-a' } });

        await service.handle({
            platform: 'telegram',
            platformMessageId: '1',
            replyTo: 'chat-1',
            platformUserId: 'admin',
            text: 'approve session-123',
            intent: { type: 'APPROVE_CHECKPOINT', entityId: 'session-123' },
            receivedAt: new Date().toISOString(),
            raw: {},
        });

        expect(AgentSessionService.approveCheckpoint).toHaveBeenCalledWith('org-a', 'session-123', 'gateway-operator');
        expect(sent[0].text).toMatch(/Checkpoint approved/i);
    });

    it('answers HELP without requiring a channel binding', async () => {
        await service.handle({
            platform: 'telegram',
            platformMessageId: '1',
            replyTo: 'unbound-chat-id',
            platformUserId: 'anyone',
            text: 'help',
            intent: { type: 'HELP' },
            receivedAt: new Date().toISOString(),
            raw: {},
        });

        expect(sent[0].text).toMatch(/LENS Agent Commands/i);
    });
});
