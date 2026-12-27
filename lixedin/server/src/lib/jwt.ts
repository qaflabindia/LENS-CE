import jwt from 'jsonwebtoken';
import { config } from './config.js';

export interface UserTokenPayload {
  accountId: string;
  profileId: string;
  handle: string;
}

export interface AdminTokenPayload {
  adminId: string;
  email: string;
  role: string;
}

export function signUserToken(payload: UserTokenPayload): string {
  return jwt.sign(payload, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  } as jwt.SignOptions);
}

export function verifyUserToken(token: string): UserTokenPayload {
  return jwt.verify(token, config.jwtSecret) as UserTokenPayload;
}

export function signAdminToken(payload: AdminTokenPayload): string {
  return jwt.sign(payload, config.adminJwtSecret, {
    expiresIn: config.adminJwtExpiresIn,
  } as jwt.SignOptions);
}

export function verifyAdminToken(token: string): AdminTokenPayload {
  return jwt.verify(token, config.adminJwtSecret) as AdminTokenPayload;
}

export interface SsoTokenPayload {
  exchangeHandle: string;
  userId: string;
}

export function verifySsoToken(token: string): SsoTokenPayload {
  const secret = process.env.LIXEDIN_SSO_SECRET;
  if (!secret) throw new Error('LIXEDIN_SSO_SECRET is not configured');
  return jwt.verify(token, secret) as SsoTokenPayload;
}
