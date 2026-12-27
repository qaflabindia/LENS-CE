import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authService } from '../services/auth.service.js';
import { verifySsoToken } from '../lib/jwt.js';
import { AppError } from '../middleware/errorHandler.js';
import { emailEnabled } from '../services/mailer.service.js';
import { linkedInSignInEnabled } from '../services/linkedin-signin.service.js';

const RegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  displayName: z.string().min(2).max(100),
  type: z.enum(['HUMAN', 'COMPANY', 'PROJECT']).optional(),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

export async function register(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = RegisterSchema.parse(req.body);
    const result = await authService.register(body);
    res.status(201).json({ data: result });
  } catch (err) { next(err); }
}

export async function verifyEmail(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { token } = z.object({ token: z.string() }).parse(req.body);
    await authService.verifyEmail(token);
    res.json({ data: { verified: true } });
  } catch (err) { next(err); }
}

export async function login(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email, password } = LoginSchema.parse(req.body);
    const result = await authService.login(email, password);
    res.json({ data: result });
  } catch (err) { next(err); }
}

export async function logout(_req: Request, res: Response): Promise<void> {
  res.json({ data: { ok: true } });
}

export async function forgotPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    await authService.forgotPassword(email);
    res.json({ data: { sent: true } });
  } catch (err) { next(err); }
}

export async function resetPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = z.object({ token: z.string(), newPassword: z.string().min(8) }).parse(req.body);
    await authService.resetPassword(body.token, body.newPassword);
    res.json({ data: { ok: true } });
  } catch (err) { next(err); }
}

export async function lensSso(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { ssoToken } = z.object({ ssoToken: z.string() }).parse(req.body);
    const payload = verifySsoToken(ssoToken);
    const result = await authService.lensSSO(payload.exchangeHandle);
    res.json({ data: result });
  } catch (err) {
    if (err instanceof AppError && err.statusCode === 404) {
      res.status(404).json({ error: { message: 'No LixedIn profile found for this LENS account. Create and publish your profile first.' } });
      return;
    }
    next(err);
  }
}

export async function resendVerification(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    await authService.resendVerification(email);
    res.json({ data: { sent: true } });
  } catch (err) { next(err); }
}

export function authConfig(_req: Request, res: Response): void {
  res.json({ data: { lensLogin: Boolean(process.env.LIXEDIN_SSO_SECRET), emailDelivery: emailEnabled(), linkedinLogin: linkedInSignInEnabled() } });
}
