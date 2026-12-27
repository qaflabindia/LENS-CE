import { afterEach, describe, expect, it } from 'vitest';
import { createHmac } from 'crypto';
import { TelegramAdapter } from './telegram.adapter.js';
import { GoogleChatAdapter } from './google-chat.adapter.js';
import { WhatsAppAdapter } from './whatsapp.adapter.js';

function fakeReq(headers: Record<string, string>, rawBody?: Buffer): any {
    return { headers, rawBody };
}

describe('TelegramAdapter.verify — fails closed', () => {
    const ORIGINAL_ENV = { ...process.env };
    afterEach(() => { process.env = { ...ORIGINAL_ENV }; });

    it('rejects when TELEGRAM_WEBHOOK_SECRET is not configured', () => {
        delete process.env.TELEGRAM_WEBHOOK_SECRET;
        const adapter = new TelegramAdapter();
        expect(adapter.verify(fakeReq({}))).toBe(false);
    });

    it('rejects a request missing the secret header even when configured', () => {
        process.env.TELEGRAM_WEBHOOK_SECRET = 'shh';
        const adapter = new TelegramAdapter();
        expect(adapter.verify(fakeReq({}))).toBe(false);
    });

    it('rejects a wrong secret', () => {
        process.env.TELEGRAM_WEBHOOK_SECRET = 'shh';
        const adapter = new TelegramAdapter();
        expect(adapter.verify(fakeReq({ 'x-telegram-bot-api-secret-token': 'wrong' }))).toBe(false);
    });

    it('accepts the correct secret', () => {
        process.env.TELEGRAM_WEBHOOK_SECRET = 'shh';
        const adapter = new TelegramAdapter();
        expect(adapter.verify(fakeReq({ 'x-telegram-bot-api-secret-token': 'shh' }))).toBe(true);
    });
});

describe('GoogleChatAdapter.verify — fails closed', () => {
    const ORIGINAL_ENV = { ...process.env };
    afterEach(() => { process.env = { ...ORIGINAL_ENV }; });

    it('rejects when GOOGLE_CHAT_VERIFICATION_TOKEN is not configured', () => {
        delete process.env.GOOGLE_CHAT_VERIFICATION_TOKEN;
        const adapter = new GoogleChatAdapter();
        expect(adapter.verify(fakeReq({}))).toBe(false);
    });

    it('accepts a matching bearer token', () => {
        process.env.GOOGLE_CHAT_VERIFICATION_TOKEN = 'tok';
        const adapter = new GoogleChatAdapter();
        expect(adapter.verify(fakeReq({ authorization: 'Bearer tok' }))).toBe(true);
    });
});

describe('WhatsAppAdapter.verify — requires a valid X-Hub-Signature-256', () => {
    const ORIGINAL_ENV = { ...process.env };
    afterEach(() => { process.env = { ...ORIGINAL_ENV }; });

    it('rejects when WHATSAPP_APP_SECRET is not configured', () => {
        delete process.env.WHATSAPP_APP_SECRET;
        const adapter = new WhatsAppAdapter();
        expect(adapter.verify(fakeReq({}, Buffer.from('{}')))).toBe(false);
    });

    it('rejects a request with no signature header', () => {
        process.env.WHATSAPP_APP_SECRET = 'secret';
        const adapter = new WhatsAppAdapter();
        expect(adapter.verify(fakeReq({}, Buffer.from('{}')))).toBe(false);
    });

    it('rejects a wrong signature', () => {
        process.env.WHATSAPP_APP_SECRET = 'secret';
        const adapter = new WhatsAppAdapter();
        const body = Buffer.from('{"entry":[]}');
        expect(adapter.verify(fakeReq({ 'x-hub-signature-256': 'sha256=deadbeef' }, body))).toBe(false);
    });

    it('accepts a correctly computed HMAC-SHA256 signature over the raw body', () => {
        process.env.WHATSAPP_APP_SECRET = 'secret';
        const adapter = new WhatsAppAdapter();
        const body = Buffer.from('{"entry":[]}');
        const signature = `sha256=${createHmac('sha256', 'secret').update(body).digest('hex')}`;
        expect(adapter.verify(fakeReq({ 'x-hub-signature-256': signature }, body))).toBe(true);
    });
});
