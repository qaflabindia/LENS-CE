import { finishAnalytics } from '../services/linkedin-analytics.service.js';
import { appUrl } from '../services/auth.service.js';
import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { AppError } from '../middleware/errorHandler.js';
import { requireLinkedInOperator } from '../middleware/operatorKey.js';
import { linkedInService } from '../services/linkedin.service.js';
import { linkedInSignIn } from '../services/linkedin-signin.service.js';
import { signInCallback } from './auth-linkedin.routes.js';

const router = Router();

const route = (handler: (req: Request, res: Response, next: NextFunction) => Promise<void>): RequestHandler =>
  (req, res, next) => { void handler(req, res, next).catch(next); };

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new AppError(400, result.error.issues.map(i => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '));
}

const postSchema = z.object({
  commentary: z.string().min(1).max(3000),
  visibility: z.enum(['PUBLIC', 'CONNECTIONS']).optional(),
  linkUrl: z.string().url().startsWith('https://').optional(),
  linkTitle: z.string().min(1).max(200).optional(),
  linkDescription: z.string().max(4000).optional(),
}).strict();

const commentText = z.string().min(1).max(1250);

// LinkedIn redirects the browser here; the one-time `state` authorises it.
router.get('/callback', route(async (req, res, next) => {
  if (typeof req.query.state === 'string' && linkedInSignIn.ownsState(req.query.state)) {
    signInCallback(req, res, next);
    return;
  }
  const { code, state, error_description: denied } = req.query;
  if (typeof state === 'string' && state.startsWith('analytics.')) {
    const nonce = req.headers.cookie?.match(/(?:^|; *)lixedin_analytics=([a-f0-9]+)/)?.[1];
    const status = await finishAnalytics(state, nonce, code, req.query.error);
    res.clearCookie('lixedin_analytics', { path: '/api' });
    res.redirect(appUrl() + '/me/audience?linkedin=' + status);
    return;
  }
  if (typeof denied === 'string') throw new AppError(400, `LinkedIn sign-in was refused: ${denied}`);
  if (typeof code !== 'string' || typeof state !== 'string') throw new AppError(400, 'code and state are required');
  const { name } = await linkedInService.completeConnection(code, state);
  res.type('text/plain').send(`LinkedIn connected for ${name}. You can close this tab.`);
}));

router.use(requireLinkedInOperator);

router.post('/auth-url', route(async (_req, res) => {
  res.json({ data: linkedInService.startConnection() });
}));
router.get('/status', route(async (_req, res) => {
  res.json({ data: await linkedInService.status() });
}));
router.delete('/connection', route(async (_req, res) => {
  res.json({ data: await linkedInService.disconnect() });
}));

router.get('/posts', route(async (_req, res) => {
  res.json({ data: await linkedInService.listPosts() });
}));
router.post('/posts', route(async (req, res) => {
  res.status(201).json({ data: await linkedInService.createDraft(parse(postSchema, req.body)) });
}));
router.put('/posts/:id', route(async (req, res) => {
  res.json({ data: await linkedInService.editPost(String(req.params.id), parse(postSchema.partial(), req.body)) });
}));
router.post('/posts/:id/publish', route(async (req, res) => {
  res.json({ data: await linkedInService.publish(String(req.params.id)) });
}));
router.delete('/posts/:id', route(async (req, res) => {
  res.json({ data: await linkedInService.deletePost(String(req.params.id)) });
}));

router.get('/comments', route(async (_req, res) => {
  res.json({ data: await linkedInService.listComments() });
}));
router.post('/comments', route(async (req, res) => {
  const body = parse(z.object({
    target: z.string().min(1),
    text: commentText,
    parentCommentUrn: z.string().startsWith('urn:li:comment:').optional(),
  }), req.body);
  res.status(201).json({ data: await linkedInService.createComment(body) });
}));
router.put('/comments/:id', route(async (req, res) => {
  const { text } = parse(z.object({ text: commentText }), req.body);
  res.json({ data: await linkedInService.editComment(String(req.params.id), text) });
}));
router.delete('/comments/:id', route(async (req, res) => {
  res.json({ data: await linkedInService.deleteComment(String(req.params.id)) });
}));

export default router;
