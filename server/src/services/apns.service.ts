import http2 from 'node:http2';
import fs from 'node:fs';
import jwt from 'jsonwebtoken';

/**
 * Token-based (.p8) APNs sender over HTTP/2. No third-party dependency — uses
 * the built-in http2 client and the existing jsonwebtoken (ES256) signer.
 *
 * Entirely config-gated: if the APNS_* env vars aren't present the service is a
 * no-op, so dev/test environments without push credentials run unaffected.
 *
 * Env:
 *   APNS_KEY_ID, APNS_TEAM_ID, APNS_BUNDLE_ID
 *   APNS_KEY_PATH  (path to AuthKey_XXXX.p8)  — or —  APNS_KEY_BASE64
 *   APNS_ENV = sandbox | production            (default sandbox)
 */

export interface ApnsMessage {
    title: string;
    body: string;
    category?: string;
    badge?: number;
    data?: Record<string, string>;
}

interface ApnsConfig {
    keyId: string;
    teamId: string;
    bundleId: string;
    privateKey: string;
    host: string;
}

export class ApnsService {
    private static cachedJwt: { token: string; iat: number } | null = null;

    private static resolveConfig(): ApnsConfig | null {
        const keyId = process.env.APNS_KEY_ID?.trim();
        const teamId = process.env.APNS_TEAM_ID?.trim();
        const bundleId = process.env.APNS_BUNDLE_ID?.trim();
        const keyB64 = process.env.APNS_KEY_BASE64?.trim();
        const keyPath = process.env.APNS_KEY_PATH?.trim();

        if (!keyId || !teamId || !bundleId || (!keyB64 && !keyPath)) {
            return null;
        }

        let privateKey: string;
        try {
            privateKey = keyB64
                ? Buffer.from(keyB64, 'base64').toString('utf8')
                : fs.readFileSync(keyPath!, 'utf8');
        } catch {
            return null;
        }

        const env = (process.env.APNS_ENV || 'sandbox').toLowerCase();
        const host = env === 'production'
            ? 'https://api.push.apple.com'
            : 'https://api.sandbox.push.apple.com';

        return { keyId, teamId, bundleId, privateKey, host };
    }

    static get isConfigured(): boolean {
        return this.resolveConfig() !== null;
    }

    // APNs provider tokens are valid up to 60 minutes; refresh well within that.
    private static providerToken(cfg: ApnsConfig): string {
        const now = Math.floor(Date.now() / 1000);
        if (this.cachedJwt && now - this.cachedJwt.iat < 50 * 60) {
            return this.cachedJwt.token;
        }
        const token = jwt.sign({ iss: cfg.teamId, iat: now }, cfg.privateKey, {
            algorithm: 'ES256',
            keyid: cfg.keyId,
        });
        this.cachedJwt = { token, iat: now };
        return token;
    }

    static async sendToTokens(tokens: string[], message: ApnsMessage): Promise<void> {
        const cfg = this.resolveConfig();
        if (!cfg || tokens.length === 0) return;

        const providerJwt = this.providerToken(cfg);
        const body = JSON.stringify({
            aps: {
                alert: { title: message.title, body: message.body },
                sound: 'default',
                ...(message.category ? { category: message.category } : {}),
                ...(message.badge !== undefined ? { badge: message.badge } : {}),
            },
            ...(message.data || {}),
        });

        const client = http2.connect(cfg.host);
        client.on('error', () => { /* connection-level errors handled per-request */ });

        try {
            await Promise.all(tokens.map(token => new Promise<void>((resolve) => {
                const req = client.request({
                    ':method': 'POST',
                    ':path': `/3/device/${token}`,
                    authorization: `bearer ${providerJwt}`,
                    'apns-topic': cfg.bundleId,
                    'apns-push-type': 'alert',
                    'content-type': 'application/json',
                });

                let status = 0;
                let payload = '';
                req.on('response', (headers) => { status = Number(headers[':status']) || 0; });
                req.on('data', (chunk) => { payload += chunk; });
                req.on('end', () => {
                    if (status !== 200) {
                        console.warn(`[APNs] ${status} for ${token.slice(0, 8)}…: ${payload}`);
                    }
                    resolve();
                });
                req.on('error', () => resolve());
                req.write(body);
                req.end();
            })));
        } finally {
            client.close();
        }
    }
}
