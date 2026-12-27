import type { Request } from 'express';
import { createHmac, timingSafeEqual } from 'crypto';
import { PlatformAdapter, parseIntent, HELP_TEXT } from '../platform.adapter.js';
import type { InboundMessage, OutboundMessage } from '../types.js';

/**
 * Slack Events API + Web API adapter.
 *
 * Config env vars:
 *   SLACK_BOT_TOKEN      — xoxb- token (for sending messages)
 *   SLACK_SIGNING_SECRET — used to verify webhook signatures
 *
 * The LENS Slack app must subscribe to `app_mention` and `message.im` events.
 */
export class SlackAdapter extends PlatformAdapter {
    readonly platform = 'slack' as const;

    private get botToken(): string { return process.env.SLACK_BOT_TOKEN ?? ''; }
    private get signingSecret(): string { return process.env.SLACK_SIGNING_SECRET ?? ''; }

    isConfigured(): boolean {
        return Boolean(this.botToken) && Boolean(this.signingSecret);
    }

    verify(req: Request): boolean {
        if (!this.signingSecret) return true;

        const timestamp = req.headers['x-slack-request-timestamp'] as string;
        const signature = req.headers['x-slack-signature'] as string;
        if (!timestamp || !signature) return false;

        // Replay-attack guard: reject if request is older than 5 minutes
        if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;

        const rawBody = (req as any).rawBody as Buffer | undefined;
        if (!rawBody) return false;

        const sigBase = `v0:${timestamp}:${rawBody.toString()}`;
        const computed = `v0=${createHmac('sha256', this.signingSecret).update(sigBase).digest('hex')}`;

        try {
            return timingSafeEqual(Buffer.from(computed), Buffer.from(signature));
        } catch {
            return false;
        }
    }

    ack(req: Request): unknown | null {
        const body = req.body as SlackEventBody;
        // Respond to Slack's one-time URL verification challenge
        if (body?.type === 'url_verification') {
            return { challenge: body.challenge };
        }
        return null;
    }

    parse(req: Request): InboundMessage | null {
        const body = req.body as SlackEventBody;

        if (body?.type === 'url_verification' || body?.type !== 'event_callback') return null;

        const event = body.event;
        if (!event || (event.type !== 'app_mention' && event.type !== 'message')) return null;
        if (event.subtype) return null; // ignore bot messages, edits, etc.
        if (!event.text) return null;

        // Strip the @mention prefix that Slack includes for app_mention events
        const text = event.text.replace(/<@[A-Z0-9]+>\s*/g, '').trim();

        return {
            platform: 'slack',
            platformMessageId: event.ts,
            replyTo: event.channel,
            platformUserId: event.user,
            text,
            intent: parseIntent(text),
            receivedAt: new Date(parseFloat(event.ts) * 1000).toISOString(),
            raw: body,
        };
    }

    async send(msg: OutboundMessage): Promise<void> {
        if (!this.isConfigured()) return;
        await fetch('https://slack.com/api/chat.postMessage', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${this.botToken}`,
            },
            body: JSON.stringify({
                channel: msg.channelId,
                text: this.truncate(msg.text, 3000),
                mrkdwn: msg.format === 'markdown',
            }),
        });
    }
}

// ── Slack wire types ──────────────────────────────────────────────────────────

interface SlackEventBody {
    type: string;
    challenge?: string;
    event?: {
        type: string;
        subtype?: string;
        text?: string;
        user: string;
        channel: string;
        ts: string;
    };
}

export { HELP_TEXT };
