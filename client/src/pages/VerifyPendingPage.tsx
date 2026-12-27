import React, { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldCheck, RotateCcw, LogOut, AlertCircle, CheckCircle2, Mail, Smartphone } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuthStore } from '../store/authStore';
import api, { API_BASE_URL } from '../lib/api';
import axios from 'axios';
import { cn } from '../lib/utils';

const OTP_LENGTH = 6;
type Channel = 'email' | 'phone';

const VerifyPendingPage: React.FC = () => {
    const navigate = useNavigate();
    const { user, logout, markEmailVerified, markPhoneVerified } = useAuthStore();
    const [channel, setChannel] = useState<Channel>('email');
    const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(''));
    const [verifyState, setVerifyState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
    const [errorMsg, setErrorMsg] = useState('');
    const [resendState, setResendState] = useState<'idle' | 'sending' | 'sent'>('idle');
    // SMS is on-demand — user explicitly requests OTP; email is auto-sent at registration
    const [smsRequested, setSmsRequested] = useState(false);
    const [smsRequestState, setSmsRequestState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
    const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

    if ((user?.emailVerified || user?.phoneVerified) || user?.verificationRequired === false) {
        navigate('/', { replace: true });
        return null;
    }

    const otp = digits.join('');

    const switchChannel = (next: Channel) => {
        setChannel(next);
        setDigits(Array(OTP_LENGTH).fill(''));
        setErrorMsg('');
        setVerifyState('idle');
        setResendState('idle');
        if (next === 'phone') {
            setSmsRequested(false);
            setSmsRequestState('idle');
        }
        setTimeout(() => inputRefs.current[0]?.focus(), 50);
    };

    const handleRequestSms = async () => {
        setSmsRequestState('sending');
        try {
            await api.post('/auth/request-phone-otp');
            setSmsRequested(true);
            setSmsRequestState('sent');
            setTimeout(() => inputRefs.current[0]?.focus(), 100);
        } catch (err: any) {
            setSmsRequestState('error');
            setErrorMsg(err.response?.data?.message ?? 'Could not send SMS. Check your mobile number is registered.');
        }
    };

    const focusNext = (index: number) => {
        if (index < OTP_LENGTH - 1) inputRefs.current[index + 1]?.focus();
    };

    const handleDigitChange = (index: number, value: string) => {
        const char = value.replace(/\D/g, '').slice(-1);
        const next = [...digits];
        next[index] = char;
        setDigits(next);
        setErrorMsg('');
        if (char) focusNext(index);
    };

    const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Backspace' && !digits[index] && index > 0) {
            inputRefs.current[index - 1]?.focus();
        }
    };

    const handlePaste = (e: React.ClipboardEvent) => {
        const text = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, OTP_LENGTH);
        if (!text) return;
        e.preventDefault();
        const next = Array(OTP_LENGTH).fill('');
        text.split('').forEach((ch, i) => { next[i] = ch; });
        setDigits(next);
        inputRefs.current[Math.min(text.length, OTP_LENGTH - 1)]?.focus();
    };

    const handleVerify = async () => {
        if (otp.length !== OTP_LENGTH) {
            setErrorMsg('Enter all 6 digits.');
            return;
        }
        setVerifyState('loading');
        setErrorMsg('');
        try {
            if (channel === 'email') {
                await api.post('/auth/verify-email-otp', { otp });
                markEmailVerified();
            } else {
                await api.post('/auth/verify-phone', { otp });
                markPhoneVerified();
            }
            setVerifyState('success');
            setTimeout(() => navigate('/'), 1200);
        } catch (err: any) {
            setErrorMsg(err.response?.data?.message ?? 'Verification failed. Try again.');
            setVerifyState('error');
        }
    };

    const handleResend = async () => {
        if (resendState !== 'idle') return;
        setResendState('sending');
        setDigits(Array(OTP_LENGTH).fill(''));
        setErrorMsg('');
        setVerifyState('idle');
        try {
            if (channel === 'email') {
                await api.post('/auth/resend-verification');
            } else {
                await api.post('/auth/request-phone-otp');
            }
        } catch {
            // silent — OTP was almost certainly sent
        } finally {
            setResendState('sent');
            setTimeout(() => setResendState('idle'), 30_000);
        }
    };

    const handleSignOut = async () => {
        const refreshToken = localStorage.getItem('refreshToken');
        try {
            if (refreshToken) await axios.post(`${API_BASE_URL}/auth/logout`, { refreshToken });
        } catch {
            // best-effort
        } finally {
            logout();
            navigate('/login');
        }
    };

    const successLabel = channel === 'email' ? 'Email Verified' : 'Mobile Verified';

    const hint = channel === 'email'
        ? <>We sent a 6-digit code to <span className="font-bold text-primary/80">{user?.email}</span>. Enter it below.</>
        : <>We sent a 6-digit SMS code to your registered mobile number. Enter it below.</>;

    const resendLabel = channel === 'email' ? 'Resend to email' : 'Resend SMS';
    const resendSentLabel = channel === 'email' ? 'New code sent — check your inbox' : 'New SMS sent';

    return (
        <div className="min-h-screen bg-[#030612] flex items-center justify-center p-6 relative overflow-hidden">
            <div className="absolute top-[-20%] left-[-10%] w-[800px] h-[800px] bg-primary/5 rounded-full blur-[160px] pointer-events-none" />
            <div className="absolute bottom-[-20%] right-[-10%] w-[600px] h-[600px] bg-secondary/5 rounded-full blur-[140px] pointer-events-none" />

            <motion.div
                initial={{ opacity: 0, scale: 0.98, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
                className="w-full max-w-md relative z-10"
            >
                <div className="bg-[#0a0f1e] border border-primary/20 rounded-[2rem] p-10 text-center space-y-8 shadow-2xl">
                    {/* Icon */}
                    <div className="flex justify-center">
                        <div className={cn(
                            "w-16 h-16 rounded-2xl flex items-center justify-center transition-all duration-500",
                            verifyState === 'success'
                                ? "bg-emerald-500/10 border border-emerald-500/20"
                                : "bg-primary/10 border border-primary/20"
                        )}>
                            {verifyState === 'success'
                                ? <CheckCircle2 className="w-8 h-8 text-emerald-400" />
                                : <ShieldCheck className="w-8 h-8 text-primary" />
                            }
                        </div>
                    </div>

                    {/* Heading */}
                    <div className="space-y-2">
                        <h1 className="text-2xl font-extrabold font-outfit tracking-tight uppercase text-slate-100">
                            {verifyState === 'success' ? successLabel : 'Verify Your Identity'}
                        </h1>
                        <p className="text-sm text-slate-400 leading-relaxed">
                            {verifyState === 'success'
                                ? 'Redirecting you in…'
                                : hint
                            }
                        </p>
                    </div>

                    {verifyState !== 'success' && (
                        <>
                            {/* Channel tabs */}
                            <div className="flex gap-3 p-1 bg-white/[0.03] rounded-xl border border-white/[0.06]">
                                <button
                                    type="button"
                                    onClick={() => switchChannel('email')}
                                    className={cn(
                                        "flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-xs font-bold uppercase tracking-widest transition-all",
                                        channel === 'email'
                                            ? "bg-primary/10 border border-primary/30 text-primary"
                                            : "text-slate-500 hover:text-slate-400"
                                    )}
                                >
                                    <Mail className="w-3.5 h-3.5" />
                                    Email OTP
                                </button>
                                <button
                                    type="button"
                                    onClick={() => switchChannel('phone')}
                                    className={cn(
                                        "flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-xs font-bold uppercase tracking-widest transition-all",
                                        channel === 'phone'
                                            ? "bg-primary/10 border border-primary/30 text-primary"
                                            : "text-slate-500 hover:text-slate-400"
                                    )}
                                >
                                    <Smartphone className="w-3.5 h-3.5" />
                                    SMS OTP
                                </button>
                            </div>

                            {/* SMS: show request prompt until OTP is sent */}
                            {channel === 'phone' && !smsRequested ? (
                                <div className="space-y-4 text-center">
                                    <p className="text-sm text-slate-400 leading-relaxed">
                                        We'll send a 6-digit code to your registered mobile number.
                                    </p>
                                    {smsRequestState === 'error' && errorMsg && (
                                        <motion.div
                                            initial={{ opacity: 0, y: -4 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            className="flex items-center justify-center gap-2 text-rose-400 text-xs font-bold"
                                        >
                                            <AlertCircle className="w-4 h-4 shrink-0" />
                                            <span>{errorMsg}</span>
                                        </motion.div>
                                    )}
                                    <button
                                        onClick={handleRequestSms}
                                        disabled={smsRequestState === 'sending'}
                                        className={cn(
                                            "w-full btn-luxury h-14 text-sm font-black uppercase tracking-[0.2em] transition-all",
                                            smsRequestState === 'sending' && "opacity-60 cursor-not-allowed"
                                        )}
                                    >
                                        {smsRequestState === 'sending'
                                            ? <div className="w-5 h-5 border-2 border-white/20 border-t-white rounded-full animate-spin mx-auto" />
                                            : 'Send SMS Code'
                                        }
                                    </button>
                                </div>
                            ) : (
                            /* OTP digit input — shown for email always, and for phone after OTP requested */
                            <AnimatePresence mode="wait">
                                <motion.div
                                    key={channel}
                                    initial={{ opacity: 0, y: 6 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -6 }}
                                    transition={{ duration: 0.2 }}
                                    className="flex justify-center gap-3"
                                    onPaste={handlePaste}
                                >
                                    {digits.map((d, i) => (
                                        <input
                                            key={i}
                                            ref={(el) => { inputRefs.current[i] = el; }}
                                            type="text"
                                            inputMode="numeric"
                                            maxLength={1}
                                            value={d}
                                            onChange={(e) => handleDigitChange(i, e.target.value)}
                                            onKeyDown={(e) => handleKeyDown(i, e)}
                                            className={cn(
                                                "w-12 h-14 text-center text-xl font-black rounded-xl border bg-white/[0.04] text-white caret-primary outline-none transition-all",
                                                verifyState === 'error' && !d
                                                    ? "border-rose-500/50 focus:border-rose-500"
                                                    : "border-white/10 focus:border-primary/60 focus:bg-primary/5"
                                            )}
                                        />
                                    ))}
                                </motion.div>
                            </AnimatePresence>
                            )}

                            {/* Error (for email channel or after SMS OTP is requested) */}
                            {errorMsg && (channel === 'email' || smsRequested) && (
                                <motion.div
                                    initial={{ opacity: 0, y: -4 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    className="flex items-center justify-center gap-2 text-rose-400 text-xs font-bold"
                                >
                                    <AlertCircle className="w-4 h-4 shrink-0" />
                                    <span>{errorMsg}</span>
                                </motion.div>
                            )}

                            {/* Verify + Resend — only once OTP entry is active */}
                            {(channel === 'email' || smsRequested) && (
                                <>
                                    <button
                                        onClick={handleVerify}
                                        disabled={verifyState === 'loading' || otp.length !== OTP_LENGTH}
                                        className={cn(
                                            "w-full btn-luxury h-14 text-sm font-black uppercase tracking-[0.2em] transition-all",
                                            (verifyState === 'loading' || otp.length !== OTP_LENGTH) && "opacity-60 cursor-not-allowed"
                                        )}
                                    >
                                        {verifyState === 'loading'
                                            ? <div className="w-5 h-5 border-2 border-white/20 border-t-white rounded-full animate-spin mx-auto" />
                                            : 'Confirm Identity'
                                        }
                                    </button>

                                    <button
                                        onClick={handleResend}
                                        disabled={resendState !== 'idle'}
                                        className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] text-slate-400 text-xs font-bold uppercase tracking-widest transition-all disabled:opacity-50 disabled:cursor-default"
                                    >
                                        <RotateCcw className="w-3.5 h-3.5" />
                                        {resendState === 'idle' && resendLabel}
                                        {resendState === 'sending' && 'Sending…'}
                                        {resendState === 'sent' && resendSentLabel}
                                    </button>
                                </>
                            )}
                        </>
                    )}

                    {/* Sign out */}
                    <button
                        onClick={handleSignOut}
                        className="inline-flex items-center gap-2 text-xs text-slate-600 hover:text-rose-400 transition-colors uppercase tracking-widest font-bold"
                    >
                        <LogOut className="w-3.5 h-3.5" />
                        Sign out
                    </button>

                    <p className="text-[10px] text-slate-700 uppercase tracking-widest">LENS Platform</p>
                </div>
            </motion.div>
        </div>
    );
};

export default VerifyPendingPage;
