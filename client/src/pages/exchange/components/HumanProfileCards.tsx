import { Building2 } from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { EmploymentRecord, VerifiedSkillRecord } from '../types';
import { avatarPalette, fmtDate, fmtDuration, SKILL_TIER } from '../utils';

export function EmploymentCard({ record, first }: { record: EmploymentRecord; first: boolean }) {
    const isCurrent = record.status === 'CURRENT';
    const dur = fmtDuration(record.startDate, isCurrent ? null : record.endDate);
    const pal = avatarPalette(record.orgName);
    return (
        <div className={cn('flex gap-4', !first && 'pt-6')}>
            <div className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-lg font-black', pal.bg, pal.text)}>
                {record.orgName[0]?.toUpperCase() ?? <Building2 className="h-6 w-6" />}
            </div>
            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-1">
                    <h4 className="text-sm font-black text-text-primary">{record.roleTitle}</h4>
                    {record.employmentType && (
                        <span className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[10px] font-bold text-slate-400">
                            {record.employmentType.replace(/_/g, ' ')}
                        </span>
                    )}
                </div>
                <p className="mt-0.5 text-sm font-semibold text-slate-300">{record.orgName}</p>
                <p className="mt-0.5 text-xs text-slate-500">
                    {fmtDate(record.startDate)} – {isCurrent ? 'Present' : record.endDate ? fmtDate(record.endDate) : ''}
                    {dur && ` · ${dur}`}
                    {record.location && ` · ${record.location}`}
                </p>
                {record.noticePeriod && (
                    <p className="mt-1 text-xs font-semibold text-amber-400/80">
                        Notice period: {record.noticePeriod}
                    </p>
                )}
                {record.description && (
                    <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-slate-400">
                        {record.description}
                    </p>
                )}
                {record.skillsUsed && record.skillsUsed.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                        {record.skillsUsed.map((s) => (
                            <span key={s} className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[10px] font-bold text-slate-400">
                                {s}
                            </span>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

export function SkillChip({ skill }: { skill: VerifiedSkillRecord }) {
    const tier = SKILL_TIER[skill.verificationSource] ?? SKILL_TIER.SELF_ATTESTED;
    const Icon = tier.icon;
    return (
        <div className={cn(
            'flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-black transition-all',
            tier.bg, tier.border, tier.color,
        )}>
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span>{skill.skillName}</span>
            {skill.proficiencyLevel && (
                <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[9px] font-black text-slate-300">
                    {skill.proficiencyLevel}
                </span>
            )}
        </div>
    );
}
