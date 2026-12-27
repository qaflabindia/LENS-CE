import React, { useState } from 'react';
import { Trash2, Plus } from 'lucide-react';
import api from '../../../../lib/api';
import type { LensProfile } from '../../types';
import { Field, SaveButton, fieldCls } from './ModalShared';

export function EducationTab({ lensProfile, saving, setSaving, setErr, onSaved }: {
    lensProfile: LensProfile; saving: boolean; setSaving: (v: boolean) => void; setErr: (v: string | null) => void; onSaved: () => void;
}) {
    const [adding, setAdding] = useState(false);
    const [form, setForm] = useState({ schoolName: '', degree: '', fieldOfStudy: '', startYear: '', endYear: '', grade: '', description: '' });
    const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

    const addEdu = async () => {
        if (!form.schoolName.trim()) { setErr('School name is required'); return; }
        setSaving(true); setErr(null);
        try {
            await api.post('/lix/education', {
                schoolName: form.schoolName, degree: form.degree || null, fieldOfStudy: form.fieldOfStudy || null,
                startYear: form.startYear ? parseInt(form.startYear) : null, endYear: form.endYear ? parseInt(form.endYear) : null,
                grade: form.grade || null, description: form.description || null,
            });
            setAdding(false); setForm({ schoolName: '', degree: '', fieldOfStudy: '', startYear: '', endYear: '', grade: '', description: '' });
            onSaved();
        } catch { setErr('Failed to save education record'); }
        finally { setSaving(false); }
    };

    const deleteEdu = async (id: string) => {
        setSaving(true); setErr(null);
        try { await api.delete(`/lix/education/${id}`); onSaved(); }
        catch { setErr('Failed to delete education record'); }
        finally { setSaving(false); }
    };

    return (
        <div className="space-y-4">
            {(lensProfile.education ?? []).map((edu) => (
                <div key={edu.id} className="flex items-start gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-black text-text-primary">{edu.schoolName}</p>
                        {(edu.degree || edu.fieldOfStudy) && (
                            <p className="mt-0.5 text-xs text-slate-400">{[edu.degree, edu.fieldOfStudy].filter(Boolean).join(', ')}</p>
                        )}
                        {(edu.startYear || edu.endYear) && (
                            <p className="mt-0.5 text-[10px] text-slate-600">
                                {edu.startYear ?? ''}{edu.endYear ? ` – ${edu.endYear}` : ''}
                            </p>
                        )}
                    </div>
                    <button onClick={() => deleteEdu(edu.id)} disabled={saving}
                        className="shrink-0 rounded-lg p-1.5 text-slate-600 transition-all hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-40">
                        <Trash2 className="h-3.5 w-3.5" />
                    </button>
                </div>
            ))}
            {adding ? (
                <div className="space-y-4 rounded-xl border border-primary/20 bg-primary/[0.04] p-5">
                    <p className="text-xs font-black uppercase tracking-widest text-primary">Add Education</p>
                    <Field label="School / University" required>
                        <input value={form.schoolName} onChange={set('schoolName')} placeholder="e.g. IIM Bangalore" className={fieldCls} />
                    </Field>
                    <div className="grid grid-cols-2 gap-4">
                        <Field label="Degree">
                            <input value={form.degree} onChange={set('degree')} placeholder="e.g. MBA" className={fieldCls} />
                        </Field>
                        <Field label="Field of Study">
                            <input value={form.fieldOfStudy} onChange={set('fieldOfStudy')} placeholder="e.g. Finance" className={fieldCls} />
                        </Field>
                        <Field label="Start Year">
                            <input type="number" value={form.startYear} onChange={set('startYear')} placeholder="2018" className={fieldCls} />
                        </Field>
                        <Field label="End Year">
                            <input type="number" value={form.endYear} onChange={set('endYear')} placeholder="2020" className={fieldCls} />
                        </Field>
                    </div>
                    <Field label="Grade / CGPA">
                        <input value={form.grade} onChange={set('grade')} placeholder="8.5 / 10" className={fieldCls} />
                    </Field>
                    <Field label="Description">
                        <textarea value={form.description} onChange={set('description')} rows={3} placeholder="Activities, thesis, achievements…" className={`${fieldCls} h-auto py-2`} />
                    </Field>
                    <div className="flex gap-2">
                        <SaveButton saving={saving} label="Add Education" onClick={addEdu} />
                        <button onClick={() => setAdding(false)} className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-2 text-xs font-black text-slate-400 transition-all hover:text-white">Cancel</button>
                    </div>
                </div>
            ) : (
                <button onClick={() => setAdding(true)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/[0.12] py-3 text-xs font-black text-slate-500 transition-all hover:border-primary/30 hover:text-primary">
                    <Plus className="h-4 w-4" /> Add education
                </button>
            )}
        </div>
    );
}
