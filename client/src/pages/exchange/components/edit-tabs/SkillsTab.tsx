import React, { useState } from 'react';
import { X, Plus } from 'lucide-react';
import api from '../../../../lib/api';
import { cn } from '../../../../lib/utils';
import type { LensProfile, VerifiedSkillRecord } from '../../types';
import { SKILL_TIER } from '../../utils';
import { Field, SaveButton, fieldCls } from './ModalShared';

const PROFICIENCY_OPTIONS = ['demonstrated', 'proficient', 'expert'];

export function SkillsTab({ lensProfile, saving, setSaving, setErr, onSaved }: {
    lensProfile: LensProfile;
    saving: boolean;
    setSaving: (v: boolean) => void;
    setErr: (v: string | null) => void;
    onSaved: () => void;
}) {
    const [skills, setSkills]   = useState<VerifiedSkillRecord[]>(lensProfile.skills);
    const [adding, setAdding]   = useState(false);
    const [form, setForm]       = useState({ skillName: '', category: '', proficiencyLevel: 'demonstrated' });

    const set = (key: keyof typeof form) =>
        (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
            setForm((f) => ({ ...f, [key]: e.target.value }));

    const addSkill = async () => {
        if (!form.skillName) { setErr('Skill name is required.'); return; }
        setSaving(true);
        setErr(null);
        try {
            await api.post('/lix/skills', { ...form, verificationSource: 'SELF_REPORTED' });
            onSaved();
        } catch {
            setErr('Could not add skill.');
        } finally {
            setSaving(false);
        }
    };

    const removeSkill = async (id: string) => {
        setSaving(true);
        setErr(null);
        try {
            await api.delete(`/lix/skills/${id}`);
            setSkills((s) => s.filter((x) => x.id !== id));
        } catch {
            setErr('Could not remove skill.');
        } finally {
            setSaving(false);
        }
    };

    const tiers = Object.keys(SKILL_TIER);
    const byTier  = tiers.reduce<Record<string, VerifiedSkillRecord[]>>((acc, t) => {
        acc[t] = skills.filter((s) => s.verificationSource === t);
        return acc;
    }, {});

    return (
        <div className="space-y-5">
            {tiers.map((tier) => {
                if (byTier[tier].length === 0) return null;
                const t    = SKILL_TIER[tier];
                const TIcon = t.icon;
                return (
                    <div key={tier}>
                        <div className={cn('mb-2 flex items-center gap-2 rounded-lg border px-3 py-1.5 w-fit', t.bg, t.border)}>
                            <TIcon className={cn('h-3 w-3', t.color)} />
                            <span className={cn('text-[9px] font-black uppercase tracking-widest', t.color)}>{t.label}</span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {byTier[tier].map((skill) => (
                                <div key={skill.id} className={cn('group flex items-center gap-2 rounded-lg border px-3 py-1.5', t.bg, t.border)}>
                                    <span className={cn('text-xs font-bold', t.color)}>{skill.skillName}</span>
                                    {skill.verificationSource === 'SELF_REPORTED' && (
                                        <button
                                            onClick={() => removeSkill(skill.id)}
                                            disabled={saving}
                                            className="text-slate-600 opacity-0 transition-all hover:text-rose-400 group-hover:opacity-100 disabled:opacity-40"
                                        >
                                            <X className="h-3 w-3" />
                                        </button>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                );
            })}

            {skills.length === 0 && (
                <p className="text-xs font-semibold text-slate-500">No skills added yet. Add your first skill below.</p>
            )}

            {adding ? (
                <div className="space-y-4 rounded-xl border border-primary/20 bg-primary/[0.04] p-5">
                    <p className="text-xs font-black uppercase tracking-widest text-primary">Add skill</p>
                    <div className="grid grid-cols-2 gap-4">
                        <Field label="Skill Name" required>
                            <input value={form.skillName} onChange={set('skillName')} placeholder="e.g. Financial Modelling" className={fieldCls} />
                        </Field>
                        <Field label="Category">
                            <input value={form.category} onChange={set('category')} placeholder="e.g. Finance" className={fieldCls} />
                        </Field>
                        <Field label="Proficiency" hint="Self-reported — starts as unverified">
                            <select value={form.proficiencyLevel} onChange={set('proficiencyLevel')} className={fieldCls}>
                                {PROFICIENCY_OPTIONS.map((o) => (
                                    <option key={o} value={o}>{o.charAt(0).toUpperCase() + o.slice(1)}</option>
                                ))}
                            </select>
                        </Field>
                    </div>
                    <p className="text-[10px] font-semibold text-slate-600">
                        New skills are added as Self-reported. Tier upgrades happen automatically from peer/org attestations and GASTI task records.
                    </p>
                    <div className="flex gap-2">
                        <SaveButton saving={saving} label="Add Skill" onClick={addSkill} />
                        <button
                            onClick={() => { setAdding(false); setForm({ skillName: '', category: '', proficiencyLevel: 'demonstrated' }); }}
                            className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-2 text-xs font-black text-slate-400 transition-all hover:text-white"
                        >
                            Cancel
                        </button>
                    </div>
                </div>
            ) : (
                <button
                    onClick={() => setAdding(true)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/[0.12] py-3 text-xs font-black text-slate-500 transition-all hover:border-primary/30 hover:text-primary"
                >
                    <Plus className="h-4 w-4" />
                    Add a skill
                </button>
            )}
        </div>
    );
}
