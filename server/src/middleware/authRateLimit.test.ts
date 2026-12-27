import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import express, { type Express } from 'express';
import type { Server } from 'node:http';
import { authRateLimit } from './authRateLimit.js';

function startServer(app: Express): Promise<{ server: Server; url: string }> {
    return new Promise((resolve) => {
        const server = app.listen(0, () => {
            const address = server.address();
            const port = typeof address === 'object' && address ? address.port : 0;
            resolve({ server, url: `http://127.0.0.1:${port}` });
        });
    });
}

describe('authRateLimit', () => {
    let server: Server;
    let url: string;

    beforeEach(async () => {
        const app = express();
        app.use(express.json());
        app.post('/probe', authRateLimit, (_req, res) => res.status(200).json({ ok: true }));
        ({ server, url } = await startServer(app));
    });

    afterEach(() => {
        server.close();
    });

    it('allows requests under the limit', async () => {
        const res = await fetch(`${url}/probe`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: 'under-limit@example.com' }),
        });
        expect(res.status).toBe(200);
    });

    it('blocks with 429 once the per-identifier limit is exceeded', async () => {
        const email = 'brute-force-target@example.com';
        let lastStatus = 0;
        for (let i = 0; i < 15; i++) {
            const res = await fetch(`${url}/probe`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email }),
            });
            lastStatus = res.status;
        }
        expect(lastStatus).toBe(429);
    });

    it('scopes the limit per email — a different identifier is not blocked by another identifier\'s attempts', async () => {
        const exhausted = 'exhausted@example.com';
        for (let i = 0; i < 15; i++) {
            await fetch(`${url}/probe`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: exhausted }),
            });
        }
        const res = await fetch(`${url}/probe`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: 'fresh-identifier@example.com' }),
        });
        expect(res.status).toBe(200);
    });
});
