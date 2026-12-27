import { useEffect, useState } from 'react';
import api from '../../lib/api';
import { useAuthStore } from '../../store/authStore';

export interface OrgUser {
    id: string;
    firstName?: string;
    lastName?: string;
    email: string;
    role: string;
}

// Keyed by orgId so a Hub switch (or a different user logging in client-side
// after a prior logout, same tab) never serves another org's roster.
const cache = new Map<string, OrgUser[]>();

export function userLabel(user: OrgUser): string {
    const name = [user.firstName, user.lastName].filter(Boolean).join(' ');
    return name || user.email;
}

export function useOrgUsers(): OrgUser[] {
    const orgId = useAuthStore((s) => s.activeOrgId || s.user?.orgId);
    const [users, setUsers] = useState<OrgUser[]>(orgId ? cache.get(orgId) ?? [] : []);

    useEffect(() => {
        if (!orgId) { setUsers([]); return; }
        const existing = cache.get(orgId);
        if (existing) { setUsers(existing); return; }
        let live = true;
        api.get('/users').then((res) => {
            const list: OrgUser[] = res.data?.data ?? [];
            cache.set(orgId, list);
            if (live) setUsers(list);
        }).catch(() => {});
        return () => { live = false; };
    }, [orgId]);

    return users;
}
