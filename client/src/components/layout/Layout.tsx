import React, { useState, useMemo, useEffect, useRef } from 'react';
import axios from 'axios';
import {
    Home,
    LayoutDashboard,
    Shield,
    BarChart3,
    Users,
    Building,
    Radio,
    LogOut,
    Menu,
    Search,
    User as UserIcon,
    Circle,
    Briefcase,
    MailWarning,
    X,
    BookOpen,
    Wrench,
    Moon,
    Sun,
    FolderTree,
    Network,
    ShieldAlert,
    ScrollText,
    LifeBuoy,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { rolesFor, type AppSurface } from '../../lib/roleAccess';
import { useRiskModuleEnabled } from '../../hooks/useRiskModule';
import { cn } from '../../lib/utils';
import NotificationCenter from '../NotificationCenter';
import api, { API_BASE_URL, scheduleProactiveRefresh } from '../../lib/api';
import { searchHelpTopics } from '../../lib/helpSearch';

interface LayoutProps {
    children: React.ReactNode;
}

interface TenantOption {
    id: string;
    name: string;
    domain?: string;
}

type ThemeMode = 'light' | 'dark';

const readInitialTheme = (): ThemeMode => {
    if (typeof window === 'undefined') {
        return 'light';
    }

    const stored = window.localStorage.getItem('lens-theme');
    return stored === 'dark' ? 'dark' : 'light';
};

const EmailVerificationBanner: React.FC = () => {
    const user = useAuthStore((s) => s.user);
    const [dismissed, setDismissed] = useState(false);
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState(false);

    if (!user || user.emailVerified || dismissed) return null;

    const resend = async () => {
        setSending(true);
        try {
            await api.post('/auth/resend-verification');
            setSent(true);
        } catch {
            // silent — user can try again
        } finally {
            setSending(false);
        }
    };

    return (
        <div className="mx-6 mt-2 mb-0 flex items-center gap-4 px-5 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs font-bold">
            <MailWarning className="w-4 h-4 shrink-0 text-amber-400" />
            <span className="flex-1">
                {sent
                    ? 'Verification email sent — check your inbox.'
                    : 'Your email address is not verified. Check your inbox or'}
                {!sent && (
                    <button
                        onClick={resend}
                        disabled={sending}
                        className="ml-1 underline underline-offset-2 hover:text-amber-100 transition-colors disabled:opacity-50"
                    >
                        {sending ? 'sending…' : 'resend the link.'}
                    </button>
                )}
            </span>
            <button onClick={() => setDismissed(true)} className="p-1 hover:text-amber-100 transition-colors">
                <X className="w-3.5 h-3.5" />
            </button>
        </div>
    );
};

const Layout: React.FC<LayoutProps> = ({ children }) => {
    const { user, logout, activeOrgId, setActiveOrgId, token } = useAuthStore();
    const navigate = useNavigate();
    const location = useLocation();
    const [isSidebarOpen, setIsSidebarOpen] = useState(true);
    const [isSigningOut, setIsSigningOut] = useState(false);
    const [tenants, setTenants] = useState<TenantOption[]>([]);
    const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
    const [helpQuery, setHelpQuery] = useState('');
    const [showHelpResults, setShowHelpResults] = useState(false);
    const helpResults = useMemo(() => searchHelpTopics(helpQuery), [helpQuery]);

    const goToHelpTopic = (topicId: string) => {
        setHelpQuery('');
        setShowHelpResults(false);
        navigate(`/help?topic=${topicId}`);
    };

    const submitHelpSearch = () => {
        if (helpResults.length > 0) {
            goToHelpTopic(helpResults[0].topic.id);
        } else if (helpQuery.trim()) {
            navigate(`/help?q=${encodeURIComponent(helpQuery.trim())}`);
            setShowHelpResults(false);
        }
    };

    const currentTenantId = activeOrgId || user?.orgId || '';
    const isSovereignAdmin = user?.role === 'SOVEREIGN_ADMIN';

    // One-time mount correction: if a sovereign admin has a stale tenant persisted
    // in localStorage (set by old buggy code), reset it to their SYSTEM home org.
    const sovereignResetDone = useRef(false);
    useEffect(() => {
        if (!isSovereignAdmin || !user || sovereignResetDone.current) return;
        sovereignResetDone.current = true;
        if (activeOrgId && activeOrgId !== user.orgId) {
            setActiveOrgId(user.orgId);
        }
    }, [isSovereignAdmin, user, activeOrgId, setActiveOrgId]);
    const isLightTheme = theme === 'light';

    useEffect(() => {
        document.documentElement.dataset.theme = theme;
        document.documentElement.classList.toggle('theme-light', isLightTheme);
        window.localStorage.setItem('lens-theme', theme);
    }, [theme, isLightTheme]);

    useEffect(() => {
        if (user?.id) {
            fetchCriticalNotifications();
        }
    }, [user?.id, currentTenantId]);

    useEffect(() => {
        if (!user?.id) return;
        const ping = () => api.post('/users/me/heartbeat').catch(() => {});
        ping();
        const interval = setInterval(ping, 2 * 60 * 1000);
        return () => clearInterval(interval);
    }, [user?.id]);

    useEffect(() => {
        if (token) scheduleProactiveRefresh(token);
    }, [token]);

    useEffect(() => {
        if (!user) {
            setTenants([]);
            return;
        }

        if (!activeOrgId) {
            setActiveOrgId(user.orgId);
        }

        if (!isSovereignAdmin) {
            if (activeOrgId && activeOrgId !== user.orgId) {
                setActiveOrgId(user.orgId);
            }
            setTenants([{ id: user.orgId, name: 'Current tenant' }]);
            return;
        }

        let cancelled = false;
        api.get('/organizations')
            .then((response) => {
                if (!cancelled) {
                    const nextTenants = Array.isArray(response.data.data) ? response.data.data : [];
                    setTenants(nextTenants);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setTenants([]);
                }
            });

        return () => {
            cancelled = true;
        };
    }, [user, activeOrgId, currentTenantId, isSovereignAdmin, setActiveOrgId]);

    const fetchCriticalNotifications = async () => {
        try {
            await api.get('/notifications');
            // We just fetch them to ensure we keep the sidebar badge or other indicators updated if they exist
            // No modal needed anymore.
        } catch (err) {
            console.error('Failed to fetch critical notifications');
        }
    };

    const handleSignOut = async () => {
        if (isSigningOut) {
            return;
        }
        setIsSigningOut(true);
        const refreshToken = localStorage.getItem('refreshToken');
        try {
            if (refreshToken) {
                await axios.post(`${API_BASE_URL}/auth/logout`, { refreshToken });
            }
        } catch {
            // Best-effort server logout; local auth state is always cleared.
        } finally {
            logout();
            navigate('/login');
            setIsSigningOut(false);
        }
    };

    const riskEnabled = useRiskModuleEnabled(user?.role);

    const menuItems = useMemo(() => {
        const currentRole = (user?.role || 'DOER').toUpperCase();
        const baseItems: Array<{ icon: typeof Home; label: string; path: string; surface: AppSurface }> = [
            { icon: LayoutDashboard, label: 'Dashboard', path: '/dashboard', surface: 'dashboard' },
            { icon: Home, label: 'Home', path: '/', surface: 'home' },
            { icon: Radio, label: 'Command Center', path: '/command-center', surface: 'commandCenter' },
            { icon: BarChart3, label: 'Insights', path: '/insights', surface: 'insights' },
            { icon: Users, label: 'Clusters', path: '/teams', surface: 'clusters' },
            { icon: Shield, label: 'Audit Queue', path: '/review-queue', surface: 'auditQueue' },
            { icon: ShieldAlert, label: 'Risk', path: '/risk', surface: 'risk' },
            { icon: Briefcase, label: 'Workforce', path: '/workforce', surface: 'workforce' },
            { icon: Network, label: 'Lixedin', path: '/exchange', surface: 'exchange' },
            { icon: BookOpen, label: 'Skills Hub', path: '/skills', surface: 'skills' },
            { icon: ScrollText, label: 'Policy Hub', path: '/policy-hub', surface: 'policies' },
            { icon: Wrench, label: 'Tools Hub', path: '/tools-hub', surface: 'tools' },
            { icon: FolderTree, label: 'Workspace', path: '/workspace', surface: 'workspace' },
            { icon: Building, label: 'Admin', path: '/admin', surface: 'admin' },
        ];
        return baseItems.filter(item =>
            rolesFor(item.surface).some(role => role === currentRole)
            && (item.surface !== 'risk' || riskEnabled)
        );
    }, [user?.role, riskEnabled]);

    return (
        <div className="relative flex h-[100dvh] w-full overflow-hidden bg-background text-text-primary selection:bg-primary/30">
            <div className="absolute top-[-10%] right-[-10%] w-[800px] h-[800px] bg-primary/5 rounded-full blur-[160px] pointer-events-none" />
            <div className="absolute bottom-[-10%] left-[-10%] w-[600px] h-[600px] bg-secondary/5 rounded-full blur-[140px] pointer-events-none" />

            <motion.aside
                animate={{ width: isSidebarOpen ? 280 : 80 }}
                className="glass-card m-6 mr-0 flex flex-col overflow-hidden relative z-30"
            >
                <div className="p-8 flex shrink-0 items-center gap-4">
                    <Shield className="w-8 h-8 text-primary shrink-0" />
                    <AnimatePresence>
                        {isSidebarOpen && (
                            <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-xl font-bold font-outfit uppercase tracking-tighter">
                                LENS<span className="text-primary">.</span>
                            </motion.span>
                        )}
                    </AnimatePresence>
                </div>

                <nav className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 pr-2 custom-scrollbar">
                    {menuItems.map((item) => {
                        const isActive = location.pathname === item.path;
                        return (
                            <button
                                key={item.label}
                                onClick={() => navigate(item.path)}
                                className={cn(
                                    "w-full flex items-center gap-4 px-4 py-4 rounded-2xl transition-all relative group",
                                    isActive ? "bg-white/[0.08] text-primary border border-white/[0.1] shadow-lg" : "text-slate-500 hover:bg-white/[0.04] hover:text-slate-200"
                                )}
                            >
                                <item.icon className={cn("w-5 h-5", isActive ? "text-primary drop-shadow-[0_0_10px_rgb(var(--color-primary-glow)/0.45)]" : "text-slate-400")} />
                                {isSidebarOpen && <span className="font-semibold text-sm">{item.label}</span>}
                                {isActive && (
                                    <div className="absolute left-[-2px] top-1/2 -translate-y-1/2 w-1 h-5 bg-primary rounded-xl shadow-[0_0_8px_rgb(var(--color-primary-glow)/0.45)]" />
                                )}
                            </button>
                        );
                    })}
                </nav>

                {isSidebarOpen && (
                    <div className="shrink-0 px-8 mb-4">
                        <div className="px-3 py-1 bg-white/[0.03] border border-white/[0.08] rounded-full inline-flex items-center gap-2">
                            <Circle className="w-2 h-2 fill-primary text-primary" />
                            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">{user?.role}</span>
                        </div>
                    </div>
                )}

                <div className="shrink-0 p-6 border-t border-white/5">
                    <button onClick={handleSignOut} disabled={isSigningOut} className="w-full flex items-center gap-4 px-4 py-4 rounded-2xl text-rose-400/60 hover:bg-rose-500/10 hover:text-rose-400 transition-all disabled:opacity-60 disabled:cursor-not-allowed">
                        <LogOut className="w-5 h-5" />
                        {isSidebarOpen && <span className="text-sm font-bold uppercase tracking-widest text-[10px]">Sign Out</span>}
                    </button>
                </div>
            </motion.aside>

            <main className="flex-1 flex min-h-0 flex-col min-w-0 overflow-hidden">
                <header className="h-24 flex items-center justify-between px-12 shrink-0">
                    <button onClick={() => setIsSidebarOpen(!isSidebarOpen)} className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] hover:bg-white/[0.06] transition-colors">
                        <Menu className="w-5 h-5 text-slate-400" />
                    </button>

                    <div className="flex items-center gap-8">
                        <button
                            type="button"
                            aria-label={isLightTheme ? 'Switch to dark theme' : 'Switch to light theme'}
                            onClick={() => setTheme(isLightTheme ? 'dark' : 'light')}
                            className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-white/[0.06] bg-white/[0.03] text-slate-400 transition-all hover:border-primary/30 hover:text-primary"
                        >
                            {isLightTheme ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
                        </button>

                        <div className="relative hidden md:block">
                            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                            <input
                                type="text"
                                value={helpQuery}
                                onChange={(e) => { setHelpQuery(e.target.value); setShowHelpResults(true); }}
                                onFocus={() => setShowHelpResults(true)}
                                onBlur={() => setTimeout(() => setShowHelpResults(false), 150)}
                                onKeyDown={(e) => { if (e.key === 'Enter') submitHelpSearch(); if (e.key === 'Escape') setShowHelpResults(false); }}
                                placeholder="Search resources..."
                                aria-label="Search the LENS help center"
                                className="bg-white/[0.03] border border-white/[0.06] h-12 w-64 rounded-xl pl-12 pr-4 text-sm focus:w-80 transition-all outline-none focus:border-primary/40"
                            />

                            {showHelpResults && helpQuery.trim() && (
                                <div className="absolute top-14 left-0 w-96 glass-card border-white/[0.08] p-2 z-50 max-h-96 overflow-y-auto">
                                    {helpResults.length === 0 ? (
                                        <div className="px-4 py-3 text-xs text-slate-400">
                                            No help topics match "{helpQuery}".
                                            <button
                                                onMouseDown={(e) => e.preventDefault()}
                                                onClick={() => { navigate(`/help?q=${encodeURIComponent(helpQuery.trim())}`); setShowHelpResults(false); }}
                                                className="block mt-1 text-primary hover:text-primary/80 font-semibold"
                                            >
                                                Browse the Help Center →
                                            </button>
                                        </div>
                                    ) : (
                                        helpResults.map(({ topic, snippet }) => (
                                            <button
                                                key={topic.id}
                                                onMouseDown={(e) => e.preventDefault()}
                                                onClick={() => goToHelpTopic(topic.id)}
                                                className="w-full text-left px-4 py-2.5 rounded-xl hover:bg-white/[0.06] transition-colors"
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-sm font-bold text-white">{topic.title}</span>
                                                    <span className="text-[9px] font-black uppercase tracking-widest text-primary/70 shrink-0">{topic.category}</span>
                                                </div>
                                                <div className="text-xs text-slate-400 truncate mt-0.5">{snippet}</div>
                                            </button>
                                        ))
                                    )}
                                </div>
                            )}
                        </div>

                        <button
                            type="button"
                            aria-label="Open Help Center"
                            onClick={() => navigate('/help')}
                            className="hidden md:inline-flex h-12 w-12 items-center justify-center rounded-xl border border-white/[0.06] bg-white/[0.03] text-slate-400 transition-all hover:border-primary/30 hover:text-primary"
                        >
                            <LifeBuoy className="w-5 h-5" />
                        </button>

                        <NotificationCenter />

                        {isSovereignAdmin && tenants.length > 0 && (
                            <div className="relative hidden lg:flex items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 h-12">
                                <Building className="w-4 h-4 text-primary" />
                                <select
                                    value={currentTenantId}
                                    onChange={(event) => setActiveOrgId(event.target.value)}
                                    className="bg-transparent text-xs font-bold text-slate-200 outline-none min-w-44 max-w-60"
                                >
                                    <option value={user?.orgId ?? ''}>Sovereign View</option>
                                    {tenants.map((tenant) => (
                                        <option key={tenant.id} value={tenant.id}>
                                            {tenant.name || tenant.domain || tenant.id}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}

                        <button
                            type="button"
                            onClick={() => navigate('/profile')}
                            aria-label="Open your profile"
                            className={cn(
                                'flex items-center gap-4 rounded-xl border-l border-white/10 py-2 pl-4 pr-2 text-left transition-colors hover:bg-primary/10',
                                location.pathname === '/profile' && 'bg-primary/10',
                            )}
                        >
                            <div className="text-right">
                                <div className="text-sm font-bold tracking-tight">{user?.firstName}</div>
                                <div className="text-[10px] font-extrabold text-primary uppercase tracking-widest opacity-60">{user?.role}</div>
                            </div>
                            <div className="w-12 h-12 rounded-2xl bg-white/[0.03] border border-white/[0.08] flex items-center justify-center">
                                <UserIcon className="w-5 h-5 text-slate-400" />
                            </div>
                        </button>
                    </div>
                </header>

                {/* Email verification banner — shown until verified or dismissed */}
                <EmailVerificationBanner />

                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                    {children}
                </div>
            </main>
        </div>
    );
};

export default Layout;
