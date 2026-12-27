import prisma from '../lib/prisma.js';
import { FREE_SEATS } from './razorpay.service.js';

export const HUB_TRIAL_DAYS = 180;

export interface HubEntitlement {
    tier: 'TRIAL' | 'TRIAL_EXPIRED' | 'PRO';
    hasAgenticAccess: boolean;
    seatLimit: number;
    trialDaysLeft: number | null;
    trialExpiresAt: Date | null;
}

function isProActive(sub: { plan: string; status: string; periodEnd: Date | null }): boolean {
    const notExpired = !sub.periodEnd || sub.periodEnd > new Date();
    return sub.plan === 'PRO' && (sub.status === 'ACTIVE' || sub.status === 'CANCELLED') && notExpired;
}

export async function getHubEntitlement(orgId: string): Promise<HubEntitlement> {
    const [org, sub] = await Promise.all([
        prisma.organization.findUnique({ where: { id: orgId }, select: { createdAt: true } }),
        prisma.subscription.findUnique({ where: { orgId } }),
    ]);

    const now = new Date();
    const trialExpiresAt = org
        ? new Date(org.createdAt.getTime() + HUB_TRIAL_DAYS * 24 * 60 * 60 * 1000)
        : null;
    const trialActive = trialExpiresAt ? trialExpiresAt > now : false;
    const trialDaysLeft = trialActive && trialExpiresAt
        ? Math.max(0, Math.ceil((trialExpiresAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000)))
        : null;

    const pro = sub ? isProActive(sub) : false;

    if (pro) {
        return {
            tier: 'PRO',
            hasAgenticAccess: true,
            seatLimit: sub!.paidSeats,
            trialDaysLeft: null,
            trialExpiresAt: null,
        };
    }

    if (trialActive) {
        return {
            tier: 'TRIAL',
            hasAgenticAccess: true,
            seatLimit: FREE_SEATS,
            trialDaysLeft,
            trialExpiresAt,
        };
    }

    return {
        tier: 'TRIAL_EXPIRED',
        hasAgenticAccess: false,
        seatLimit: FREE_SEATS,
        trialDaysLeft: 0,
        trialExpiresAt,
    };
}
