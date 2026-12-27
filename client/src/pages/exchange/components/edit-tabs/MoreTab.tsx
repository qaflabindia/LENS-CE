import React, { useState } from 'react';
import { Network, X, Plus } from 'lucide-react';
import { Trash2 } from 'lucide-react';
import api from '../../../../lib/api';
import { cn } from '../../../../lib/utils';
import type { LensProfile, LanguageProficiency } from '../../types';
import { PLATFORMS_BY_CATEGORY, SOCIAL_PLATFORMS, type PlatformCategory } from '../../../../constants/socialPlatforms';
import { Field, SaveButton, fieldCls } from './ModalShared';

const PLATFORM_CATEGORY_ORDER: PlatformCategory[] = [
    'Professional Network',
    'Developer & Tech',
    'Creative Portfolio',
    'Video Platform',
    'Writing & Publishing',
    'Social Network',
    'Indian Platform',
    'Other',
];

export function OnlineProfilesSection({ lensProfile, saving, setSaving, setErr, onSaved, adding, setAdding }: {
    lensProfile: LensProfile; saving: boolean; setSaving: (v: boolean) => void;
    setErr: (v: string | null) => void; onSaved: () => void;
    adding: boolean; setAdding: (v: boolean) => void;
}) {
    const [selectedPlatform, setSelectedPlatform] = useState('');
    const [profileName, setProfileName]           = useState('');
    const [url, setUrl]                           = useState('');
    const [search, setSearch]                     = useState('');

    const platformDetail = SOCIAL_PLATFORMS.find((p) => p.name === selectedPlatform);

    const filteredBySearch = search.trim()
        ? SOCIAL_PLATFORMS.filter((p) => p.name.toLowerCase().includes(search.toLowerCase()))
        : null;

    const existing = new Set((lensProfile.onlineProfiles ?? []).map((op) => op.platform));

    const resetForm = () => { setSelectedPlatform(''); setProfileName(''); setUrl(''); setSearch(''); };

    const saveProfile = async () => {
        if (!selectedPlatform) { setErr('Select a platform'); return; }
        if (!url.trim()) { setErr('Profile URL is required'); return; }
        setSaving(true); setErr(null);
        try {
            await api.post('/lix/online-profiles', {
                platform: selectedPlatform,
                profileName: profileName.trim() || selectedPlatform,
                url: url.trim(),
            });
            setAdding(false); resetForm(); onSaved();
        } catch { setErr('Failed to save online profile'); }
        finally { setSaving(false); }
    };

    const deleteProfile = async (id: string) => {
        setSaving(true); setErr(null);
        try { await api.delete(`/lix/online-profiles/${id}`); onSaved(); }
        catch { setErr('Failed to remove profile'); }
        finally { setSaving(false); }
    };

    return (
        <>
            {(lensProfile.onlineProfiles ?? []).map((op) => (
                <div key={op.id} className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-4 py-3">
                    <Network className="h-4 w-4 shrink-0 text-slate-500" />
                    <div className="min-w-0 flex-1">
                        <p className="text-xs font-black text-text-primary">{op.platform}</p>
                        {op.profileName && op.profileName !== op.platform && (
                            <p className="text-[10px] text-slate-500">{op.profileName}</p>
                        )}
                        <a href={op.url} target="_blank" rel="noopener noreferrer"
                            className="mt-0.5 block truncate text-[10px] text-primary/70 hover:text-primary">
                            {op.url}
                        </a>
                    </div>
                    <button onClick={() => deleteProfile(op.id)} disabled={saving}
                        className="shrink-0 rounded-lg p-1.5 text-slate-600 transition-all hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-40">
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>
            ))}

            {adding ? (
                <div className="space-y-4 rounded-xl border border-primary/20 bg-primary/[0.04] p-5">
                    <Field label="Platform" required>
                        <input
                            value={search}
                            onChange={(e) => { setSearch(e.target.value); setSelectedPlatform(''); }}
                            placeholder="Search platforms…"
                            className={fieldCls}
                        />
                        {selectedPlatform && (
                            <div className="mt-1 flex items-center gap-2 rounded-lg bg-primary/10 px-3 py-1.5">
                                <span className="text-xs font-black text-primary">{selectedPlatform}</span>
                                <button onClick={() => { setSelectedPlatform(''); setSearch(''); }} className="ml-auto text-slate-400 hover:text-white">
                                    <X className="h-3 w-3" />
                                </button>
                            </div>
                        )}
                        {!selectedPlatform && (
                            <div className="mt-1 max-h-52 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#0a1020]">
                                {(filteredBySearch
                                    ? [{ category: 'Search results' as PlatformCategory, platforms: filteredBySearch }]
                                    : PLATFORM_CATEGORY_ORDER.map((cat) => ({
                                        category: cat,
                                        platforms: (PLATFORMS_BY_CATEGORY[cat] ?? []).filter((p) => !existing.has(p.name)),
                                    })).filter((g) => g.platforms.length > 0)
                                ).map(({ category, platforms }) => (
                                    <div key={category}>
                                        <p className="sticky top-0 bg-[#0a1020] px-3 py-1 text-[9px] font-black uppercase tracking-widest text-slate-600">{category}</p>
                                        {platforms.map((p) => (
                                            <button key={p.name} onClick={() => { setSelectedPlatform(p.name); setSearch(p.name); }}
                                                className={cn('flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-white/[0.05]',
                                                    existing.has(p.name) ? 'text-slate-600 opacity-50' : 'text-slate-300')}>
                                                {p.name}
                                                {existing.has(p.name) && <span className="ml-auto text-[9px] text-slate-600">added</span>}
                                            </button>
                                        ))}
                                    </div>
                                ))}
                            </div>
                        )}
                    </Field>

                    <Field label="Profile URL" required hint={platformDetail?.hint}>
                        <input value={url} onChange={(e) => setUrl(e.target.value)}
                            placeholder={platformDetail?.baseUrl ?? 'https://…'}
                            className={fieldCls} />
                    </Field>

                    <Field label="Display Name" hint="Optional — defaults to platform name">
                        <input value={profileName} onChange={(e) => setProfileName(e.target.value)}
                            placeholder={selectedPlatform || 'e.g. @myhandle'}
                            className={fieldCls} />
                    </Field>

                    <div className="flex gap-2">
                        <SaveButton saving={saving} label="Add Profile" onClick={saveProfile} />
                        <button onClick={() => { setAdding(false); resetForm(); }}
                            className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-2 text-xs font-black text-slate-400 hover:text-white">
                            Cancel
                        </button>
                    </div>
                </div>
            ) : (
                <button onClick={() => setAdding(true)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/[0.12] py-3 text-xs font-black text-slate-500 hover:border-primary/30 hover:text-primary">
                    <Plus className="h-4 w-4" /> Add online profile
                </button>
            )}
        </>
    );
}

type MoreSection = 'projects' | 'languages' | 'online-profiles' | 'volunteer' | 'honors';

export function MoreTab({ lensProfile, saving, setSaving, setErr, onSaved }: {
    lensProfile: LensProfile; saving: boolean; setSaving: (v: boolean) => void; setErr: (v: string | null) => void; onSaved: () => void;
}) {
    const [section, setSection] = useState<MoreSection>('projects');
    const [adding, setAdding] = useState(false);

    const [pForm, setPForm] = useState({ title: '', description: '', projectUrl: '', startDate: '', endDate: '', isCurrent: false });
    const setPField = (k: keyof typeof pForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setPForm((f) => ({ ...f, [k]: e.target.value }));

    const addProject = async () => {
        if (!pForm.title.trim()) { setErr('Project title is required'); return; }
        setSaving(true); setErr(null);
        try {
            await api.post('/lix/projects', { title: pForm.title, description: pForm.description || null, projectUrl: pForm.projectUrl || null, startDate: pForm.startDate || null, endDate: pForm.endDate || null, isCurrent: pForm.isCurrent });
            setAdding(false); setPForm({ title: '', description: '', projectUrl: '', startDate: '', endDate: '', isCurrent: false }); onSaved();
        } catch { setErr('Failed to save project'); }
        finally { setSaving(false); }
    };

    const [lForm, setLForm] = useState({ language: '', proficiency: 'PROFESSIONAL_WORKING' as LanguageProficiency });

    const addLanguage = async () => {
        if (!lForm.language.trim()) { setErr('Language is required'); return; }
        setSaving(true); setErr(null);
        try {
            await api.post('/lix/languages', { language: lForm.language, proficiency: lForm.proficiency });
            setAdding(false); setLForm({ language: '', proficiency: 'PROFESSIONAL_WORKING' }); onSaved();
        } catch { setErr('Failed to save language'); }
        finally { setSaving(false); }
    };

    const deleteItem = async (path: string) => {
        setSaving(true); setErr(null);
        try { await api.delete(path); onSaved(); }
        catch { setErr('Failed to delete'); }
        finally { setSaving(false); }
    };

    const SECTIONS: { id: MoreSection; label: string }[] = [
        { id: 'projects',        label: 'Projects'        },
        { id: 'languages',       label: 'Languages'       },
        { id: 'online-profiles', label: 'Online Profiles' },
        { id: 'volunteer',       label: 'Volunteer'       },
        { id: 'honors',          label: 'Honors'          },
    ];

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap gap-1">
                {SECTIONS.map((s) => (
                    <button key={s.id} onClick={() => { setSection(s.id); setAdding(false); }}
                        className={cn('rounded-lg border px-3 py-1.5 text-[11px] font-black transition-all',
                            section === s.id ? 'border-primary/30 bg-primary/10 text-primary' : 'border-white/[0.08] bg-white/[0.03] text-slate-500 hover:text-slate-300')}>
                        {s.label}
                    </button>
                ))}
            </div>

            {section === 'projects' && (
                <>
                    {(lensProfile.projects ?? []).map((proj) => (
                        <div key={proj.id} className="flex items-start gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-black text-text-primary">{proj.title}</p>
                                {proj.associatedOrgName && <p className="mt-0.5 text-xs text-slate-400">at {proj.associatedOrgName}</p>}
                                {proj.description && <p className="mt-1 text-xs text-slate-500 line-clamp-2">{proj.description}</p>}
                            </div>
                            <button onClick={() => deleteItem(`/lix/projects/${proj.id}`)} disabled={saving}
                                className="shrink-0 rounded-lg p-1.5 text-slate-600 transition-all hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-40">
                                <Trash2 className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    ))}
                    {adding ? (
                        <div className="space-y-4 rounded-xl border border-primary/20 bg-primary/[0.04] p-5">
                            <Field label="Project Title" required>
                                <input value={pForm.title} onChange={setPField('title')} placeholder="e.g. LENS Intelligence Exchange" className={fieldCls} />
                            </Field>
                            <div className="grid grid-cols-2 gap-4">
                                <Field label="Start Date">
                                    <input type="month" value={pForm.startDate} onChange={setPField('startDate')} className={fieldCls} />
                                </Field>
                                <Field label="End Date">
                                    <input type="month" value={pForm.endDate} onChange={setPField('endDate')} disabled={pForm.isCurrent} className={fieldCls} />
                                </Field>
                            </div>
                            <label className="flex items-center gap-2 text-xs font-semibold text-slate-400 cursor-pointer">
                                <input type="checkbox" checked={pForm.isCurrent} onChange={(e) => setPForm((f) => ({ ...f, isCurrent: e.target.checked }))} className="rounded" />
                                Currently working on this
                            </label>
                            <Field label="Project URL">
                                <input value={pForm.projectUrl} onChange={setPField('projectUrl')} placeholder="https://…" className={fieldCls} />
                            </Field>
                            <Field label="Description">
                                <textarea value={pForm.description} onChange={setPField('description')} rows={3} className={`${fieldCls} h-auto py-2`} placeholder="What the project does, your role…" />
                            </Field>
                            <div className="flex gap-2">
                                <SaveButton saving={saving} label="Add Project" onClick={addProject} />
                                <button onClick={() => setAdding(false)} className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-2 text-xs font-black text-slate-400 hover:text-white">Cancel</button>
                            </div>
                        </div>
                    ) : (
                        <button onClick={() => setAdding(true)} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/[0.12] py-3 text-xs font-black text-slate-500 hover:border-primary/30 hover:text-primary">
                            <Plus className="h-4 w-4" /> Add project
                        </button>
                    )}
                </>
            )}

            {section === 'languages' && (
                <>
                    <div className="flex flex-wrap gap-2">
                        {(lensProfile.languages ?? []).map((lang) => (
                            <div key={lang.id} className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.02] px-3 py-2">
                                <div>
                                    <p className="text-xs font-black text-text-primary">{lang.language}</p>
                                    <p className="text-[10px] text-slate-500">{lang.proficiency.replace(/_/g, ' ')}</p>
                                </div>
                                <button onClick={() => deleteItem(`/lix/languages/${lang.id}`)} disabled={saving}
                                    className="ml-1 rounded-md p-1 text-slate-600 hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-40">
                                    <X className="h-3 w-3" />
                                </button>
                            </div>
                        ))}
                    </div>
                    {adding ? (
                        <div className="space-y-4 rounded-xl border border-primary/20 bg-primary/[0.04] p-5">
                            <div className="grid grid-cols-2 gap-4">
                                <Field label="Language" required>
                                    <input value={lForm.language} onChange={(e) => setLForm((f) => ({ ...f, language: e.target.value }))} placeholder="e.g. Tamil" className={fieldCls} />
                                </Field>
                                <Field label="Proficiency">
                                    <select value={lForm.proficiency} onChange={(e) => setLForm((f) => ({ ...f, proficiency: e.target.value as LanguageProficiency }))} className={fieldCls}>
                                        {(['ELEMENTARY', 'LIMITED_WORKING', 'PROFESSIONAL_WORKING', 'FULL_PROFESSIONAL', 'NATIVE_OR_BILINGUAL'] as LanguageProficiency[]).map((p) => (
                                            <option key={p} value={p}>{p.replace(/_/g, ' ')}</option>
                                        ))}
                                    </select>
                                </Field>
                            </div>
                            <div className="flex gap-2">
                                <SaveButton saving={saving} label="Add Language" onClick={addLanguage} />
                                <button onClick={() => setAdding(false)} className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-2 text-xs font-black text-slate-400 hover:text-white">Cancel</button>
                            </div>
                        </div>
                    ) : (
                        <button onClick={() => setAdding(true)} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/[0.12] py-3 text-xs font-black text-slate-500 hover:border-primary/30 hover:text-primary">
                            <Plus className="h-4 w-4" /> Add language
                        </button>
                    )}
                </>
            )}

            {section === 'online-profiles' && (
                <OnlineProfilesSection lensProfile={lensProfile} saving={saving} setSaving={setSaving} setErr={setErr} onSaved={onSaved} adding={adding} setAdding={setAdding} />
            )}

            {section === 'volunteer' && (
                <div className="py-6 text-center text-xs font-semibold text-slate-600">
                    Volunteer experience editing coming in the next iteration.
                </div>
            )}

            {section === 'honors' && (
                <div className="py-6 text-center text-xs font-semibold text-slate-600">
                    Honors &amp; awards editing coming in the next iteration.
                </div>
            )}
        </div>
    );
}
