import { Router } from 'express';
import * as ctrl from '../controllers/auth.controller.js';
import { authLimiter } from '../middleware/rateLimiter.js';
import linkedInAuthRoutes from './auth-linkedin.routes.js';

const router = Router();

router.get('/config',                       ctrl.authConfig);
router.post('/register',       authLimiter, ctrl.register);
router.post('/verify-email',   authLimiter, ctrl.verifyEmail);
router.post('/resend-verification', authLimiter, ctrl.resendVerification);
router.post('/login',          authLimiter, ctrl.login);
router.post('/logout',                      ctrl.logout);
router.post('/forgot-password', authLimiter, ctrl.forgotPassword);
router.post('/reset-password',  authLimiter, ctrl.resetPassword);
router.post('/lens-sso',        authLimiter, ctrl.lensSso);

router.use('/linkedin', authLimiter, linkedInAuthRoutes);

export default router;
