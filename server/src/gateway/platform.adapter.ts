import type { Request } from 'express';
import type { InboundMessage, OutboundMessage, GatewayPlatform } from './types.js';

/**
 * Abstract base every platform adapter must implement.
 *
 * Each adapter owns:
 *   - Webhook verification (signature / token check)
 *   - Request → InboundMessage normalisation
 *   - Outbound message delivery
 */
export abstract class PlatformAdapter {
    abstract readonly platform: GatewayPlatform;

    /**
     * Verify the webhook request is authentic.
     * Throw or return false to reject unauthenticated requests.
     */
    abstract verify(req: Request): boolean | Promise<boolean>;

    /**
     * Parse an authenticated webhook body into a normalised InboundMessage.
     * Return null if the webhook is a platform event that does not produce
     * a user message (e.g. a Slack URL-verification challenge or ACK ping).
     */
    abstract parse(req: Request): InboundMessage | null | Promise<InboundMessage | null>;

    /**
     * Send an outbound message to the given channel on this platform.
     */
    abstract send(msg: OutboundMessage): Promise<void>;

    /**
     * Optional: return a raw acknowledgement body the webhook endpoint
     * must send back immediately (e.g. Slack URL-verification challenge).
     */
    ack(_req: Request): unknown | null {
        return null;
    }

    /** Whether this adapter has the credentials it needs to operate. */
    abstract isConfigured(): boolean;

    // ── Shared helpers ────────────────────────────────────────────────────────

    protected truncate(text: string, max = 4096): string {
        return text.length <= max ? text : text.slice(0, max - 3) + '...';
    }
}

// ── Intent parser (platform-agnostic) ─────────────────────────────────────────

import type { ParsedIntent, MessageIntent } from './types.js';

const COMMAND_PATTERNS: Array<{ pattern: RegExp; type: MessageIntent; entityGroup?: number }> = [
    { pattern: /^\/?(approve|checkpoint[- ]approve)\s+([a-z0-9-]+)/i, type: 'APPROVE_CHECKPOINT', entityGroup: 2 },
    { pattern: /^\/?reject\s+([a-z0-9-]+)/i, type: 'REJECT_CHECKPOINT', entityGroup: 1 },
    { pattern: /^\/?cancel\s+([a-z0-9-]+)/i, type: 'CANCEL_SESSION', entityGroup: 1 },
    { pattern: /^\/?dispatch\s+([a-z0-9-]+)/i, type: 'DISPATCH_AGENT', entityGroup: 1 },
    { pattern: /^\/?status\s+([a-z0-9-]+)/i, type: 'STATUS_QUERY', entityGroup: 1 },
    { pattern: /^\/?help\b/i, type: 'HELP' },
];

export function parseIntent(text: string): ParsedIntent {
    const normalized = text.trim();
    for (const { pattern, type, entityGroup } of COMMAND_PATTERNS) {
        const m = normalized.match(pattern);
        if (m) {
            return {
                type,
                entityId: entityGroup ? m[entityGroup] : undefined,
                args: normalized,
            };
        }
    }
    return { type: 'UNKNOWN', args: normalized };
}

export const HELP_TEXT = `
*LENS Agent Commands*
• \`approve <sessionId>\` — approve a human checkpoint
• \`reject <sessionId>\` — reject a pending-review task
• \`cancel <sessionId>\` — cancel a running session
• \`dispatch <taskId>\` — manually dispatch an agent to a task
• \`status <taskId>\` — get agent session status for a task
• \`help\` — show this message
`.trim();
