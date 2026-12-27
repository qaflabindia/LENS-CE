import assert from 'node:assert/strict';
import net from 'node:net';
import { after, afterEach, beforeEach, test } from 'node:test';
import prisma from '../lib/prisma.js';
import { AppError } from '../middleware/errorHandler.js';
import { authService } from './auth.service.js';
import { mailer, type Mail } from './mailer.service.js';

const PREFIX = `auth-${Date.now()}`;
let sent: Mail[] = [];
let n = 0;
const email = () => `${PREFIX}-${++n}@example.test`;
const tokenIn = (mail: Mail) => mail.text.match(/token=([a-f0-9]+)/)![1];

beforeEach(() => {
  sent = [];
  mailer.useTransport(async mail => { sent.push(mail); });
});

afterEach(async () => {
  mailer.useTransport(null);
  const accounts = await prisma.publicAccount.findMany({ where: { email: { startsWith: PREFIX } }, select: { id: true } });
  await prisma.publicProfile.deleteMany({ where: { accountId: { in: accounts.map(a => a.id) } } });
  await prisma.publicAccount.deleteMany({ where: { id: { in: accounts.map(a => a.id) } } });
});

after(() => prisma.$disconnect());

const register = (address: string) => authService.register({ email: address, password: 'correct horse', displayName: 'Ada Lovelace' });
const rejection = async (run: Promise<unknown>) => run.then(() => null, (e: unknown) => e as AppError);

test('sign-up sends one verification email, and the account cannot sign in until the link is used', async () => {
  const address = email();
  const result = await register(address);
  assert.equal(result.verifyEmailSent, true);
  assert.equal(result.verified, false);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, address);
  assert.match(sent[0].text, /\/verify-email\?token=/);

  const blocked = await rejection(authService.login(address, 'correct horse'));
  assert.equal(blocked?.statusCode, 403);
  assert.equal(blocked?.code, 'EMAIL_NOT_VERIFIED');

  await authService.verifyEmail(tokenIn(sent[0]));
  const { token, profile } = await authService.login(address, 'correct horse');
  assert.ok(token);
  const stored = await prisma.publicProfile.findUniqueOrThrow({ where: { id: profile.id } });
  assert.equal(stored.isPublished, true);
});

test('a verification link works once', async () => {
  await register(email());
  const token = tokenIn(sent[0]);
  await authService.verifyEmail(token);
  assert.equal((await rejection(authService.verifyEmail(token)))?.statusCode, 400);
});

test('resend sends a fresh link, and the old one stops working', async () => {
  const address = email();
  await register(address);
  const first = tokenIn(sent[0]);
  await authService.resendVerification(address);
  assert.equal(sent.length, 2);
  assert.notEqual(tokenIn(sent[1]), first);
  assert.equal((await rejection(authService.verifyEmail(first)))?.statusCode, 400);
  await authService.verifyEmail(tokenIn(sent[1]));
});

test('resend and reset stay silent for unknown or already-verified addresses', async () => {
  await authService.resendVerification(email());
  await authService.forgotPassword(email());
  const address = email();
  await register(address);
  await authService.verifyEmail(tokenIn(sent[0]));
  sent = [];
  await authService.resendVerification(address);
  assert.equal(sent.length, 0);
});

test('a failed email does not lose the account: the sign-up reports it and resend can recover', async () => {
  mailer.useTransport(async () => { throw new Error('smtp down'); });
  const address = email();
  const result = await register(address);
  assert.equal(result.verifyEmailSent, false);
  assert.equal(result.verified, false);
  mailer.useTransport(async mail => { sent.push(mail); });
  await authService.resendVerification(address);
  assert.equal(sent.length, 1);
});

test('password reset: link by email, new password works, old one and the link do not', async () => {
  const address = email();
  await register(address);
  await authService.verifyEmail(tokenIn(sent[0]));
  sent = [];
  await authService.forgotPassword(address);
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /\/reset-password\?token=/);
  const token = tokenIn(sent[0]);
  await authService.resetPassword(token, 'a brand new password');
  assert.equal((await rejection(authService.login(address, 'correct horse')))?.statusCode, 401);
  await authService.login(address, 'a brand new password');
  assert.equal((await rejection(authService.resetPassword(token, 'another one here')))?.statusCode, 400);
});

test('accounts that came in through LENS sign-in never get a password-reset email', async () => {
  const handle = `${PREFIX}-lens`;
  await prisma.publicProfile.create({ data: { handle, type: 'HUMAN', displayName: 'Lens User', isPublished: true } });
  await authService.lensSSO(handle);
  const account = await prisma.publicAccount.findFirstOrThrow({ where: { email: `${handle}@lens-sso` } });
  assert.equal(account.emailVerified, true);
  await authService.forgotPassword(account.email);
  assert.equal(sent.length, 0);
});

test('the SMTP sender speaks the protocol, keeps headers safe and encodes the body', async () => {
  const transcript: string[] = [];
  const server = net.createServer(socket => {
    let data = false;
    let body = '';
    socket.write('220 test ESMTP\r\n');
    socket.on('data', chunk => {
      for (const line of chunk.toString().split('\r\n').filter((l, i, all) => l !== '' || i < all.length - 1)) {
        if (data) {
          if (line === '.') { data = false; transcript.push(`BODY ${body}`); socket.write('250 queued\r\n'); } else body += `${line}\n`;
          continue;
        }
        transcript.push(line);
        if (line.startsWith('EHLO')) socket.write('250-test\r\n250 8BITMIME\r\n');
        else if (line === 'DATA') { data = true; socket.write('354 go\r\n'); }
        else if (line === 'QUIT') socket.write('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as net.AddressInfo;
  const saved = { ...process.env };
  Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(port), SMTP_SECURE: 'false', EMAIL_FROM: 'LixedIn <noreply@example.test>' });
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
  mailer.useTransport(null);
  try {
    await mailer.send({ to: 'ada@example.test', subject: 'Héllo', text: 'Open https://example.test/x?token=abc' });
    assert.ok(transcript.includes('MAIL FROM:<noreply@example.test>'));
    assert.ok(transcript.includes('RCPT TO:<ada@example.test>'));
    const body = transcript.find(l => l.startsWith('BODY'))!;
    assert.match(body, /Subject: =\?UTF-8\?B\?/);
    assert.match(body, /Content-Transfer-Encoding: base64/);
    await assert.rejects(mailer.send({ to: 'a@example.test\r\nBcc: x@example.test', subject: 's', text: 't' }), /Invalid mail address/);
  } finally {
    for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'EMAIL_FROM']) {
      if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
    }
    server.close();
  }
});

test('a password is never sent over an unencrypted SMTP connection', async () => {
  const server = net.createServer(socket => {
    socket.write('220 test ESMTP\r\n');
    socket.on('data', () => socket.write('250 ok\r\n'));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as net.AddressInfo;
  const saved = { ...process.env };
  Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(port), SMTP_SECURE: 'false', EMAIL_FROM: 'noreply@example.test', SMTP_USER: 'u', SMTP_PASS: 'p' });
  mailer.useTransport(null);
  try {
    await assert.rejects(mailer.send({ to: 'a@example.test', subject: 's', text: 't' }), /unencrypted/);
  } finally {
    for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'EMAIL_FROM', 'SMTP_USER', 'SMTP_PASS']) {
      if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
    }
    server.close();
  }
});
