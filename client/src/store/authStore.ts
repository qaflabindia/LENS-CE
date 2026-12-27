import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { UserRole } from '../lib/roleAccess';

export type { UserRole } from '../lib/roleAccess';

interface User {
    id: string;
    email: string;
    role: UserRole;
    firstName: string;
    lastName: string;
    orgId: string;
    emailVerified: boolean;
    phoneVerified: boolean;
    verificationRequired: boolean;
    hasAgenticAccess: boolean;
    holidaySetId?: string | null;
}

interface AuthState {
    user: User | null;
    token: string | null;
    activeOrgId: string | null;
    isAuthenticated: boolean;
    setAuth: (user: User, token: string, refreshToken?: string) => void;
    setActiveOrgId: (orgId: string) => void;
    markEmailVerified: () => void;
    markPhoneVerified: () => void;
    logout: () => void;
}

export const useAuthStore = create<AuthState>()(
    persist(
        (set) => ({
            user: null,
            token: null,
            activeOrgId: null,
            isAuthenticated: false,
            setAuth: (user, token, refreshToken) => {
                set((state) => ({
                    user,
                    token,
                    // Sovereign admin always starts at their SYSTEM home org — never inherit a persisted tenant context
                    activeOrgId: user.role === 'SOVEREIGN_ADMIN'
                        ? user.orgId
                        : (state.user?.id === user.id && state.activeOrgId ? state.activeOrgId : user.orgId),
                    isAuthenticated: true,
                }));
                // Store refresh token separately in localStorage
                if (refreshToken) {
                    localStorage.setItem('refreshToken', refreshToken);
                }
            },
            setActiveOrgId: (orgId) => {
                set({ activeOrgId: orgId });
            },
            markEmailVerified: () => {
                set((state) => ({
                    user: state.user ? { ...state.user, emailVerified: true } : null,
                }));
            },
            markPhoneVerified: () => {
                set((state) => ({
                    user: state.user ? { ...state.user, phoneVerified: true } : null,
                }));
            },
            logout: () => {
                set({ user: null, token: null, activeOrgId: null, isAuthenticated: false });
                localStorage.removeItem('lens-auth-storage');
                localStorage.removeItem('refreshToken');
            },
        }),
        {
            name: 'lens-auth-storage',
        }
    )
);
