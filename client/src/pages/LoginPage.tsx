import React, { useState } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Mail, Lock, Shield, ArrowRight, Fingerprint, Sparkles, AlertCircle, MailWarning, RotateCcw, KeyRound } from 'lucide-react';
import { cn } from '../lib/utils';
import { useAuthStore } from '../store/authStore';
import api from '../lib/api';

const LoginPage: React.FC = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const setAuth = useAuthStore((state) => state.setAuth);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
    const [resendState, setResendState] = useState<'idle' | 'sending' | 'sent'>('idle');
    const [forgotMode, setForgotMode] = useState(false);
    const [forgotEmail, setForgotEmail] = useState('');
    const [forgotState, setForgotState] = useState<'idle' | 'sending' | 'sent'>('idle');

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        setError(null);
        setUnverifiedEmail(null);

        try {
            const response = await api.post('/auth/login', { email, password });
            const { user, tokens } = response.data.data;
            setAuth(user, tokens.accessToken, tokens.refreshToken);
            const fromParam = new URLSearchParams(location.search).get('from');
            const redirectTo = fromParam && fromParam.startsWith('/') && !fromParam.startsWith('//')
                ? fromParam
                : getLoginRedirect(location.state);
            navigate(redirectTo, { replace: true });
        } catch (err: any) {
            console.error('Login Error:', err);
            if (!err.response) {
                setError('Unable to connect to server. Please try again later.');
            } else if (err.response?.data?.details?.code === 'EMAIL_NOT_VERIFIED') {
                setUnverifiedEmail(email);
            } else {
                setError(err.response?.data?.message || 'Unauthorized: Check credentials.');
            }
        } finally {
            setIsLoading(false);
        }
    };

    const handleResend = async () => {
        if (!unverifiedEmail || resendState !== 'idle') return;
        setResendState('sending');
        try {
            await api.post('/auth/resend-verification-by-email', { email: unverifiedEmail });
        } catch {
            // silent — response is always generic
        } finally {
            setResendState('sent');
        }
    };

    const handleForgotSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (forgotState !== 'idle') return;
        setForgotState('sending');
        try {
            await api.post('/auth/forgot-password', { email: forgotEmail });
        } catch {
            // silent — always show generic success
        } finally {
            setForgotState('sent');
        }
    };

    return (
        <div className="min-h-screen w-full flex items-center justify-center p-6 bg-[#030612] relative overflow-hidden">
            {/* LUXURY BACKGROUND */}
            <div className="absolute top-[-20%] left-[-10%] w-[1000px] h-[1000px] bg-primary/10 rounded-full blur-[160px] animate-pulse pointer-events-none" />
            <div className="absolute bottom-[-20%] right-[-10%] w-[800px] h-[800px] bg-secondary/10 rounded-full blur-[140px] animate-pulse pointer-events-none" style={{ animationDelay: '3s' }} />

            {/* Decorative Grid */}
            <div className="absolute inset-0 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] opacity-20 pointer-events-none mix-blend-overlay" />
            <div className="absolute inset-0 bg-[linear-gradient(to_right,#ffffff05_1px,transparent_1px),linear-gradient(to_bottom,#ffffff05_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)]" />

            <motion.div
                initial={{ opacity: 0, scale: 0.98, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
                className="w-full max-w-[480px] relative z-20"
            >
                <div className="glass-card p-12 border-white/[0.05] shadow-[0_50px_100px_-20px_rgba(0,0,0,0.7)] relative overflow-hidden">
                    {/* Subtle Shimmer Overlay */}
                    <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/[0.01] to-transparent pointer-events-none" />

                    {/* BRANDING SECTION */}
                    <div className="text-center mb-12 space-y-6">
                        <motion.div
                            initial={{ rotate: -10, opacity: 0 }}
                            animate={{ rotate: 0, opacity: 1 }}
                            transition={{ delay: 0.2, duration: 0.8 }}
                            className="inline-flex relative mx-auto"
                        >
                            <div className="w-20 h-20 rounded-[2rem] bg-gradient-to-br from-primary via-secondary to-accent p-[1px] shadow-[0_0_40px_rgba(0,225,255,0.2)]">
                                <div className="w-full h-full rounded-[2rem] bg-[#030612] flex items-center justify-center backdrop-blur-3xl">
                                    <Shield className="w-10 h-10 text-white" />
                                </div>
                            </div>
                            <motion.div
                                animate={{ scale: [1, 1.2, 1], opacity: [0.5, 1, 0.5] }}
                                transition={{ duration: 3, repeat: Infinity }}
                                className="absolute -top-1 -right-1"
                            >
                                <Sparkles className="w-5 h-5 text-primary" />
                            </motion.div>
                        </motion.div>

                        <div className="space-y-1">
                            <h1 className="text-5xl font-extrabold tracking-tighter text-white font-outfit uppercase">
                                LENS<span className="text-luxury-gradient">.</span>
                            </h1>
                            <p className="text-slate-400 font-medium tracking-[0.3em] text-[10px] uppercase opacity-70">
                                The Sovereign Productivity Suite
                            </p>
                        </div>
                    </div>

                    {/* FORGOT PASSWORD PANEL */}
                    <AnimatePresence>
                        {forgotMode && (
                            <motion.div
                                initial={{ opacity: 0, y: -10 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -10 }}
                                className="mb-8 p-5 rounded-2xl bg-primary/10 border border-primary/20 space-y-4"
                            >
                                <div className="flex items-center gap-3 text-primary">
                                    <KeyRound className="w-5 h-5 shrink-0" />
                                    <span className="text-sm font-bold">Reset your password</span>
                                </div>
                                {forgotState === 'sent' ? (
                                    <>
                                        <p className="text-xs text-primary/70 leading-relaxed">
                                            If that email is registered, a reset link has been sent. Check your inbox.
                                        </p>
                                        <button
                                            type="button"
                                            onClick={() => { setForgotMode(false); setForgotState('idle'); setForgotEmail(''); }}
                                            className="block text-[10px] text-primary/50 hover:text-primary uppercase tracking-widest transition-colors"
                                        >
                                            Back to login
                                        </button>
                                    </>
                                ) : (
                                    <form onSubmit={handleForgotSubmit} className="space-y-3">
                                        <p className="text-xs text-primary/70 leading-relaxed">
                                            Enter your account email and we'll send a reset link (valid for 1 hour).
                                        </p>
                                        <input
                                            type="email"
                                            placeholder="name@enterprise.com"
                                            className="glass-input h-12 px-4 text-sm w-full"
                                            value={forgotEmail}
                                            onChange={(e) => setForgotEmail(e.target.value)}
                                            required
                                        />
                                        <div className="flex items-center gap-3">
                                            <button
                                                type="submit"
                                                disabled={forgotState === 'sending'}
                                                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary/20 hover:bg-primary/30 text-primary text-xs font-black uppercase tracking-widest transition-all disabled:opacity-50"
                                            >
                                                {forgotState === 'sending' ? 'Sending…' : 'Send Reset Link'}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => { setForgotMode(false); setForgotState('idle'); setForgotEmail(''); }}
                                                className="text-[10px] text-primary/40 hover:text-primary/70 uppercase tracking-widest transition-colors"
                                            >
                                                Cancel
                                            </button>
                                        </div>
                                    </form>
                                )}
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {/* EMAIL NOT VERIFIED PANEL */}
                    <AnimatePresence>
                        {unverifiedEmail && (
                            <motion.div
                                initial={{ opacity: 0, y: -10 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -10 }}
                                className="mb-8 p-5 rounded-2xl bg-amber-500/10 border border-amber-500/20 space-y-3"
                            >
                                <div className="flex items-center gap-3 text-amber-300">
                                    <MailWarning className="w-5 h-5 shrink-0" />
                                    <span className="text-sm font-bold">Email not verified</span>
                                </div>
                                <p className="text-xs text-amber-200/70 leading-relaxed">
                                    Your account requires email verification before you can sign in.
                                    Check your inbox at <span className="font-bold text-amber-300">{unverifiedEmail}</span> or request a new link.
                                </p>
                                <button
                                    type="button"
                                    onClick={handleResend}
                                    disabled={resendState !== 'idle'}
                                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-xs font-black uppercase tracking-widest transition-all disabled:opacity-50 disabled:cursor-default"
                                >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    {resendState === 'idle' && 'Resend verification email'}
                                    {resendState === 'sending' && 'Sending…'}
                                    {resendState === 'sent' && 'Link sent — check your inbox'}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setUnverifiedEmail(null); setResendState('idle'); }}
                                    className="block text-[10px] text-amber-500/50 hover:text-amber-400 uppercase tracking-widest transition-colors"
                                >
                                    Back to login
                                </button>
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {/* ERROR MESSAGE */}
                    <AnimatePresence>
                        {error && !unverifiedEmail && (
                            <motion.div
                                initial={{ opacity: 0, y: -10 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -10 }}
                                className="mb-8 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center gap-3 text-rose-400 text-sm font-bold"
                            >
                                <AlertCircle className="w-5 h-5 shrink-0" />
                                <span>{error}</span>
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {/* FORM SECTION — hidden while showing unverified or forgot-password panel */}
                    <form onSubmit={handleLogin} className={cn("space-y-8", (unverifiedEmail || forgotMode) && "hidden")}>
                        <div className="space-y-2 group">
                            <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-[0.2em] group-focus-within:text-primary transition-colors">
                                Digital Identity
                            </label>
                            <div className="relative">
                                <Mail className="absolute left-6 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500 group-focus-within:text-white transition-colors" />
                                <input
                                    type="email"
                                    placeholder="name@enterprise.com"
                                    className="glass-input pl-16 pr-6 h-[72px] text-lg font-medium"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    required
                                />
                            </div>
                        </div>

                        <div className="space-y-2 group">
                            <div className="flex justify-between items-center px-4">
                                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em] group-focus-within:text-primary transition-colors">
                                    Security Pass
                                </label>
                                <button
                                    type="button"
                                    onClick={() => { setForgotMode(true); setForgotEmail(email); setForgotState('idle'); }}
                                    className="text-[10px] font-bold text-primary/60 hover:text-primary transition-colors tracking-widest uppercase"
                                >
                                    Forgot?
                                </button>
                            </div>
                            <div className="relative">
                                <Lock className="absolute left-6 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500 group-focus-within:text-white transition-colors" />
                                <input
                                    type="password"
                                    placeholder="••••••••••••"
                                    className="glass-input pl-16 pr-6 h-[72px] text-lg tracking-[0.3em]"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    required
                                />
                            </div>
                        </div>

                        <button
                            type="submit"
                            disabled={isLoading}
                            className={cn(
                                "w-full btn-luxury h-[72px] text-xl tracking-widest group shadow-[0_20px_40px_-10px_rgba(0,0,0,0.5)]",
                                isLoading && "opacity-80 cursor-wait"
                            )}
                        >
                            {isLoading ? (
                                <div className="w-6 h-6 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                            ) : (
                                <div className="flex items-center gap-3">
                                    <Fingerprint className="w-6 h-6 opacity-60 group-hover:opacity-100 transition-opacity" />
                                    <span className="font-bold uppercase tracking-[0.2em]">Authorize</span>
                                    <ArrowRight className="w-5 h-5 group-hover:translate-x-2 transition-transform duration-500" />
                                </div>
                            )}
                        </button>
                    </form>

                    <div className="mt-8 text-center">
                        <p className="text-slate-500 text-xs font-medium">
                            New to the system?{' '}
                            <Link to="/register" className="text-primary/80 hover:text-primary transition-colors hover:underline underline-offset-4 font-bold uppercase tracking-widest text-[10px]">
                                Create Sovereign ID
                            </Link>
                        </p>
                    </div>

                    <div className="mt-12 text-center group">
                        <p className="text-slate-500 text-[11px] font-medium tracking-wide">
                            Secure Cloud Access Protocol v2.4
                        </p>
                        <div className="mt-2 text-[10px] text-slate-600 italic">
                            Reserved for authorized personnel only
                        </div>
                    </div>
                </div>

                {/* Floating Decorative Bar */}
                <div className="absolute -bottom-6 left-1/2 -translate-x-1/2 w-24 h-1 bg-gradient-to-r from-transparent via-primary/30 to-transparent rounded-full blur-sm" />
            </motion.div>
        </div>
    );
};

function getLoginRedirect(state: unknown) {
    if (!state || typeof state !== 'object' || !('from' in state)) return '/';
    const from = (state as { from?: { pathname?: unknown; search?: unknown } }).from;
    if (!from || typeof from.pathname !== 'string') return '/';
    const search = typeof from.search === 'string' ? from.search : '';
    return `${from.pathname}${search}`;
}

export default LoginPage;
