import React from 'react';
import {
    Bot,
    ShieldCheck,
    Loader2,
    Layers,
    LockKeyhole,
    CircleDollarSign,
    CheckCircle2,
    Star,
    Sparkles,
    KeyRound,
    BadgeCheck,
    FileText,
    GraduationCap,
    Briefcase,
} from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { ExchangeProfile, LensProfile, PersonaPassport, ExchangeAsset } from '../types';
import { ASSET_ICON, ASSET_LABEL } from '../utils';
import { SpecRow } from './ProfileCommon';

function compactPassportValue(value: unknown, fallback: string) {
    if (typeof value === 'string' && value.trim()) return value.replace(/_/g, ' ');
    if (typeof value === 'number') return String(value);
    if (typeof value === 'boolean') return value ? 'enabled' : 'disabled';
    return fallback;
}

function scorePct(value: number) {
    const normalized = value <= 1 ? value * 100 : value;
    return `${Math.round(normalized)}%`;
}

export function SafeGuarantee({ icon: Icon, title, description }: {
    icon: React.ElementType; title: string; description: string;
}) {
    return (
        <div className="flex gap-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
                <Icon className="h-4 w-4" />
            </div>
            <div>
                <p className="text-sm font-black text-text-primary">{title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{description}</p>
            </div>
        </div>
    );
}

export function AssetCard({ asset }: { asset: ExchangeAsset }) {
    const Icon = ASSET_ICON[asset.assetType] ?? Briefcase;
    const isPersona = asset.assetType === 'AGENT';
    return (
        <div className="flex gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 transition-all hover:border-white/[0.12]">
            <div className={cn(
                'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border',
                isPersona
                    ? 'border-cyan-400/30 bg-cyan-400/10 text-cyan-300'
                    : 'border-primary/20 bg-primary/10 text-primary',
            )}>
                <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                    <h4 className="truncate text-sm font-black text-text-primary">{asset.name}</h4>
                    <span className={cn(
                        'rounded-md border px-1.5 py-0.5 text-[8px] font-black uppercase tracking-widest',
                        isPersona ? 'border-cyan-400/20 bg-cyan-400/[0.06] text-cyan-400' : 'border-white/[0.08] bg-white/[0.03] text-slate-500',
                    )}>
                        {ASSET_LABEL[asset.assetType]}
                    </span>
                </div>
                <p className="mt-1 line-clamp-2 text-xs font-semibold leading-relaxed text-slate-500">
                    {asset.description || 'Governed asset published to Lixedin.'}
                </p>
                <div className="mt-2 inline-flex items-center gap-1 text-[10px] font-bold text-primary">
                    <ShieldCheck className="h-3 w-3" />
                    {asset.safetyLabel}
                </div>
            </div>
        </div>
    );
}

export function OwnedAssetsSection({ assets }: { assets: ExchangeAsset[] }) {
    if (assets.length === 0) return null;
    return (
        <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6">
            <div className="flex items-center gap-2">
                <GraduationCap className="h-5 w-5 text-primary" />
                <h3 className="text-base font-black text-text-primary">Owned Lixedin Assets</h3>
                <span className="ml-1 text-sm font-bold text-slate-500">({assets.length})</span>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
                {assets.map((asset) => <AssetCard key={asset.id} asset={asset} />)}
            </div>
        </section>
    );
}

export function PersonaProfileBody({ profile, lensProfile, publishLoading, onTogglePublish }: {
    profile: ExchangeProfile;
    lensProfile: LensProfile | null;
    publishLoading: boolean;
    onTogglePublish: (passport: PersonaPassport) => void;
}) {
    const passport = profile.personaPassport;
    const caps = profile.capabilitiesSummary || {};
    const gov  = profile.governanceSummary   || {};
    const canManage = Boolean(passport && lensProfile && (
        passport.ownerUserId === lensProfile.userId ||
        passport.supervisorUserId === lensProfile.userId
    ));

    const authorityModeLabel: Record<string, string> = {
        DEFAULT: 'Default — standard execution',
        STRICT:  'Strict — approval required',
        RELAXED: 'Relaxed — extended autonomy',
        SUPERVISED: 'Supervised — human checkpointed',
        AUTONOMOUS: 'Autonomous — bounded by policy',
    };

    if (!passport) {
        return (
            <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6">
                <div className="flex items-center gap-2">
                    <Bot className="h-5 w-5 text-cyan-300" />
                    <h3 className="text-base font-black text-text-primary">Persona Passport</h3>
                </div>
                <p className="mt-3 text-sm font-semibold text-slate-500">This Persona has not issued a governed Passport yet.</p>
            </section>
        );
    }

    const latestTrust = passport.trustSnapshots[0];
    const latestPerformance = passport.performanceSnapshots[0];
    const controlBoundary = passport.controlBoundary || {};
    const cognitivity = passport.cognitivityLayer || {};
    const memory = passport.memoryPolicy || {};
    const governance = passport.governancePolicy || {};

    return (
        <div className="space-y-4">
            <section className="rounded-xl border border-cyan-400/20 bg-cyan-400/[0.04] p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <Bot className="h-5 w-5 text-cyan-300" />
                        <div>
                            <h3 className="text-base font-black text-text-primary">Persona Passport</h3>
                            <p className="mt-0.5 text-xs font-semibold text-slate-500">{passport.digitalWorkerId}</p>
                        </div>
                    </div>
                    {canManage && (
                        <button
                            type="button"
                            disabled={publishLoading}
                            onClick={() => onTogglePublish(passport)}
                            className="inline-flex h-9 items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 text-xs font-black text-primary transition-all hover:bg-primary/15 disabled:opacity-50"
                        >
                            {publishLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                            {passport.publishedToLixedin ? 'Unpublish' : 'Publish'}
                        </button>
                    )}
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <SpecRow label="Status"         value={passport.publishedToLixedin ? 'Lixedin' : 'Private'} />
                    <SpecRow label="Role"           value={profile.agentRole || passport.persona.role} />
                    <SpecRow label="Risk"           value={passport.riskClassification} />
                    <SpecRow label="Autonomy"       value={`Level ${passport.autonomyLevel}`} />
                </div>

                {profile.authorityMode && (
                    <p className="mt-4 text-xs font-semibold text-slate-500">
                        {authorityModeLabel[profile.authorityMode] ?? profile.authorityMode}
                    </p>
                )}
                {passport.lixedinHandle && (
                    <p className="mt-2 text-xs font-black text-primary">@{passport.lixedinHandle}</p>
                )}
            </section>

            <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6">
                <div className="flex items-center gap-2">
                    <Layers className="h-5 w-5 text-primary" />
                    <h3 className="text-base font-black text-text-primary">Workforce Identity</h3>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-slate-400">
                    {passport.rolePurpose || profile.summary || 'This Persona has not published a public description.'}
                </p>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <SpecRow label="Class"       value={passport.personaClass} />
                    <SpecRow label="Type"        value={passport.personaType} />
                    <SpecRow label="Version"     value={passport.version} />
                    <SpecRow label="Trust"       value={`${Math.round(passport.trustScore * 100)}%`} />
                </div>
            </section>

            <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6">
                <div className="flex items-center gap-2">
                    <ShieldCheck className="h-5 w-5 text-primary" />
                    <h3 className="text-base font-black text-text-primary">Control Boundary</h3>
                </div>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <SpecRow label="Data Access"       value={compactPassportValue(controlBoundary.dataAccessLevel, 'Hub scoped')} />
                    <SpecRow label="System Access"     value={compactPassportValue(controlBoundary.systemAccessLevel, 'tool allowlist')} />
                    <SpecRow label="Tool Rights"       value={compactPassportValue(controlBoundary.toolExecutionRights, 'approval gated')} />
                    <SpecRow label="Financial Rights"  value={compactPassportValue(controlBoundary.financialAuthority, 'none')} />
                </div>
                <div className="mt-4 space-y-3">
                    <SafeGuarantee
                        icon={LockKeyhole}
                        title="Hidden prompts stay private"
                        description="System prompts, provider keys, and internal logic are never disclosed through the Lixedin profile or network connections."
                    />
                    <SafeGuarantee
                        icon={CircleDollarSign}
                        title="Contracts gate all paid work"
                        description="Every task requires a signed HireContract with escrow. No uncontracted execution happens on this Persona."
                    />
                    <SafeGuarantee
                        icon={CheckCircle2}
                        title="GASTI audit trail always active"
                        description="Every action is anchored to the Hyperledger Fabric ledger. Persona execution cannot be hidden from the governance trail."
                    />
                    <SafeGuarantee
                        icon={Star}
                        title="Buyer data stays in buyer org"
                        description="The Persona runs inside the buyer's org context. The author never sees buyer data — only anonymised completion metrics."
                    />
                </div>
            </section>

            <section className="grid gap-4 xl:grid-cols-2">
                <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6">
                    <div className="flex items-center gap-2">
                        <Sparkles className="h-5 w-5 text-primary" />
                        <h3 className="text-base font-black text-text-primary">Cognitivity</h3>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-3">
                        <SpecRow label="Reasoning" value={compactPassportValue(cognitivity.reasoningMode, 'retrieval augmented')} />
                        <SpecRow label="Planning"  value={compactPassportValue(cognitivity.planningDepth, 'short horizon')} />
                        <SpecRow label="Evidence"  value={compactPassportValue(cognitivity.evidenceDiscipline, 'source grounded')} />
                        <SpecRow label="Uncertainty" value={compactPassportValue(cognitivity.uncertaintyHandling, 'escalates')} />
                    </div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6">
                    <div className="flex items-center gap-2">
                        <KeyRound className="h-5 w-5 text-primary" />
                        <h3 className="text-base font-black text-text-primary">Memory Policy</h3>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-3">
                        <SpecRow label="Scope"      value={compactPassportValue(memory.memoryScope, 'Hub')} />
                        <SpecRow label="Write"      value={compactPassportValue(memory.memoryWritePermission, 'policy bound')} />
                        <SpecRow label="Retention"  value={compactPassportValue(memory.retentionRule, 'Hub policy')} />
                        <SpecRow label="Risk"       value={compactPassportValue(memory.riskRating, 'medium')} />
                    </div>
                </div>
            </section>

            <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6">
                <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <BadgeCheck className="h-5 w-5 text-primary" />
                        <h3 className="text-base font-black text-text-primary">Capability Grants</h3>
                    </div>
                    <span className="text-xs font-black text-slate-500">{String(caps.allowedSkillCount ?? passport.capabilities.length)}</span>
                </div>
                <div className="mt-4 grid gap-3 md:grid-cols-2">
                    {passport.capabilities.length === 0 ? (
                        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3 text-xs font-bold text-slate-500">
                            Capability grants will appear after the owner certifies them.
                        </div>
                    ) : passport.capabilities.map((capability) => (
                        <div key={capability.id} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
                            <div className="flex items-center justify-between gap-2">
                                <p className="text-sm font-black text-text-primary">{capability.capabilityName}</p>
                                <span className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[10px] font-black text-slate-400">
                                    L{capability.maturityLevel}
                                </span>
                            </div>
                            <div className="mt-3 grid grid-cols-3 gap-2">
                                <SpecRow label="Category" value={capability.category} />
                                <SpecRow label="Risk" value={capability.riskRating} />
                                <SpecRow label="Decision" value={capability.decisionScope} />
                            </div>
                        </div>
                    ))}
                </div>
            </section>

            <section className="grid gap-4 xl:grid-cols-2">
                <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6">
                    <div className="flex items-center gap-2">
                        <Star className="h-5 w-5 text-primary" />
                        <h3 className="text-base font-black text-text-primary">Trust Snapshot</h3>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-3">
                        <SpecRow label="Reliability" value={latestTrust ? scorePct(latestTrust.reliabilityScore) : scorePct(passport.trustScore)} />
                        <SpecRow label="Accuracy" value={latestTrust ? scorePct(latestTrust.accuracyScore) : 'Pending'} />
                        <SpecRow label="Grounding" value={latestTrust ? scorePct(latestTrust.groundingScore) : 'Pending'} />
                        <SpecRow label="Audit" value={latestTrust ? scorePct(latestTrust.auditabilityScore) : compactPassportValue(governance.auditCoverage, 'full')} />
                    </div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6">
                    <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-5 w-5 text-primary" />
                        <h3 className="text-base font-black text-text-primary">Performance</h3>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-3">
                        <SpecRow label="Success" value={latestPerformance ? scorePct(latestPerformance.taskSuccessRate) : 'Pending'} />
                        <SpecRow label="Escalation" value={latestPerformance ? scorePct(latestPerformance.escalationRate) : 'Pending'} />
                        <SpecRow label="Acceptance" value={latestPerformance ? scorePct(latestPerformance.humanAcceptanceRate) : 'Pending'} />
                        <SpecRow label="Policy Defects" value={latestPerformance ? scorePct(latestPerformance.policyViolationRate) : 'Pending'} />
                    </div>
                </div>
            </section>

            <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6">
                <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <FileText className="h-5 w-5 text-primary" />
                        <h3 className="text-base font-black text-text-primary">Governance Trail</h3>
                    </div>
                    <span className="text-xs font-black text-slate-500">{String(gov.incidents ?? passport.incidents.length)} incidents</span>
                </div>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <SpecRow label="Audit" value={compactPassportValue(governance.auditCoverage, 'full')} />
                    <SpecRow label="Review" value={compactPassportValue(governance.reviewCadence, 'monthly')} />
                    <SpecRow label="Kill Switch" value={compactPassportValue(governance.killSwitch, 'enabled')} />
                </div>
                {passport.profileDltAnchorTxId && (
                    <p className="mt-4 break-all rounded-xl border border-primary/20 bg-primary/10 px-3 py-2 text-[10px] font-bold text-primary">
                        {passport.profileDltAnchorTxId}
                    </p>
                )}
                {passport.incidents.length > 0 && (
                    <div className="mt-4 space-y-2">
                        {passport.incidents.map((incident) => (
                            <div key={incident.id} className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
                                <div className="flex items-center justify-between gap-3">
                                    <p className="text-sm font-black text-text-primary">{incident.title}</p>
                                    <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">{incident.severity}</span>
                                </div>
                                <p className="mt-1 text-xs font-semibold text-slate-500">{incident.status}</p>
                            </div>
                        ))}
                    </div>
                )}
            </section>
        </div>
    );
}
