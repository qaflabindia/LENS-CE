import React, { useState } from 'react';
import { Trash2, Plus } from 'lucide-react';
import api from '../../../../lib/api';
import type { LensProfile } from '../../types';
import { fmtDate } from '../../utils';
import { Field, SaveButton, fieldCls } from './ModalShared';

export function CertificationsTab({ lensProfile, saving, setSaving, setErr, onSaved }: {
    lensProfile: LensProfile; saving: boolean; setSaving: (v: boolean) => void; setErr: (v: string | null) => void; onSaved: () => void;
}) {
    const [adding, setAdding] = useState(false);
    const [form, setForm] = useState({ name: '', issuingOrganisation: '', issueDate: '', expiryDate: '', doesNotExpire: false, credentialId: '', credentialUrl: '' });
    const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

    const addCert = async () => {
        if (!form.name.trim() || !form.issuingOrganisation.trim()) { setErr('Name and issuing organisation are required'); return; }
        setSaving(true); setErr(null);
        try {
            await api.post('/lix/certifications', {
                name: form.name, issuingOrganisation: form.issuingOrganisation,
                issueDate: form.issueDate || null, expiryDate: form.expiryDate || null,
                doesNotExpire: form.doesNotExpire,
                credentialId: form.credentialId || null, credentialUrl: form.credentialUrl || null,
            });
            setAdding(false); setForm({ name: '', issuingOrganisation: '', issueDate: '', expiryDate: '', doesNotExpire: false, credentialId: '', credentialUrl: '' });
            onSaved();
        } catch { setErr('Failed to save certification'); }
        finally { setSaving(false); }
    };

    const deleteCert = async (id: string) => {
        setSaving(true); setErr(null);
        try { await api.delete(`/lix/certifications/${id}`); onSaved(); }
        catch { setErr('Failed to delete certification'); }
        finally { setSaving(false); }
    };

    return (
        <div className="space-y-4">
            {(lensProfile.certifications ?? []).map((cert) => (
                <div key={cert.id} className="flex items-start gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-black text-text-primary">{cert.name}</p>
                        <p className="mt-0.5 text-xs text-slate-400">{cert.issuingOrganisation}</p>
                        {cert.issueDate && <p className="mt-0.5 text-[10px] text-slate-600">Issued {fmtDate(cert.issueDate)}{cert.doesNotExpire ? ' · No Expiry' : cert.expiryDate ? ` · Exp ${fmtDate(cert.expiryDate)}` : ''}</p>}
                    </div>
                    <button onClick={() => deleteCert(cert.id)} disabled={saving}
                        className="shrink-0 rounded-lg p-1.5 text-slate-600 transition-all hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-40">
                        <Trash2 className="h-3.5 w-3.5" />
                    </button>
                </div>
            ))}
            {adding ? (
                <div className="space-y-4 rounded-xl border border-primary/20 bg-primary/[0.04] p-5">
                    <p className="text-xs font-black uppercase tracking-widest text-primary">Add Certification</p>
                    <Field label="Certification Name" required>
                        <input value={form.name} onChange={set('name')} placeholder="e.g. AWS Solutions Architect" className={fieldCls} />
                    </Field>
                    <Field label="Issuing Organisation" required>
                        <input value={form.issuingOrganisation} onChange={set('issuingOrganisation')} placeholder="e.g. Amazon Web Services" className={fieldCls} />
                    </Field>
                    <div className="grid grid-cols-2 gap-4">
                        <Field label="Issue Date">
                            <input type="month" value={form.issueDate} onChange={set('issueDate')} className={fieldCls} />
                        </Field>
                        <Field label="Expiry Date">
                            <input type="month" value={form.expiryDate} onChange={set('expiryDate')} disabled={form.doesNotExpire} className={fieldCls} />
                        </Field>
                    </div>
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-400 cursor-pointer">
                        <input type="checkbox" checked={form.doesNotExpire} onChange={(e) => setForm((f) => ({ ...f, doesNotExpire: e.target.checked }))} className="rounded" />
                        This credential does not expire
                    </label>
                    <Field label="Credential ID">
                        <input value={form.credentialId} onChange={set('credentialId')} placeholder="ABC-123" className={fieldCls} />
                    </Field>
                    <Field label="Credential URL">
                        <input value={form.credentialUrl} onChange={set('credentialUrl')} placeholder="https://…" className={fieldCls} />
                    </Field>
                    <div className="flex gap-2">
                        <SaveButton saving={saving} label="Add Certification" onClick={addCert} />
                        <button onClick={() => setAdding(false)} className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-2 text-xs font-black text-slate-400 transition-all hover:text-white">Cancel</button>
                    </div>
                </div>
            ) : (
                <button onClick={() => setAdding(true)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/[0.12] py-3 text-xs font-black text-slate-500 transition-all hover:border-primary/30 hover:text-primary">
                    <Plus className="h-4 w-4" /> Add certification
                </button>
            )}
        </div>
    );
}
