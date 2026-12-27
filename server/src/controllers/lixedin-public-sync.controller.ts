import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { lixedinPublicSyncService } from '../services/lixedin-public-sync.service.js';
import { careerRelevanceSchema, judgeCareerRelevance } from '../services/lixedin-career-relevance.service.js';

const profilePatchSchema = z.object({
    displayName: z.string().min(1).max(100).optional(),
    tagline: z.string().max(220).nullable().optional(),
    headline: z.string().max(220).nullable().optional(),
    summary: z.string().max(2600).nullable().optional(),
    location: z.string().nullable().optional(),
    websiteUrl: z.string().url().nullable().optional(),
    openToWork: z.boolean().optional(),
    openToHire: z.boolean().optional(),
    openToServices: z.boolean().optional(),
    openToProjects: z.boolean().optional(),
});

const sectionPatchSchema = z.object({
    sectionType: z.string().min(1),
    displayOrder: z.number().int().optional(),
    data: z.record(z.unknown()).optional(),
});

const syncPayloadSchema = z.object({
    eventId: z.string().min(1),
    eventType: z.enum(['PROFILE_UPDATE', 'SECTION_UPSERT', 'SECTION_DELETE']),
    source: z.literal('LIXEDIN_PUBLIC_EXCHANGE'),
    subjectDid: z.string().min(1),
    exchangeHandle: z.string().min(1),
    actorProfileId: z.string().min(1),
    issuedAt: z.string().datetime(),
    profile: profilePatchSchema.optional(),
    section: sectionPatchSchema.optional(),
});

export async function receivePublicExchangeProfileSync(req: Request, res: Response): Promise<void> {
    try {
        if (!verifyRequest(req)) {
            res.status(401).json({ error: { message: 'Invalid LixedIn public sync signature' } });
            return;
        }
        const body = syncPayloadSchema.parse(req.body);
        const result = await lixedinPublicSyncService.apply(body);
        res.json({ data: result });
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const status = message.includes('not found') ? 404 : 400;
        res.status(status).json({ error: { message } });
    }
}

export async function receiveCareerRelevance(req: Request, res: Response): Promise<void> {
    try {
        if (!verifyRequest(req)) {
            res.status(401).json({ error: { message: 'Invalid LixedIn public sync signature' } });
            return;
        }
        res.json({ data: await judgeCareerRelevance(careerRelevanceSchema.parse(req.body)) });
    } catch (err) {
        const status = (err as { statusCode?: number }).statusCode ?? 502;
        res.status(status).json({ error: { message: err instanceof Error ? err.message : String(err) } });
    }
}

function verifyRequest(req: Request): boolean {
    const secret = process.env.LIXEDIN_SYNC_SECRET ?? process.env.LIXEDIN_SSO_SECRET;
    if (!secret) return false;
    const timestamp = headerValue(req, 'x-lixedin-sync-timestamp');
    const signature = headerValue(req, 'x-lixedin-sync-signature');
    if (!timestamp || !signature) return false;
    const issuedAt = Date.parse(timestamp);
    if (!Number.isFinite(issuedAt) || Math.abs(Date.now() - issuedAt) > 5 * 60 * 1000) return false;
    const expected = crypto
        .createHmac('sha256', secret)
        .update(`${timestamp}.${JSON.stringify(req.body)}`)
        .digest('hex');
    return timingSafeEqualHex(signature.replace(/^sha256=/, ''), expected);
}

function headerValue(req: Request, name: string): string | undefined {
    const value = req.headers[name];
    return typeof value === 'string' ? value : undefined;
}

function timingSafeEqualHex(left: string, right: string): boolean {
    if (!/^[a-f0-9]+$/i.test(left) || left.length !== right.length) return false;
    return crypto.timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}
