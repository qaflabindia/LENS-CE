import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { config } from '../lib/config.js';
import { AppError } from '../middleware/errorHandler.js';
import { appUrl } from '../services/auth.service.js';
import { linkedInSignIn } from '../services/linkedin-signin.service.js';

const router = Router();
const COOKIE = 'lixedin_oidc';
const COOKIE_PATH = '/api';

const route = (handler: (req: Request, res: Response) => Promise<void>): RequestHandler =>
  (req, res, next) => { void handler(req, res).catch(next); };

const cookieOf = (req: Request, name: string): string | undefined =>
  req.headers.cookie?.split(';').map(c => c.trim().split('=')).find(([key]) => key === name)?.[1];

const cookieFlags = () => `Path=${COOKIE_PATH}; HttpOnly; SameSite=Lax${config.nodeEnv === 'production' ? '; Secure' : ''}`;

const backToSignIn = (res: Response, message: string): void => {
  res.redirect(`${appUrl()}/sign-in?linkedin_error=${encodeURIComponent(message)}`);
};

router.get('/start', route(async (_req, res) => {
  const { url, nonce } = linkedInSignIn.start();
  res.setHeader('Set-Cookie', `${COOKIE}=${nonce}; Max-Age=600; ${cookieFlags()}`);
  res.redirect(url);
}));

// LinkedIn sends the browser here. Anything that goes wrong lands the person back on the sign-in page with a reason.
export const signInCallback = route(async (req, res) => {
  const { code, state, error, error_description: description } = req.query;
  res.setHeader('Set-Cookie', `${COOKIE}=; Max-Age=0; ${cookieFlags()}`);
  if (typeof error === 'string') {
    backToSignIn(res, typeof description === 'string' ? description : 'LinkedIn did not allow the sign-in');
    return;
  }
  if (typeof code !== 'string' || typeof state !== 'string') {
    backToSignIn(res, 'LinkedIn did not send a sign-in code');
    return;
  }
  try {
    const handoff = await linkedInSignIn.complete(code, state, cookieOf(req, COOKIE));
    res.redirect(`${appUrl()}/linkedin-signin#code=${handoff}`);
  } catch (err) {
    if (!(err instanceof AppError)) console.error('[auth] LinkedIn sign-in failed:', err);
    backToSignIn(res, err instanceof AppError ? err.message : 'Sign-in with LinkedIn failed. Please try again.');
  }
});

router.get('/callback', signInCallback);

router.post('/exchange', route(async (req, res) => {
  const { code } = z.object({ code: z.string().min(1).max(200) }).parse(req.body);
  res.set('Cache-Control', 'no-store');
  res.json({ data: await linkedInSignIn.exchange(code) });
}));

router.post('/register', route(async (req, res) => {
  const input = z.object({
    registration: z.string().length(64),
    displayName: z.string().trim().min(2).max(100),
    handle: z.string().regex(/^[a-z0-9][a-z0-9-]{2,31}$/),
    headline: z.string().trim().max(220).optional(),
    location: z.string().trim().max(100).optional(),
  }).strict().parse(req.body);
  res.set('Cache-Control', 'no-store');
  res.status(201).json({ data: await linkedInSignIn.register(input) });
}));

export default router;
