import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import prisma from '../lib/prisma.js';
import { config } from '../lib/config.js';
import { AppError } from '../middleware/errorHandler.js';
import { LINKEDIN_PLACEHOLDER_SUFFIX, authService, type LoginResult } from './auth.service.js';
import { authorizeUrl, exchangeCode, fetchOidcProfile, oidcSettings, type OidcProfile } from './linkedin-api.service.js';

const SCOPES = 'openid profile email';
const STATE_TTL_SECONDS = 10 * 60;
const HANDOFF_TTL_MS = 60 * 1000;

type ProfileSource = (code: string) => Promise<OidcProfile>;
let source: ProfileSource | null = null;

type Identity = { accountId: string } | { profile: OidcProfile };
const handoffs = new Map<string, { identity: Identity; expiry: number }>();
const registrations = new Map<string, OidcProfile>();

const randomPassword = () => bcrypt.hash(crypto.randomUUID(), config.bcryptRounds);

export const linkedInSignInEnabled = (): boolean => source !== null || oidcSettings() !== null;

export const linkedInSignIn = {
  /** Tests replace the LinkedIn network calls; production never calls this. */
  useProfileSource(next: ProfileSource | null): void { source = next; },

  /** The LinkedIn app has one callback address for both uses; the signed state says which flow a callback belongs to. */
  ownsState(state: string): boolean {
    try {
      return (jwt.verify(state, config.jwtSecret) as { purpose?: string }).purpose === 'linkedin-signin';
    } catch {
      return false;
    }
  },

  /**
   * The state is signed, and its nonce is also set as a cookie in the browser that started the sign-in.
   * A callback with a state but no matching cookie is someone else's sign-in being pushed at this browser.
   */
  start(): { url: string; nonce: string } {
    const app = oidcSettings();
    if (!app) throw new AppError(503, 'Sign-in with LinkedIn is not configured on this server', 'LINKEDIN_NOT_CONFIGURED');
    const nonce = crypto.randomBytes(24).toString('base64url');
    const state = jwt.sign({ purpose: 'linkedin-signin', nonce }, config.jwtSecret, { expiresIn: STATE_TTL_SECONDS });
    return { url: authorizeUrl(state, { ...app, scopes: SCOPES }), nonce };
  },

  async complete(code: string, state: string, cookieNonce: string | undefined): Promise<string> {
    let nonce: string;
    try {
      const payload = jwt.verify(state, config.jwtSecret) as { purpose?: string; nonce?: string };
      if (payload.purpose !== 'linkedin-signin' || !payload.nonce) throw new Error('wrong state');
      nonce = payload.nonce;
    } catch {
      throw new AppError(400, 'This sign-in link has expired: start again');
    }
    const given = Buffer.from(cookieNonce ?? '');
    const expected = Buffer.from(nonce);
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
      throw new AppError(400, 'This sign-in was not started in this browser: start again');
    }

    const profile = source
      ? await source(code)
      : await (async () => {
          const app = oidcSettings()!;
          const token = await exchangeCode(code, { ...app, scopes: SCOPES });
          return fetchOidcProfile(token.accessToken);
        })();

    const accountId = await resolveAccount(profile);
    return handOff(accountId ? { accountId } : { profile });
  },

  /** The browser trades the single-use code for a session, so the session token never sits in a URL. */
  async exchange(code: string) {
    const handoff = handoffs.get(code);
    handoffs.delete(code);
    if (!handoff || handoff.expiry < Date.now()) throw new AppError(400, 'This sign-in link has expired: start again');
    const identity = handoff.identity;
    if ('accountId' in identity) return authService.issueLogin(identity.accountId);
    const registration = crypto.randomBytes(32).toString('hex');
    registrations.set(registration, identity.profile);
    setTimeout(() => registrations.delete(registration), STATE_TTL_SECONDS * 1000).unref();
    return { registration, displayName: identity.profile.name };
  },

  async register(input: { registration: string; displayName: string; handle: string; headline?: string; location?: string }): Promise<LoginResult> {
    const profile = registrations.get(input.registration);
    if (!profile) throw new AppError(400, 'Your setup link expired. Start again with LinkedIn.');
    registrations.delete(input.registration);
    const trustedEmail = profile.emailVerified ? profile.email : null;
    const account = await authService.createAccount({
      email: trustedEmail ?? `li-${profile.sub}${LINKEDIN_PLACEHOLDER_SUFFIX}`,
      passwordHash: await randomPassword(),
      displayName: input.displayName,
      proposedHandle: input.handle,
      headline: input.headline,
      location: input.location,
      type: 'HUMAN',
      linkedinSub: profile.sub,
    });
    await authService.activate(account.id, trustedEmail !== null);
    return authService.issueLogin(account.id);
  },
};

function handOff(identity: Identity): string {
  for (const [key, value] of handoffs) if (value.expiry < Date.now()) handoffs.delete(key);
  const code = crypto.randomBytes(24).toString('base64url');
  handoffs.set(code, { identity, expiry: Date.now() + HANDOFF_TTL_MS });
  return code;
}

async function resolveAccount(profile: OidcProfile): Promise<string | null> {
  const linked = await prisma.publicAccount.findUnique({ where: { linkedinSub: profile.sub } });
  if (linked) return linked.id;

  const trustedEmail = profile.emailVerified ? profile.email : null;
  if (trustedEmail) {
    const existing = await prisma.publicAccount.findUnique({ where: { email: trustedEmail } });
    if (existing) {
      if (existing.linkedinSub) throw new AppError(409, 'This email already belongs to an account linked to a different LinkedIn member');
      await prisma.publicAccount.update({
        where: { id: existing.id },
        data: {
          linkedinSub: profile.sub,
          // Whoever registered this address first by password never proved they own it: only LinkedIn did.
          ...(existing.emailVerified ? {} : { passwordHash: await randomPassword() }),
        },
      });
      if (!existing.emailVerified) await authService.activate(existing.id);
      return existing.id;
    }
  }

  return null;
}
