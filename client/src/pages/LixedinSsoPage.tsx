import React from 'react';
import { Loader2, Network } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../lib/api';
import { useAuthStore } from '../store/authStore';

const LIXEDIN_UI_URL = import.meta.env.VITE_LIXEDIN_UI_URL?.replace(/\/+$/, '') ?? 'http://localhost:4002';

const useAuthHydrated = () => {
    const [hydrated, setHydrated] = React.useState(() => useAuthStore.persist.hasHydrated());

    React.useEffect(() => {
        if (useAuthStore.persist.hasHydrated()) {
            setHydrated(true);
            return undefined;
        }
        return useAuthStore.persist.onFinishHydration(() => setHydrated(true));
    }, []);

    return hydrated;
};

function lixedinUrl(rawValue: string | null, fallbackPath: string) {
    const fallback = new URL(fallbackPath, LIXEDIN_UI_URL);
    if (!rawValue) return fallback;
    try {
        const candidate = new URL(rawValue, LIXEDIN_UI_URL);
        if (candidate.origin === fallback.origin) return candidate;
    } catch {
        return fallback;
    }
    return fallback;
}

export default function LixedinSsoPage() {
    const location = useLocation();
    const navigate = useNavigate();
    const authHydrated = useAuthHydrated();
    const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
    const user = useAuthStore((state) => state.user);
    const handledRef = React.useRef<string | null>(null);
    const [error, setError] = React.useState<string | null>(null);

    React.useEffect(() => {
        if (!authHydrated) return;
        if (handledRef.current === location.search) return;
        handledRef.current = location.search;

        const params = new URLSearchParams(location.search);
        const prompt = params.get('prompt') === 'none' ? 'none' : 'login';
        const returnTo = lixedinUrl(params.get('returnTo'), '/sso?next=/');
        const fallback = lixedinUrl(params.get('fallback'), '/sign-in');

        if (!isAuthenticated) {
            if (prompt === 'none') {
                fallback.searchParams.set('lensSso', 'required');
                window.location.replace(fallback.toString());
                return;
            }
            navigate(`/login?from=${encodeURIComponent(location.pathname + location.search)}`, { replace: true });
            return;
        }

        if (user?.verificationRequired !== false && !user?.emailVerified) {
            navigate('/verify-pending', { replace: true });
            return;
        }

        let cancelled = false;
        setError(null);
        api.post<{ data: { token: string } }>('/lix/auth/sso-token')
            .then((res) => {
                if (cancelled) return;
                returnTo.hash = new URLSearchParams({ token: res.data.data.token }).toString();
                window.location.replace(returnTo.toString());
            })
            .catch(() => {
                if (!cancelled) setError('LixedIn sign-in handoff failed. Please try again.');
            });

        return () => {
            cancelled = true;
            handledRef.current = null;
        };
    }, [authHydrated, isAuthenticated, location, navigate, user]);

    return (
        <div className="flex min-h-screen items-center justify-center bg-[#030612] px-6 text-white">
            <div className="glass-card flex w-full max-w-sm flex-col items-center gap-4 p-8 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                    {error ? <Network className="h-6 w-6" /> : <Loader2 className="h-6 w-6 animate-spin" />}
                </div>
                <h1 className="text-lg font-black">LixedIn sign in</h1>
                <p className="text-sm font-semibold text-slate-400">
                    {error ?? 'Completing secure LENS handoff...'}
                </p>
            </div>
        </div>
    );
}
