import React, { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
    CreditCard, Users, Calendar, ShieldCheck, XCircle, CheckCircle,
    AlertCircle, RefreshCw, Loader2, ChevronRight, Key, Copy, Check,
} from 'lucide-react';
import { cn } from '../lib/utils';
import api from '../lib/api';
import UpgradeModal from './UpgradeModal';

interface SubStatus {
    plan: string;
    status: string;
    paidSeats: number;
    quantity: number;
    totalSeats: number;
    humanUserCount: number;
    billingPeriod: string;
    licenseKey: string | null;
    periodEnd: string | null;
    cancelledAt: string | null;
}

interface Payment {
    id: string;
    razorpayPaymentId: string | null;
    amountPaise: number;
    quantity: number;
    paidSeats: number;
    billingPeriod: string;
    status: string;
    createdAt: string;
}

const fmt = (d: string) =>
    new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function CopyButton({ text }: { text: string }) {
    const [copied, setCopied] = useState(false);
    const copy = () => {
        navigator.clipboard.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        });
    };
    return (
        <button onClick={copy} className="p-1.5 rounded-lg hover:bg-white/8 text-slate-500 hover:text-slate-300 transition-colors">
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
        </button>
    );
}

const SubscriptionPanel: React.FC = () => {
    const [sub, setSub]             = useState<SubStatus | null>(null);
    const [payments, setPayments]   = useState<Payment[]>([]);
    const [loading, setLoading]     = useState(true);
    const [error, setError]         = useState<string | null>(null);
    const [cancelling, setCancelling] = useState(false);
    const [cancelDone, setCancelDone] = useState(false);
    const [showUpgrade, setShowUpgrade] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const [statusRes, payRes] = await Promise.all([
                api.get('/subscriptions/status'),
                api.get('/subscriptions/payments'),
            ]);
            setSub(statusRes.data.data);
            setPayments(payRes.data.data ?? []);
        } catch (e: any) {
            setError(e.response?.data?.message || 'Failed to load subscription data.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const handleCancel = async () => {
        if (!confirm('Cancel subscription? You retain access until the current period ends. No refund will be issued.')) return;
        setCancelling(true);
        try {
            await api.post('/subscriptions/cancel');
            setCancelDone(true);
            await load();
        } catch (e: any) {
            setError(e.response?.data?.message || 'Cancellation failed. Try again.');
        } finally {
            setCancelling(false);
        }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center h-48 text-slate-600">
                <Loader2 className="w-5 h-5 animate-spin mr-2" />
                Loading subscription…
            </div>
        );
    }

    if (error) {
        return (
            <div className="flex items-center gap-3 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-sm">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {error}
                <button onClick={load} className="ml-auto text-xs underline hover:no-underline">Retry</button>
            </div>
        );
    }

    if (!sub) return null;

    const isPro  = sub.plan === 'PRO';
    const isFull = sub.humanUserCount >= sub.totalSeats;
    const usePct = sub.totalSeats > 0 ? Math.round((sub.humanUserCount / sub.totalSeats) * 100) : 0;

    return (
        <>
            <div className="space-y-6 max-w-3xl">

                {/* Plan banner */}
                <div className={cn(
                    'rounded-2xl border p-6 flex items-start justify-between gap-4',
                    isPro ? 'bg-primary/5 border-primary/20' : 'bg-white/[0.02] border-white/[0.06]',
                )}>
                    <div>
                        <div className="flex items-center gap-2 mb-2">
                            <span className={cn(
                                'text-[9px] font-black uppercase tracking-[0.22em] px-2 py-1 rounded-lg',
                                isPro
                                    ? 'bg-primary/15 text-primary border border-primary/25'
                                    : 'bg-white/[0.05] text-slate-500 border border-white/10',
                            )}>
                                {sub.plan} {sub.status !== 'ACTIVE' ? `· ${sub.status}` : ''}
                            </span>
                            {isPro && (
                                <span className="text-[9px] font-bold uppercase tracking-wider px-2 py-1 rounded-lg bg-white/[0.04] border border-white/[0.07] text-slate-400">
                                    {sub.billingPeriod === 'ANNUAL' ? 'Annual' : 'Monthly'}
                                </span>
                            )}
                        </div>
                        <h3 className="text-lg font-extrabold text-white tracking-tight font-outfit uppercase">
                            {isPro ? 'Professional Plan' : 'Free Tier'}
                        </h3>
                        <p className="text-slate-500 text-xs mt-1">
                            {isPro
                                ? `${sub.quantity.toLocaleString()} users licensed · expires ${sub.periodEnd ? fmt(sub.periodEnd) : '—'}`
                                : `${sub.totalSeats} seats included · no expiry`}
                        </p>
                        {sub.cancelledAt && (
                            <p className="text-amber-400 text-xs mt-1 flex items-center gap-1">
                                <AlertCircle className="w-3 h-3" />
                                Cancelled {fmt(sub.cancelledAt)} · access until period end
                            </p>
                        )}
                    </div>
                    <button
                        onClick={() => setShowUpgrade(true)}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-xl btn-luxury text-[10px] font-black uppercase tracking-[0.18em] shrink-0"
                    >
                        <CreditCard className="w-3.5 h-3.5" />
                        {isPro ? 'Renew / Upgrade' : 'Buy Subscription'}
                    </button>
                </div>

                {/* License key */}
                {isPro && sub.licenseKey && (
                    <div className="glass-card border-primary/10 p-6 space-y-3">
                        <div className="flex items-center gap-2">
                            <Key className="w-4 h-4 text-primary" />
                            <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">License Key</span>
                        </div>
                        <div className="flex items-center gap-3 p-3 rounded-xl bg-black/40 border border-primary/10">
                            <code className="flex-1 text-primary font-mono text-sm tracking-widest">{sub.licenseKey}</code>
                            <CopyButton text={sub.licenseKey} />
                        </div>
                        <p className="text-slate-600 text-[10px]">
                            Keep this key secure. It identifies your Hub's subscription.
                        </p>
                    </div>
                )}

                {/* Usage bar */}
                <div className="glass-card border-white/[0.05] p-6 space-y-4">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <Users className="w-4 h-4 text-slate-500" />
                            <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">Seat Usage</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                            <button onClick={load} className="p-1 rounded-lg hover:bg-white/5 text-slate-600 hover:text-slate-400 transition-colors">
                                <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                            <span className="text-white font-bold text-sm">
                                {sub.humanUserCount} / {sub.totalSeats.toLocaleString()}
                            </span>
                        </div>
                    </div>
                    <div className="h-2 rounded-full bg-white/[0.05] overflow-hidden">
                        <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${Math.min(usePct, 100)}%` }}
                            transition={{ duration: 0.6, ease: 'easeOut' }}
                            className={cn(
                                'h-full rounded-full',
                                usePct >= 100 ? 'bg-rose-500' : usePct >= 80 ? 'bg-amber-500' : 'bg-primary',
                            )}
                        />
                    </div>
                    {isFull && (
                        <p className="text-rose-400 text-xs flex items-center gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5" />
                            Hub is at capacity. Purchase more seats to allow new members to register.
                        </p>
                    )}
                </div>

                {/* Cancel */}
                {isPro && sub.status === 'ACTIVE' && !sub.cancelledAt && (
                    <div className="glass-card border-white/[0.05] p-6 space-y-4">
                        <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">Subscription Management</h4>
                        <div className="flex items-start gap-4 p-4 rounded-xl bg-amber-500/5 border border-amber-500/15">
                            <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                            <div className="flex-1">
                                <p className="text-amber-300 font-semibold text-xs">Cancellation Policy</p>
                                <p className="text-amber-500/70 text-xs mt-1 leading-relaxed">
                                    You may cancel at any time. Access continues until{' '}
                                    {sub.periodEnd ? fmt(sub.periodEnd) : 'period end'}.{' '}
                                    <strong className="text-amber-400">No refund</strong> is issued for the remaining period.
                                </p>
                            </div>
                        </div>
                        {cancelDone ? (
                            <div className="flex items-center gap-2 text-emerald-400 text-sm font-semibold">
                                <CheckCircle className="w-4 h-4" />
                                Subscription cancelled. Access until period end.
                            </div>
                        ) : (
                            <button
                                onClick={handleCancel}
                                disabled={cancelling}
                                className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-rose-500/25 bg-rose-500/8 text-rose-400 text-[10px] font-black uppercase tracking-[0.18em] hover:bg-rose-500/15 transition-all disabled:opacity-50"
                            >
                                {cancelling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
                                Cancel Subscription
                            </button>
                        )}
                    </div>
                )}

                {/* Payment history */}
                {payments.length > 0 && (
                    <div className="glass-card border-white/[0.05] p-6 space-y-4">
                        <div className="flex items-center gap-2">
                            <Calendar className="w-4 h-4 text-slate-500" />
                            <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">Payment History</span>
                        </div>
                        <div className="space-y-2">
                            {payments.map((p) => {
                                const qty   = p.quantity || p.paidSeats;
                                const usdDisplay = `$${(p.amountPaise / 8300).toFixed(0)}`;
                                return (
                                    <div key={p.id} className="flex items-center justify-between p-3 rounded-xl bg-white/[0.02] border border-white/[0.04]">
                                        <div className="flex items-center gap-3">
                                            <div className={cn(
                                                'w-2 h-2 rounded-full',
                                                p.status === 'SUCCESS' ? 'bg-emerald-500' : p.status === 'PENDING' ? 'bg-amber-500' : 'bg-rose-500',
                                            )} />
                                            <div>
                                                <p className="text-white text-xs font-semibold">
                                                    {qty.toLocaleString()} users
                                                    {' · '}
                                                    <span className="text-primary">{usdDisplay} USD</span>
                                                    <span className="text-slate-600 ml-1">(₹{(p.amountPaise / 100).toLocaleString('en-IN')})</span>
                                                </p>
                                                <p className="text-slate-600 text-[10px]">
                                                    {p.billingPeriod === 'ANNUAL' ? 'Annual' : 'Monthly'} · {fmt(p.createdAt)}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className={cn(
                                                'text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full',
                                                p.status === 'SUCCESS' ? 'text-emerald-400 bg-emerald-500/10' : 'text-amber-400 bg-amber-500/10',
                                            )}>
                                                {p.status}
                                            </span>
                                            {p.razorpayPaymentId && (
                                                <span className="text-[9px] text-slate-700 font-mono">{p.razorpayPaymentId.slice(-8)}</span>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* Upgrade callout for free tier */}
                {!isPro && (
                    <div
                        onClick={() => setShowUpgrade(true)}
                        className="cursor-pointer glass-card border-primary/20 p-6 flex items-center justify-between gap-4 hover:bg-primary/5 transition-all group"
                    >
                        <div className="flex items-center gap-4">
                            <div className="p-3 rounded-xl bg-primary/10 border border-primary/20">
                                <ShieldCheck className="w-5 h-5 text-primary" />
                            </div>
                            <div>
                                <p className="text-white font-bold text-sm">Upgrade to Professional</p>
                                <p className="text-slate-500 text-xs mt-0.5">
                                    From $1–$5/user/month · Annual plan: pay 10 months, get 12
                                </p>
                            </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-primary group-hover:translate-x-1 transition-transform" />
                    </div>
                )}
            </div>

            <UpgradeModal
                isOpen={showUpgrade}
                onClose={() => setShowUpgrade(false)}
                onSuccess={() => { setShowUpgrade(false); load(); }}
                orgId=""
                currentCount={sub.humanUserCount}
                limit={sub.totalSeats}
            />
        </>
    );
};

export default SubscriptionPanel;
