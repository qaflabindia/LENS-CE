import type { Response, NextFunction } from 'express';
import type { AuthenticatedRequest, AdminRequest } from '../types/index.js';
import { verifyUserToken, verifyAdminToken } from '../lib/jwt.js';
import prisma from '../lib/prisma.js';
import { AppError } from './errorHandler.js';

export async function protect(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new AppError(401, 'No token provided');

    const token = header.slice(7);
    const payload = verifyUserToken(token);

    const profile = await prisma.publicProfile.findUnique({
      where: { id: payload.profileId },
    });

    if (!profile || profile.isSuspended) throw new AppError(401, 'Unauthorized');

    req.actor = profile;
    req.accountId = payload.accountId;
    next();
  } catch (err) {
    next(err instanceof AppError ? err : new AppError(401, 'Invalid or expired token'));
  }
}

export async function protectOptional(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) {
      const token = header.slice(7);
      const payload = verifyUserToken(token);
      const profile = await prisma.publicProfile.findUnique({ where: { id: payload.profileId } });
      if (profile && !profile.isSuspended) {
        req.actor = profile;
        req.accountId = payload.accountId;
      }
    }
  } catch {
    // Invalid token — continue as unauthenticated
  }
  next();
}

export async function protectAdmin(
  req: AdminRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new AppError(401, 'No token provided');

    const token = header.slice(7);
    const payload = verifyAdminToken(token);

    const admin = await prisma.adminUser.findUnique({ where: { id: payload.adminId } });
    if (!admin || !admin.isActive) throw new AppError(401, 'Unauthorized');

    req.admin = admin;
    next();
  } catch (err) {
    next(err instanceof AppError ? err : new AppError(401, 'Invalid or expired token'));
  }
}
