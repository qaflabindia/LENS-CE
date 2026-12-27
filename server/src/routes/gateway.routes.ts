import { Router, type Request, type Response } from 'express';
import { getGateway } from '../gateway/gateway.registry.js';
import type { GatewayPlatform } from '../gateway/types.js';
import { protect, restrictTo } from '../middleware/auth.middleware.js';

const router = Router();

// ── Shared webhook handler ────────────────────────────────────────────────────

async function handleWebhook(platform: GatewayPlatform, req: Request, res: Response): Promise<void> {
    const gw = getGateway();
    const adapter = gw?.getAdapter(platform);

    if (!adapter) {
        res.status(503).json({ error: `${platform} gateway not configured` });
        return;
    }

    // Some platforms need an immediate synchronous ACK (e.g. Slack challenge)
    const ack = adapter.ack(req);
    if (ack !== null) {
        res.status(200).json(ack);
        return;
    }

    // Verify signature / token
    const valid = await adapter.verify(req);
    if (!valid) {
        res.status(401).json({ error: 'Webhook verification failed' });
        return;
    }

    // Parse and hand off — respond 200 immediately, process async
    res.status(200).json({ ok: true });

    const msg = await adapter.parse(req);
    if (msg && gw) {
        gw.handle(msg).catch((err) => {
            console.error(`[gateway:${platform}] handle error:`, err);
        });
    }
}

// ── Telegram ──────────────────────────────────────────────────────────────────

router.post('/webhooks/telegram', (req, res) => handleWebhook('telegram', req, res));

// ── Slack ─────────────────────────────────────────────────────────────────────
// Slack sends the body as JSON but requires the raw bytes for HMAC verification.
// Attach rawBody in the express json parser (configured in app.ts).

router.post('/webhooks/slack', (req, res) => handleWebhook('slack', req, res));

// ── WhatsApp ──────────────────────────────────────────────────────────────────
// Meta sends a GET for webhook verification and a POST for messages.

router.get('/webhooks/whatsapp', (req: Request, res: Response) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (mode === 'subscribe' && token === process.env.WHATSAPP_VERIFY_TOKEN) {
        return res.status(200).send(challenge);
    }
    return res.status(403).json({ error: 'Verification failed' });
});

router.post('/webhooks/whatsapp', (req, res) => handleWebhook('whatsapp', req, res));

// ── Microsoft Teams ───────────────────────────────────────────────────────────

router.post('/webhooks/teams', (req, res) => handleWebhook('teams', req, res));

// ── Google Chat ───────────────────────────────────────────────────────────────

router.post('/webhooks/google-chat', (req, res) => handleWebhook('google-chat', req, res));

// ── Admin: channel binding management ────────────────────────────────────────

/**
 * POST /api/gateway/bindings
 * Body: { platform, channelId, events[] }
 *
 * Registers a platform channel to receive LENS event notifications for the
 * caller's own org. Requires ADMIN role — channel bindings are org-wide config.
 */
router.post('/bindings', protect, restrictTo('ADMIN'), (req: Request, res: Response) => {
    const gw = getGateway();
    if (!gw) return res.status(503).json({ error: 'Gateway not initialised' });

    const { platform, channelId, events } = req.body;
    if (!platform || !channelId || !Array.isArray(events)) {
        return res.status(400).json({ error: 'platform, channelId, events[] are required' });
    }

    // Always use the org from the authenticated token — never trust client-supplied orgId.
    gw.bindChannel({ orgId: req.user!.orgId, platform, channelId, events });
    return res.status(200).json({ ok: true });
});

/**
 * GET /api/gateway/status
 * Returns which platform adapters are active.
 */
router.get('/status', protect, (_req: Request, res: Response) => {
    const gw = getGateway();
    return res.status(200).json({
        status: 'success',
        data: {
            active: gw?.registeredPlatforms() ?? [],
            all: ['telegram', 'slack', 'whatsapp', 'teams', 'google-chat'],
        },
    });
});

export default router;
