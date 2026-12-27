import { randomInt } from 'node:crypto';
import prisma from '../lib/prisma.js';
import { AppError } from '../lib/app-error.js';
import { EmailService } from './email.service.js';
import { Msg91Service } from './msg91.service.js';

const EMAIL_OTP_MINUTES  = 10;
const PHONE_OTP_MINUTES  = 10;

export class VerificationService {
    // ─── Email (OTP-based via MSG91) ──────────────────────────────────────────

    /**
     * Generates a 6-digit OTP, persists it, and dispatches via MSG91 email.
     * Falls back to Resend transactional link when MSG91_API_KEY is absent (dev).
     * Fire-and-forget safe — dispatch errors are logged but never re-thrown.
     */
    static async initiateEmailVerification(userId: string, email: string): Promise<void> {
        const otp    = String(randomInt(100_000, 999_999));
        const expiry = new Date();
        expiry.setMinutes(expiry.getMinutes() + EMAIL_OTP_MINUTES);

        await prisma.user.update({
            where: { id: userId },
            data:  {
                emailVerified:    false,
                emailOtp:         otp,
                emailOtpExpiry:   expiry,
                // Clear any legacy link token so old links can no longer verify
                emailVerifyToken: null,
                emailVerifyExpiry: null,
            },
        });

        // Use MSG91 email when a FROM address is configured; otherwise fall back to Resend.
        const hasMSG91Email = Boolean(process.env.MSG91_EMAIL_FROM);

        if (hasMSG91Email) {
            Msg91Service.sendEmailOtp(email, otp).catch((err) =>
                console.error(`[VERIFY] MSG91 email OTP dispatch failed for ${email}:`, err),
            );
        } else {
            EmailService.sendOtpEmail(email, otp).catch((err) =>
                console.error(`[VERIFY] Resend OTP email dispatch failed for ${email}:`, err),
            );
        }
    }

    /**
     * Validates the 6-digit OTP and marks email as verified.
     * Called from the authenticated verify-email-otp endpoint.
     */
    static async verifyEmailOtp(userId: string, otp: string): Promise<void> {
        const user = await prisma.user.findUnique({
            where:  { id: userId },
            select: { emailOtp: true, emailOtpExpiry: true, emailVerified: true },
        });
        if (!user)            throw new AppError('User not found', 404);
        if (user.emailVerified) throw new AppError('Email is already verified', 400);
        if (!user.emailOtp)   throw new AppError('No OTP has been sent — request a new verification email', 400);

        if (user.emailOtpExpiry && user.emailOtpExpiry < new Date()) {
            throw new AppError('OTP has expired — request a new verification email', 400);
        }
        if (user.emailOtp !== otp.trim()) {
            throw new AppError('Incorrect OTP', 400);
        }

        await prisma.user.update({
            where: { id: userId },
            data:  { emailVerified: true, emailOtp: null, emailOtpExpiry: null },
        });
    }

    /**
     * Legacy: validates a long hex token from an email link.
     * Still honoured for any tokens issued before the OTP migration.
     */
    static async verifyEmail(token: string): Promise<'ok' | 'expired' | 'invalid' | 'already_verified'> {
        const user = await prisma.user.findFirst({ where: { emailVerifyToken: token } });

        if (!user)               return 'invalid';
        if (user.emailVerified)  return 'already_verified';
        if (user.emailVerifyExpiry && user.emailVerifyExpiry < new Date()) return 'expired';

        await prisma.user.update({
            where: { id: user.id },
            data:  { emailVerified: true, emailVerifyToken: null, emailVerifyExpiry: null },
        });

        return 'ok';
    }

    /** Resends the email OTP — rejects if already verified. */
    static async resendEmailVerification(userId: string): Promise<void> {
        const user = await prisma.user.findUnique({
            where:  { id: userId },
            select: { email: true, emailVerified: true },
        });
        if (!user) throw new AppError('User not found', 404);
        if (user.emailVerified) throw new AppError('Email is already verified', 400);

        await this.initiateEmailVerification(userId, user.email);
    }

    // ─── Phone (MSG91 SMS) ────────────────────────────────────────────────────

    /**
     * Called at registration when we already know the phone number.
     * Skips the "already verified" guard so it's safe to call on a brand-new user.
     */
    static async initiatePhoneVerification(userId: string, phone: string): Promise<void> {
        const otp    = String(randomInt(100_000, 999_999));
        const expiry = new Date();
        expiry.setMinutes(expiry.getMinutes() + PHONE_OTP_MINUTES);

        await prisma.user.update({
            where: { id: userId },
            data:  { phoneOtp: otp, phoneOtpExpiry: expiry },
        });

        await Msg91Service.sendSmsOtp(phone, otp);
    }

    /** Generates and dispatches a 6-digit OTP to the user's registered phone. */
    static async requestPhoneOtp(userId: string): Promise<void> {
        const user = await prisma.user.findUnique({
            where:  { id: userId },
            select: { phone: true, phoneVerified: true },
        });
        if (!user)       throw new AppError('User not found', 404);
        if (!user.phone) throw new AppError('No mobile number on file — add one before requesting an OTP', 400);
        if (user.phoneVerified) throw new AppError('Mobile number is already verified', 400);

        const otp    = String(randomInt(100_000, 999_999));
        const expiry = new Date();
        expiry.setMinutes(expiry.getMinutes() + PHONE_OTP_MINUTES);

        await prisma.user.update({
            where: { id: userId },
            data:  { phoneOtp: otp, phoneOtpExpiry: expiry },
        });

        await Msg91Service.sendSmsOtp(user.phone, otp);
    }

    /** Validates the OTP and marks the phone as verified. */
    static async verifyPhone(userId: string, otp: string): Promise<void> {
        const user = await prisma.user.findUnique({
            where:  { id: userId },
            select: { phoneOtp: true, phoneOtpExpiry: true, phoneVerified: true },
        });
        if (!user)          throw new AppError('User not found', 404);
        if (user.phoneVerified) throw new AppError('Mobile number is already verified', 400);
        if (!user.phoneOtp) throw new AppError('No OTP has been requested — call /request-phone-otp first', 400);

        if (user.phoneOtpExpiry && user.phoneOtpExpiry < new Date()) {
            throw new AppError('OTP has expired — request a new one', 400);
        }
        if (user.phoneOtp !== otp.trim()) {
            throw new AppError('Incorrect OTP', 400);
        }

        await prisma.user.update({
            where: { id: userId },
            data:  { phoneVerified: true, phoneOtp: null, phoneOtpExpiry: null },
        });
    }
}
