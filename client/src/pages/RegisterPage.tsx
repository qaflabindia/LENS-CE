import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
    Mail, Lock, ArrowRight, UserPlus, AlertCircle, Building,
    UserCircle, Smartphone, Plus, X, Globe, ShieldCheck,
    EyeOff, CheckCircle,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useAuthStore } from '../store/authStore';
import type { UserRole } from '../store/authStore';
import api from '../lib/api';
import { TermsPage, TERMS_VERSION } from './TermsPage';
import UpgradeModal from '../components/UpgradeModal';

interface Org {
    id: string;
    name: string;
}

interface SeatLimitError {
    orgId: string;
    currentCount: number;
    limit: number;
}

const RegisterPage: React.FC = () => {
    const navigate = useNavigate();
    const setAuth = useAuthStore((state) => state.setAuth);

    // Step 0 = T&C, Step 1 = registration form
    const [step, setStep] = useState<0 | 1>(0);
    // Within step 1: 'form' collects details, 'otp' verifies the new-Hub admin email
    const [phase, setPhase] = useState<'form' | 'otp'>('form');

    const [organizations, setOrganizations] = useState<Org[]>([]);

    const [formData, setFormData] = useState({
        firstName: '',
        lastName: '',
        email: '',
        phone: '',
        password: '',
        orgId: '',
        role: 'ADMIN' as UserRole,
    });

    const [isLoading, setIsLoading] = useState(false);
    const [error, setError]         = useState<string | null>(null);
    const [seatError, setSeatError] = useState<SeatLimitError | null>(null);
    const [privacyAcknowledged, setPrivacyAcknowledged] = useState(false);

    // New-Hub mode: when on, the Hub is created only after email OTP verification.
    const [createHubMode, setCreateHubMode] = useState(false);
    const [hubName, setHubName]             = useState('');
    const [hubDomain, setHubDomain]         = useState('');

    // OTP phase state
    const [otp, setOtp]                 = useState('');
    const [isVerifying, setIsVerifying] = useState(false);
    const [otpError, setOtpError]       = useState<string | null>(null);
    const [otpNotice, setOtpNotice]     = useState<string | null>(null);

    const fetchOrganizations = async () => {
        try {
            const response = await api.get('/organizations/public');
            const orgs = Array.isArray(response.data.data) ? response.data.data : [];
            setOrganizations(orgs);
        } catch {
            /* non-fatal */
        }
    };

    useEffect(() => { fetchOrganizations(); }, []);

    const handleRegister = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        setError(null);
        setSeatError(null);

        try {
            if (createHubMode) {
                // New Hub — nothing is persisted until the OTP is verified.
                if (!hubName.trim()) { setError('Hub name is required.'); setIsLoading(false); return; }
                await api.post('/auth/signup/initiate', {
                    firstName: formData.firstName,
                    lastName:  formData.lastName,
                    email:     formData.email,
                    phone:     formData.phone.trim() || undefined,
                    password:  formData.password,
                    hubName:   hubName.trim(),
                    hubDomain: hubDomain.trim() || undefined,
                    termsVersion: TERMS_VERSION,
                    privacyAcknowledged,
                });
                setOtp('');
                setOtpError(null);
                setOtpNotice(`We sent a 6-digit code to ${formData.email}. Enter it to create your Hub.`);
                setPhase('otp');
            } else {
                // Joining an existing Hub — unchanged flow.
                if (!formData.orgId) { setError('Please select or create a Hub before registering.'); setIsLoading(false); return; }
                const payload = {
                    ...formData,
                    phone: formData.phone.trim() || undefined,
                    termsVersion: TERMS_VERSION,
                    privacyAcknowledged,
                };
                const response = await api.post('/auth/register', payload);
                const { user, tokens } = response.data.data;
                setAuth(user, tokens.accessToken, tokens.refreshToken);
                navigate(user.emailVerified || user.phoneVerified ? '/' : '/verify-pending');
            }
        } catch (err: any) {
            const data = err.response?.data;
            if (err.response?.status === 402 && data?.requiresUpgrade) {
                setSeatError({
                    orgId:        formData.orgId,
                    currentCount: data.currentCount ?? 0,
                    limit:        data.limit ?? 10,
                });
            } else {
                setError(data?.message || 'Registration failed. Try again.');
            }
        } finally {
            setIsLoading(false);
        }
    };

    const handleVerifyOtp = async (e: React.FormEvent) => {
        e.preventDefault();
        if (otp.trim().length < 6) { setOtpError('Enter the 6-digit code.'); return; }
        setIsVerifying(true);
        setOtpError(null);
        try {
            const response = await api.post('/auth/signup/verify', { email: formData.email, otp: otp.trim() });
            const { user, tokens } = response.data.data;
            setAuth(user, tokens.accessToken, tokens.refreshToken);
            navigate('/');
        } catch (err: any) {
            setOtpError(err.response?.data?.message || 'Verification failed. Try again.');
        } finally {
            setIsVerifying(false);
        }
    };

    const handleResendOtp = async () => {
        setOtpError(null);
        setOtpNotice(null);
        try {
            await api.post('/auth/signup/resend', { email: formData.email });
            setOtpNotice(`A new code was sent to ${formData.email}.`);
        } catch (err: any) {
            setOtpError(err.response?.data?.message || 'Could not resend the code. Try again.');
        }
    };

    // Step 0 — Terms page
    if (step === 0) {
        return <TermsPage onAccept={() => setStep(1)} />;
    }

    // Step 1 / OTP phase — verify the new-Hub admin email before the Hub is created
    if (phase === 'otp') {
        return (
            <div className="min-h-screen w-full flex items-center justify-center p-6 bg-[#030612] relative overflow-hidden py-20">
                <div className="absolute top-[-10%] right-[-5%] w-[800px] h-[800px] bg-primary/10 rounded-full blur-[160px] animate-pulse pointer-events-none" />
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="w-full max-w-[480px] relative z-20"
                >
                    <div className="glass-card p-12 border-white/[0.05] shadow-[0_50px_100px_-20px_rgba(0,0,0,0.7)]">
                        <div className="text-center mb-8">
                            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-primary/10 border border-primary/30 mb-5">
                                <ShieldCheck className="w-7 h-7 text-primary" />
                            </div>
                            <h1 className="text-3xl font-extrabold tracking-tighter text-white font-outfit uppercase mb-2">
                                Verify <span className="text-luxury-gradient">Email</span>
                            </h1>
                            <p className="text-slate-400 text-sm font-medium tracking-wide">
                                "{hubName.trim()}" is created only after you confirm this code.
                            </p>
                        </div>

                        {otpNotice && (
                            <div className="mb-6 p-4 rounded-2xl bg-primary/10 border border-primary/20 text-primary text-xs font-bold">
                                {otpNotice}
                            </div>
                        )}
                        {otpError && (
                            <div className="mb-6 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center gap-3 text-rose-400 text-sm font-bold">
                                <AlertCircle className="w-5 h-5 text-rose-500 shrink-0" />
                                <span>{otpError}</span>
                            </div>
                        )}

                        <form onSubmit={handleVerifyOtp} className="space-y-6">
                            <input
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                autoFocus
                                required
                                placeholder="••••••"
                                className="glass-input h-16 text-center text-2xl font-bold tracking-[0.5em]"
                                value={otp}
                                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                            />
                            <button
                                type="submit"
                                disabled={isVerifying || otp.trim().length < 6}
                                className={cn(
                                    'w-full btn-luxury h-16 text-lg tracking-widest',
                                    (isVerifying || otp.trim().length < 6) && 'opacity-80 cursor-not-allowed',
                                )}
                            >
                                {isVerifying ? (
                                    <div className="w-5 h-5 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                                ) : (
                                    <div className="flex items-center gap-3 font-bold uppercase tracking-[0.2em]">
                                        <span>Create Hub</span>
                                        <ArrowRight className="w-4 h-4" />
                                    </div>
                                )}
                            </button>
                        </form>

                        <div className="mt-6 flex items-center justify-between text-[10px] font-bold uppercase tracking-widest">
                            <button
                                type="button"
                                onClick={() => { setPhase('form'); setError(null); }}
                                className="text-slate-500 hover:text-slate-300 transition-colors"
                            >
                                ← Wrong email
                            </button>
                            <button
                                type="button"
                                onClick={handleResendOtp}
                                className="text-primary/80 hover:text-primary transition-colors"
                            >
                                Resend code
                            </button>
                        </div>
                    </div>
                </motion.div>
            </div>
        );
    }

    // Step 1 — Registration form
    return (
        <>
            <div className="min-h-screen w-full flex items-center justify-center p-6 bg-[#030612] relative overflow-hidden py-20">
                <div className="absolute top-[-10%] right-[-5%] w-[800px] h-[800px] bg-primary/10 rounded-full blur-[160px] animate-pulse pointer-events-none" />
                <div className="absolute bottom-[-10%] left-[-5%] w-[800px] h-[800px] bg-secondary/10 rounded-full blur-[140px] animate-pulse pointer-events-none" style={{ animationDelay: '3s' }} />

                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="w-full max-w-[640px] relative z-20"
                >
                    <div className="glass-card p-12 border-white/[0.05] shadow-[0_50px_100px_-20px_rgba(0,0,0,0.7)]">

                        <div className="text-center mb-10">
                            <h1 className="text-4xl font-extrabold tracking-tighter text-white font-outfit uppercase mb-2">
                                Join the <span className="text-luxury-gradient">Sovereign.</span>
                            </h1>
                            <p className="text-slate-400 text-sm font-medium tracking-wide">
                                Register into an existing Hub or initialize a new one.
                            </p>
                        </div>

                        {error && (
                            <motion.div
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: 'auto' }}
                                className="mb-8 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center gap-3 text-rose-400 text-sm font-bold"
                            >
                                <AlertCircle className="w-5 h-5 text-rose-500 shrink-0" />
                                <span>{error}</span>
                            </motion.div>
                        )}

                        <form onSubmit={handleRegister} className="space-y-8">
                            {/* NAME FIELDS */}
                            <div className="grid grid-cols-2 gap-6">
                                <div className="space-y-2">
                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-[0.2em]">First Name</label>
                                    <div className="relative">
                                        <UserCircle className="absolute left-5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                                        <input
                                            type="text"
                                            required
                                            className="glass-input pl-14 h-14 text-sm font-medium"
                                            placeholder="First Name"
                                            value={formData.firstName}
                                            onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                                        />
                                    </div>
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-[0.2em]">Last Name</label>
                                    <input
                                        type="text"
                                        required
                                        className="glass-input h-14 text-sm font-medium"
                                        placeholder="Last Name"
                                        value={formData.lastName}
                                        onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                                    />
                                </div>
                            </div>

                            {/* HUB SELECTION */}
                            <div className="space-y-2">
                                <div className="flex items-center justify-between ml-1 mr-1">
                                    <label className="text-[10px] font-bold text-slate-500 ml-3 uppercase tracking-[0.2em]">Verified Hub</label>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setCreateHubMode((v) => !v);
                                            setError(null);
                                            setFormData((prev) => ({ ...prev, orgId: '' }));
                                        }}
                                        className={cn(
                                            'flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[9px] font-black uppercase tracking-[0.18em] transition-all',
                                            createHubMode
                                                ? 'border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20'
                                                : 'border-primary/30 bg-primary/10 text-primary hover:bg-primary/20',
                                        )}
                                    >
                                        {createHubMode
                                            ? <><X className="w-3 h-3" /> Cancel</>
                                            : <><Plus className="w-3 h-3" /> New Hub</>
                                        }
                                    </button>
                                </div>

                                {!createHubMode && (
                                    <div className="relative">
                                        <Building className="absolute left-5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                                        <select
                                            className="glass-input pl-14 h-14 text-sm font-medium appearance-none cursor-pointer"
                                            value={formData.orgId}
                                            onChange={(e) => setFormData({ ...formData, orgId: e.target.value })}
                                        >
                                            <option value="" disabled className="bg-[#030612]">Select a Hub</option>
                                            {organizations.map(org => (
                                                <option key={org.id} value={org.id} className="bg-[#030612]">{org.name}</option>
                                            ))}
                                        </select>
                                        <div className="absolute right-5 top-1/2 -translate-y-1/2 pointer-events-none">
                                            <ArrowRight className="w-4 h-4 text-slate-500 rotate-90" />
                                        </div>
                                    </div>
                                )}

                                <AnimatePresence>
                                    {createHubMode && (
                                        <motion.div
                                            initial={{ opacity: 0, height: 0 }}
                                            animate={{ opacity: 1, height: 'auto' }}
                                            exit={{ opacity: 0, height: 0 }}
                                            transition={{ duration: 0.2 }}
                                            className="overflow-hidden"
                                        >
                                            <div className="mt-2 p-5 rounded-2xl border border-primary/20 bg-primary/5 space-y-4">
                                                <p className="text-[9px] font-black uppercase tracking-[0.22em] text-primary">Initialize New Hub</p>

                                                <div className="space-y-1">
                                                    <label className="text-[9px] font-bold text-slate-500 ml-3 uppercase tracking-[0.18em]">Hub Name <span className="text-rose-400">*</span></label>
                                                    <div className="relative">
                                                        <Building className="absolute left-4 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                                                        <input
                                                            type="text"
                                                            className="glass-input pl-12 h-12 text-sm font-medium"
                                                            placeholder="Acme Corp"
                                                            value={hubName}
                                                            onChange={(e) => setHubName(e.target.value)}
                                                        />
                                                    </div>
                                                </div>

                                                <div className="space-y-1">
                                                    <label className="text-[9px] font-bold text-slate-500 ml-3 uppercase tracking-[0.18em]">Domain <span className="text-slate-600 normal-case font-normal">(optional)</span></label>
                                                    <div className="relative">
                                                        <Globe className="absolute left-4 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                                                        <input
                                                            type="text"
                                                            className="glass-input pl-12 h-12 text-sm font-medium"
                                                            placeholder="acme.com"
                                                            value={hubDomain}
                                                            onChange={(e) => setHubDomain(e.target.value)}
                                                        />
                                                    </div>
                                                </div>

                                                <p className="text-[8px] text-slate-600 italic leading-relaxed">
                                                    New Hubs enter a 7-day trial. The Hub is created only after you verify your email with a one-time code. Provider API keys can be configured post-login.
                                                </p>
                                            </div>
                                        </motion.div>
                                    )}
                                </AnimatePresence>
                            </div>

                            {/* EMAIL, PHONE & PASSWORD */}
                            <div className="space-y-6">
                                <div className="space-y-2 group">
                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-[0.2em]">Email Address</label>
                                    <div className="relative">
                                        <Mail className="absolute left-5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                                        <input
                                            type="email"
                                            required
                                            placeholder="name@hub.com"
                                            className="glass-input pl-14 h-14 text-sm font-medium"
                                            value={formData.email}
                                            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                        />
                                    </div>
                                </div>

                                <div className="space-y-2 group">
                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-[0.2em]">
                                        Mobile Number <span className="text-slate-600 normal-case font-normal">(for SMS OTP)</span>
                                    </label>
                                    <div className="relative">
                                        <Smartphone className="absolute left-5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                                        <input
                                            type="tel"
                                            placeholder="+91 98765 43210"
                                            className="glass-input pl-14 h-14 text-sm font-medium"
                                            value={formData.phone}
                                            onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                                        />
                                    </div>
                                    <p className="text-[9px] text-slate-600 px-4 italic">Include country code. A one-time code is sent to your email to confirm ownership.</p>
                                </div>

                                <div className="space-y-2 group">
                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-[0.2em]">Security Key</label>
                                    <div className="relative">
                                        <Lock className="absolute left-5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                                        <input
                                            type="password"
                                            required
                                            placeholder="••••••••••••"
                                            className="glass-input pl-14 h-14 text-sm font-medium tracking-widest"
                                            value={formData.password}
                                            onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="rounded-xl border border-primary/30 bg-primary/10 p-5">
                                <div className="flex items-start gap-3">
                                    <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-white/[0.03]">
                                        {privacyAcknowledged ? (
                                            <CheckCircle className="h-4 w-4 text-emerald-400" />
                                        ) : (
                                            <EyeOff className="h-4 w-4 text-primary" />
                                        )}
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">
                                            App Privacy Acknowledgement
                                        </p>
                                        <p className="mt-2 text-xs font-medium leading-relaxed text-slate-400">
                                            LENS uses Email Address, User ID, Product Interaction, and Other Usage Data only to create and secure your account, operate Hub features, maintain audit trails, support the service, and improve reliability. We do not use this data to track you across third-party apps or websites, sell it, or share it with advertising networks or data brokers for cross-context advertising.
                                        </p>
                                        <label className="mt-4 flex cursor-pointer items-start gap-3">
                                            <input
                                                type="checkbox"
                                                checked={privacyAcknowledged}
                                                onChange={(e) => setPrivacyAcknowledged(e.target.checked)}
                                                className="mt-0.5 h-4 w-4 rounded border-primary/30 bg-white/[0.03] text-primary focus:ring-primary/40"
                                            />
                                            <span className="text-xs font-semibold leading-relaxed text-slate-300">
                                                I acknowledge the App Privacy and No Tracking notice, including my rights to withdraw optional consent, request deletion, and terminate or cancel the contract subject to the Agreement.
                                            </span>
                                        </label>
                                        <Link to="/terms" className="mt-3 inline-flex text-[9px] font-black uppercase tracking-[0.18em] text-primary/80 transition-colors hover:text-primary">
                                            View Data Privacy Statement
                                        </Link>
                                    </div>
                                </div>
                            </div>

                            <button
                                type="submit"
                                disabled={isLoading || !privacyAcknowledged || (createHubMode ? !hubName.trim() : !formData.orgId)}
                                className={cn(
                                    'w-full btn-luxury h-16 text-lg tracking-widest mt-4',
                                    (isLoading || !privacyAcknowledged || (createHubMode ? !hubName.trim() : !formData.orgId)) && 'opacity-80 cursor-not-allowed',
                                )}
                            >
                                {isLoading ? (
                                    <div className="w-5 h-5 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                                ) : (
                                    <div className="flex items-center gap-3 font-bold uppercase tracking-[0.2em]">
                                        <UserPlus className="w-5 h-5" />
                                        <span>{createHubMode ? 'Verify & Create Hub' : 'Establish Identity'}</span>
                                        <ArrowRight className="w-4 h-4" />
                                    </div>
                                )}
                            </button>

                            <p className="text-center text-slate-500 text-xs font-medium">
                                Already part of a hub?{' '}
                                <Link to="/login" className="text-primary/80 hover:text-primary transition-colors hover:underline underline-offset-4 font-bold uppercase tracking-widest text-[10px]">
                                    Authorize Session
                                </Link>
                            </p>
                        </form>
                    </div>
                </motion.div>
            </div>

            {/* Seat-limit paywall modal */}
            {seatError && (
                <UpgradeModal
                    isOpen={!!seatError}
                    onClose={() => setSeatError(null)}
                    onSuccess={() => {
                        setSeatError(null);
                        // Retry registration after successful seat purchase
                        handleRegister({ preventDefault: () => {} } as React.FormEvent);
                    }}
                    orgId={seatError.orgId}
                    currentCount={seatError.currentCount}
                    limit={seatError.limit}
                    publicFlow
                />
            )}
        </>
    );
};

export default RegisterPage;
