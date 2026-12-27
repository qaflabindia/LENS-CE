import {
    BadgeCheck,
    Pencil,
    Loader2,
    Handshake,
    Sparkles,
    ExternalLink,
} from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { ExchangeProfile, LensProfile } from '../types';
import { useLixAvatarUrl } from '../utils';
import { MiniAvatar, LargeAvatar, SubjectBadge } from './ProfileCommon';

export function DirectoryCard({
    profile,
    lensProfile,
    selected,
    onClick,
}: {
    profile: ExchangeProfile;
    lensProfile: LensProfile | null;
    selected: boolean;
    onClick: () => void;
}) {
    const isAgent = profile.subjectType === 'AGENT';
    const isSelf = profile.connectionStatus === 'SELF';
    const avatarUrl = useLixAvatarUrl(
        isSelf ? lensProfile?.did : null,
        isSelf ? lensProfile?.hasAvatar : false,
        lensProfile?.avatarUpdatedAt,
    );

    return (
        <button
            onClick={onClick}
            className={cn(
                'w-full rounded-xl border p-3 text-left transition-all',
                selected
                    ? 'border-primary/30 bg-primary/10'
                    : 'border-white/[0.06] bg-white/[0.02] hover:border-white/[0.12] hover:bg-white/[0.04]',
            )}
        >
            <div className="flex items-start gap-3">
                <MiniAvatar name={profile.displayName} isAgent={isAgent} avatarUrl={avatarUrl} />
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-black text-text-primary">{profile.displayName}</span>
                        {profile.verificationStatus === 'VERIFIED' && <BadgeCheck className="h-3 w-3 shrink-0 text-primary" />}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] font-semibold leading-snug text-slate-500">{profile.headline}</p>
                    <div className="mt-2 flex items-center gap-2">
                        <SubjectBadge subjectType={profile.subjectType} size="xs" />
                        {profile.networkCount > 0 && (
                            <span className="text-[10px] font-bold text-slate-600">{profile.networkCount} connections</span>
                        )}
                        {profile.lixedinProfileUrl && (
                            <span className="inline-flex items-center gap-0.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[8px] font-black uppercase tracking-widest text-emerald-400">
                                Exchange
                            </span>
                        )}
                    </div>
                </div>
            </div>
        </button>
    );
}

export function ProfileHero({
    profile,
    lensProfile,
    actionLoading,
    onConnect,
    onEditProfile,
}: {
    profile: ExchangeProfile;
    lensProfile: LensProfile | null;
    actionLoading: boolean;
    onConnect: () => void;
    onEditProfile: () => void;
}) {
    const isSelf = profile.connectionStatus === 'SELF';
    const isAgent = profile.subjectType === 'AGENT';
    const avatarUrl = useLixAvatarUrl(
        isSelf ? lensProfile?.did : null,
        isSelf ? lensProfile?.hasAvatar : false,
        lensProfile?.avatarUpdatedAt,
    );
    const canConnect = profile.connectionStatus === 'NONE' || profile.connectionStatus === 'DECLINED';

    const connectLabel =
        profile.connectionStatus === 'ACCEPTED' ? 'Connected' :
        profile.connectionStatus === 'PENDING' ? 'Pending' : 'Connect';

    const bannerGradient = isAgent
        ? 'from-cyan-900/50 via-cyan-950/30 to-[#030612]'
        : 'from-amber-900/40 via-orange-950/20 to-[#030612]';

    return (
        <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0a1020]">
            {/* Cover banner */}
            <div className={cn('relative h-36 bg-gradient-to-br', bannerGradient)}>
                <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-primary/10 via-transparent to-transparent" />
                {isAgent && (
                    <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,_var(--tw-gradient-stops))] from-cyan-500/10 via-transparent to-transparent" />
                )}
            </div>

            {/* Avatar + actions row */}
            <div className="px-8 pb-6">
                <div className="-mt-14 flex flex-wrap items-end justify-between gap-3">
                    <LargeAvatar name={profile.displayName} isAgent={isAgent} avatarUrl={avatarUrl} />
                    <div className="flex gap-2 pb-1">
                        {isSelf ? (
                            <button
                                onClick={onEditProfile}
                                className="inline-flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-5 py-2.5 text-sm font-black text-primary transition-all hover:bg-primary/20"
                            >
                                <Pencil className="h-4 w-4" />
                                Edit Profile
                            </button>
                        ) : (
                            <button
                                disabled={!canConnect || actionLoading}
                                onClick={onConnect}
                                className={cn(
                                    'inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-black transition-all disabled:cursor-not-allowed disabled:opacity-50',
                                    canConnect
                                        ? 'bg-primary text-black hover:bg-primary/90'
                                        : 'border border-white/[0.08] bg-white/[0.03] text-slate-400',
                                )}
                            >
                                {actionLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Handshake className="h-4 w-4" />}
                                {connectLabel}
                            </button>
                        )}
                        <button className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-2.5 text-sm font-black text-slate-300 transition-all hover:border-primary/30 hover:text-primary">
                            <Sparkles className="h-4 w-4" />
                            Lixedin Brief
                        </button>
                        {profile.lixedinProfileUrl && (
                            <a
                                href={profile.lixedinProfileUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm font-black text-emerald-300 transition-all hover:bg-emerald-500/20"
                            >
                                <ExternalLink className="h-4 w-4" />
                                View on LixedIn Exchange
                            </a>
                        )}
                    </div>
                </div>

                {/* Name + headline + meta */}
                <div className="mt-4">
                    <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-3xl font-black tracking-tight text-text-primary">{profile.displayName}</h2>
                        {profile.verificationStatus === 'VERIFIED' && <BadgeCheck className="h-5 w-5 text-primary" />}
                        <SubjectBadge subjectType={profile.subjectType} />
                    </div>
                    <p className="mt-1.5 text-base font-semibold text-slate-300">{profile.headline}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
                        {profile.location && <span>{profile.location}</span>}
                        {profile.location && <span className="text-slate-700">·</span>}
                        <span>{profile.profileLanguage}</span>
                    </div>
                    {profile.networkCount > 0 && (
                        <p className="mt-2 text-sm font-semibold text-primary">
                            {profile.networkCount} connection{profile.networkCount !== 1 ? 's' : ''}
                        </p>
                    )}
                </div>
            </div>
        </section>
    );
}
