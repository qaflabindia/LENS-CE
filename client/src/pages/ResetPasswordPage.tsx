import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Shield, Lock, Sparkles, AlertCircle, CheckCircle } from 'lucide-react';
import { cn } from '../lib/utils';
import api from '../lib/api';

const ResetPasswordPage: React.FC = () => {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const token = searchParams.get('token') ?? '';

    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [done, setDone] = useState(false);

    useEffect(() => {
        if (!token) setError('Invalid or missing reset token. Request a new link.');
    }, [token]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);

        if (password.length < 8) {
            setError('Password must be at least 8 characters.');
            return;
        }
        if (password !== confirm) {
            setError('Passwords do not match.');
            return;
        }

        setIsLoading(true);
        try {
            await api.post('/auth/reset-password', { token, password });
            setDone(true);
            setTimeout(() => navigate('/login'), 3000);
        } catch (err: any) {
            setError(err.response?.data?.message ?? 'Something went wrong. Request a new link.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="min-h-screen w-full flex items-center justify-center p-6 bg-[#030612] relative overflow-hidden">
            <div className="absolute top-[-20%] left-[-10%] w-[1000px] h-[1000px] bg-primary/10 rounded-full blur-[160px] animate-pulse pointer-events-none" />
            <div className="absolute bottom-[-20%] right-[-10%] w-[800px] h-[800px] bg-secondary/10 rounded-full blur-[140px] animate-pulse pointer-events-none" style={{ animationDelay: '3s' }} />
            <div className="absolute inset-0 bg-[linear-gradient(to_right,#ffffff05_1px,transparent_1px),linear-gradient(to_bottom,#ffffff05_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)]" />

            <motion.div
                initial={{ opacity: 0, scale: 0.98, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
                className="w-full max-w-[480px] relative z-20"
            >
                <div className="glass-card p-12 border-white/[0.05] shadow-[0_50px_100px_-20px_rgba(0,0,0,0.7)] relative overflow-hidden">
                    <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/[0.01] to-transparent pointer-events-none" />

                    <div className="text-center mb-10 space-y-6">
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
                                Set New Password
                            </p>
                        </div>
                    </div>

                    {done ? (
                        <motion.div
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            className="p-6 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex flex-col items-center gap-4 text-center"
                        >
                            <CheckCircle className="w-10 h-10 text-emerald-400" />
                            <p className="text-emerald-300 font-bold text-sm">Password updated successfully.</p>
                            <p className="text-emerald-200/60 text-xs">Redirecting you to login…</p>
                        </motion.div>
                    ) : (
                        <>
                            {error && (
                                <motion.div
                                    initial={{ opacity: 0, y: -10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    className="mb-8 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center gap-3 text-rose-400 text-sm font-bold"
                                >
                                    <AlertCircle className="w-5 h-5 shrink-0" />
                                    <span>{error}</span>
                                </motion.div>
                            )}

                            <form onSubmit={handleSubmit} className="space-y-6">
                                <div className="space-y-2 group">
                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-[0.2em] group-focus-within:text-primary transition-colors">
                                        New Password
                                    </label>
                                    <div className="relative">
                                        <Lock className="absolute left-6 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500 group-focus-within:text-white transition-colors" />
                                        <input
                                            type="password"
                                            placeholder="Min 8 characters"
                                            className="glass-input pl-16 pr-6 h-[72px] text-lg tracking-[0.3em]"
                                            value={password}
                                            onChange={(e) => setPassword(e.target.value)}
                                            required
                                            minLength={8}
                                            disabled={!token}
                                        />
                                    </div>
                                </div>

                                <div className="space-y-2 group">
                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-[0.2em] group-focus-within:text-primary transition-colors">
                                        Confirm Password
                                    </label>
                                    <div className="relative">
                                        <Lock className="absolute left-6 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500 group-focus-within:text-white transition-colors" />
                                        <input
                                            type="password"
                                            placeholder="Repeat password"
                                            className="glass-input pl-16 pr-6 h-[72px] text-lg tracking-[0.3em]"
                                            value={confirm}
                                            onChange={(e) => setConfirm(e.target.value)}
                                            required
                                            disabled={!token}
                                        />
                                    </div>
                                </div>

                                <button
                                    type="submit"
                                    disabled={isLoading || !token}
                                    className={cn(
                                        'w-full btn-luxury h-[72px] text-xl tracking-widest shadow-[0_20px_40px_-10px_rgba(0,0,0,0.5)]',
                                        (isLoading || !token) && 'opacity-80 cursor-wait',
                                    )}
                                >
                                    {isLoading ? (
                                        <div className="w-6 h-6 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                                    ) : (
                                        <span className="font-bold uppercase tracking-[0.2em]">Update Password</span>
                                    )}
                                </button>
                            </form>
                        </>
                    )}

                    <div className="mt-8 text-center">
                        <Link to="/login" className="text-primary/60 hover:text-primary transition-colors text-[10px] font-bold uppercase tracking-widest">
                            Back to Login
                        </Link>
                    </div>
                </div>
            </motion.div>
        </div>
    );
};

export default ResetPasswordPage;
