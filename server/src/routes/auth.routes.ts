import { Router } from 'express';
import { login, register, logout, refreshToken, forgotPassword, resetPassword, selfSignupInitiate, selfSignupVerify, selfSignupResend } from '../controllers/auth.controller.js';
import { verifyEmail, verifyEmailOtp, resendVerification, resendVerificationByEmail, requestPhoneOtp, verifyPhone } from '../controllers/verification.controller.js';
import { protectVerification } from '../middleware/auth.middleware.js';
import { authRateLimit } from '../middleware/authRateLimit.js';

const router = Router();

// POST /api/auth/register
router.post('/register', authRateLimit, register);

// Self-service new-Hub signup — OTP-gated, all public. The Hub is only created
// once /signup/verify succeeds, so a wrong email never leaves an orphaned Hub.
// authRateLimit guards /signup/verify and /signup/resend specifically because
// they're OTP brute-force surfaces (6-digit code, 10-minute window).
router.post('/signup/initiate', authRateLimit, selfSignupInitiate);
router.post('/signup/verify', authRateLimit, selfSignupVerify);
router.post('/signup/resend', authRateLimit, selfSignupResend);

// POST /api/auth/login
router.post('/login', authRateLimit, login);

// POST /api/auth/refresh
router.post('/refresh', refreshToken);

// POST /api/auth/logout
router.post('/logout', logout);

// POST /api/auth/forgot-password  — public
router.post('/forgot-password', authRateLimit, forgotPassword);

// POST /api/auth/reset-password   — public, token in body
router.post('/reset-password', authRateLimit, resetPassword);

// GET  /api/auth/verify-email?token=xxx  — public, linked from email
router.get('/verify-email', verifyEmail);

// POST /api/auth/resend-verification           — requires login (used from within app)
router.post('/resend-verification', authRateLimit, protectVerification, resendVerification);

// POST /api/auth/resend-verification-by-email  — public (used from login screen)
router.post('/resend-verification-by-email', authRateLimit, resendVerificationByEmail);

// POST /api/auth/verify-email-otp       — requires login (MSG91 OTP-based email verification)
router.post('/verify-email-otp', authRateLimit, protectVerification, verifyEmailOtp);

// POST /api/auth/request-phone-otp      — requires login
router.post('/request-phone-otp', authRateLimit, protectVerification, requestPhoneOtp);

// POST /api/auth/verify-phone           — requires login
router.post('/verify-phone', authRateLimit, protectVerification, verifyPhone);

export default router;
