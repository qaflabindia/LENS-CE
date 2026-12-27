import React, { useState } from 'react';
import { Trash2, Plus } from 'lucide-react';
import api from '../../../../lib/api';
import { cn } from '../../../../lib/utils';
import type { LensProfile, EmploymentRecord } from '../../types';
import { avatarPalette, fmtDate } from '../../utils';
import { Field, SaveButton, fieldCls } from './ModalShared';

const EMPTY_EMP = {
    orgName: '', roleTitle: '', department: '', seniorityBand: '',
    startDate: '', endDate: '', status: 'CURRENT' as 'CURRENT' | 'ALUMNI',
};

export function EmploymentTab({ lensProfile, saving, setSaving, setErr, onSaved }: {
    lensProfile: LensProfile;
    saving: boolean;
    setSaving: (v: boolean) => void;
    setErr: (v: string | null) => void;
    onSaved: () => void;
}) {
    const [records, setRecords] = useState<EmploymentRecord[]>(lensProfile.employment);
    const [adding, setAdding]   = useState(false);
    const [form, setForm]       = useState({ ...EMPTY_EMP });

    const set = (key: keyof typeof EMPTY_EMP) =>
        (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
            setForm((f) => ({ ...f, [key]: e.target.value }));

    const addRecord = async () => {
        if (!form.orgName || !form.roleTitle || !form.startDate) {
            setErr('Company, title, and start date are required.');
            return;
        }
        setSaving(true);
        setErr(null);
        try {
            await api.post('/lix/employment', {
                ...form,
                endDate: form.status === 'CURRENT' ? null : form.endDate || null,
            });
            onSaved();
        } catch {
            setErr('Could not add employment record.');
        } finally {
            setSaving(false);
        }
    };

    const removeRecord = async (id: string) => {
        setSaving(true);
        setErr(null);
        try {
            await api.delete(`/lix/employment/${id}`);
            setRecords((r) => r.filter((x) => x.id !== id));
        } catch {
            setErr('Could not remove employment record.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="space-y-5">
            {records.length > 0 && (
                <div className="space-y-3">
                    <p className="text-xs font-black uppercase tracking-widest text-slate-500">Current records</p>
                    {records.map((rec) => (
                        <div key={rec.id} className="flex items-start gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
                            <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-black', avatarPalette(rec.orgName).bg, avatarPalette(rec.orgName).text)}>
                                {rec.orgName[0]?.toUpperCase()}
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-black text-text-primary">{rec.roleTitle}</p>
                                <p className="text-xs font-semibold text-slate-400">{rec.orgName}</p>
                                <p className="text-[10px] text-slate-600">
                                    {fmtDate(rec.startDate)} – {rec.endDate ? fmtDate(rec.endDate) : 'Present'}
                                </p>
                            </div>
                            <button
                                onClick={() => removeRecord(rec.id)}
                                disabled={saving}
                                className="shrink-0 rounded-lg p-1.5 text-slate-600 transition-all hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-40"
                            >
                                <Trash2 className="h-4 w-4" />
                            </button>
                        </div>
                    ))}
                </div>
            )}

            {adding ? (
                <div className="space-y-4 rounded-xl border border-primary/20 bg-primary/[0.04] p-5">
                    <p className="text-xs font-black uppercase tracking-widest text-primary">New employment record</p>
                    <div className="grid grid-cols-2 gap-4">
                        <Field label="Company" required>
                            <input value={form.orgName} onChange={set('orgName')} placeholder="Company name" className={fieldCls} />
                        </Field>
                        <Field label="Job Title" required>
                            <input value={form.roleTitle} onChange={set('roleTitle')} placeholder="e.g. Senior Engineer" className={fieldCls} />
                        </Field>
                        <Field label="Department">
                            <input value={form.department} onChange={set('department')} placeholder="e.g. Engineering" className={fieldCls} />
                        </Field>
                        <Field label="Seniority Band">
                            <input value={form.seniorityBand} onChange={set('seniorityBand')} placeholder="e.g. IC4" className={fieldCls} />
                        </Field>
                        <Field label="Start Date" required>
                            <input type="date" value={form.startDate} onChange={set('startDate')} className={fieldCls} />
                        </Field>
                        <Field label="Status">
                            <select value={form.status} onChange={set('status')} className={fieldCls}>
                                <option value="CURRENT">Current</option>
                                <option value="ALUMNI">Alumni (ended)</option>
                            </select>
                        </Field>
                        {form.status === 'ALUMNI' && (
                            <Field label="End Date">
                                <input type="date" value={form.endDate} onChange={set('endDate')} className={fieldCls} />
                            </Field>
                        )}
                    </div>
                    <div className="flex gap-2">
                        <SaveButton saving={saving} label="Add Record" onClick={addRecord} />
                        <button
                            onClick={() => { setAdding(false); setForm({ ...EMPTY_EMP }); }}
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
                    Add employment record
                </button>
            )}
        </div>
    );
}
