import Razorpay from 'razorpay';
import crypto from 'node:crypto';
import { AppError } from '../lib/app-error.js';

export const FREE_SEATS = 10;

export type BillingPeriod = 'MONTHLY' | 'ANNUAL';

// Volume tiers: max users at this rate (inclusive), price in USD cents per user per month
const PRICING_TIERS = [
    { maxUsers: 50,       centsPer: 500 }, // $5.00
    { maxUsers: 500,      centsPer: 400 }, // $4.00
    { maxUsers: 5_000,    centsPer: 300 }, // $3.00
    { maxUsers: 50_000,   centsPer: 200 }, // $2.00
    { maxUsers: Infinity, centsPer: 100 }, // $1.00
] as const;

export interface TierRate {
    maxUsers: number;
    centsPer: number;
}

export const PRICING_TIER_TABLE: TierRate[] = PRICING_TIERS.map(t => ({ ...t }));

export interface OrderComputation {
    qty:                     number;
    billingPeriod:           BillingPeriod;
    months:                  number;
    usdCentsPerUserPerMonth: number;
    totalUsdCents:           number;
    totalPaise:              number;
    usdToInr:                number;
}

export function getTierRate(qty: number): number {
    return (PRICING_TIERS.find(t => qty <= t.maxUsers) ?? PRICING_TIERS[PRICING_TIERS.length - 1]).centsPer;
}

export function computeOrder(qty: number, billingPeriod: BillingPeriod): OrderComputation {
    if (!Number.isInteger(qty) || qty < 1) throw new AppError('Quantity must be a positive integer', 400);
    const months    = billingPeriod === 'ANNUAL' ? 10 : 1;
    const rate      = getTierRate(qty);
    const totalUsdCents = qty * rate * months;
    const usdToInr  = Number(process.env.USD_TO_INR_RATE ?? '83');
    // (usdCents / 100) × usdToInr × 100 = usdCents × usdToInr
    const totalPaise = Math.round(totalUsdCents * usdToInr);
    return { qty, billingPeriod, months, usdCentsPerUserPerMonth: rate, totalUsdCents, totalPaise, usdToInr };
}

export function generateLicenseKey(): string {
    const seg = () => crypto.randomBytes(3).toString('hex').toUpperCase();
    return `LENS-${seg()}-${seg()}-${seg()}-${seg()}`;
}

function rzClient(): Razorpay {
    const keyId     = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) throw new AppError('Razorpay credentials not configured', 500);
    return new Razorpay({ key_id: keyId, key_secret: keySecret });
}

export async function createSeatOrder(
    qty: number,
    orgId: string,
    billingPeriod: BillingPeriod,
): Promise<{
    razorpayOrderId: string;
    amount: number;
    currency: string;
    keyId: string;
    computation: OrderComputation;
}> {
    const c  = computeOrder(qty, billingPeriod);
    const rz = rzClient();
    let order: any;
    try {
        order = await rz.orders.create({
            amount:   c.totalPaise,
            currency: 'INR',
            receipt:  `lens-${orgId.slice(-8)}-${Date.now().toString(36)}`,
            notes: {
                orgId,
                qty:           String(qty),
                billingPeriod,
                months:        String(c.months),
                usdCents:      String(c.totalUsdCents),
            },
        });
    } catch (raw: unknown) {
        // Razorpay SDK throws plain objects, not Error instances — unwrap for logging
        const rzErr = raw as { statusCode?: number; error?: { description?: string; code?: string } };
        const desc  = rzErr?.error?.description ?? JSON.stringify(raw);
        const code  = rzErr?.error?.code ?? 'RAZORPAY_ERROR';
        console.error('Razorpay orders.create failed:', JSON.stringify(raw, null, 2));
        throw new AppError(`Razorpay: ${desc}`, rzErr?.statusCode ?? 502, { code, raw });
    }

    return {
        razorpayOrderId: order.id,
        amount:          Number(order.amount),
        currency:        order.currency,
        keyId:           process.env.RAZORPAY_KEY_ID!,
        computation:     c,
    };
}

export function verifyPaymentSignature(orderId: string, paymentId: string, signature: string): void {
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) throw new AppError('Razorpay key secret not configured', 500);
    const expected = crypto
        .createHmac('sha256', keySecret)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');
    if (expected !== signature) throw new AppError('Payment verification failed — signature mismatch', 400);
}

export async function fetchSeatOrder(orderId: string): Promise<{
    orgId:         string;
    qty:           number;
    billingPeriod: BillingPeriod;
    months:        number;
    amountPaise:   number;
    currency:      string;
}> {
    const rz    = rzClient();
    const order = await rz.orders.fetch(orderId);
    const notes = order.notes as Record<string, unknown> | undefined;

    const orgId         = String(notes?.orgId ?? '').trim();
    const qty           = Number(notes?.qty ?? notes?.seats ?? '0');
    const billingPeriod = (String(notes?.billingPeriod ?? 'ANNUAL')) as BillingPeriod;
    const months        = Number(notes?.months ?? (billingPeriod === 'ANNUAL' ? 10 : 1));

    if (!orgId)                            throw new AppError('Order orgId missing', 400);
    if (!Number.isInteger(qty) || qty < 1) throw new AppError('Order qty invalid', 400);

    return { orgId, qty, billingPeriod, months, amountPaise: Number(order.amount), currency: order.currency };
}
