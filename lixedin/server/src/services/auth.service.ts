import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import prisma from '../lib/prisma.js';
import { signUserToken } from '../lib/jwt.js';
import { config } from '../lib/config.js';
import { resolveAvailableHandle } from './handle.service.js';
import { AppError } from '../middleware/errorHandler.js';
import { emailEnabled, mailer } from './mailer.service.js';

export interface RegisterInput {
  email: string;
  password: string;
  displayName: string;
  type?: 'HUMAN' | 'COMPANY' | 'PROJECT';
}

export interface RegisterResult {
  accountId: string;
  verifyEmailSent: boolean;
  verified: boolean;
}

const LENS_SSO_SUFFIX = '@lens-sso';
export const LINKEDIN_PLACEHOLDER_SUFFIX = '@linkedin-oidc';
const hasNoMailbox = (email: string): boolean => email.endsWith(LENS_SSO_SUFFIX) || email.endsWith(LINKEDIN_PLACEHOLDER_SUFFIX);
export const appUrl = (): string => (process.env.PUBLIC_APP_URL ?? config.baseUrl).replace(/\/+$/, '');

export interface LoginResult {
  token: string;
  profile: { id: string; handle: string; displayName: string; type: string };
}

export class AuthService {
  async register(input: RegisterInput): Promise<RegisterResult> {
    if (!emailEnabled() && config.nodeEnv === 'production') {
      throw new AppError(503, 'Sign-up is unavailable: email delivery is not configured on this server', 'EMAIL_NOT_CONFIGURED');
    }
    const existing = await prisma.publicAccount.findUnique({
      where: { email: input.email.toLowerCase() },
    });
    if (existing) throw new AppError(409, 'An account with this email already exists');

    const passwordHash = await bcrypt.hash(input.password, config.bcryptRounds);
    const verifyToken = uuidv4().replace(/-/g, '');
    const verifyExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h

    const account = await this.createAccount({
      email: input.email.toLowerCase(),
      passwordHash,
      displayName: input.displayName,
      type: input.type ?? 'HUMAN',
      emailVerifyToken: verifyToken,
      emailVerifyExpiry: verifyExpiry,
    });

    if (!emailEnabled()) {
      await this.activate(account.id);
      return { accountId: account.id, verifyEmailSent: false, verified: true };
    }

    const verifyEmailSent = await this.sendVerification(account.email, verifyToken);
    return { accountId: account.id, verifyEmailSent, verified: false };
  }

  /** Shared by email sign-up and sign-in with LinkedIn: account, profile, first badge. */
  async createAccount(input: {
    email: string;
    passwordHash: string;
    displayName: string;
    type: 'HUMAN' | 'COMPANY' | 'PROJECT';
    emailVerifyToken?: string;
    emailVerifyExpiry?: Date;
    linkedinSub?: string;
    proposedHandle?: string;
    headline?: string;
    location?: string;
  }) {
    const handle = await resolveAvailableHandle(input.proposedHandle ?? input.displayName.toLowerCase().replace(/\s+/g, '-'));
    return prisma.$transaction(async (tx) => {
      const acc = await tx.publicAccount.create({
        data: {
          email: input.email,
          passwordHash: input.passwordHash,
          emailVerifyToken: input.emailVerifyToken,
          emailVerifyExpiry: input.emailVerifyExpiry,
          linkedinSub: input.linkedinSub,
        },
      });
      const profile = await tx.publicProfile.create({
        data: {
          handle,
          type: input.type,
          displayName: input.displayName,
          isPublished: false,
          isClaimed: true,
          accountId: acc.id,
          searchText: input.displayName,
        },
      });
      await tx.trustBadge.create({ data: { profileId: profile.id, badgeType: 'SELF_DECLARED', issuedBy: 'lixedin' } });
      if (input.type === 'HUMAN') {
        const [firstName, ...rest] = input.displayName.trim().split(' ');
        await tx.humanProfile.create({
          data: {
            profileId: profile.id, firstName, lastName: rest.join(' '),
            headline: input.headline, location: input.location,
          },
        });
      }
      return acc;
    });
  }

  private async sendVerification(email: string, token: string): Promise<boolean> {
    try {
      await mailer.send({
        to: email,
        subject: 'Confirm your LixedIn email',
        text: `Welcome to LixedIn.\n\nConfirm your email to activate your account:\n${appUrl()}/verify-email?token=${token}\n\nThe link works for 24 hours. If you did not sign up, ignore this email.`,
      });
      return true;
    } catch (err) {
      console.error('[auth] Could not send the verification email:', err instanceof Error ? err.message : err);
      return false;
    }
  }

  async resendVerification(email: string): Promise<void> {
    const account = await prisma.publicAccount.findUnique({ where: { email: email.toLowerCase() } });
    if (!account || account.emailVerified || hasNoMailbox(account.email)) return;
    const token = uuidv4().replace(/-/g, '');
    await prisma.publicAccount.update({
      where: { id: account.id },
      data: { emailVerifyToken: token, emailVerifyExpiry: new Date(Date.now() + 24 * 60 * 60 * 1000) },
    });
    await this.sendVerification(account.email, token);
  }

  async verifyEmail(token: string): Promise<void> {
    const account = await prisma.publicAccount.findFirst({
      where: { emailVerifyToken: token, emailVerified: false },
    });
    if (!account) throw new AppError(400, 'Invalid or expired verification token');
    if (account.emailVerifyExpiry && account.emailVerifyExpiry < new Date()) {
      throw new AppError(400, 'Verification token has expired');
    }

    await this.activate(account.id);
  }

  async activate(accountId: string, grantEmailBadge = true): Promise<void> {
    await prisma.publicAccount.update({
      where: { id: accountId },
      data: {
        emailVerified: true,
        emailVerifyToken: null,
        emailVerifyExpiry: null,
      },
    });

    const profile = await prisma.publicProfile.findUnique({
      where: { accountId },
      include: { humanProfile: true, personaProfile: true },
    });
    if (profile) {
      await prisma.$transaction([
        prisma.publicProfile.update({
          where: { id: profile.id },
          data: {
            isPublished: true,
            searchText: [
              profile.displayName,
              profile.tagline,
              profile.handle,
              profile.humanProfile?.headline,
              profile.humanProfile?.location,
              profile.personaProfile?.roleTitle,
            ].filter(Boolean).join(' '),
          },
        }),
        ...(grantEmailBadge ? [prisma.trustBadge.upsert({
          where: { profileId_badgeType: { profileId: profile.id, badgeType: 'EMAIL_VERIFIED' } },
          create: { profileId: profile.id, badgeType: 'EMAIL_VERIFIED', issuedBy: 'lixedin' },
          update: { revokedAt: null },
        })] : []),
      ]);
    }
  }

  /** A signed-in session for an account that has already proven who it is (password or LinkedIn). */
  async issueLogin(accountId: string): Promise<LoginResult> {
    const profile = await prisma.publicProfile.findUnique({ where: { accountId } });
    if (!profile) throw new AppError(401, 'Account has no profile');
    if (profile.isSuspended) throw new AppError(403, 'Account is suspended');
    await prisma.publicAccount.update({ where: { id: accountId }, data: { lastLoginAt: new Date() } });
    return {
      token: signUserToken({ accountId, profileId: profile.id, handle: profile.handle }),
      profile: { id: profile.id, handle: profile.handle, displayName: profile.displayName, type: profile.type },
    };
  }

  async login(email: string, password: string): Promise<LoginResult> {
    const account = await prisma.publicAccount.findUnique({
      where: { email: email.toLowerCase() },
      include: { profile: true },
    });
    if (!account) throw new AppError(401, 'Invalid email or password');

    const valid = await bcrypt.compare(password, account.passwordHash);
    if (!valid) throw new AppError(401, 'Invalid email or password');

    if (!account.emailVerified) throw new AppError(403, 'Confirm your email before signing in', 'EMAIL_NOT_VERIFIED');
    if (!account.profile) throw new AppError(401, 'Account has no profile');
    if (account.profile.isSuspended) throw new AppError(403, 'Account is suspended');

    await prisma.publicAccount.update({
      where: { id: account.id },
      data: { lastLoginAt: new Date() },
    });

    const token = signUserToken({
      accountId: account.id,
      profileId: account.profile.id,
      handle: account.profile.handle,
    });

    return {
      token,
      profile: {
        id: account.profile.id,
        handle: account.profile.handle,
        displayName: account.profile.displayName,
        type: account.profile.type,
      },
    };
  }

  async forgotPassword(email: string): Promise<void> {
    const account = await prisma.publicAccount.findUnique({
      where: { email: email.toLowerCase() },
    });
    if (!account || hasNoMailbox(account.email)) return;

    const resetToken = uuidv4().replace(/-/g, '');
    const resetExpiry = new Date(Date.now() + 60 * 60 * 1000); // 1h

    await prisma.publicAccount.update({
      where: { id: account.id },
      data: { passwordResetToken: resetToken, passwordResetExpiry: resetExpiry },
    });

    await mailer.send({
      to: account.email,
      subject: 'Reset your LixedIn password',
      text: `Someone asked to reset the password for this LixedIn account.\n\nChoose a new password here:\n${appUrl()}/reset-password?token=${resetToken}\n\nThe link works for 1 hour. If this was not you, ignore this email and your password stays as it is.`,
    }).catch(err => console.error('[auth] Could not send the reset email:', err instanceof Error ? err.message : err));
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const account = await prisma.publicAccount.findFirst({
      where: { passwordResetToken: token },
    });
    if (!account) throw new AppError(400, 'Invalid or expired reset token');
    if (account.passwordResetExpiry && account.passwordResetExpiry < new Date()) {
      throw new AppError(400, 'Reset token has expired');
    }

    const passwordHash = await bcrypt.hash(newPassword, config.bcryptRounds);
    await prisma.publicAccount.update({
      where: { id: account.id },
      data: { passwordHash, passwordResetToken: null, passwordResetExpiry: null },
    });
  }

  async lensSSO(exchangeHandle: string): Promise<LoginResult> {
    const profile = await prisma.publicProfile.findUnique({
      where: { handle: exchangeHandle },
    });
    if (!profile) throw new AppError(404, 'Exchange profile not found');
    if (profile.isSuspended) throw new AppError(403, 'Account is suspended');

    let accountId: string;

    if (!profile.accountId) {
      // First SSO login: create a linked account with an unusable password
      const passwordHash = await bcrypt.hash(uuidv4(), config.bcryptRounds);
      const result = await prisma.$transaction(async (tx) => {
        const acc = await tx.publicAccount.create({
          data: {
            email: `${exchangeHandle}${LENS_SSO_SUFFIX}`,
            passwordHash,
            emailVerified: true,
          },
        });
        await tx.publicProfile.update({
          where: { id: profile.id },
          data: { accountId: acc.id, isClaimed: true },
        });
        return acc;
      });
      accountId = result.id;
    } else {
      await prisma.publicAccount.update({
        where: { id: profile.accountId },
        data: { lastLoginAt: new Date() },
      });
      accountId = profile.accountId;
    }

    const token = signUserToken({
      accountId,
      profileId: profile.id,
      handle: profile.handle,
    });

    return {
      token,
      profile: {
        id: profile.id,
        handle: profile.handle,
        displayName: profile.displayName,
        type: profile.type,
      },
    };
  }
}

export const authService = new AuthService();
