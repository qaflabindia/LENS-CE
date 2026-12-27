import type { Request } from 'express';
import { timingSafeEqual } from 'crypto';
import { PlatformAdapter, parseIntent } from '../platform.adapter.js';
import type { InboundMessage, OutboundMessage } from '../types.js';

/**
 * Telegram Bot API adapter.
 *
 * Config env vars:
 *   TELEGRAM_BOT_TOKEN      — Bot token from @BotFather
 *   TELEGRAM_WEBHOOK_SECRET — Secret token set via setWebhook; required for inbound processing
 */
export class TelegramAdapter extends PlatformAdapter {
    readonly platform = 'telegram' as const;

    private get token(): string { return process.env.TELEGRAM_BOT_TOKEN ?? ''; }
    private get secret(): string { return process.env.TELEGRAM_WEBHOOK_SECRET ?? ''; }
    private get apiBase(): string { return `https://api.telegram.org/bot${this.token}`; }

    isConfigured(): boolean { return Boolean(this.token); }

    /**
     * TELEGRAM_WEBHOOK_SECRET must be configured to accept inbound webhooks —
     * without it there is no way to authenticate that a request actually came
     * from Telegram, so we reject rather than accept unsigned requests.
     */
    verify(req: Request): boolean {
        if (!this.secret) return false;
        const header = req.headers['x-telegram-bot-api-secret-token'];
        const provided = typeof header === 'string' ? header : Array.isArray(header) ? header[0] : undefined;
        if (!provided) return false;
        try {
            return timingSafeEqual(Buffer.from(provided), Buffer.from(this.secret));
        } catch {
            return false;
        }
    }

    parse(req: Request): InboundMessage | null {
        const body = req.body as TelegramUpdate;
        const msg = body?.message ?? body?.edited_message;
        if (!msg?.text) return null; // photo/sticker/etc — ignore

        const chatId = String(msg.chat.id);
        return {
            platform: 'telegram',
            platformMessageId: String(msg.message_id),
            replyTo: chatId,
            platformUserId: String(msg.from?.id ?? ''),
            platformUserName: msg.from?.username ?? msg.from?.first_name,
            text: msg.text,
            intent: parseIntent(msg.text),
            receivedAt: new Date(msg.date * 1000).toISOString(),
            raw: body,
        };
    }

    async send(msg: OutboundMessage): Promise<void> {
        if (!this.isConfigured()) return;
        await fetch(`${this.apiBase}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chat_id: msg.channelId,
                text: this.truncate(msg.text, 4096),
                parse_mode: msg.format === 'markdown' ? 'Markdown' : undefined,
            }),
        });
    }
}

// ── Telegram wire types ───────────────────────────────────────────────────────

interface TelegramUpdate {
    message?: TelegramMessage;
    edited_message?: TelegramMessage;
}

interface TelegramMessage {
    message_id: number;
    date: number;
    chat: { id: number };
    from?: { id: number; username?: string; first_name?: string };
    text?: string;
}
