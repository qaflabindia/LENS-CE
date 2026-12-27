import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
    X, CreditCard, Minus, Plus, CheckCircle, AlertCircle,
    Loader2, ShieldCheck, Zap, Calendar,
} from 'lucide-react';
import { cn } from '../lib/utils';
import api from '../lib/api';

declare global {
    interface Window { Razorpay: any; }
}

interface UpgradeModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
    orgId: string;
    currentCount: number;
    limit: number;
    publicFlow?: boolean;
}

type BillingPeriod = 'MONTHLY' | 'ANNUAL';

const TIERS = [
    { maxUsers: 50,       usdPerUser: 5 },
    { maxUsers: 500,      usdPerUser: 4 },
    { maxUsers: 5_000,    usdPerUser: 3 },
    { maxUsers: 50_000,   usdPerUser: 2 },
    { maxUsers: Infinity, usdPerUser: 1 },
];

const USD_TO_INR = 83; // display only — server uses its own configurable rate

function getTierRate(qty: number): number {
    return (TIERS.find(t => qty <= t.maxUsers) ?? TIERS[TIERS.length - 1]).usdPerUser;
}

function computeTotal(qty: number, period: BillingPeriod) {
    const months   = period === 'ANNUAL' ? 10 : 1;
    const rate     = getTierRate(qty);
    const totalUsd = qty * rate * months;
    const totalInr = Math.round(totalUsd * USD_TO_INR);
    return { months, rate, totalUsd, totalInr };
}

function loadRazorpayScript(): Promise<boolean> {
    return new Promise((resolve) => {
        if (window.Razorpay) { resolve(true); return; }
        const s   = document.createElement('script');
        s.src     = 'https://checkout.razorpay.com/v1/checkout.js';
        s.onload  = () => resolve(true);
        s.onerror = () => resolve(false);
        document.body.appendChild(s);
    });
}

const UpgradeModal: React.FC<UpgradeModalProps> = ({
    isOpen, onClose, onSuccess, orgId, currentCount, limit, publicFlow = false,
}) => {
    const [qty, setQty]           = useState(Math.max(currentCount + 1, 1));
    const [period, setPeriod]     = useState<BillingPeriod>('ANNUAL');
    const [status, setStatus]     = useState<'idle' | 'loading' | 'verifying' | 'success' | 'error'>('idle');
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    useEffect(() => {
        if (isOpen) {
            setQty(Math.max(currentCount + 1, 1));
            setPeriod('ANNUAL');
            setStatus('idle');
            setErrorMsg(null);
        }
    }, [isOpen, currentCount]);

    const { months, rate, totalUsd, totalInr } = computeTotal(qty, period);

    const handlePay = async () => {
        setErrorMsg(null);
        setStatus('loading');

        const loaded = await loadRazorpayScript();
        if (!loaded) {
            setErrorMsg('Failed to load payment gateway. Check your internet connection.');
            setStatus('error');
            return;
        }

        const orderEp   = publicFlow ? '/subscriptions/public/create-order'  : '/subscriptions/create-order';
        const verifyEp  = publicFlow ? '/subscriptions/public/verify-payment' : '/subscriptions/verify-payment';
        const orderBody = publicFlow ? { orgId, qty, billingPeriod: period } : { qty, billingPeriod: period };

        let order: { razorpayOrderId: string; amount: number; currency: string; keyId: string };
        try {
            const res = await api.post(orderEp, orderBody);
            order = res.data.data;
        } catch (err: any) {
            setErrorMsg(err.response?.data?.message || 'Could not create payment order. Try again.');
            setStatus('error');
            return;
        }

        const options = {
            key:      order.keyId,
            amount:   order.amount,
            currency: order.currency,
            name: 'LENS — Gigkri Technology',
            description: `${qty} users · ${period === 'ANNUAL' ? '1 year (10-month billing)' : '1 month'}`,
            order_id: order.razorpayOrderId,
            modal: { ondismiss: () => setStatus('idle') },
            handler: async (resp: {
                razorpay_order_id:   string;
                razorpay_payment_id: string;
                razorpay_signature:  string;
            }) => {
                setStatus('verifying');
                const verifyBody = {
                    razorpayOrderId:   resp.razorpay_order_id,
                    razorpayPaymentId: resp.razorpay_payment_id,
                    razorpaySignature: resp.razorpay_signature,
                    ...(publicFlow ? { orgId } : {}),
                };
                try {
                    await api.post(verifyEp, verifyBody);
                    setStatus('success');
                    setTimeout(() => { onSuccess(); onClose(); }, 2000);
                } catch (err: any) {
                    setErrorMsg(err.response?.data?.message || 'Payment verification failed. Contact support@lens.tagof.org.');
                    setStatus('error');
                }
            },
            prefill: {},
            theme: { color: '#00e1ff' },
        };

        const rzp = new window.Razorpay(options);
        rzp.on('payment.failed', (r: any) => {
            setErrorMsg(r?.error?.description || 'Payment failed. Please try again.');
            setStatus('error');
        });
        rzp.open();
        setStatus('idle');
    };

    return (
        <AnimatePresence>
            {isOpen && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
                    <motion.div
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        onClick={onClose}
                        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
                    />

                    <motion.div
                        initial={{ opacity: 0, scale: 0.96, y: 12 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, y: 12 }}
                        transition={{ type: 'spring', stiffness: 380, damping: 28 }}
                        className="relative z-10 w-full max-w-[520px] glass-card border-white/[0.07] shadow-[0_40px_80px_-10px_rgba(0,0,0,0.8)] overflow-y-auto max-h-[90vh]"
                    >
                        {/* Header */}
                        <div className="flex items-start justify-between p-7 pb-5 border-b border-white/[0.05]">
                            <div>
                                <div className="flex items-center gap-2 mb-2">
                                    <div className="p-1.5 rounded-lg bg-primary/10 border border-primary/20">
                                        <CreditCard className="w-4 h-4 text-primary" />
                                    </div>
                                    <span className="text-[9px] font-black uppercase tracking-[0.22em] text-primary">Expand Your Hub</span>
                                </div>
                                <h2 className="text-xl font-extrabold tracking-tight text-white font-outfit uppercase">
                                    Purchase Subscription
                                </h2>
                                <p className="text-slate-500 text-xs mt-1">
                                    Hub is at capacity: {currentCount}/{limit} members.
                                </p>
                            </div>
                            <button onClick={onClose} className="p-2 rounded-xl hover:bg-white/5 text-slate-500 hover:text-white transition-colors">
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="p-7 space-y-5">
                            {/* Billing period toggle */}
                            <div>
                                <label className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500 mb-2 block">
                                    Billing Period
                                </label>
                                <div className="flex rounded-xl border border-white/[0.08] bg-white/[0.02] p-1 gap-1">
                                    {(['MONTHLY', 'ANNUAL'] as BillingPeriod[]).map((p) => (
                                        <button
                                            key={p}
                                            onClick={() => setPeriod(p)}
                                            className={cn(
                                                'flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-[10px] font-black uppercase tracking-[0.18em] transition-all',
                                                period === p
                                                    ? 'bg-primary/15 border border-primary/30 text-primary'
                                                    : 'text-slate-500 hover:text-slate-300',
                                            )}
                                        >
                                            {p === 'ANNUAL'
                                                ? <Zap className="w-3 h-3" />
                                                : <Calendar className="w-3 h-3" />}
                                            {p === 'ANNUAL' ? 'Annual' : 'Monthly'}
                                            {p === 'ANNUAL' && (
                                                <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-[8px] font-black border border-emerald-500/20">
                                                    2 months free
                                                </span>
                                            )}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Quantity selector */}
                            <div>
                                <label className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500 mb-3 block">
                                    Licensed Users
                                </label>
                                <div className="flex items-center gap-4">
                                    <button
                                        onClick={() => setQty(q => Math.max(1, q - 1))}
                                        disabled={qty <= 1}
                                        className="w-11 h-11 rounded-xl border border-white/10 bg-white/[0.03] flex items-center justify-center hover:bg-white/[0.07] transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                                    >
                                        <Minus className="w-4 h-4 text-slate-400" />
                                    </button>
                                    <div className="flex-1 text-center">
                                        <input
                                            type="number"
                                            min={1}
                                            value={qty}
                                            onChange={e => {
                                                const v = parseInt(e.target.value, 10);
                                                if (!isNaN(v) && v >= 1) setQty(v);
                                            }}
                                            className="w-full bg-transparent text-4xl font-black text-white font-outfit text-center outline-none border-none focus:ring-0 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                        />
                                        <div className="text-[9px] text-slate-600 uppercase tracking-widest mt-0.5">users</div>
                                    </div>
                                    <button
                                        onClick={() => setQty(q => q + 1)}
                                        className="w-11 h-11 rounded-xl border border-white/10 bg-white/[0.03] flex items-center justify-center hover:bg-white/[0.07] transition-all"
                                    >
                                        <Plus className="w-4 h-4 text-slate-400" />
                                    </button>
                                </div>
                            </div>

                            {/* Volume tier table */}
                            <div className="rounded-xl border border-white/[0.05] bg-white/[0.015] overflow-hidden">
                                <div className="px-4 py-2 border-b border-white/[0.05]">
                                    <span className="text-[8px] font-black uppercase tracking-[0.2em] text-slate-600">Volume Pricing (USD/user/month)</span>
                                </div>
                                {TIERS.map((t, i) => {
                                    const active = getTierRate(qty) === t.usdPerUser;
                                    const label  = i < TIERS.length - 1
                                        ? `≤ ${t.maxUsers.toLocaleString()} users`
                                        : `> 50,000 users`;
                                    return (
                                        <div key={i} className={cn(
                                            'flex items-center justify-between px-4 py-2 text-[10px] border-b border-white/[0.04] last:border-0',
                                            active ? 'bg-primary/8' : '',
                                        )}>
                                            <span className={active ? 'text-primary font-bold' : 'text-slate-600'}>{label}</span>
                                            <span className={cn('font-black', active ? 'text-primary' : 'text-slate-600')}>
                                                ${t.usdPerUser}.00
                                                {active && (
                                                    <span className="ml-1.5 text-[8px] bg-primary/20 text-primary px-1.5 py-0.5 rounded-full border border-primary/20">
                                                        YOUR RATE
                                                    </span>
                                                )}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>

                            {/* Price breakdown */}
                            <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5 space-y-2.5">
                                <div className="flex justify-between text-xs">
                                    <span className="text-slate-500">Rate</span>
                                    <span className="text-slate-300 font-semibold">${rate}.00/user/month</span>
                                </div>
                                <div className="flex justify-between text-xs">
                                    <span className="text-slate-500">Billing</span>
                                    <span className="text-slate-300 font-semibold">
                                        {months} month{months > 1 ? 's' : ''}
                                        {period === 'ANNUAL' && (
                                            <span className="ml-1 text-emerald-400 text-[10px]">(12 months access)</span>
                                        )}
                                    </span>
                                </div>
                                <div className="flex justify-between text-xs text-slate-500">
                                    <span>{qty.toLocaleString()} users × {months} mo × ${rate}</span>
                                    <span className="text-slate-300 font-semibold">${totalUsd.toLocaleString()}</span>
                                </div>
                                <div className="h-px bg-white/[0.05]" />
                                <div className="flex justify-between items-end">
                                    <span className="text-white font-bold text-sm">Total</span>
                                    <div className="text-right">
                                        <div className="text-primary font-black text-2xl font-outfit">
                                            ${totalUsd.toLocaleString()}
                                            <span className="text-sm text-slate-500 ml-1 font-normal">USD</span>
                                        </div>
                                        <div className="text-slate-600 text-[10px]">
                                            ≈ ₹{totalInr.toLocaleString('en-IN')} charged via Razorpay
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Non-refund notice */}
                            <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-amber-500/8 border border-amber-500/15">
                                <AlertCircle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                                <p className="text-[10px] text-amber-500/80 leading-relaxed">
                                    All subscription fees are <strong className="text-amber-400">non-refundable</strong>.
                                    {period === 'ANNUAL'
                                        ? ' Annual plan: pay 10 months, get 12 months access. Cancellation stops renewal — no pro-rata refund.'
                                        : ' Monthly plan renews each month. Cancellation stops the next renewal.'}
                                </p>
                            </div>

                            {errorMsg && (
                                <motion.div
                                    initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                                    className="flex items-center gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-semibold"
                                >
                                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                    {errorMsg}
                                </motion.div>
                            )}

                            {status === 'success' ? (
                                <div className="flex items-center gap-3 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                                    <CheckCircle className="w-5 h-5 text-emerald-400" />
                                    <div>
                                        <p className="text-emerald-300 font-bold text-sm">Payment verified.</p>
                                        <p className="text-emerald-500 text-xs">{qty.toLocaleString()} users licensed — license key issued.</p>
                                    </div>
                                </div>
                            ) : (
                                <button
                                    onClick={handlePay}
                                    disabled={status === 'loading' || status === 'verifying'}
                                    className={cn(
                                        'w-full h-14 rounded-xl flex items-center justify-center gap-3 text-[11px] font-black uppercase tracking-[0.22em] transition-all',
                                        status === 'idle' || status === 'error'
                                            ? 'btn-luxury'
                                            : 'bg-white/[0.05] border border-white/10 text-slate-500 cursor-not-allowed',
                                    )}
                                >
                                    {(status === 'loading' || status === 'verifying') && <Loader2 className="w-4 h-4 animate-spin" />}
                                    {status === 'idle'  && <ShieldCheck className="w-4 h-4" />}
                                    {status === 'error' && <CreditCard  className="w-4 h-4" />}
                                    {status === 'loading'   ? 'Opening Checkout…'   :
                                     status === 'verifying' ? 'Verifying Payment…'  :
                                     `Pay $${totalUsd.toLocaleString()} via Razorpay`}
                                </button>
                            )}

                            <p className="text-center text-[9px] text-slate-700">
                                Secured by Razorpay · PCI DSS compliant · Indian payments infrastructure
                            </p>
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    );
};

export default UpgradeModal;
