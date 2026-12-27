import bcrypt from 'bcryptjs';
import { randomBytes, randomInt } from 'node:crypto';
import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from '../lib/jwt.js';
import { AppError } from '../lib/app-error.js';
import { TokenRevocationService } from './token-revocation.service.js';
import { VerificationService } from './verification.service.js';
import { EmailService } from './email.service.js';
import { Msg91Service } from './msg91.service.js';
import { FREE_SEATS } from './razorpay.service.js';
import { TERMS_VERSION } from '../lib/terms.js';
import { getHubEntitlement, HUB_TRIAL_DAYS } from './hub-entitlement.service.js';
import { AgentProvisioningService } from '../agents/control/agent-provisioning.service.js';
import { SYSTEM_ORG_DOMAIN } from '../lib/roles.js';

export class AuthService {
    private static readonly SELF_SIGNUP_ROLES = new Set(['ADMIN', 'DOER', 'REVIEWER', 'CLIENT']);

    private static isOrgSelfSignupEnabled(settings: unknown): boolean {
        if (!settings || typeof settings !== 'object') {
            return false;
        }
        const record = settings as Record<string, unknown>;
        const directFlag = record.allowSelfSignup === true;
        const authRecord = (record.auth && typeof record.auth === 'object')
            ? (record.auth as Record<string, unknown>)
            : null;
        const authFlag = authRecord?.allowSelfSignup === true;
        return directFlag || authFlag;
    }

    static async register(data: {
        email: string;
        password: string;
        orgId: string;
        firstName: string;
        lastName: string;
        role: 'ADMIN' | 'DOER' | 'REVIEWER' | 'CLIENT' | 'SOVEREIGN_ADMIN';
        phone?: string;
        termsVersion?: string;
        privacyAcknowledged?: boolean;
    }) {
        if (!this.SELF_SIGNUP_ROLES.has(data.role)) {
            throw new AppError('Invalid role for self-registration', 403);
        }

        if (!data.termsVersion || data.termsVersion !== TERMS_VERSION) {
            throw new AppError('You must accept the current Terms of Service before registering', 400);
        }

        const normalizedOrgId = String(data.orgId || '').trim();
        if (!normalizedOrgId) {
            throw new AppError('Organization is required', 400);
        }

        const normalizedEmail = String(data.email || '').trim().toLowerCase();
        const emailDomain = normalizedEmail.split('@')[1] ?? '';
        if (!emailDomain) {
            throw new AppError('Valid email is required', 400);
        }

        const organization = await prisma.organization.findUnique({
            where: { id: normalizedOrgId },
            select: { id: true, domain: true, isActive: true, settings: true },
        });

        if (!organization || !organization.isActive) {
            throw new AppError('Organization is unavailable for registration', 404);
        }

        const isGlobalSelfSignupEnabled = process.env.LENS_ALLOW_SELF_SIGNUP === 'true';
        const isOrgSelfSignupEnabled = this.isOrgSelfSignupEnabled(organization.settings);
        if (!isGlobalSelfSignupEnabled && !isOrgSelfSignupEnabled) {
            throw new AppError('Self-registration is disabled for this organization. Contact your administrator.', 403);
        }

        // Domain / allowed-list check — reads from org settings.registration
        const regSettings = (organization.settings as Record<string, unknown> | null)?.registration as Record<string, unknown> | undefined;
        const allowedDomains: string[] = Array.isArray(regSettings?.allowedEmailDomains) ? (regSettings!.allowedEmailDomains as string[]) : [];
        const requireDomainMatch: boolean = regSettings?.requireDomainMatch === true;
        const normalizedOrgDomain = String(organization.domain || '').trim().toLowerCase();

        if (allowedDomains.length > 0) {
            // Org has an explicit allowed list — check against it (wildcards supported)
            if (!allowedDomains.some((p) => domainMatchesPattern(emailDomain, p))) {
                throw new AppError('Your email domain is not in the allowed list for this organization', 403);
            }
        } else if (requireDomainMatch && normalizedOrgDomain) {
            // Strict match only when explicitly configured
            if (emailDomain !== normalizedOrgDomain) {
                throw new AppError('Email domain does not match the selected organization', 403);
            }
        }
        // else: open registration — any email domain accepted

        // ADMIN self-registration is only allowed if the org has no existing admin
        if (data.role === 'ADMIN') {
            const existingAdmin = await prisma.user.findFirst({
                where: { orgId: normalizedOrgId, role: 'ADMIN' },
                select: { id: true },
            });
            if (existingAdmin) {
                throw new AppError('This organization already has an administrator. Contact your admin for access.', 403);
            }
        }

        // Hash password before the transaction — bcrypt is slow CPU work, not DB work
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(data.password, salt);
        const normalizedPhone = data.phone ? String(data.phone).trim() : undefined;

        // Seat check + user create in one Serializable transaction.
        // Serializable isolation prevents two concurrent registrations from both
        // reading count=N-1, passing the limit check, and both inserting.
        const user = await prisma.$transaction(async (tx) => {
            // Re-check email uniqueness inside the transaction
            const existingUser = await tx.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } });
            if (existingUser) throw new AppError('User already exists', 400);

            // Seat limit: derive from subscription record (FREE if none exists)
            const [sub, count] = await Promise.all([
                tx.subscription.findUnique({ where: { orgId: normalizedOrgId } }),
                tx.user.count({
                    where: {
                        orgId:    normalizedOrgId,
                        isActive: true,
                        email:    { not: { startsWith: 'agent-' } },
                    },
                }),
            ]);

            const isActivePro = sub?.plan === 'PRO'
                && (sub?.status === 'ACTIVE' || sub?.status === 'CANCELLED')
                && (!sub?.periodEnd || sub.periodEnd > new Date());
            // PRO limit = quantity ordered (paidSeats); FREE limit = FREE_SEATS (10)
            const limit = isActivePro ? (sub?.paidSeats ?? 0) : FREE_SEATS;

            if (count >= limit) {
                const err = new AppError(
                    `This Hub has reached its member limit (${limit}). The Hub administrator must purchase additional seats to add more members.`,
                    402,
                );
                (err as any).requiresUpgrade = true;
                (err as any).currentCount    = count;
                (err as any).limit           = limit;
                throw err;
            }

            const newUser = await tx.user.create({
                data: {
                    email:                normalizedEmail,
                    passwordHash:         hashedPassword,
                    firstName:            data.firstName,
                    lastName:             data.lastName,
                    role:                 data.role,
                    orgId:                normalizedOrgId,
                    phone:                normalizedPhone,
                    emailVerified:        false,
                    phoneVerified:        false,
                    verificationRequired: true,
                },
            });

            // Record terms acceptance on the subscription (create it if it doesn't exist yet)
            await tx.subscription.upsert({
                where:  { orgId: normalizedOrgId },
                create: {
                    orgId:           normalizedOrgId,
                    plan:            'FREE',
                    status:          'ACTIVE',
                    paidSeats:       0,
                    termsVersion:    data.termsVersion,
                    termsAcceptedAt: new Date(),
                },
                update: {
                    termsVersion:    data.termsVersion,
                    termsAcceptedAt: new Date(),
                },
            });

            return newUser;
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

        // Kick off both OTP channels in parallel; failures are non-fatal
        const emailServiceAvailable =
            Boolean(process.env.RESEND_API_KEY) || Boolean(process.env.MSG91_EMAIL_FROM);

        if (emailServiceAvailable) {
            VerificationService.initiateEmailVerification(user.id, normalizedEmail).catch(() => {});
        }
        // SMS is on-demand only — user requests it from the verify screen

        // 4. Sign tokens for immediate session
        const payload = {
            userId: user.id,
            orgId: user.orgId,
            email: user.email,
            role: user.role
        };

        const accessToken = signAccessToken(payload);
        const refreshToken = signRefreshToken(payload);
        const { hasAgenticAccess } = await getHubEntitlement(user.orgId);

        return {
            user: {
                id: user.id,
                email: user.email,
                firstName: user.firstName,
                lastName: user.lastName,
                role: user.role,
                orgId: user.orgId,
                emailVerified: user.emailVerified,
                phoneVerified: user.phoneVerified,
                verificationRequired: user.verificationRequired,
                hasAgenticAccess,
            },
            tokens: {
                accessToken,
                refreshToken,
            }
        };
    }

    // ─── Self-service new-Hub signup (OTP-gated) ──────────────────────────────
    // No organization or user is persisted until the email OTP is verified, so a
    // wrong or abandoned email can never leave an orphaned Hub behind.

    private static readonly SIGNUP_OTP_MINUTES = 10;

    private static resolveMaxTenants(): number {
        const raw = process.env.LENS_MAX_TENANTS ?? '1';
        const value = Number(raw);
        if (!Number.isInteger(value) || value < -1) {
            throw new AppError('LENS_MAX_TENANTS must be -1 or a non-negative integer', 500);
        }
        return value;
    }

    private static async assertTenantCapacity(tx?: Prisma.TransactionClient): Promise<void> {
        const maxTenants = this.resolveMaxTenants();
        if (maxTenants === -1) return;
        const db = tx ?? prisma;
        const activeTenantCount = await db.organization.count({
            where: { isActive: true, domain: { not: SYSTEM_ORG_DOMAIN } },
        });
        if (activeTenantCount >= maxTenants) {
            throw new AppError(
                `Community Edition includes ${maxTenants} Hub. Upgrade your LENS license to add more Hubs.`,
                402,
            );
        }
    }

    private static dispatchSignupOtp(email: string, otp: string): void {
        // MSG91 when a FROM address is configured, otherwise Resend — mirrors VerificationService.
        if (process.env.MSG91_EMAIL_FROM) {
            Msg91Service.sendEmailOtp(email, otp).catch((err) =>
                console.error(`[SIGNUP] MSG91 email OTP dispatch failed for ${email}:`, err),
            );
        } else {
            EmailService.sendOtpEmail(email, otp).catch((err) =>
                console.error(`[SIGNUP] Resend OTP email dispatch failed for ${email}:`, err),
            );
        }
    }

    static async initiateSelfSignup(data: {
        email: string;
        password: string;
        firstName: string;
        lastName: string;
        hubName: string;
        hubDomain?: string;
        phone?: string;
        termsVersion?: string;
        privacyAcknowledged?: boolean;
    }): Promise<{ email: string; otpExpiresInMinutes: number }> {
        if (!data.termsVersion || data.termsVersion !== TERMS_VERSION) {
            throw new AppError('You must accept the current Terms of Service before registering', 400);
        }

        const hubName = String(data.hubName || '').trim();
        if (!hubName) throw new AppError('Hub name is required', 400);

        const firstName = String(data.firstName || '').trim();
        const lastName = String(data.lastName || '').trim();
        if (!firstName || !lastName) throw new AppError('First and last name are required', 400);

        if (!data.password || data.password.length < 8) {
            throw new AppError('Password must be at least 8 characters', 400);
        }

        const normalizedEmail = String(data.email || '').trim().toLowerCase();
        const emailDomain = normalizedEmail.split('@')[1] ?? '';
        if (!emailDomain) throw new AppError('Valid email is required', 400);

        const normalizedHubDomain = data.hubDomain ? String(data.hubDomain).trim().toLowerCase() : undefined;

        const existingUser = await prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } });
        if (existingUser) throw new AppError('An account with this email already exists', 400);

        if (normalizedHubDomain) {
            const domainTaken = await prisma.organization.findUnique({
                where: { domain: normalizedHubDomain },
                select: { id: true },
            });
            if (domainTaken) throw new AppError('That Hub domain is already in use', 400);
        }

        await this.assertTenantCapacity();

        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash(data.password, salt);
        const normalizedPhone = data.phone ? String(data.phone).trim() : undefined;

        const otp = String(randomInt(100_000, 1_000_000));
        const otpExpiry = new Date(Date.now() + this.SIGNUP_OTP_MINUTES * 60 * 1000);

        await prisma.pendingSignup.upsert({
            where: { email: normalizedEmail },
            create: {
                email: normalizedEmail,
                passwordHash,
                firstName,
                lastName,
                phone: normalizedPhone,
                hubName,
                hubDomain: normalizedHubDomain,
                termsVersion: data.termsVersion,
                otp,
                otpExpiry,
            },
            update: {
                passwordHash,
                firstName,
                lastName,
                phone: normalizedPhone,
                hubName,
                hubDomain: normalizedHubDomain,
                termsVersion: data.termsVersion,
                otp,
                otpExpiry,
            },
        });

        this.dispatchSignupOtp(normalizedEmail, otp);
        return { email: normalizedEmail, otpExpiresInMinutes: this.SIGNUP_OTP_MINUTES };
    }

    static async resendSelfSignupOtp(email: string): Promise<{ otpExpiresInMinutes: number }> {
        const normalizedEmail = String(email || '').trim().toLowerCase();
        const pending = await prisma.pendingSignup.findUnique({
            where: { email: normalizedEmail },
            select: { id: true },
        });
        if (!pending) throw new AppError('No pending signup found — start again', 404);

        const otp = String(randomInt(100_000, 1_000_000));
        const otpExpiry = new Date(Date.now() + this.SIGNUP_OTP_MINUTES * 60 * 1000);
        await prisma.pendingSignup.update({ where: { id: pending.id }, data: { otp, otpExpiry } });

        this.dispatchSignupOtp(normalizedEmail, otp);
        return { otpExpiresInMinutes: this.SIGNUP_OTP_MINUTES };
    }

    static async verifySelfSignup(email: string, otp: string) {
        const normalizedEmail = String(email || '').trim().toLowerCase();
        const pending = await prisma.pendingSignup.findUnique({ where: { email: normalizedEmail } });
        if (!pending) throw new AppError('No pending signup found — start again', 404);
        if (pending.otpExpiry < new Date()) throw new AppError('OTP has expired — request a new code', 400);
        if (pending.otp !== String(otp || '').trim()) throw new AppError('Incorrect OTP', 400);

        const now = new Date();
        const currentYear = now.getFullYear();
        const trialExpiresAt = new Date(now.getTime() + HUB_TRIAL_DAYS * 24 * 60 * 60 * 1000);
        const defaultStart = new Date(Date.UTC(currentYear, 3, 1, 0, 0, 0));
        const defaultEnd = new Date(Date.UTC(currentYear + 1, 2, 31, 23, 59, 59));

        const user = await prisma.$transaction(async (tx) => {
            // Re-check uniqueness inside the transaction — the gap between initiate and
            // verify could have seen the same email or Hub domain claimed elsewhere.
            const dupeUser = await tx.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } });
            if (dupeUser) throw new AppError('An account with this email already exists', 400);
            if (pending.hubDomain) {
                const dupeDomain = await tx.organization.findUnique({
                    where: { domain: pending.hubDomain },
                    select: { id: true },
                });
                if (dupeDomain) throw new AppError('That Hub domain is already in use', 400);
            }
            await this.assertTenantCapacity(tx);

            const org = await tx.organization.create({
                data: {
                    name: pending.hubName,
                    domain: pending.hubDomain ?? undefined,
                    fiscalYear: `${currentYear}-${(currentYear + 1).toString().slice(-2)}`,
                    fiscalYearStart: defaultStart,
                    fiscalYearEnd: defaultEnd,
                    settings: {
                        allowSelfSignup: true,
                        trial: { isTrial: true, expiresAt: trialExpiresAt.toISOString() },
                        registration: { allowSelfSignup: true, allowedEmailDomains: [], requireDomainMatch: false },
                    },
                },
            });

            const provisioner = new AgentProvisioningService(tx);
            await provisioner.provisionAgentUsers(org.id, org.domain);

            await tx.subscription.create({
                data: {
                    orgId: org.id,
                    plan: 'FREE',
                    status: 'ACTIVE',
                    paidSeats: 0,
                    termsVersion: pending.termsVersion,
                    termsAcceptedAt: new Date(),
                },
            });

            const newUser = await tx.user.create({
                data: {
                    email: normalizedEmail,
                    passwordHash: pending.passwordHash,
                    firstName: pending.firstName,
                    lastName: pending.lastName,
                    role: 'ADMIN',
                    orgId: org.id,
                    phone: pending.phone ?? undefined,
                    emailVerified: true,
                    phoneVerified: false,
                    verificationRequired: false,
                },
            });

            await tx.pendingSignup.delete({ where: { id: pending.id } });
            return newUser;
        }, { timeout: 15000 });

        const payload = {
            userId: user.id,
            orgId: user.orgId,
            email: user.email,
            role: user.role,
        };

        const accessToken = signAccessToken(payload);
        const refreshToken = signRefreshToken(payload);
        const { hasAgenticAccess } = await getHubEntitlement(user.orgId);

        return {
            user: {
                id: user.id,
                email: user.email,
                firstName: user.firstName,
                lastName: user.lastName,
                role: user.role,
                orgId: user.orgId,
                emailVerified: user.emailVerified,
                phoneVerified: user.phoneVerified,
                verificationRequired: user.verificationRequired,
                hasAgenticAccess,
            },
            tokens: {
                accessToken,
                refreshToken,
            },
        };
    }

    static async login(email: string, password: string) {
        const user = await prisma.user.findUnique({
            where: { email },
            include: { organization: true },
        });

        if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
            throw new AppError('Invalid email or password', 401);
        }

        if (!user.isActive) {
            throw new AppError('Account is disabled', 403);
        }

        const payload = {
            userId: user.id,
            orgId: user.orgId,
            email: user.email,
            role: user.role
        };

        const accessToken = signAccessToken(payload);
        const refreshToken = signRefreshToken(payload);
        const { hasAgenticAccess } = await getHubEntitlement(user.orgId);

        return {
            user: {
                id: user.id,
                email: user.email,
                firstName: user.firstName,
                lastName: user.lastName,
                role: user.role,
                orgId: user.orgId,
                emailVerified: user.emailVerified,
                phoneVerified: user.phoneVerified,
                verificationRequired: user.verificationRequired,
                hasAgenticAccess,
            },
            tokens: {
                accessToken,
                refreshToken,
            }
        };
    }

    static async refreshAccessToken(refreshToken: string) {
        try {
            // Verify the refresh token
            const decoded = verifyRefreshToken(refreshToken);
            const isRevoked = await TokenRevocationService.isRefreshTokenRevoked(refreshToken);
            if (isRevoked) {
                throw new AppError('Invalid or expired refresh token', 401);
            }

            // Check if user still exists and is active
            const user = await prisma.user.findUnique({
                where: { id: decoded.userId }
            });

            if (!user || !user.isActive) {
                throw new AppError('Invalid refresh token or user is inactive', 401);
            }

            // Reject refresh if the session has gone stale (no heartbeat for 30+ minutes)
            const SESSION_STALE_MS = 30 * 60 * 1000;
            if (user.lastSeenAt && Date.now() - user.lastSeenAt.getTime() > SESSION_STALE_MS) {
                throw new AppError('Session expired due to inactivity', 401);
            }

            // Generate new access token
            const payload = {
                userId: user.id,
                orgId: user.orgId,
                email: user.email,
                role: user.role
            };

            const newAccessToken = signAccessToken(payload);
            const { hasAgenticAccess } = await getHubEntitlement(user.orgId);

            return {
                accessToken: newAccessToken,
                hasAgenticAccess,
            };
        } catch {
            throw new AppError('Invalid or expired refresh token', 401);
        }
    }

    static async logout(refreshToken?: string) {
        if (!refreshToken) {
            return;
        }

        try {
            const decoded = verifyRefreshToken(refreshToken);
            const expiresAt = Number(decoded.exp || 0);
            if (!Number.isFinite(expiresAt) || expiresAt <= 0) {
                return;
            }
            await TokenRevocationService.revokeRefreshToken(refreshToken, expiresAt);
        } catch {
            // Invalid or already-expired refresh token does not block logout.
        }
    }

    static async forgotPassword(email: string): Promise<void> {
        const user = await prisma.user.findUnique({
            where: { email: email.trim().toLowerCase() },
            select: { id: true, email: true, isActive: true },
        });

        // Always return success to prevent user enumeration
        if (!user || !user.isActive) return;

        const token = randomBytes(32).toString('hex');
        const expiry = new Date();
        expiry.setHours(expiry.getHours() + 1);

        await prisma.user.update({
            where: { id: user.id },
            data: { passwordResetToken: token, passwordResetExpiry: expiry },
        });

        EmailService.sendPasswordResetEmail(user.email, token).catch((err) =>
            console.error(`[AUTH] Password reset email failed for ${user.email}:`, err),
        );
    }

    static async resetPassword(token: string, newPassword: string): Promise<void> {
        const user = await prisma.user.findFirst({
            where: { passwordResetToken: token },
            select: { id: true, passwordResetExpiry: true },
        });

        if (!user) throw new AppError('Invalid or expired reset link', 400);
        if (!user.passwordResetExpiry || user.passwordResetExpiry < new Date()) {
            throw new AppError('Reset link has expired — request a new one', 400);
        }

        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash(newPassword, salt);

        await prisma.user.update({
            where: { id: user.id },
            data: { passwordHash, passwordResetToken: null, passwordResetExpiry: null },
        });
    }
}

function domainMatchesPattern(emailDomain: string, pattern: string): boolean {
    const p = pattern.trim().toLowerCase();
    if (p.startsWith('*.')) {
        const suffix = p.slice(2);
        return emailDomain === suffix || emailDomain.endsWith(`.${suffix}`);
    }
    return emailDomain === p;
}
