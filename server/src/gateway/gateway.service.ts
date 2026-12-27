import type { PlatformAdapter } from './platform.adapter.js';
import { HELP_TEXT } from './platform.adapter.js';
import type {
    InboundMessage,
    OutboundMessage,
    ChannelBinding,
    GatewayEventType,
    GatewayPlatform,
} from './types.js';
import { AgentSessionService } from '../services/agent-session.service.js';
import { getOrchestrator } from '../services/orchestrator-registry.js';
import prisma from '../lib/prisma.js';

/**
 * GatewayService
 *
 * Routes inbound messages from platform adapters to LENS actions,
 * and routes LENS events (task completed, checkpoint required, etc.)
 * out to registered platform channels.
 *
 * Intent → Action mapping:
 *   APPROVE_CHECKPOINT  → AgentSessionService.approveCheckpoint()
 *   REJECT_CHECKPOINT   → AgentSessionService.cancelSession()
 *   CANCEL_SESSION      → AgentSessionService.cancelSession()
 *   DISPATCH_AGENT      → AgentOrchestratorService.dispatch()
 *   STATUS_QUERY        → AgentSessionService.getSessionDetail()
 *   HELP                → send HELP_TEXT
 *   UNKNOWN             → send usage hint
 */
export class GatewayService {
    private adapters = new Map<GatewayPlatform, PlatformAdapter>();
    private bindings: ChannelBinding[] = [];

    // ── Adapter registration ──────────────────────────────────────────────────

    register(adapter: PlatformAdapter): void {
        if (adapter.isConfigured()) {
            this.adapters.set(adapter.platform, adapter);
        }
    }

    getAdapter(platform: GatewayPlatform): PlatformAdapter | undefined {
        return this.adapters.get(platform);
    }

    registeredPlatforms(): GatewayPlatform[] {
        return Array.from(this.adapters.keys());
    }

    // ── Channel binding registry ──────────────────────────────────────────────

    bindChannel(binding: ChannelBinding): void {
        const exists = this.bindings.findIndex(
            (b) => b.orgId === binding.orgId && b.platform === binding.platform,
        );
        if (exists >= 0) {
            this.bindings[exists] = binding;
        } else {
            this.bindings.push(binding);
        }
    }

    // ── Inbound routing ───────────────────────────────────────────────────────

    async handle(msg: InboundMessage): Promise<void> {
        const adapter = this.adapters.get(msg.platform);
        if (!adapter) return;

        let replyText: string;
        try {
            replyText = await this.dispatch(msg);
        } catch (err) {
            replyText = `Error: ${err instanceof Error ? err.message : 'Unknown error'}`;
        }

        await adapter.send({
            channelId: msg.replyTo,
            text: replyText,
            format: 'markdown',
        });
    }

    private async dispatch(msg: InboundMessage): Promise<string> {
        const { type, entityId } = msg.intent;

        if (type === 'HELP' || type === 'UNKNOWN') {
            return type === 'HELP' ? HELP_TEXT : `Unknown command. Type \`help\` for available commands.`;
        }

        // Every control command targets a specific org's session/task. The inbound
        // channel (WhatsApp number, Telegram chat, Google Chat space) must already
        // be registered to that org via POST /api/gateway/bindings (ADMIN-only) —
        // otherwise a correctly-signed message from *any* sender on the configured
        // platform could control *any* tenant's agent sessions just by knowing or
        // guessing a session/task ID. A verified webhook signature only proves the
        // message came through the platform; it says nothing about which tenant
        // the sender is entitled to act on behalf of.
        const boundOrgId = this.resolveBoundOrgForChannel(msg.platform, msg.replyTo);
        if (!boundOrgId) {
            return 'This channel is not registered to a LENS Hub. Ask your admin to bind it first.';
        }

        switch (type) {
            case 'APPROVE_CHECKPOINT': {
                if (!entityId) return 'Usage: `approve <sessionId>`';
                const orgId = await this.resolveOrgForSession(entityId);
                if (!orgId || orgId !== boundOrgId) return `Session \`${entityId}\` not found.`;
                const result = await AgentSessionService.approveCheckpoint(orgId, entityId, 'gateway-operator');
                return `Checkpoint approved. Resumed capability: \`${result.resumedCapability}\``;
            }

            case 'REJECT_CHECKPOINT':
            case 'CANCEL_SESSION': {
                if (!entityId) return `Usage: \`${type === 'REJECT_CHECKPOINT' ? 'reject' : 'cancel'} <sessionId>\``;
                const orgId = await this.resolveOrgForSession(entityId);
                if (!orgId || orgId !== boundOrgId) return `Session \`${entityId}\` not found.`;
                await AgentSessionService.cancelSession(orgId, entityId, 'gateway-operator', 'Cancelled via messaging gateway');
                return `Session \`${entityId}\` cancelled.`;
            }

            case 'DISPATCH_AGENT': {
                if (!entityId) return 'Usage: `dispatch <taskId>`';
                const task = await prisma.task.findUnique({
                    where: { id: entityId },
                    select: { id: true, orgId: true, title: true, description: true, narration: true, priority: true, type: true, assignedTo: true },
                });
                if (!task || task.orgId !== boundOrgId) return `Task \`${entityId}\` not found.`;
                if (!task.assignedTo) return `Task \`${entityId}\` has no assigned agent user.`;
                const orchestrator = getOrchestrator();
                if (!orchestrator) return 'Orchestrator not available.';
                const session = await orchestrator.dispatch(task, task.assignedTo);
                return `Agent dispatched to task \`${task.title}\`.\nSession: \`${session.sessionKey}\``;
            }

            case 'STATUS_QUERY': {
                if (!entityId) return 'Usage: `status <taskId>`';
                const sessions = await prisma.agentSession.findMany({
                    where: { taskId: entityId, task: { orgId: boundOrgId } },
                    orderBy: { startedAt: 'desc' },
                    take: 3,
                    select: { id: true, status: true, agentRole: true, startedAt: true, endedAt: true, lastHeartbeatAt: true },
                });
                if (!sessions.length) return `No sessions found for task \`${entityId}\`.`;
                const lines = sessions.map(
                    (s) => `• \`${s.id.slice(0, 8)}\` — ${s.agentRole} — *${s.status}*` +
                        (s.lastHeartbeatAt ? ` (last heartbeat: ${timeAgo(s.lastHeartbeatAt)})` : ''),
                );
                return `Sessions for task \`${entityId}\`:\n${lines.join('\n')}`;
            }

            default:
                return `Unknown command. Type \`help\` for available commands.`;
        }
    }

    // ── Outbound notification routing ─────────────────────────────────────────

    async notify(orgId: string, event: GatewayEventType, text: string): Promise<void> {
        const targets = this.bindings.filter(
            (b) => b.orgId === orgId && b.events.includes(event),
        );

        await Promise.allSettled(
            targets.map((binding) => {
                const adapter = this.adapters.get(binding.platform);
                if (!adapter) return Promise.resolve();
                const msg: OutboundMessage = { channelId: binding.channelId, text, format: 'markdown' };
                return adapter.send(msg);
            }),
        );
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private async resolveOrgForSession(sessionId: string): Promise<string | null> {
        const session = await prisma.agentSession.findFirst({
            where: { id: sessionId },
            include: { task: { select: { orgId: true } } },
        });
        return session?.task?.orgId ?? null;
    }

    private resolveBoundOrgForChannel(platform: GatewayPlatform, channelId: string): string | null {
        const binding = this.bindings.find((b) => b.platform === platform && b.channelId === channelId);
        return binding?.orgId ?? null;
    }
}

function timeAgo(date: Date): string {
    const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
    if (seconds < 60) return `${seconds}s ago`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    return `${Math.floor(seconds / 3600)}h ago`;
}
