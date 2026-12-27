import { importNetwork } from '../services/audience/network.js';
import express, { Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { protect } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/errorHandler.js';
import type { AuthenticatedRequest } from '../types/index.js';
import { MAX_LLM_IDS, linkedInAssessService } from '../services/linkedin-assess.service.js';
import { linkedInArchiveService } from '../services/linkedin-archive.service.js';
import { applySync, previewSync } from '../services/linkedin-archive-sync.service.js';
import { linkedInService, memberConnectionId } from '../services/linkedin.service.js';

import { startAnalytics, disconnectAnalytics, getAnalytics } from '../services/linkedin-analytics.service.js';
import { config } from '../lib/config.js';

const router = Router();

type Handler = (req: AuthenticatedRequest, res: Response) => Promise<void>;
const route = (handler: Handler): RequestHandler =>
  (req, res, next) => { void handler(req as AuthenticatedRequest, res).catch(next); };

function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new AppError(400, result.error.issues.map(i => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '));
}

const ids = z.array(z.string().min(1)).min(1).max(500);
const upload = express.raw({ type: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'], limit: '50mb' });

router.use(protect as never);

router.get('/analytics', route(async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  res.json({ data: await getAnalytics(req.actor!.id,req.query.status==='true') });
}));
router.post('/analytics/connect', route(async (req, res) => {
  const mode = parse(z.enum(['all', 'followers', 'posts']).default('all'), req.body?.mode);
  const { nonce, url } = startAnalytics(req.actor!.id, mode);
  res.cookie('lixedin_analytics', nonce, { path: '/api', httpOnly: true, secure: config.nodeEnv === 'production', sameSite: 'lax', maxAge: 600000 });
  res.json({ data: { url } });
}));
router.delete('/analytics', route(async (req, res) => {
  await disconnectAnalytics(req.actor!.id);
  res.sendStatus(204);
}));

router.get('/summary', route(async (req, res) => {
  res.json({ data: await linkedInArchiveService.summary(req.actor!.id) });
}));

router.post('/audience', upload, route(async (req, res) => {
  if (!Buffer.isBuffer(req.body)) throw new AppError(400, 'Select a LinkedIn ZIP export.');
  res.json({ data: await importNetwork(req.actor!.id, req.body, 'LinkedIn audience.zip') });
}));

router.post('/archive', upload, route(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new AppError(400, 'Send the LinkedIn data ZIP as the request body (Content-Type: application/zip)');
  const name = String(req.headers['x-file-name'] ?? 'linkedin-export.zip');
  const imported = await linkedInArchiveService.importArchive(req.actor!.id, name, req.body);
  const checked = await linkedInAssessService.runRules(req.actor!.id, imported.importId);
  res.status(201).json({ data: { ...imported, quickCheck: checked.assessed } });
}));

router.get('/compare', route(async (req, res) => {
  res.json({ data: await linkedInArchiveService.compare(req.actor!.id) });
}));
router.post('/compare/reconcile', route(async (req, res) => {
  res.json({ data: await linkedInArchiveService.reconcile(req.actor!.id) });
}));

const filterSchema = z.object({
  kind: z.enum(['PROFILE', 'POSITION', 'EDUCATION', 'SKILL', 'PROJECT', 'PUBLICATION', 'RECOMMENDATION', 'POST', 'REPOST', 'ARTICLE', 'MEDIA', 'VOTE', 'COMMENT', 'REACTION']).optional(),
  status: z.enum(['ACTIVE', 'FAILED', 'DELETED', 'ERASED']).optional(),
  search: z.string().trim().max(100).optional().transform(v => v || undefined),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  visibility: z.string().max(40).optional(),
  reactionType: z.string().max(40).optional(),
  hasLink: z.enum(['true', 'false']).transform(v => v === 'true').optional(),
  hasMedia: z.enum(['true', 'false']).transform(v => v === 'true').optional(),
  onPost: z.string().max(80).startsWith('urn:li:').optional(),
  autoDeletable: z.enum(['true', 'false']).transform(v => v === 'true').optional(),
  erasedVia: z.enum(['LINKEDIN_API', 'MANUAL_CONFIRMED', 'LOCAL_ONLY', 'FORGET_ALL']).optional(),
  sphere: z.enum(['PROFESSIONAL', 'OUTSIDE_PROFESSIONAL']).optional(),
  relevance: z.enum(['RELEVANT', 'NOT_RELEVANT']).optional(),
  theme: z.string().trim().max(40).optional().transform(v => v || undefined),
  minHarm: z.coerce.number().int().min(0).max(100).optional(),
  maxHarm: z.coerce.number().int().min(0).max(100).optional(),
  assessed: z.enum(['true', 'false']).transform(v => v === 'true').optional(),
});

router.get('/items/facets', route(async (req, res) => {
  const { kind, status } = parse(z.object({
    kind: z.enum(['POST', 'REPOST', 'ARTICLE', 'MEDIA', 'VOTE', 'COMMENT', 'REACTION']),
    status: z.enum(['ACTIVE', 'FAILED', 'DELETED', 'ERASED']).optional(),
  }), req.query);
  res.json({ data: await linkedInArchiveService.facets(req.actor!.id, kind, status) });
}));

router.get('/items', route(async (req, res) => {
  const q = parse(filterSchema.extend({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    sort: z.enum(['asc', 'desc']).default('desc'),
    by: z.enum(['date', 'harm']).default('date'),
  }), req.query);
  res.json({ data: await linkedInArchiveService.list(req.actor!.id, q) });
}));

router.get('/items/ids', route(async (req, res) => {
  res.json({ data: await linkedInArchiveService.selectableIds(req.actor!.id, parse(filterSchema, req.query)) });
}));

router.get('/assess/health', route(async (req, res) => {
  res.json({ data: await linkedInAssessService.health(req.actor!.id) });
}));
router.post('/assess/rules', route(async (req, res) => {
  res.json({ data: await linkedInAssessService.runRules(req.actor!.id) });
}));
router.post('/assess/ai', route(async (req, res) => {
  const body = parse(z.object({
    confirm: z.literal(true),
    provider: z.string().min(1).max(40),
    ids: z.array(z.string().min(1)).min(1).max(MAX_LLM_IDS),
    runId: z.string().min(1).max(40).optional(),
  }).strict(), req.body);
  res.json({ data: await linkedInAssessService.runAi(req.actor!.id, body.ids, body.provider, body.runId) });
}));

router.get('/sync/preview', route(async (req, res) => {
  res.json({ data: await previewSync(req.actor!.id) });
}));
router.post('/sync/apply', route(async (req, res) => {
  const { overwrite, selected } = parse(z.object({ selected: z.array(z.string().length(64)).max(2000).default([]), overwrite: z.array(z.enum(['headline', 'summary', 'location'])).default([]) }), req.body ?? {});
  res.json({ data: await applySync(req.actor!.id, { overwrite, selected }) });
}));

router.patch('/items/:id', route(async (req, res) => {
  const body = parse(z.object({ text: z.string().trim().min(1).max(3000) }).strict(), req.body);
  res.json({ data: await linkedInArchiveService.editPost(req.actor!.id, String(req.params.id), body.text) });
}));

router.post('/erase', route(async (req, res) => {
  const body = parse(z.object({ ids, mode: z.enum(['LOCAL', 'LINKEDIN']) }), req.body);
  res.json({ data: await linkedInArchiveService.erase(req.actor!.id, body.ids, body.mode) });
}));
router.post('/mark-deleted', route(async (req, res) => {
  const body = parse(z.object({ ids }), req.body);
  res.json({ data: await linkedInArchiveService.markDeleted(req.actor!.id, body.ids) });
}));
router.post('/mark-not-deleted', route(async (req, res) => {
  const body = parse(z.object({ ids }), req.body);
  res.json({ data: await linkedInArchiveService.markNotDeleted(req.actor!.id, body.ids) });
}));
router.post('/forget', route(async (req, res) => {
  const body = parse(z.object({
    confirm: z.literal('FORGET'),
    clearProfileText: z.boolean().default(false),
    disconnect: z.boolean().default(true),
  }), req.body);
  res.json({ data: await linkedInArchiveService.forgetAll(req.actor!.id, body) });
}));

router.post('/connect', route(async (req, res) => {
  res.json({ data: linkedInService.startConnection(memberConnectionId(req.actor!.id)) });
}));
router.delete('/connection', route(async (req, res) => {
  res.json({ data: await linkedInService.disconnect(memberConnectionId(req.actor!.id)) });
}));

export default router;
