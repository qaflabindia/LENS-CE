import type { Request } from 'express';
import { createSign, timingSafeEqual } from 'crypto';
import { PlatformAdapter, parseIntent } from '../platform.adapter.js';
import type { InboundMessage, OutboundMessage } from '../types.js';

/**
 * Google Chat adapter.
 *
 * Two delivery modes — configure ONE:
 *
 *   Simple Webhook (outbound-only notifications):
 *     GOOGLE_CHAT_WEBHOOK_URL — incoming webhook URL from a Chat space
 *
 *   Chat App (full bidirectional):
 *     GOOGLE_CHAT_SERVICE_ACCOUNT_JSON — JSON string of the service account key
 *     GOOGLE_CHAT_VERIFICATION_TOKEN   — token Google sends in the Bearer header
 *
 * For the Chat App mode, the bot must be published in your Google Workspace
 * and the LENS webhook URL registered in the Google Cloud Console.
 *
 * Note: "Google Meet" doesn't have a messaging API. This adapter targets
 * Google Chat (chat.google.com), which is the Google Workspace messaging
 * product. Meet notifications can be routed through a Chat space bot.
 */
export class GoogleChatAdapter extends PlatformAdapter {
    readonly platform = 'google-chat' as const;

    private get webhookUrl(): string { return process.env.GOOGLE_CHAT_WEBHOOK_URL ?? ''; }
    private get verificationToken(): string { return process.env.GOOGLE_CHAT_VERIFICATION_TOKEN ?? ''; }
    private get serviceAccountJson(): string { return process.env.GOOGLE_CHAT_SERVICE_ACCOUNT_JSON ?? ''; }

    isConfigured(): boolean {
        return Boolean(this.webhookUrl) || Boolean(this.serviceAccountJson);
    }

    /**
     * GOOGLE_CHAT_VERIFICATION_TOKEN must be configured to accept inbound
     * events. Simple-webhook-only setups (outbound notifications, no Chat
     * App) never receive inbound traffic anyway, so failing closed here
     * costs nothing and closes an otherwise-open inbound endpoint.
     */
    verify(req: Request): boolean {
        if (!this.verificationToken) return false;
        const auth = req.headers['authorization'] ?? '';
        const token = auth.replace(/^Bearer\s+/i, '');
        try {
            return timingSafeEqual(Buffer.from(token), Buffer.from(this.verificationToken));
        } catch {
            return false;
        }
    }

    parse(req: Request): InboundMessage | null {
        const body = req.body as GoogleChatEvent;

        if (body?.type !== 'MESSAGE') return null;

        const msg = body.message;
        if (!msg?.text) return null;

        // Strip @mention that Google Chat prepends to bot messages
        const text = msg.argumentText?.trim() ?? msg.text.replace(/@[^\s]+/g, '').trim();

        return {
            platform: 'google-chat',
            platformMessageId: msg.name,
            replyTo: body.space?.name ?? '',
            platformUserId: msg.sender?.name ?? '',
            platformUserName: msg.sender?.displayName,
            text,
            intent: parseIntent(text),
            receivedAt: msg.createTime ?? new Date().toISOString(),
            raw: body,
        };
    }

    async send(msg: OutboundMessage): Promise<void> {
        if (!this.isConfigured()) return;

        // Simple webhook mode: post to the configured webhook URL
        if (this.webhookUrl) {
            await fetch(this.webhookUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: this.truncate(msg.text, 4096) }),
            });
            return;
        }

        // Chat App mode: use the Chat REST API with the service account
        // POST to https://chat.googleapis.com/v1/{parent}/messages
        const token = await this.getServiceAccountToken();
        if (!token) return;

        const spaceOrThread = msg.channelId; // e.g. "spaces/AAAA"
        await fetch(`https://chat.googleapis.com/v1/${spaceOrThread}/messages`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`,
            },
            body: JSON.stringify({ text: this.truncate(msg.text, 4096) }),
        });
    }

    private async getServiceAccountToken(): Promise<string | null> {
        try {
            const sa = JSON.parse(this.serviceAccountJson);
            const now = Math.floor(Date.now() / 1000);
            const payload = {
                iss: sa.client_email,
                scope: 'https://www.googleapis.com/auth/chat.bot',
                aud: 'https://oauth2.googleapis.com/token',
                iat: now,
                exp: now + 3600,
            };
            const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
            const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
            const sig = createSign('RSA-SHA256').update(`${header}.${body}`).sign(sa.private_key, 'base64url');
            const jwt = `${header}.${body}.${sig}`;

            const res = await fetch('https://oauth2.googleapis.com/token', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
            });
            const json = await res.json() as { access_token?: string };
            return json.access_token ?? null;
        } catch {
            return null;
        }
    }
}

// ── Google Chat wire types ────────────────────────────────────────────────────

interface GoogleChatEvent {
    type: string;
    space?: { name: string };
    message?: {
        name: string;
        text?: string;
        argumentText?: string;
        createTime?: string;
        sender?: { name: string; displayName?: string };
    };
}
