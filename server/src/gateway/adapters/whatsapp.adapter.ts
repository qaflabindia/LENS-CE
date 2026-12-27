import type { Request } from 'express';
import { createHmac, timingSafeEqual } from 'crypto';
import { PlatformAdapter, parseIntent } from '../platform.adapter.js';
import type { InboundMessage, OutboundMessage } from '../types.js';

/**
 * WhatsApp Cloud API (Meta) adapter.
 *
 * Config env vars:
 *   WHATSAPP_ACCESS_TOKEN     — permanent or system-user access token
 *   WHATSAPP_PHONE_NUMBER_ID  — phone number ID from Meta dashboard
 *   WHATSAPP_VERIFY_TOKEN     — arbitrary token you set in the Meta webhook config
 *   WHATSAPP_APP_SECRET       — Meta App Secret, used to verify X-Hub-Signature-256
 */
export class WhatsAppAdapter extends PlatformAdapter {
    readonly platform = 'whatsapp' as const;

    private get accessToken(): string { return process.env.WHATSAPP_ACCESS_TOKEN ?? ''; }
    private get phoneNumberId(): string { return process.env.WHATSAPP_PHONE_NUMBER_ID ?? ''; }
    private get appSecret(): string { return process.env.WHATSAPP_APP_SECRET ?? ''; }
    // verifyToken is used by the GET route in gateway.routes.ts, not here
    get verifyToken(): string { return process.env.WHATSAPP_VERIFY_TOKEN ?? ''; }

    isConfigured(): boolean {
        return Boolean(this.accessToken) && Boolean(this.phoneNumberId);
    }

    /**
     * Meta sends a GET for webhook verification and a POST for messages.
     * The GET is handled at route level (see gateway.routes.ts).
     * Meta signs every webhook POST with X-Hub-Signature-256, an HMAC-SHA256
     * of the raw body keyed by the App Secret. Without WHATSAPP_APP_SECRET
     * configured we have no way to authenticate the sender, so we reject
     * rather than accept unsigned requests.
     */
    verify(req: Request): boolean {
        if (!this.appSecret) return false;
        const signatureHeader = req.headers['x-hub-signature-256'];
        const signature = typeof signatureHeader === 'string' ? signatureHeader : Array.isArray(signatureHeader) ? signatureHeader[0] : undefined;
        if (!signature) return false;

        const rawBody = (req as any).rawBody as Buffer | undefined;
        if (!rawBody) return false;

        const expected = `sha256=${createHmac('sha256', this.appSecret).update(rawBody).digest('hex')}`;
        try {
            return timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
        } catch {
            return false;
        }
    }

    parse(req: Request): InboundMessage | null {
        const body = req.body as WhatsAppWebhookBody;

        const entry = body?.entry?.[0];
        const change = entry?.changes?.[0];
        const value = change?.value;
        const msg = value?.messages?.[0];

        if (!msg || msg.type !== 'text') return null;

        const senderId = msg.from; // international phone number string
        const displayName = value.contacts?.[0]?.profile?.name;

        return {
            platform: 'whatsapp',
            platformMessageId: msg.id,
            replyTo: senderId,
            platformUserId: senderId,
            platformUserName: displayName,
            text: msg.text.body,
            intent: parseIntent(msg.text.body),
            receivedAt: new Date(parseInt(msg.timestamp, 10) * 1000).toISOString(),
            raw: body,
        };
    }

    async send(msg: OutboundMessage): Promise<void> {
        if (!this.isConfigured()) return;
        await fetch(
            `https://graph.facebook.com/v19.0/${this.phoneNumberId}/messages`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.accessToken}`,
                },
                body: JSON.stringify({
                    messaging_product: 'whatsapp',
                    to: msg.channelId,
                    type: 'text',
                    text: { body: this.truncate(msg.text, 4096) },
                }),
            },
        );
    }
}

// ── WhatsApp wire types ───────────────────────────────────────────────────────

interface WhatsAppWebhookBody {
    entry?: Array<{
        changes?: Array<{
            value?: {
                messages?: Array<{
                    id: string;
                    from: string;
                    timestamp: string;
                    type: string;
                    text: { body: string };
                }>;
                contacts?: Array<{ profile?: { name?: string } }>;
            };
        }>;
    }>;
}
