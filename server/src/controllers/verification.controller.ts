import { Request, Response, NextFunction } from 'express';
import { VerificationService } from '../services/verification.service.js';
import { AppError } from '../lib/app-error.js';
import prisma from '../lib/prisma.js';

const CLIENT_URL = process.env.CLIENT_URL ?? 'http://localhost:5173';

/** GET /api/auth/verify-email?token=<token>  — public, called from email link */
export const verifyEmail = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { token } = req.query as { token?: string };
        if (!token) return next(new AppError('Verification token is required', 400));

        const status = await VerificationService.verifyEmail(token);
        return res.redirect(`${CLIENT_URL}/verify-email?status=${status}`);
    } catch (error) {
        next(error);
    }
};

/** POST /api/auth/resend-verification  — authenticated */
export const resendVerification = async (req: Request, res: Response, next: NextFunction) => {
    try {
        await VerificationService.resendEmailVerification(req.user!.id);
        res.status(200).json({ status: 'success', message: 'Verification email sent' });
    } catch (error) {
        next(error);
    }
};

/** POST /api/auth/request-phone-otp  — authenticated */
export const requestPhoneOtp = async (req: Request, res: Response, next: NextFunction) => {
    try {
        await VerificationService.requestPhoneOtp(req.user!.id);
        res.status(200).json({ status: 'success', message: 'OTP sent to your registered mobile number' });
    } catch (error) {
        next(error);
    }
};

/**
 * POST /api/auth/resend-verification-by-email  — public
 * Accepts { email }. Silently no-ops if user not found or already verified
 * (prevents email enumeration).
 */
export const resendVerificationByEmail = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { email } = req.body as { email?: string };
        if (!email) return next(new AppError('email is required', 400));

        const user = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() }, select: { id: true, emailVerified: true } });

        if (user && !user.emailVerified) {
            // fire-and-forget; errors are swallowed to prevent enumeration timing leaks
            VerificationService.resendEmailVerification(user.id).catch(() => {});
        }

        // Always respond success — no enumeration
        res.status(200).json({ status: 'success', message: 'If that email is registered and unverified, a new link has been sent.' });
    } catch (error) {
        next(error);
    }
};

/** POST /api/auth/verify-email-otp  — authenticated */
export const verifyEmailOtp = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { otp } = req.body as { otp?: string };
        if (!otp) return next(new AppError('otp is required', 400));

        await VerificationService.verifyEmailOtp(req.user!.id, otp);
        res.status(200).json({ status: 'success', message: 'Email address verified' });
    } catch (error) {
        next(error);
    }
};

/** POST /api/auth/verify-phone  — authenticated */
export const verifyPhone = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { otp } = req.body as { otp?: string };
        if (!otp) return next(new AppError('otp is required', 400));

        await VerificationService.verifyPhone(req.user!.id, otp);
        res.status(200).json({ status: 'success', message: 'Mobile number verified' });
    } catch (error) {
        next(error);
    }
};
