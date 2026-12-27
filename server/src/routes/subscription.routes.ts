import { Router } from 'express';
import { protect, restrictTo } from '../middleware/auth.middleware.js';
import * as sub from '../controllers/subscription.controller.js';

const router = Router();

const adminOnly = [protect, restrictTo('ADMIN', 'SOVEREIGN_ADMIN')];

// Authenticated — Hub admin only
router.get('/status',          ...adminOnly, sub.getStatus);
router.get('/payments',        ...adminOnly, sub.getPayments);
router.post('/create-order',   ...adminOnly, sub.createOrder);
router.post('/verify-payment', ...adminOnly, sub.verifyPayment);
router.post('/cancel',         ...adminOnly, sub.cancelSubscription);

// Public — unauthenticated (pricing preview + registration paywall)
router.get('/public/price',           sub.getPrice);
router.post('/public/create-order',   sub.createPublicOrder);
router.post('/public/verify-payment', sub.verifyPublicPayment);

export default router;
