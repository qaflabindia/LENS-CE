import React, { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { CheckCircle2, XCircle, Clock, Loader2, ArrowRight } from 'lucide-react';
import api from '../lib/api';
import { useAuthStore } from '../store/authStore';

type Status = 'loading' | 'ok' | 'expired' | 'invalid' | 'already_verified' | 'no_token';

const MESSAGES: Record<Status, { icon: React.ReactNode; title: string; body: string; accent: string }> = {
    loading:          { icon: <Loader2 className="w-10 h-10 animate-spin text-primary" />, title: 'Verifying…', body: 'Please wait while we confirm your email address.', accent: 'border-primary/20' },
    ok:               { icon: <CheckCircle2 className="w-10 h-10 text-emerald-400" />, title: 'Email Verified', body: 'Your email address is confirmed. You can now use all LENS features.', accent: 'border-emerald-500/20' },
    already_verified: { icon: <CheckCircle2 className="w-10 h-10 text-emerald-400" />, title: 'Already Verified', body: 'This email address was already confirmed.', accent: 'border-emerald-500/20' },
    expired:          { icon: <Clock className="w-10 h-10 text-amber-400" />, title: 'Link Expired', body: 'This verification link has expired (7-day limit). Log in and request a new one.', accent: 'border-amber-500/20' },
    invalid:          { icon: <XCircle className="w-10 h-10 text-rose-400" />, title: 'Invalid Link', body: 'This verification link is not recognised. It may have already been used.', accent: 'border-rose-500/20' },
    no_token:         { icon: <XCircle className="w-10 h-10 text-rose-400" />, title: 'Missing Token', body: 'No verification token was found in the link.', accent: 'border-rose-500/20' },
};

const VerifyEmailPage: React.FC = () => {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const [status, setStatus] = useState<Status>('loading');
    const markEmailVerified = useAuthStore((s) => s.markEmailVerified);
    const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

    useEffect(() => {
        // The server redirects here with ?status=<result>
        const serverStatus = searchParams.get('status') as Status | null;
        // Or we hold the raw token for a direct API call path
        const token = searchParams.get('token');

        if (serverStatus && serverStatus !== 'loading') {
            setStatus(MESSAGES[serverStatus] ? serverStatus : 'invalid');
            return;
        }

        if (!token) {
            setStatus('no_token');
            return;
        }

        api.get(`/auth/verify-email?token=${encodeURIComponent(token)}`)
            .then(() => setStatus('ok'))
            .catch((err) => {
                const msg: string = err.response?.data?.message ?? '';
                if (/expired/i.test(msg))         setStatus('expired');
                else if (/already/i.test(msg))    setStatus('already_verified');
                else                              setStatus('invalid');
            });
    }, [searchParams]);

    // Patch the in-memory store so VerifiedRoute unlocks immediately
    useEffect(() => {
        if ((status === 'ok' || status === 'already_verified') && isAuthenticated) {
            markEmailVerified();
        }
    }, [status, isAuthenticated, markEmailVerified]);

    const info = MESSAGES[status];

    return (
        <div className="min-h-screen bg-[#030612] flex items-center justify-center p-6">
            <div className={`w-full max-w-md bg-[#0a0f1e] border ${info.accent} rounded-[2rem] p-10 text-center space-y-6 shadow-2xl`}>
                <div className="flex justify-center">{info.icon}</div>

                <div className="space-y-2">
                    <h1 className="text-2xl font-extrabold font-outfit tracking-tight uppercase text-slate-100">
                        {info.title}
                    </h1>
                    <p className="text-sm text-slate-400 leading-relaxed">{info.body}</p>
                </div>

                {status !== 'loading' && (
                    <button
                        onClick={() => navigate((status === 'ok' || status === 'already_verified') && isAuthenticated ? '/' : '/login')}
                        className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-primary text-black font-black text-xs uppercase tracking-widest hover:bg-blue-400 transition-all active:scale-95"
                    >
                        {(status === 'ok' || status === 'already_verified') && isAuthenticated
                            ? 'Continue to Dashboard'
                            : 'Go to Login'}
                        <ArrowRight className="w-4 h-4" />
                    </button>
                )}

                <p className="text-[10px] text-slate-600 uppercase tracking-widest">LENS Platform</p>
            </div>
        </div>
    );
};

export default VerifyEmailPage;
