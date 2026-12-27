export type GatewayPlatform = 'telegram' | 'slack' | 'whatsapp' | 'teams' | 'google-chat';

// ── Inbound ──────────────────────────────────────────────────────────────────

export type MessageIntent =
    | 'APPROVE_CHECKPOINT'
    | 'REJECT_CHECKPOINT'
    | 'CANCEL_SESSION'
    | 'STATUS_QUERY'
    | 'DISPATCH_AGENT'
    | 'HELP'
    | 'UNKNOWN';

export interface InboundMessage {
    platform: GatewayPlatform;
    platformMessageId: string;
    /** Stable channel/chat/thread ID used to send replies. */
    replyTo: string;
    platformUserId: string;
    platformUserName?: string;
    text: string;
    intent: ParsedIntent;
    receivedAt: string;
    raw: unknown;
}

export interface ParsedIntent {
    type: MessageIntent;
    /** Entity ID extracted from the command (sessionId, taskId, etc.). */
    entityId?: string;
    /** Remainder text after the command keyword. */
    args?: string;
}

// ── Outbound ─────────────────────────────────────────────────────────────────

export type OutboundMessageFormat = 'text' | 'markdown';

export interface OutboundMessage {
    channelId: string;
    text: string;
    format?: OutboundMessageFormat;
}

// ── Notification subscription ─────────────────────────────────────────────────
// Lightweight in-process registry: org → platform channel binding.
// Replace with a DB-backed table when multi-org/multi-channel is needed.

export interface ChannelBinding {
    orgId: string;
    platform: GatewayPlatform;
    channelId: string;
    /** Scope of events this binding receives. */
    events: GatewayEventType[];
}

export type GatewayEventType =
    | 'TASK_COMPLETED'
    | 'TASK_FAILED'
    | 'CHECKPOINT_REQUIRED'
    | 'SESSION_STALE'
    | 'SESSION_CANCELLED';
