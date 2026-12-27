import crypto from 'node:crypto';
import { AppError } from '../middleware/errorHandler.js';

const AUTHORIZE_URL = 'https://www.linkedin.com/oauth/v2/authorization';
const TOKEN_URL = 'https://www.linkedin.com/oauth/v2/accessToken';
const API = 'https://api.linkedin.com';
const TIMEOUT_MS = 20_000;

export interface LinkedInSettings {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string;
  version: string;
  tokenKey: string;
}

export function linkedInSettings(): LinkedInSettings {
  const {
    LINKEDIN_CLIENT_ID: clientId,
    LINKEDIN_CLIENT_SECRET: clientSecret,
    LINKEDIN_TOKEN_KEY: tokenKey,
  } = process.env;
  if (!clientId || !clientSecret || !tokenKey) {
    throw new AppError(503, 'LinkedIn is not configured: set LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET and LINKEDIN_TOKEN_KEY');
  }
  return {
    clientId,
    clientSecret,
    tokenKey,
    redirectUri: process.env.LINKEDIN_REDIRECT_URI || 'http://localhost:4001/api/linkedin/callback',
    scopes: process.env.LINKEDIN_SCOPES || 'openid profile w_member_social',
    version: process.env.LINKEDIN_API_VERSION || '202611',
  };
}

export interface OidcSettings {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

/** Sign-in with LinkedIn needs only the app's id and secret, not the token key. Null when not configured. */
export function oidcSettings(): OidcSettings | null {
  const { LINKEDIN_CLIENT_ID: clientId, LINKEDIN_CLIENT_SECRET: clientSecret } = process.env;
  if (!clientId || !clientSecret) return null;
  const base = (process.env.BASE_URL ?? 'http://localhost:4001').replace(/\/+$/, '');
  return { clientId, clientSecret, redirectUri: process.env.LINKEDIN_SIGNIN_REDIRECT_URI || process.env.LINKEDIN_REDIRECT_URI || `${base}/api/auth/linkedin/callback` };
}

/** LinkedIn may or may not have applied the write: retrying could duplicate it. */
export class LinkedInUnconfirmedError extends AppError {
  constructor(detail: string) {
    super(502, `LinkedIn did not confirm the request (${detail}). Check LinkedIn before retrying.`);
  }
}

export function encryptToken(token: string, key: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(key), iv);
  const body = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map(part => part.toString('base64url')).join('.');
}

export function decryptToken(sealed: string, key: string): string {
  const [iv, tag, body] = sealed.split('.').map(part => Buffer.from(part, 'base64url'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(key), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
}

function deriveKey(key: string): Buffer {
  return crypto.createHash('sha256').update(key).digest();
}

/**
 * Escape LinkedIn's "little" text format. Unescaped reserved characters make
 * LinkedIn cut the post short. A `#` that starts a word stays a hashtag.
 */
export function escapeCommentary(text: string): string {
  return text.replace(/[\\|{}@\[\]()<>*_~]|#(?![\p{L}\p{N}])/gu, match => `\\${match}`);
}

export function authorizeUrl(state: string, app: OidcSettings & { scopes: string } = linkedInSettings()): string {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: app.clientId,
    redirect_uri: app.redirectUri,
    state,
    scope: app.scopes,
  });
  return `${AUTHORIZE_URL}?${query}`;
}

export async function exchangeCode(code: string, app: OidcSettings & { scopes?: string } = linkedInSettings()) {
  const s = { ...app, scopes: app.scopes ?? '' };
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: s.clientId,
      client_secret: s.clientSecret,
      redirect_uri: s.redirectUri,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string; expires_in?: number; scope?: string; error_description?: string;
  };
  if (!res.ok || !json.access_token || !json.expires_in) {
    throw new AppError(502, `LinkedIn sign-in failed: ${json.error_description ?? res.status}`);
  }
  return { accessToken: json.access_token, expiresIn: json.expires_in, scope: json.scope ?? s.scopes };
}

export interface OidcProfile {
  sub: string;
  name: string;
  email: string | null;
  emailVerified: boolean;
}

export async function fetchOidcProfile(accessToken: string): Promise<OidcProfile> {
  const res = await fetch(`${API}/v2/userinfo`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as {
    sub?: string; name?: string; given_name?: string; family_name?: string; email?: string; email_verified?: boolean | string;
  };
  if (!res.ok || !json.sub) throw new AppError(502, `LinkedIn profile lookup failed: ${res.status}`);
  const name = json.name ?? [json.given_name, json.family_name].filter(Boolean).join(' ');
  return {
    sub: json.sub,
    name: name || 'LinkedIn member',
    email: json.email?.trim().toLowerCase() || null,
    emailVerified: json.email_verified === true || json.email_verified === 'true',
  };
}

export async function fetchMember(accessToken: string) {
  const res = await fetch(`${API}/v2/userinfo`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as { sub?: string; name?: string };
  if (!res.ok || !json.sub) throw new AppError(502, `LinkedIn profile lookup failed: ${res.status}`);
  return { personUrn: `urn:li:person:${json.sub}`, name: json.name ?? 'LinkedIn member' };
}

/** A versioned REST write. Returns the created entity id when LinkedIn sends one. */
export async function linkedInWrite(
  accessToken: string,
  method: 'POST' | 'DELETE',
  path: string,
  body?: unknown,
  restliMethod?: 'PARTIAL_UPDATE' | 'DELETE',
): Promise<{ id: string | null; body: Record<string, unknown> }> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    'Linkedin-Version': linkedInSettings().version,
    'X-Restli-Protocol-Version': '2.0.0',
  };
  if (body) headers['Content-Type'] = 'application/json';
  if (restliMethod) headers['X-RestLi-Method'] = restliMethod;

  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new LinkedInUnconfirmedError(err instanceof Error ? err.message : String(err));
  }

  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status >= 500) throw new LinkedInUnconfirmedError(`HTTP ${res.status}`);
  if (!res.ok) {
    const status = [401, 403, 404, 422, 429].includes(res.status) ? res.status : 400;
    throw new AppError(status, `LinkedIn refused (${res.status}): ${String(json.message ?? 'no detail')}`);
  }
  return { id: res.headers.get('x-restli-id'), body: json };
}
