import { useEffect, useState } from 'react';
import api from '../lib/api';
import { canAccess, type UserRole } from '../lib/roleAccess';
import { useAuthStore } from '../store/authStore';

// The Hub-level flag lives server-side (settings.risk.enabled) and the API
// 403s without it; the nav must not advertise a dead door, so eligible roles
// cache a successful probe per Hub. Failures remain retryable so a temporary
// transport or authentication outage cannot hide the module for the session.
const cache = new Map<string, boolean>();
const inflight = new Map<string, Promise<boolean>>();

export const probeRiskModule = (orgId: string): Promise<boolean> => {
    if (cache.has(orgId)) return Promise.resolve(cache.get(orgId)!);
    const existing = inflight.get(orgId);
    if (existing) return existing;
    const request = api.get('/grc/frameworks')
        .then(() => { cache.set(orgId, true); return true; })
        .catch(() => false)
        .finally(() => { inflight.delete(orgId); });
    inflight.set(orgId, request);
    return request;
};

export const resetRiskModuleProbeCache = (): void => {
    cache.clear();
    inflight.clear();
};

export function useRiskModuleEnabled(role: string | undefined): boolean {
    const orgId = useAuthStore((s) => s.activeOrgId || s.user?.orgId);
    const eligible = !!role && canAccess(role.toUpperCase() as UserRole, 'risk');
    const [enabled, setEnabled] = useState<boolean>(orgId ? cache.get(orgId) === true : false);

    useEffect(() => {
        if (!eligible || !orgId) {
            setEnabled(false);
            return;
        }
        let live = true;
        let retryTimer: ReturnType<typeof setTimeout> | null = null;
        let attempt = 0;
        const check = async (): Promise<void> => {
            const value = await probeRiskModule(orgId);
            if (!live) return;
            setEnabled(value);
            if (!value && attempt < 2) {
                const delay = 1_000 * (2 ** attempt);
                attempt += 1;
                retryTimer = setTimeout(() => { void check(); }, delay);
            }
        };
        void check();
        return () => {
            live = false;
            if (retryTimer) clearTimeout(retryTimer);
        };
    }, [eligible, orgId]);

    return eligible && enabled;
}
