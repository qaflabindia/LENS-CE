import jwt from 'jsonwebtoken';
import { AppError } from './app-error.js';

const resolveJwtSecret = (name: 'JWT_SECRET' | 'JWT_REFRESH_SECRET') => {
    const secret = process.env[name]?.trim();
    if (!secret) {
        throw new AppError(`${name} is not configured`, 500);
    }
    return secret;
};

const getAccessTokenSecret = () => resolveJwtSecret('JWT_SECRET');
const getRefreshTokenSecret = () => resolveJwtSecret('JWT_REFRESH_SECRET');

export interface TokenPayload {
    userId: string;
    orgId: string;
    email: string;
    role: string;
}

export type VerifiedTokenPayload = TokenPayload & jwt.JwtPayload;

export const signAccessToken = (payload: TokenPayload): string => {
    return jwt.sign(payload, getAccessTokenSecret(), { expiresIn: '15m' });
};

export const signRefreshToken = (payload: TokenPayload): string => {
    return jwt.sign(payload, getRefreshTokenSecret(), { expiresIn: '7d' });
};

export const verifyAccessToken = (token: string): VerifiedTokenPayload => {
    return jwt.verify(token, getAccessTokenSecret()) as VerifiedTokenPayload;
};

export const verifyRefreshToken = (token: string): VerifiedTokenPayload => {
    return jwt.verify(token, getRefreshTokenSecret()) as VerifiedTokenPayload;
};

export interface SsoTokenPayload {
    exchangeHandle: string;
    userId: string;
}

export const signSsoToken = (payload: SsoTokenPayload): string => {
    const secret = process.env.LIXEDIN_SSO_SECRET;
    if (!secret) throw new Error('LIXEDIN_SSO_SECRET is not configured');
    return jwt.sign(payload, secret, { expiresIn: '5m' });
};

export const verifySsoToken = (token: string): SsoTokenPayload => {
    const secret = process.env.LIXEDIN_SSO_SECRET;
    if (!secret) throw new Error('LIXEDIN_SSO_SECRET is not configured');
    return jwt.verify(token, secret) as SsoTokenPayload;
};
