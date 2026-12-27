import {
    Award,
    Briefcase,
    CircleDollarSign,
    ExternalLink,
    FileText,
    Handshake,
    Layers,
    Network,
    ShieldCheck,
    Sparkles,
    Star,
} from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { LensProfile } from '../types';
import { avatarPalette, fmtDate, initials } from '../utils';
import { SectionCard } from './ProfileCommon';

export function HumanProfileExtraSections({ lio }: { lio: LensProfile }) {
    return (
        <>
            {/* Projects */}
            {lio.projects && lio.projects.length > 0 && (
                <SectionCard icon={Layers} title="Projects" count={lio.projects.length}>
                    <div className="space-y-5 divide-y divide-white/[0.04]">
                        {lio.projects.map((proj, i) => (
                            <div key={proj.id} className={cn(i > 0 && 'pt-5')}>
                                <div className="flex items-start justify-between gap-2">
                                    <h4 className="text-sm font-black text-text-primary">{proj.title}</h4>
                                    {proj.projectUrl && (
                                        <a href={proj.projectUrl} target="_blank" rel="noreferrer"
                                            className="shrink-0 text-primary hover:text-primary/80">
                                            <ExternalLink className="h-4 w-4" />
                                        </a>
                                    )}
                                </div>
                                {proj.associatedOrgName && <p className="mt-0.5 text-xs text-slate-500">at {proj.associatedOrgName}</p>}
                                {(proj.startDate || proj.endDate) && (
                                    <p className="mt-0.5 text-xs text-slate-500">
                                        {proj.startDate ? fmtDate(proj.startDate) : ''}{proj.isCurrent ? ' – Present' : proj.endDate ? ` – ${fmtDate(proj.endDate)}` : ''}
                                    </p>
                                )}
                                {proj.description && <p className="mt-2 text-xs text-slate-400">{proj.description}</p>}
                                {proj.skills && proj.skills.length > 0 && (
                                    <div className="mt-2 flex flex-wrap gap-1">
                                        {proj.skills.map((s) => (
                                            <span key={s} className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[10px] font-bold text-slate-400">{s}</span>
                                        ))}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                </SectionCard>
            )}

            {/* Publications */}
            {lio.publications && lio.publications.length > 0 && (
                <SectionCard icon={FileText} title="Publications" count={lio.publications.length}>
                    <div className="space-y-5 divide-y divide-white/[0.04]">
                        {lio.publications.map((pub, i) => (
                            <div key={pub.id} className={cn(i > 0 && 'pt-5')}>
                                <div className="flex items-start justify-between gap-2">
                                    <h4 className="text-sm font-black text-text-primary">{pub.title}</h4>
                                    {pub.publicationUrl && (
                                        <a href={pub.publicationUrl} target="_blank" rel="noreferrer"
                                            className="shrink-0 text-primary hover:text-primary/80">
                                            <ExternalLink className="h-4 w-4" />
                                        </a>
                                    )}
                                </div>
                                <p className="mt-0.5 text-sm font-semibold text-slate-300">{pub.publisher}</p>
                                {pub.publicationDate && <p className="mt-0.5 text-xs text-slate-500">{fmtDate(pub.publicationDate)}</p>}
                                {pub.coAuthors && pub.coAuthors.length > 0 && (
                                    <p className="mt-0.5 text-xs text-slate-500">Co-authors: {pub.coAuthors.join(', ')}</p>
                                )}
                                {pub.description && <p className="mt-2 text-xs text-slate-400">{pub.description}</p>}
                            </div>
                        ))}
                    </div>
                </SectionCard>
            )}

            {/* Recommendations */}
            {lio.recommendations && lio.recommendations.length > 0 && (
                <SectionCard icon={Star} title="Recommendations" count={lio.recommendations.length}>
                    <div className="space-y-5 divide-y divide-white/[0.04]">
                        {lio.recommendations.map((rec, i) => (
                            <div key={rec.id} className={cn(i > 0 && 'pt-5')}>
                                <div className="flex gap-3">
                                    <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-black', avatarPalette(rec.recommenderName).bg, avatarPalette(rec.recommenderName).text)}>
                                        {initials(rec.recommenderName)}
                                    </div>
                                    <div className="min-w-0">
                                        <h4 className="text-sm font-black text-text-primary">{rec.recommenderName}</h4>
                                        <p className="text-xs text-slate-400">{rec.recommenderTitle}</p>
                                        {rec.recommendationDate && <p className="text-xs text-slate-600">{fmtDate(rec.recommendationDate)}</p>}
                                    </div>
                                </div>
                                <blockquote className="mt-3 border-l-2 border-primary/30 pl-3 text-xs leading-relaxed text-slate-300 italic">
                                    {rec.recommendationText}
                                </blockquote>
                            </div>
                        ))}
                    </div>
                </SectionCard>
            )}

            {/* Volunteer */}
            {lio.volunteerExperience && lio.volunteerExperience.length > 0 && (
                <SectionCard icon={Handshake} title="Volunteering">
                    <div className="space-y-6 divide-y divide-white/[0.04]">
                        {lio.volunteerExperience.map((vol, i) => (
                            <div key={vol.id} className={cn('flex gap-4', i > 0 && 'pt-6')}>
                                <div className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-lg font-black', avatarPalette(vol.organisation).bg, avatarPalette(vol.organisation).text)}>
                                    {vol.organisation[0]?.toUpperCase() ?? 'V'}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <h4 className="text-sm font-black text-text-primary">{vol.role}</h4>
                                    <p className="mt-0.5 text-sm font-semibold text-slate-300">{vol.organisation}</p>
                                    {vol.cause && <p className="mt-0.5 text-xs text-slate-500">{vol.cause}</p>}
                                    {(vol.startDate || vol.endDate) && (
                                        <p className="mt-0.5 text-xs text-slate-500">
                                            {vol.startDate ? fmtDate(vol.startDate) : ''}{vol.isCurrent ? ' – Present' : vol.endDate ? ` – ${fmtDate(vol.endDate)}` : ''}
                                        </p>
                                    )}
                                    {vol.description && <p className="mt-2 text-xs text-slate-400">{vol.description}</p>}
                                </div>
                            </div>
                        ))}
                    </div>
                </SectionCard>
            )}

            {/* Honors & Awards */}
            {lio.honorsAndAwards && lio.honorsAndAwards.length > 0 && (
                <SectionCard icon={Award} title="Honors & Awards" count={lio.honorsAndAwards.length}>
                    <div className="space-y-4">
                        {lio.honorsAndAwards.map((h) => (
                            <div key={h.id} className="flex items-start gap-3">
                                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10">
                                    <Award className="h-4 w-4 text-amber-300" />
                                </div>
                                <div>
                                    <h4 className="text-sm font-black text-text-primary">{h.title}</h4>
                                    {h.issuedBy && <p className="text-xs text-slate-400">{h.issuedBy}</p>}
                                    {h.issueDate && <p className="text-xs text-slate-500">{fmtDate(h.issueDate)}</p>}
                                    {h.description && <p className="mt-1 text-xs text-slate-400">{h.description}</p>}
                                </div>
                            </div>
                        ))}
                    </div>
                </SectionCard>
            )}

            {/* Languages */}
            {lio.languages && lio.languages.length > 0 && (
                <SectionCard icon={Sparkles} title="Languages">
                    <div className="flex flex-wrap gap-3">
                        {lio.languages.map((lang) => (
                            <div key={lang.id} className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-2.5">
                                <p className="text-sm font-black text-text-primary">{lang.language}</p>
                                <p className="text-[10px] font-semibold text-slate-500">
                                    {lang.proficiency.replace(/_/g, ' ')}
                                </p>
                                {(lang.canRead !== undefined || lang.canWrite !== undefined || lang.canSpeak !== undefined) && (
                                    <div className="mt-1 flex gap-1">
                                        {lang.canRead && <span className="text-[9px] font-black text-slate-600 uppercase">R</span>}
                                        {lang.canWrite && <span className="text-[9px] font-black text-slate-600 uppercase">W</span>}
                                        {lang.canSpeak && <span className="text-[9px] font-black text-slate-600 uppercase">S</span>}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                </SectionCard>
            )}

            {/* IT Skills */}
            {lio.itSkills && lio.itSkills.length > 0 && (
                <SectionCard icon={Layers} title="IT Skills" count={lio.itSkills.length}>
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                            <thead>
                                <tr className="border-b border-white/[0.06]">
                                    <th className="pb-2 text-left font-black text-slate-500">Skill</th>
                                    <th className="pb-2 text-left font-black text-slate-500">Version</th>
                                    <th className="pb-2 text-left font-black text-slate-500">Last Used</th>
                                    <th className="pb-2 text-left font-black text-slate-500">Experience</th>
                                    <th className="pb-2 text-left font-black text-slate-500">Level</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-white/[0.04]">
                                {lio.itSkills.map((s) => (
                                    <tr key={s.id} className="group">
                                        <td className="py-2 font-black text-text-primary">{s.skillName}</td>
                                        <td className="py-2 text-slate-400">{s.version ?? '—'}</td>
                                        <td className="py-2 text-slate-400">{s.lastUsedYear ?? '—'}</td>
                                        <td className="py-2 text-slate-400">
                                            {(s.experienceYears || s.experienceMonths) ? `${s.experienceYears ?? 0}y ${s.experienceMonths ?? 0}m` : '—'}
                                        </td>
                                        <td className="py-2">
                                            <span className={cn('rounded-md border px-2 py-0.5 text-[9px] font-black uppercase tracking-wider',
                                                s.proficiency === 'EXPERT' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' :
                                                s.proficiency === 'ADVANCED' ? 'border-amber-500/30 bg-amber-500/10 text-amber-300' :
                                                s.proficiency === 'INTERMEDIATE' ? 'border-blue-500/30 bg-blue-500/10 text-blue-300' :
                                                'border-white/[0.08] bg-white/[0.03] text-slate-500',
                                            )}>{s.proficiency}</span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </SectionCard>
            )}

            {/* Presentations */}
            {lio.presentations && lio.presentations.length > 0 && (
                <SectionCard icon={FileText} title="Presentations" count={lio.presentations.length}>
                    <div className="space-y-4">
                        {lio.presentations.map((p) => (
                            <div key={p.id} className="flex items-start gap-3">
                                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-blue-500/30 bg-blue-500/10">
                                    <FileText className="h-4 w-4 text-blue-300" />
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-start justify-between gap-2">
                                        <h4 className="text-sm font-black text-text-primary">{p.title}</h4>
                                        {p.presentationUrl && (
                                            <a href={p.presentationUrl} target="_blank" rel="noreferrer" className="text-primary hover:text-primary/80">
                                                <ExternalLink className="h-3.5 w-3.5" />
                                            </a>
                                        )}
                                    </div>
                                    {p.presentedAt && <p className="text-xs text-slate-500">{p.presentedAt}</p>}
                                    {p.description && <p className="mt-1 text-xs text-slate-400">{p.description}</p>}
                                </div>
                            </div>
                        ))}
                    </div>
                </SectionCard>
            )}

            {/* Patents */}
            {lio.patents && lio.patents.length > 0 && (
                <SectionCard icon={ShieldCheck} title="Patents" count={lio.patents.length}>
                    <div className="space-y-4">
                        {lio.patents.map((p) => (
                            <div key={p.id} className="flex items-start gap-3">
                                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-violet-500/30 bg-violet-500/10">
                                    <ShieldCheck className="h-4 w-4 text-violet-300" />
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-start justify-between gap-2">
                                        <h4 className="text-sm font-black text-text-primary">{p.title}</h4>
                                        <span className={cn('shrink-0 rounded-md border px-2 py-0.5 text-[9px] font-black uppercase',
                                            p.status === 'GRANTED' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' :
                                            p.status === 'FILED' ? 'border-amber-500/30 bg-amber-500/10 text-amber-300' :
                                            p.status === 'PUBLISHED' ? 'border-blue-500/30 bg-blue-500/10 text-blue-300' :
                                            'border-white/[0.08] text-slate-500',
                                        )}>{p.status}</span>
                                    </div>
                                    {p.patentNumber && <p className="text-xs text-slate-500">Patent #{p.patentNumber}</p>}
                                    {p.filedDate && <p className="text-xs text-slate-500">Filed {fmtDate(p.filedDate)}{p.grantedDate ? ` · Granted ${fmtDate(p.grantedDate)}` : ''}</p>}
                                    {p.inventors && p.inventors.length > 0 && <p className="text-xs text-slate-500">Inventors: {p.inventors.join(', ')}</p>}
                                    {p.description && <p className="mt-1 text-xs text-slate-400">{p.description}</p>}
                                </div>
                            </div>
                        ))}
                    </div>
                </SectionCard>
            )}

            {/* Work Samples */}
            {lio.workSamples && lio.workSamples.length > 0 && (
                <SectionCard icon={Briefcase} title="Work Samples" count={lio.workSamples.length}>
                    <div className="flex flex-wrap gap-3">
                        {lio.workSamples.map((s) => (
                            <a key={s.id} href={s.url} target="_blank" rel="noreferrer"
                                className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.02] px-4 py-2.5 transition-all hover:border-primary/30 hover:bg-primary/[0.04]">
                                <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
                                <div>
                                    <p className="text-xs font-black text-text-primary">{s.title}</p>
                                    {s.description && <p className="text-[10px] text-slate-500 line-clamp-1">{s.description}</p>}
                                </div>
                            </a>
                        ))}
                    </div>
                </SectionCard>
            )}

            {/* Online Profiles */}
            {lio.onlineProfiles && lio.onlineProfiles.length > 0 && (
                <SectionCard icon={Network} title="Online Profiles">
                    <div className="flex flex-wrap gap-2">
                        {lio.onlineProfiles.map((op) => (
                            <a key={op.id} href={op.url} target="_blank" rel="noreferrer"
                                className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.02] px-3 py-2 text-xs font-black text-text-primary transition-all hover:border-primary/30 hover:text-primary">
                                <ExternalLink className="h-3 w-3 opacity-60" />
                                {op.profileName}
                            </a>
                        ))}
                    </div>
                </SectionCard>
            )}

            {/* Career Preferences */}
            {lio.careerProfile && (
                <SectionCard icon={CircleDollarSign} title="Career Preferences">
                    <div className="grid grid-cols-2 gap-x-6 gap-y-3">
                        {lio.careerProfile.currentIndustry && (
                            <div>
                                <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Industry</p>
                                <p className="mt-0.5 text-sm text-text-primary">{lio.careerProfile.currentIndustry}</p>
                            </div>
                        )}
                        {lio.careerProfile.jobRole && (
                            <div>
                                <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Target Role</p>
                                <p className="mt-0.5 text-sm text-text-primary">{lio.careerProfile.jobRole}</p>
                            </div>
                        )}
                        {lio.careerProfile.desiredJobType && (
                            <div>
                                <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Job Type</p>
                                <p className="mt-0.5 text-sm text-text-primary">{lio.careerProfile.desiredJobType.replace(/_/g, ' ')}</p>
                            </div>
                        )}
                        {lio.careerProfile.preferredShift && (
                            <div>
                                <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Preferred Shift</p>
                                <p className="mt-0.5 text-sm text-text-primary">{lio.careerProfile.preferredShift}</p>
                            </div>
                        )}
                        {lio.careerProfile.preferredWorkLocations && lio.careerProfile.preferredWorkLocations.length > 0 && (
                            <div className="col-span-2">
                                <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Preferred Locations</p>
                                <div className="mt-1 flex flex-wrap gap-1">
                                    {lio.careerProfile.preferredWorkLocations.map((loc) => (
                                        <span key={loc} className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[10px] font-bold text-slate-300">{loc}</span>
                                    ))}
                                </div>
                            </div>
                        )}
                        {lio.careerProfile.expectedSalaryAmount && (
                            <div>
                                <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Expected Salary</p>
                                <p className="mt-0.5 text-sm text-text-primary">
                                    {lio.careerProfile.expectedSalaryCurrency ?? 'INR'} {lio.careerProfile.expectedSalaryAmount.toLocaleString()}
                                    {lio.careerProfile.expectedSalaryNegotiable ? ' · Negotiable' : ''}
                                </p>
                            </div>
                        )}
                    </div>
                </SectionCard>
            )}
        </>
    );
}
