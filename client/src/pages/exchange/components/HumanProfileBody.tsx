import {
    Award,
    BadgeCheck,
    Briefcase,
    ExternalLink,
    GraduationCap,
    Handshake,
} from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { LensProfile, ExchangeProfile } from '../types';
import { avatarPalette, fmtDate, SKILL_TIER } from '../utils';
import { SectionCard } from './ProfileCommon';
import { EmploymentCard, SkillChip } from './HumanProfileCards';
import { HumanProfileExtraSections } from './HumanProfileExtraSections';

export function HumanProfileBody({ profile, lensProfile }: {
    profile: ExchangeProfile; lensProfile: LensProfile | null;
}) {
    const isSelf = profile.connectionStatus === 'SELF';
    const lio = isSelf ? lensProfile : null;

    return (
        <div className="space-y-4">
            {/* About */}
            {(profile.summary || lio?.about) && (
                <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6">
                    <h3 className="text-base font-black text-text-primary">About</h3>
                    <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-300">
                        {profile.summary || lio?.about}
                    </p>
                    {lio?.openToWork && (
                        <div className="mt-3 inline-flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5">
                            <span className="text-xs font-black text-emerald-300">#OpenToWork</span>
                        </div>
                    )}
                    {lio?.openToServices && (
                        <div className="mt-2 inline-flex items-center gap-2 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-1.5 ml-2">
                            <span className="text-xs font-black text-blue-300">#OpenToServices</span>
                        </div>
                    )}
                </section>
            )}

            {/* Services */}
            {lio?.services && lio.services.length > 0 && (
                <SectionCard icon={Handshake} title="Services" count={lio.services.length}>
                    <div className="flex flex-wrap gap-2">
                        {lio.services.map((s) => (
                            <div key={s.id} className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-2.5">
                                <p className="text-sm font-black text-text-primary">{s.name}</p>
                                {s.category && <p className="text-xs text-slate-500">{s.category}</p>}
                                {s.description && <p className="mt-1 text-xs text-slate-400">{s.description}</p>}
                            </div>
                        ))}
                    </div>
                </SectionCard>
            )}

            {/* Experience */}
            {lio && lio.employment.length > 0 && (
                <SectionCard icon={Briefcase} title="Experience">
                    <div className="space-y-6 divide-y divide-white/[0.04]">
                        {lio.employment.map((rec, i) => (
                            <EmploymentCard key={rec.id} record={rec} first={i === 0} />
                        ))}
                    </div>
                </SectionCard>
            )}

            {/* Education */}
            {lio?.education && lio.education.length > 0 && (
                <SectionCard icon={GraduationCap} title="Education">
                    <div className="space-y-6 divide-y divide-white/[0.04]">
                        {lio.education.map((edu, i) => (
                            <div key={edu.id} className={cn('flex gap-4', i > 0 && 'pt-6')}>
                                <div className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-lg font-black', avatarPalette(edu.schoolName).bg, avatarPalette(edu.schoolName).text)}>
                                    {edu.schoolName[0]?.toUpperCase() ?? 'E'}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <h4 className="text-sm font-black text-text-primary">{edu.schoolName}</h4>
                                    {(edu.degree || edu.fieldOfStudy) && (
                                        <p className="mt-0.5 text-sm font-semibold text-slate-300">
                                            {[edu.degree, edu.fieldOfStudy].filter(Boolean).join(', ')}
                                        </p>
                                    )}
                                    {(edu.startYear || edu.endYear) && (
                                        <p className="mt-0.5 text-xs text-slate-500">
                                            {edu.startYear && edu.endYear ? `${edu.startYear} – ${edu.endYear}` : edu.startYear || edu.endYear}
                                        </p>
                                    )}
                                    {edu.grade && <p className="mt-0.5 text-xs text-slate-500">Grade: {edu.grade}</p>}
                                    {edu.description && <p className="mt-2 text-xs text-slate-400">{edu.description}</p>}
                                    {edu.skills && edu.skills.length > 0 && (
                                        <div className="mt-2 flex flex-wrap gap-1">
                                            {edu.skills.map((s) => (
                                                <span key={s} className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[10px] font-bold text-slate-400">{s}</span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </SectionCard>
            )}

            {/* Certifications */}
            {lio?.certifications && lio.certifications.length > 0 && (
                <SectionCard icon={BadgeCheck} title="Licences & Certifications" count={lio.certifications.length}>
                    <div className="space-y-6 divide-y divide-white/[0.04]">
                        {lio.certifications.map((cert, i) => (
                            <div key={cert.id} className={cn('flex gap-4', i > 0 && 'pt-6')}>
                                <div className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-lg font-black', avatarPalette(cert.issuingOrganisation).bg, avatarPalette(cert.issuingOrganisation).text)}>
                                    {cert.issuingOrganisation[0]?.toUpperCase() ?? 'C'}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <h4 className="text-sm font-black text-text-primary">{cert.name}</h4>
                                    <p className="mt-0.5 text-sm font-semibold text-slate-300">{cert.issuingOrganisation}</p>
                                    {cert.issueDate && (
                                        <p className="mt-0.5 text-xs text-slate-500">
                                            Issued {fmtDate(cert.issueDate)}
                                            {cert.doesNotExpire ? ' · No Expiry' : cert.expiryDate ? ` · Expires ${fmtDate(cert.expiryDate)}` : ''}
                                        </p>
                                    )}
                                    {cert.credentialId && <p className="mt-0.5 text-xs text-slate-500">Credential ID: {cert.credentialId}</p>}
                                    {cert.credentialUrl && (
                                        <a href={cert.credentialUrl} target="_blank" rel="noreferrer"
                                            className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline">
                                            Show credential <ExternalLink className="h-3 w-3" />
                                        </a>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </SectionCard>
            )}

            {/* Skills */}
            {lio && lio.skills.length > 0 && (
                <SectionCard icon={Award} title="Skills" count={lio.skills.length}>
                    <div className="mb-3 flex flex-wrap gap-2">
                        {Object.entries(SKILL_TIER).map(([key, t]) => {
                            const TIcon = t.icon;
                            const count = lio.skills.filter((s) => s.verificationSource === key).length;
                            if (count === 0) return null;
                            return (
                                <span key={key} className={cn('inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[9px] font-black uppercase tracking-widest', t.bg, t.border, t.color)}>
                                    <TIcon className="h-2.5 w-2.5" />
                                    {t.label} ({count})
                                </span>
                            );
                        })}
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {lio.skills.map((skill) => <SkillChip key={skill.id} skill={skill} />)}
                    </div>
                </SectionCard>
            )}

            {/* Extra profile sections (Projects, Publications, Recommendations, etc.) */}
            {lio && <HumanProfileExtraSections lio={lio} />}

            {/* Non-self fallback */}
            {!isSelf && !profile.summary && (
                <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] px-6 py-5">
                    <p className="text-sm font-semibold text-slate-500">
                        This person's profile summary is not publicly visible. Connect to see more.
                    </p>
                </section>
            )}
        </div>
    );
}
