import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function notFound(req: Request, res: Response): void {
  res.status(404).json({ error: 'Not found', message: `${req.method} ${req.path} not found` });
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ error: err.message, ...(err.code ? { code: err.code } : {}) });
    return;
  }

  if (err instanceof ZodError) {
    const issue = err.issues[0];
    res.status(400).json({ error: `${issue.path.join('.') || 'request'}: ${issue.message}` });
    return;
  }

  const message = err instanceof Error ? err.message : 'Internal server error';
  const status = deriveStatus(message);

  if (process.env.NODE_ENV !== 'production') {
    console.error('[ERROR]', err);
  }

  res.status(status).json({ error: 'Internal server error', message });
}

function deriveStatus(msg: string): number {
  if (msg.includes('not found') || msg.includes('does not exist')) return 404;
  if (msg.includes('unauthorized') || msg.includes('invalid token')) return 401;
  if (msg.includes('forbidden')) return 403;
  if (msg.includes('already exists') || msg.includes('duplicate')) return 409;
  if (msg.includes('required') || msg.includes('invalid')) return 400;
  return 500;
}
