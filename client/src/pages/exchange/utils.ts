import { useState, useEffect } from 'react';
import React from 'react';
import { CheckCircle2, Building2, Users, User, FileText, Briefcase, Bot } from 'lucide-react';
import api from '../../lib/api';
import type { ExchangeProfile, PersonaPassport, AssetType } from './types';

export const SKILL_TIER: Record<string, { label: string; color: string; bg: string; border: string; icon: React.ElementType }> = {
    TASK_PROVEN:  { label: 'Mission-proven',  color: 'text-emerald-300', bg: 'bg-emerald-500/10', border: 'border-emerald-500/30', icon: CheckCircle2 },
    ORG_ATTESTED: { label: 'Org-attested', color: 'text-amber-300',   bg: 'bg-amber-500/10',   border: 'border-amber-500/30',   icon: Building2 },
    PEER_ATTESTED:{ label: 'Peer-attested',color: 'text-blue-300',    bg: 'bg-blue-500/10',    border: 'border-blue-500/30',    icon: Users },
    SELF_REPORTED:{ label: 'Self-reported', color: 'text-slate-400',   bg: 'bg-white/[0.03]',   border: 'border-white/[0.08]',   icon: User },
};

export const ASSET_ICON: Record<AssetType, React.ElementType> = {
    PAGE: FileText, PROJECT: Briefcase, COMPANY: Building2, AGENT: Bot,
};

export const ASSET_LABEL: Record<AssetType, string> = {
    PAGE: 'Page', PROJECT: 'Project', COMPANY: 'Company', AGENT: 'Persona',
};

export const LIXEDIN_UI_URL = import.meta.env.VITE_LIXEDIN_UI_URL?.replace(/\/+$/, '') ?? 'http://localhost:4002';

export function stringFromRecord(record: Record<string, unknown> | null | undefined, key: string) {
    const value = record?.[key];
    return typeof value === 'string' ? value : null;
}

export function personaPassportToProfile(passport: PersonaPassport): ExchangeProfile {
    const authorityMode = stringFromRecord(passport.controlBoundary, 'authorityMode') || `Level ${passport.autonomyLevel}`;
    return {
        id: `persona-passport-${passport.personaId}`,
        slug: passport.lixedinHandle || passport.personaId,
        subjectType: 'AGENT',
        subjectPersonaId: passport.personaId,
        displayName: passport.persona.name,
        headline: passport.roleTitle,
        summary: passport.rolePurpose,
        location: passport.operatingModel,
        profileLanguage: 'English',
        trustScore: passport.trustScore,
        visibility: passport.publishedToLixedin ? 'EXCHANGE' : 'PRIVATE',
        verificationStatus: passport.persona.status === 'ACTIVE' ? 'VERIFIED' : 'SUSPENDED',
        safeExchangeMode: 'GOVERNED',
        connectionStatus: 'NONE',
        networkCount: 0,
        agentRole: passport.persona.role,
        authorityMode,
        capabilitiesSummary: {
            allowedSkillCount: passport.capabilities.length,
            riskClassification: passport.riskClassification,
            autonomyLevel: passport.autonomyLevel,
        },
        governanceSummary: {
            incidents: passport.incidents.length,
            auditCoverage: stringFromRecord(passport.governancePolicy, 'auditCoverage') || 'full',
            dltAnchor: passport.profileDltAnchorTxId,
        },
        ownedAssets: [],
        requestedConnections: [],
        receivedConnections: [],
        personaPassport: passport,
        lixedinProfileUrl: passport.publishedToLixedin && passport.lixedinHandle
            ? `${LIXEDIN_UI_URL}/${passport.lixedinHandle}`
            : null,
    };
}

export const AVATAR_PALETTES = [
    { bg: 'bg-amber-500',  text: 'text-black' },
    { bg: 'bg-emerald-500', text: 'text-black' },
    { bg: 'bg-blue-500',   text: 'text-white' },
    { bg: 'bg-violet-500', text: 'text-white' },
    { bg: 'bg-rose-500',   text: 'text-white' },
    { bg: 'bg-cyan-500',   text: 'text-black' },
    { bg: 'bg-orange-500', text: 'text-black' },
    { bg: 'bg-teal-500',   text: 'text-black' },
];

export function avatarPalette(name: string) {
    const hash = name.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
    return AVATAR_PALETTES[hash % AVATAR_PALETTES.length];
}

export function initials(name: string) {
    return name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
}

/** Fetches an authenticated profile photo as a blob and exposes it as an object URL. */
export function useLixAvatarUrl(did: string | null | undefined, hasAvatar: boolean | undefined, updatedAt?: string | null) {
    const [url, setUrl] = useState<string | null>(null);

    useEffect(() => {
        if (!did || !hasAvatar) {
            setUrl(null);
            return;
        }
        let objectUrl: string | null = null;
        let cancelled = false;
        api.get(`/lix/profile/${did}/avatar`, { responseType: 'blob' }).then((res) => {
            if (cancelled) return;
            objectUrl = URL.createObjectURL(res.data as Blob);
            setUrl(objectUrl);
        }).catch(() => {
            if (!cancelled) setUrl(null);
        });
        return () => {
            cancelled = true;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [did, hasAvatar, updatedAt]);

    return url;
}

export function fmtDate(s: string) {
    return new Date(s).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

export function fmtDuration(start: string, end?: string | null) {
    const s = new Date(start);
    const e = end ? new Date(end) : new Date();
    const mo = (e.getFullYear() - s.getFullYear()) * 12 + e.getMonth() - s.getMonth();
    const yr = Math.floor(mo / 12);
    const rm = mo % 12;
    if (yr > 0 && rm > 0) return `${yr} yr ${rm} mo`;
    if (yr > 0) return `${yr} yr`;
    return `${mo} mo`;
}
