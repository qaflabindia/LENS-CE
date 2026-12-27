import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import jwt from 'jsonwebtoken';
import prisma from '../lib/prisma.js';
import { config } from '../lib/config.js';
import { AppError } from '../middleware/errorHandler.js';
import { authService } from './auth.service.js';
import { mailer, type Mail } from './mailer.service.js';
import { linkedInSignIn } from './linkedin-signin.service.js';
import type { OidcProfile } from './linkedin-api.service.js';

const PREFIX = `lisi-${Date.now()}`;
let n = 0;
let sent: Mail[] = [];
const saved = {
  id: process.env.LINKEDIN_CLIENT_ID,
  secret: process.env.LINKEDIN_CLIENT_SECRET,
  redirect: process.env.LINKEDIN_REDIRECT_URI,
  signinRedirect: process.env.LINKEDIN_SIGNIN_REDIRECT_URI,
};
const restore = (key: string, value: string | undefined) => { if (value === undefined) delete process.env[key]; else process.env[key] = value; };

const member = (over: Partial<OidcProfile> = {}): OidcProfile => ({
  sub: `${PREFIX}-sub-${++n}`, name: 'Grace Hopper', email: `${PREFIX}-${n}@example.test`, emailVerified: true, ...over,
});

/** Runs the whole callback as LinkedIn would, for a member the fake LinkedIn returns. */
async function begin(profile: OidcProfile) {
  linkedInSignIn.useProfileSource(async () => profile);
  const { url, nonce } = linkedInSignIn.start();
  const state = new URL(url).searchParams.get('state')!;
  const handoff = await linkedInSignIn.complete('code', state, nonce);
  return linkedInSignIn.exchange(handoff);
}

async function signInAs(profile: OidcProfile) {
  const result = await begin(profile);
  if ('token' in result) return result;
  return linkedInSignIn.register({ ...result, handle: 'grace-hopper' });
}

test('a new member must review and confirm before any account is created', async () => {
  const profile = member();
  const draft = await begin(profile);
  assert.ok('registration' in draft);
  assert.equal(draft.displayName, profile.name);
  assert.equal(await prisma.publicAccount.count({ where: { linkedinSub: profile.sub } }), 0);
  const input = { ...draft, displayName: 'Grace H.', handle: 'grace-test', headline: 'Engineer', location: 'NY' };
  const login = await linkedInSignIn.register(input);
  const saved = await prisma.humanProfile.findUniqueOrThrow({ where: { profileId: login.profile.id } });
  assert.equal(saved.headline, input.headline);
  assert.equal(saved.location, input.location);
  assert.equal(login.profile.displayName, input.displayName);
  assert.ok('token' in await begin(profile));
  await assert.rejects(linkedInSignIn.register(input), /expired/);
});

beforeEach(() => {
  sent = [];
  process.env.LINKEDIN_CLIENT_ID = 'client-id';
  process.env.LINKEDIN_CLIENT_SECRET = 'client-secret';
  delete process.env.LINKEDIN_REDIRECT_URI;
  delete process.env.LINKEDIN_SIGNIN_REDIRECT_URI;
  mailer.useTransport(async mail => { sent.push(mail); });
});

afterEach(async () => {
  linkedInSignIn.useProfileSource(null);
  mailer.useTransport(null);
  restore('LINKEDIN_CLIENT_ID', saved.id);
  restore('LINKEDIN_CLIENT_SECRET', saved.secret);
  restore('LINKEDIN_REDIRECT_URI', saved.redirect);
  restore('LINKEDIN_SIGNIN_REDIRECT_URI', saved.signinRedirect);
  const accounts = await prisma.publicAccount.findMany({
    where: { OR: [{ email: { startsWith: PREFIX } }, { email: { startsWith: `li-${PREFIX}` } }] }, select: { id: true },
  });
  const ids = accounts.map(a => a.id);
  await prisma.publicProfile.deleteMany({ where: { accountId: { in: ids } } });
  await prisma.publicAccount.deleteMany({ where: { id: { in: ids } } });
});

after(() => prisma.$disconnect());

const rejection = async (run: Promise<unknown>) => run.then(() => null, (e: unknown) => e as AppError);

test('the authorize link asks for openid, profile and email, and returns to the sign-in callback', () => {
  const { url } = linkedInSignIn.start();
  const query = new URL(url).searchParams;
  assert.equal(new URL(url).origin + new URL(url).pathname, 'https://www.linkedin.com/oauth/v2/authorization');
  assert.equal(query.get('scope'), 'openid profile email');
  assert.equal(query.get('client_id'), 'client-id');
  assert.match(query.get('redirect_uri')!, /\/api\/auth\/linkedin\/callback$/);
});

test('sign-in reuses the already-registered redirect URL unless its own is set', () => {
  const redirect = () => new URL(linkedInSignIn.start().url).searchParams.get('redirect_uri');
  process.env.LINKEDIN_REDIRECT_URI = 'https://app.example.test/api/linkedin/callback';
  assert.equal(redirect(), 'https://app.example.test/api/linkedin/callback');
  process.env.LINKEDIN_SIGNIN_REDIRECT_URI = 'https://app.example.test/api/auth/linkedin/callback';
  assert.equal(redirect(), 'https://app.example.test/api/auth/linkedin/callback');
});

test('a callback can tell a sign-in state from anything else', () => {
  assert.equal(linkedInSignIn.ownsState(new URL(linkedInSignIn.start().url).searchParams.get('state')!), true);
  assert.equal(linkedInSignIn.ownsState('not-a-jwt'), false);
  assert.equal(linkedInSignIn.ownsState(jwt.sign({ purpose: 'other' }, config.jwtSecret)), false);
});

test('without LinkedIn credentials the sign-in refuses to start', () => {
  delete process.env.LINKEDIN_CLIENT_ID;
  assert.throws(() => linkedInSignIn.start(), (e: AppError) => e.statusCode === 503 && e.code === 'LINKEDIN_NOT_CONFIGURED');
});

test('a new LinkedIn member gets an account and a published profile, and can come back', async () => {
  const profile = member();
  const first = await signInAs(profile);
  assert.equal(first.profile.displayName, 'Grace Hopper');
  const account = await prisma.publicAccount.findUniqueOrThrow({ where: { linkedinSub: profile.sub } });
  assert.equal(account.email, profile.email);
  assert.equal(account.emailVerified, true);
  const stored = await prisma.publicProfile.findUniqueOrThrow({ where: { id: first.profile.id }, include: { trustBadges: true } });
  assert.equal(stored.isPublished, true);
  assert.ok(stored.trustBadges.some(b => b.badgeType === 'EMAIL_VERIFIED'));

  const again = await signInAs(profile);
  assert.equal(again.profile.id, first.profile.id);
  assert.equal(await prisma.publicAccount.count({ where: { linkedinSub: profile.sub } }), 1);
});

test('a member with no usable email still gets in, without a mailbox or an email badge', async () => {
  const profile = member({ email: null, emailVerified: false });
  const login = await signInAs(profile);
  const account = await prisma.publicAccount.findUniqueOrThrow({ where: { linkedinSub: profile.sub } });
  assert.match(account.email, /@linkedin-oidc$/);
  await authService.forgotPassword(account.email);
  assert.equal(sent.length, 0);
  const stored = await prisma.publicProfile.findUniqueOrThrow({ where: { id: login.profile.id }, include: { trustBadges: true } });
  assert.ok(!stored.trustBadges.some(b => b.badgeType === 'EMAIL_VERIFIED'));
});

test('an email LinkedIn has not verified is never used to take over an existing account', async () => {
  const email = `${PREFIX}-owner@example.test`;
  await authService.register({ email, password: 'owners real password', displayName: 'The Owner' });
  const attacker = member({ email, emailVerified: false });
  const login = await signInAs(attacker);
  const owner = await prisma.publicAccount.findUniqueOrThrow({ where: { email } });
  assert.equal(owner.linkedinSub, null);
  const created = await prisma.publicAccount.findUniqueOrThrow({ where: { linkedinSub: attacker.sub } });
  assert.notEqual(created.id, owner.id);
  assert.match(created.email, /@linkedin-oidc$/);
  assert.ok(login.token);
});

test('a LinkedIn-verified email joins the matching account', async () => {
  const email = `${PREFIX}-joined@example.test`;
  await authService.register({ email, password: 'my own password', displayName: 'Joined User' });
  await authService.verifyEmail(sent[0].text.match(/token=([a-f0-9]+)/)![1]);
  const before = await prisma.publicAccount.findUniqueOrThrow({ where: { email } });
  const profile = member({ email });
  const login = await signInAs(profile);
  const after = await prisma.publicAccount.findUniqueOrThrow({ where: { email } });
  assert.equal(after.id, before.id);
  assert.equal(after.linkedinSub, profile.sub);
  assert.equal(after.passwordHash, before.passwordHash, 'their own password keeps working');
  assert.equal(login.profile.displayName, 'Joined User');
});

test('someone who registered an address they never confirmed loses the password when the real owner signs in with LinkedIn', async () => {
  const email = `${PREFIX}-squat@example.test`;
  await authService.register({ email, password: 'squatters password', displayName: 'Squatter' });
  await signInAs(member({ email }));
  const rejected = await rejection(authService.login(email, 'squatters password'));
  assert.equal(rejected?.statusCode, 401);
});

test('a state that was not signed here, or was started in another browser, is refused', async () => {
  linkedInSignIn.useProfileSource(async () => member());
  const forged = jwt.sign({ purpose: 'linkedin-signin', nonce: 'x' }, 'some other secret');
  assert.equal((await rejection(linkedInSignIn.complete('c', forged, 'x')))?.statusCode, 400);
  const wrongPurpose = jwt.sign({ purpose: 'something-else', nonce: 'x' }, config.jwtSecret);
  assert.equal((await rejection(linkedInSignIn.complete('c', wrongPurpose, 'x')))?.statusCode, 400);
  const { url } = linkedInSignIn.start();
  const state = new URL(url).searchParams.get('state')!;
  assert.equal((await rejection(linkedInSignIn.complete('c', state, 'another browsers nonce')))?.statusCode, 400);
  assert.equal((await rejection(linkedInSignIn.complete('c', state, undefined)))?.statusCode, 400);
});

test('the hand-off code works once', async () => {
  linkedInSignIn.useProfileSource(async () => member());
  const { url, nonce } = linkedInSignIn.start();
  const handoff = await linkedInSignIn.complete('c', new URL(url).searchParams.get('state')!, nonce);
  await linkedInSignIn.exchange(handoff);
  assert.equal((await rejection(linkedInSignIn.exchange(handoff)))?.statusCode, 400);
  assert.equal((await rejection(linkedInSignIn.exchange('never issued')))?.statusCode, 400);
});

test('a suspended profile cannot sign in with LinkedIn', async () => {
  const profile = member();
  const login = await signInAs(profile);
  await prisma.publicProfile.update({ where: { id: login.profile.id }, data: { isSuspended: true } });
  assert.equal((await rejection(signInAs(profile)))?.statusCode, 403);
});
