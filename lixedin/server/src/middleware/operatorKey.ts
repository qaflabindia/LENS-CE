import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { AppError } from './errorHandler.js';

/**
 * The connected LinkedIn account belongs to whoever runs this server, so it is
 * guarded by a server secret, not by exchange user accounts.
 */
export function requireLinkedInOperator(req: Request, _res: Response, next: NextFunction): void {
  const key = process.env.LINKEDIN_CONTROL_KEY;
  if (!key || key.length < 32) {
    next(new AppError(503, 'LinkedIn control is disabled: set LINKEDIN_CONTROL_KEY (32+ characters)'));
    return;
  }
  const header = req.headers.authorization ?? '';
  const digest = (value: string) => crypto.createHash('sha256').update(value).digest();
  if (!crypto.timingSafeEqual(digest(header), digest(`Bearer ${key}`))) {
    next(new AppError(401, 'Unauthorized'));
    return;
  }
  next();
}
