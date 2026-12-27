import {
    ShieldCheck,
    Loader2,
    CheckCircle2,
    X,
    ExternalLink,
    ChevronRight,
    KeyRound,
} from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { LensProfile, CorporateProfile, ExchangeProfile, VaultCredential } from '../types';
import { avatarPalette, initials, useLixAvatarUrl, LIXEDIN_UI_URL } from '../utils';
import { SpecRow } from './ProfileCommon';

export function MyIdentityCard({ lensProfile, corporate, publishLoading, onTogglePublish, justPublished, onDismissJustPublished }: {
    lensProfile: LensProfile;
    corporate: CorporateProfile | null;
    publishLoading: boolean;
    onTogglePublish: () => void;
    justPublished: boolean;
    onDismissJustPublished: () => void;
}) {
    const completeness = Math.round(lensProfile.identityCompleteness * 100);
    const currentEmp   = lensProfile.employment.find((e) => e.status === 'CURRENT');
    const pal          = avatarPalette(lensProfile.displayName);
    const avatarUrl    = useLixAvatarUrl(lensProfile.did, lensProfile.hasAvatar, lensProfile.avatarUpdatedAt);

    return (
        <section className="mb-4 overflow-hidden rounded-xl border border-primary/20 bg-primary/[0.04]">
            {/* mini banner */}
            <div className="h-14 bg-gradient-to-br from-amber-900/40 via-orange-950/20 to-transparent" />
            <div className="px-4 pb-5">
                <div className="-mt-7 flex items-end justify-between">
                    {avatarUrl ? (
                        <img src={avatarUrl} alt={lensProfile.displayName} className="h-14 w-14 shrink-0 rounded-full border-2 border-[#030612] object-cover" />
                    ) : (
                        <div className={cn('flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 border-[#030612] text-base font-black', pal.bg, pal.text)}>
                            {initials(lensProfile.displayName)}
                        </div>
                    )}
                    <button
                        onClick={onTogglePublish}
                        disabled={publishLoading}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-[10px] font-black text-primary transition-all hover:bg-primary/20 disabled:opacity-50"
                    >
                        {publishLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <ShieldCheck className="h-3 w-3" />}
                        {lensProfile.publishedToExchange ? 'Unpublish' : 'Publish'}
                    </button>
                </div>

                <div className="mt-2">
                    <p className="text-sm font-black text-text-primary">{lensProfile.displayName}</p>
                    <p className="text-xs font-semibold text-slate-400">{lensProfile.headline}</p>
                    {(currentEmp || corporate) && (
                        <p className="mt-0.5 text-[11px] text-slate-500">
                            {currentEmp?.orgName || corporate?.displayName}
                        </p>
                    )}
                </div>

                {/* completeness bar */}
                <div className="mt-3">
                    <div className="mb-1 flex items-center justify-between">
                        <span className="text-[9px] font-black uppercase tracking-widest text-slate-500">Profile completeness</span>
                        <span className="text-[10px] font-black text-primary">{completeness}%</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                            className="h-full rounded-full bg-primary transition-all"
                            style={{ width: `${completeness}%` }}
                        />
                    </div>
                </div>

                {lensProfile.publishedToExchange && lensProfile.exchangeHandle && (
                    <div className="mt-3 space-y-2">
                        {justPublished && (
                            <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.08] px-3 py-2">
                                <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-400" />
                                <div className="min-w-0 flex-1">
                                    <p className="text-[10px] font-black text-emerald-300">Profile is live!</p>
                                    <p className="text-[9px] leading-relaxed text-emerald-400/70">Your identity is now publicly discoverable on LixedIn Exchange.</p>
                                </div>
                                <button onClick={onDismissJustPublished} className="shrink-0 text-emerald-600 transition-colors hover:text-emerald-400">
                                    <X className="h-3 w-3" />
                                </button>
                            </div>
                        )}
                        <a
                            href={`${LIXEDIN_UI_URL}/${lensProfile.exchangeHandle}`}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/[0.05] px-3 py-2 text-[11px] font-black text-emerald-300 transition-all hover:border-emerald-500/40 hover:bg-emerald-500/[0.12]"
                        >
                            <ExternalLink className="h-3 w-3 shrink-0" />
                            <span className="min-w-0 flex-1 truncate">@{lensProfile.exchangeHandle}</span>
                            <ChevronRight className="h-3 w-3 shrink-0 opacity-50" />
                        </a>
                    </div>
                )}
                {lensProfile.profileDltAnchorTxId && (
                    <div className="mt-2 flex items-center gap-1">
                        <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                        <span className="text-[9px] font-black text-emerald-400">DLT Anchored</span>
                    </div>
                )}
                <p className="mt-2 break-all text-[9px] font-bold leading-relaxed text-slate-700">{lensProfile.did}</p>
            </div>
        </section>
    );
}

export function NetworkPanel({ profile, vaultCredentials }: {
    profile: ExchangeProfile;
    vaultCredentials: VaultCredential[];
}) {
    const inboundPending  = profile.receivedConnections.filter((c) => c.status === 'PENDING').length;
    const outboundPending = profile.requestedConnections.filter((c) => c.status === 'PENDING').length;

    return (
        <div className="space-y-4">
            {/* Identity vault */}
            <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
                <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-primary" />
                    <h3 className="text-sm font-black text-text-primary">Identity Vault</h3>
                </div>
                <div className="mt-3 space-y-2">
                    {vaultCredentials.length === 0 && (
                        <p className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-xs font-bold text-slate-500">
                            No credentials issued yet.
                        </p>
                    )}
                    {vaultCredentials.slice(0, 4).map((vc) => (
                        <div key={vc.id} className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
                            <div className="flex items-center gap-2">
                                <span className={cn(
                                    'rounded-md px-1.5 py-0.5 text-[8px] font-black uppercase tracking-widest',
                                    vc.status === 'ACTIVE'
                                        ? 'bg-emerald-500/10 text-emerald-300'
                                        : 'bg-slate-500/10 text-slate-400',
                                )}>
                                    {vc.status}
                                </span>
                                <span className="truncate text-xs font-bold text-text-primary">{vc.credentialType}</span>
                            </div>
                            <p className="mt-1 truncate text-[9px] font-bold text-slate-600">
                                {vc.anchorTxId || vc.issuerDid}
                            </p>
                        </div>
                    ))}
                    {vaultCredentials.length > 4 && (
                        <p className="text-center text-[10px] font-bold text-slate-600">
                            +{vaultCredentials.length - 4} more credentials
                        </p>
                    )}
                </div>
            </section>

            {/* Network signals */}
            <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
                <h3 className="text-sm font-black text-text-primary">Network Signals</h3>
                <div className="mt-3 grid grid-cols-2 gap-2">
                    <SpecRow label="Accepted"  value={String(profile.networkCount)} />
                    <SpecRow label="Inbound"   value={String(inboundPending)} />
                    <SpecRow label="Outbound"  value={String(outboundPending)} />
                    <SpecRow label="Mode"      value={profile.safeExchangeMode} />
                </div>
            </section>

            {/* Trust score */}
            <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
                <h3 className="text-sm font-black text-text-primary">Trust Score</h3>
                <div className="mt-3 flex items-center gap-3">
                    <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
                        <svg className="absolute inset-0 -rotate-90" viewBox="0 0 64 64">
                            <circle cx="32" cy="32" r="28" fill="none" stroke="#ffffff08" strokeWidth="6" />
                            <circle
                                cx="32" cy="32" r="28" fill="none"
                                stroke="currentColor"
                                strokeWidth="6"
                                strokeDasharray={`${Math.round(profile.trustScore * 175.9)} 175.9`}
                                className="text-primary"
                            />
                        </svg>
                        <span className="text-lg font-black text-text-primary">{Math.round(profile.trustScore * 100)}</span>
                    </div>
                    <div>
                        <p className="text-xs font-semibold text-slate-400">
                            {profile.trustScore >= 0.8 ? 'High trust — verified track record' :
                             profile.trustScore >= 0.5 ? 'Growing — accumulating history' :
                             'New — no task history yet'}
                        </p>
                        <p className="mt-1 text-[9px] font-bold text-slate-600">Updated from GASTI ledger</p>
                    </div>
                </div>
            </section>

            {/* Profile URL */}
            <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
                <div className="flex items-center gap-2">
                    <ExternalLink className="h-4 w-4 text-primary" />
                    <h3 className="text-sm font-black text-text-primary">Profile URL</h3>
                </div>
                <p className="mt-2 break-all text-[10px] font-semibold text-slate-500">
                    {profile.publicUrl || `/exchange/${profile.slug}`}
                </p>
            </section>
        </div>
    );
}
