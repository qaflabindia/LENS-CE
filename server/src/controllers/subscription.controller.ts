import { Request, Response, NextFunction } from 'express';
import prisma from '../lib/prisma.js';
import { AppError } from '../lib/app-error.js';
import {
    createSeatOrder,
    verifyPaymentSignature,
    fetchSeatOrder,
    computeOrder,
    generateLicenseKey,
    FREE_SEATS,
    PRICING_TIER_TABLE,
    type BillingPeriod,
} from '../services/razorpay.service.js';
import { getHubEntitlement } from '../services/hub-entitlement.service.js';

const AGENT_EMAIL_PREFIX = 'agent-';

async function humanUserCount(orgId: string): Promise<number> {
    return prisma.user.count({
        where: { orgId, isActive: true, email: { not: { startsWith: AGENT_EMAIL_PREFIX } } },
    });
}

async function getOrCreateSubscription(orgId: string) {
    let sub = await prisma.subscription.findUnique({ where: { orgId } });
    if (!sub) {
        sub = await prisma.subscription.create({
            data: { orgId, plan: 'FREE', status: 'ACTIVE', paidSeats: 0, quantity: 0, billingPeriod: 'ANNUAL' },
        });
    }
    return sub;
}

function isProActive(sub: { plan: string; status: string; periodEnd: Date | null }): boolean {
    const notExpired = !sub.periodEnd || sub.periodEnd > new Date();
    return sub.plan === 'PRO' && (sub.status === 'ACTIVE' || sub.status === 'CANCELLED') && notExpired;
}

function periodEndFor(billingPeriod: BillingPeriod): Date {
    const d = new Date();
    if (billingPeriod === 'ANNUAL') {
        d.setFullYear(d.getFullYear() + 1); // pay 10 months, access 12
    } else {
        d.setMonth(d.getMonth() + 1);
    }
    return d;
}

/** GET /api/subscriptions/status */
export const getStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const orgId = req.user!.orgId;
        const [sub, count, entitlement] = await Promise.all([
            getOrCreateSubscription(orgId),
            humanUserCount(orgId),
            getHubEntitlement(orgId),
        ]);

        const pro         = isProActive(sub);
        const totalSeats  = pro ? sub.paidSeats : FREE_SEATS;

        res.json({
            status: 'success',
            data: {
                plan:            pro ? 'PRO' : 'FREE',
                status:          sub.status,
                humanUserCount:  count,
                freeSeats:       FREE_SEATS,
                paidSeats:       sub.paidSeats,
                quantity:        sub.quantity,
                totalSeats,
                seatsAvailable:  Math.max(0, totalSeats - count),
                requiresUpgrade: count >= totalSeats,
                billingPeriod:   sub.billingPeriod,
                licenseKey:      pro ? sub.licenseKey : null,
                pricingTiers:    PRICING_TIER_TABLE,
                periodEnd:       sub.periodEnd,
                cancelledAt:     sub.cancelledAt,
                tier:            entitlement.tier,
                hasAgenticAccess: entitlement.hasAgenticAccess,
                trialDaysLeft:   entitlement.trialDaysLeft,
                trialExpiresAt:  entitlement.trialExpiresAt,
            },
        });
    } catch (error) {
        next(error);
    }
};

/** POST /api/subscriptions/create-order */
export const createOrder = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const orgId         = req.user!.orgId;
        const qty           = Number(req.body.qty);
        const billingPeriod = (req.body.billingPeriod ?? 'ANNUAL') as BillingPeriod;

        if (!Number.isInteger(qty) || qty < 1) throw new AppError('qty must be a positive integer', 400);
        if (billingPeriod !== 'MONTHLY' && billingPeriod !== 'ANNUAL') {
            throw new AppError('billingPeriod must be MONTHLY or ANNUAL', 400);
        }

        const order = await createSeatOrder(qty, orgId, billingPeriod);
        res.json({ status: 'success', data: order });
    } catch (error) {
        next(error);
    }
};

/** POST /api/subscriptions/verify-payment */
export const verifyPayment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const orgId = req.user!.orgId;
        const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body;

        if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
            throw new AppError('razorpayOrderId, razorpayPaymentId, and razorpaySignature are required', 400);
        }

        verifyPaymentSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature);

        const od = await fetchSeatOrder(razorpayOrderId);
        if (od.orgId !== orgId) throw new AppError('Payment order does not belong to your Hub', 403);

        const sub  = await getOrCreateSubscription(orgId);
        const key  = sub.licenseKey ?? generateLicenseKey();
        const end  = periodEndFor(od.billingPeriod);

        const updated = await prisma.$transaction(async (tx) => {
            const updatedSub = await tx.subscription.update({
                where: { orgId },
                data: {
                    plan:              'PRO',
                    status:            'ACTIVE',
                    paidSeats:         od.qty,
                    quantity:          od.qty,
                    billingPeriod:     od.billingPeriod,
                    licenseKey:        key,
                    amountPaise:       od.amountPaise,
                    currency:          od.currency,
                    razorpayOrderId,
                    razorpayPaymentId,
                    razorpaySignature,
                    periodStart:       new Date(),
                    periodEnd:         end,
                    cancelledAt:       null,
                },
            });
            await tx.subscriptionPayment.create({
                data: {
                    orgId,
                    subscriptionId:    sub.id,
                    razorpayOrderId,
                    razorpayPaymentId,
                    razorpaySignature,
                    amountPaise:       od.amountPaise,
                    currency:          od.currency,
                    paidSeats:         od.qty,
                    quantity:          od.qty,
                    billingPeriod:     od.billingPeriod,
                    status:            'SUCCESS',
                },
            });
            return updatedSub;
        });

        res.json({
            status: 'success',
            data: {
                plan:          updated.plan,
                quantity:      updated.quantity,
                billingPeriod: updated.billingPeriod,
                licenseKey:    updated.licenseKey,
                periodEnd:     updated.periodEnd,
            },
        });
    } catch (error) {
        next(error);
    }
};

/** POST /api/subscriptions/cancel */
export const cancelSubscription = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const orgId = req.user!.orgId;
        const sub   = await prisma.subscription.findUnique({ where: { orgId } });
        if (!sub || sub.plan === 'FREE') throw new AppError('No active paid subscription to cancel', 400);
        if (sub.status === 'CANCELLED')   throw new AppError('Subscription is already cancelled', 400);

        await prisma.subscription.update({
            where: { orgId },
            data:  { status: 'CANCELLED', cancelledAt: new Date() },
        });

        res.json({
            status:  'success',
            message: 'Subscription cancelled. Access continues until period end. No refund per our Terms of Service.',
            data:    { periodEnd: sub.periodEnd },
        });
    } catch (error) {
        next(error);
    }
};

/** GET /api/subscriptions/payments */
export const getPayments = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const orgId = req.user!.orgId;
        const sub   = await prisma.subscription.findUnique({ where: { orgId } });
        if (!sub) { res.json({ status: 'success', data: [] }); return; }

        const payments = await prisma.subscriptionPayment.findMany({
            where:   { subscriptionId: sub.id },
            orderBy: { createdAt: 'desc' },
            select: {
                id: true, amountPaise: true, currency: true,
                quantity: true, billingPeriod: true,
                paidSeats: true, status: true,
                razorpayOrderId: true, razorpayPaymentId: true, createdAt: true,
            },
        });

        res.json({ status: 'success', data: payments });
    } catch (error) {
        next(error);
    }
};

// ─── Public (unauthenticated) endpoints ──────────────────────────────────────

/** POST /api/subscriptions/public/create-order */
export const createPublicOrder = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { orgId, qty, billingPeriod = 'ANNUAL' } = req.body;
        if (!orgId) throw new AppError('orgId is required', 400);

        const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true } });
        if (!org) throw new AppError('Hub not found', 404);

        const n = Number(qty);
        if (!Number.isInteger(n) || n < 1) throw new AppError('qty must be a positive integer', 400);
        if (billingPeriod !== 'MONTHLY' && billingPeriod !== 'ANNUAL') {
            throw new AppError('billingPeriod must be MONTHLY or ANNUAL', 400);
        }

        const order = await createSeatOrder(n, orgId, billingPeriod as BillingPeriod);
        res.json({ status: 'success', data: order });
    } catch (error) {
        next(error);
    }
};

/** POST /api/subscriptions/public/verify-payment */
export const verifyPublicPayment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { orgId, razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body;
        if (!orgId) throw new AppError('orgId is required', 400);
        if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
            throw new AppError('razorpayOrderId, razorpayPaymentId, and razorpaySignature are required', 400);
        }

        verifyPaymentSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature);

        const od = await fetchSeatOrder(razorpayOrderId);
        if (od.orgId !== orgId) throw new AppError('Payment order does not belong to this Hub', 403);

        const sub  = await getOrCreateSubscription(orgId);
        const key  = sub.licenseKey ?? generateLicenseKey();
        const end  = periodEndFor(od.billingPeriod);

        const updated = await prisma.$transaction(async (tx) => {
            const updatedSub = await tx.subscription.update({
                where: { orgId },
                data: {
                    plan:              'PRO',
                    status:            'ACTIVE',
                    paidSeats:         od.qty,
                    quantity:          od.qty,
                    billingPeriod:     od.billingPeriod,
                    licenseKey:        key,
                    amountPaise:       od.amountPaise,
                    currency:          od.currency,
                    razorpayOrderId,
                    razorpayPaymentId,
                    razorpaySignature,
                    periodStart:       new Date(),
                    periodEnd:         end,
                    cancelledAt:       null,
                },
            });
            await tx.subscriptionPayment.create({
                data: {
                    orgId,
                    subscriptionId:    sub.id,
                    razorpayOrderId,
                    razorpayPaymentId,
                    razorpaySignature,
                    amountPaise:       od.amountPaise,
                    currency:          od.currency,
                    paidSeats:         od.qty,
                    quantity:          od.qty,
                    billingPeriod:     od.billingPeriod,
                    status:            'SUCCESS',
                },
            });
            return updatedSub;
        });

        res.json({
            status: 'success',
            data: {
                plan:          updated.plan,
                quantity:      updated.quantity,
                billingPeriod: updated.billingPeriod,
                licenseKey:    updated.licenseKey,
                periodEnd:     updated.periodEnd,
            },
        });
    } catch (error) {
        next(error);
    }
};

/** Exported helper — seat availability check used by auth.service */
export async function checkSeatAvailable(orgId: string): Promise<{ allowed: boolean; count: number; limit: number }> {
    const [sub, count] = await Promise.all([
        getOrCreateSubscription(orgId),
        humanUserCount(orgId),
    ]);
    const pro   = isProActive(sub);
    const limit = pro ? sub.paidSeats : FREE_SEATS;
    return { allowed: count < limit, count, limit };
}

// Pre-compute price for a given qty + period — used by UpgradeModal via a lightweight endpoint
export const getPrice = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const qty           = Number(req.query.qty ?? req.body.qty);
        const billingPeriod = (req.query.billingPeriod ?? req.body.billingPeriod ?? 'ANNUAL') as BillingPeriod;
        if (!Number.isInteger(qty) || qty < 1) throw new AppError('qty must be a positive integer', 400);
        if (billingPeriod !== 'MONTHLY' && billingPeriod !== 'ANNUAL') {
            throw new AppError('billingPeriod must be MONTHLY or ANNUAL', 400);
        }
        const c = computeOrder(qty, billingPeriod);
        res.json({ status: 'success', data: c });
    } catch (error) {
        next(error);
    }
};
