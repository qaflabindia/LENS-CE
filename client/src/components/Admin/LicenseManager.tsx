import React, { useState, useEffect } from 'react';
import {
    KeyRound,
    RefreshCw,
    Plus,
    Pencil,
    Trash2,
    X,
    Check,
    AlertTriangle,
    Infinity as InfinityIcon,
} from 'lucide-react';
import api from '../../lib/api';
import { cn } from '../../lib/utils';

// ─── types ────────────────────────────────────────────────────────────────────

type LicensePlan = 'COMMUNITY' | 'PROFESSIONAL' | 'ENTERPRISE';
type LicenseStatus = 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'PENDING';

interface LicenseRow {
    id: string;
    orgId: string;
    plan: LicensePlan;
    status: LicenseStatus;
    maxMembers: number;
    memberCount: number;
    isAtLimit: boolean;
    issuedAt: string;
    expiresAt: string | null;
    issuedBy: string | null;
    licenseKey: string;
    notes: string | null;
    organization: { id: string; name: string; domain: string | null };
}

interface OrgOption { id: string; name: string; domain?: string | null; }

const PLAN_COLORS: Record<LicensePlan, string> = {
    COMMUNITY: 'text-slate-400 bg-slate-500/10 border-slate-500/20',
    PROFESSIONAL: 'text-blue-400 bg-blue-500/10 border-blue-500/20',
    ENTERPRISE: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
};

const STATUS_COLORS: Record<LicenseStatus, string> = {
    ACTIVE: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
    EXPIRED: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
    REVOKED: 'text-rose-400 bg-rose-500/10 border-rose-500/20',
    PENDING: 'text-slate-400 bg-slate-500/10 border-slate-500/20',
};

const fmtDate = (iso: string | null) => iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

const EMPTY_FORM = {
    orgId: '',
    plan: 'PROFESSIONAL' as LicensePlan,
    maxMembers: 25,
    expiresAt: '',
    notes: '',
    licenseKey: '',
};

// ─── component ────────────────────────────────────────────────────────────────

const LicenseManager: React.FC = () => {
    const [licenses, setLicenses] = useState<LicenseRow[]>([]);
    const [orgs, setOrgs] = useState<OrgOption[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const [showIssueForm, setShowIssueForm] = useState(false);
    const [form, setForm] = useState(EMPTY_FORM);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    const [editId, setEditId] = useState<string | null>(null);
    const [editForm, setEditForm] = useState<Partial<typeof EMPTY_FORM & { status: LicenseStatus }>>({});

    const [expandedKey, setExpandedKey] = useState<string | null>(null);

    useEffect(() => { fetchAll(); }, []);

    const fetchAll = async () => {
        setLoading(true);
        try {
            const [licRes, orgRes] = await Promise.all([
                api.get('/licenses'),
                api.get('/organizations'),
            ]);
            setLicenses(licRes.data.data || []);
            setOrgs(orgRes.data.data || []);
        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to load licenses');
        } finally {
            setLoading(false);
        }
    };

    const handleIssue = async () => {
        if (!form.orgId) { setFormError('Select an organization'); return; }
        setIsSubmitting(true);
        setFormError(null);
        try {
            await api.post('/licenses', {
                ...form,
                maxMembers: Number(form.maxMembers),
                expiresAt: form.expiresAt || undefined,
                notes: form.notes || undefined,
                licenseKey: form.licenseKey.trim() || undefined,
            });
            setForm(EMPTY_FORM);
            setShowIssueForm(false);
            fetchAll();
        } catch (err: any) {
            setFormError(err.response?.data?.message || 'Failed to issue license');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleUpdate = async (id: string) => {
        setIsSubmitting(true);
        try {
            const payload: Record<string, unknown> = { ...editForm };
            if (payload.maxMembers !== undefined) payload.maxMembers = Number(payload.maxMembers);
            if (payload.expiresAt === '') payload.expiresAt = null;
            await api.patch(`/licenses/${id}`, payload);
            setEditId(null);
            fetchAll();
        } catch (err: any) {
            setFormError(err.response?.data?.message || 'Failed to update license');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleRevoke = async (id: string, orgName: string) => {
        if (!confirm(`Revoke license for ${orgName}? The org will revert to the free Community plan.`)) return;
        try {
            await api.delete(`/licenses/${id}`);
            fetchAll();
        } catch (err: any) {
            alert(err.response?.data?.message || 'Failed to revoke');
        }
    };

    if (loading) return (
        <div className="flex flex-col items-center justify-center p-20 gap-4">
            <div className="w-12 h-12 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
            <span className="text-xs font-black uppercase tracking-[0.3em] text-slate-500">Loading Licenses...</span>
        </div>
    );

    return (
        <div className="space-y-8">
            {/* Header */}
            <div className="flex items-end justify-between">
                <div className="space-y-3">
                    <h1 className="text-5xl font-extrabold font-outfit tracking-tighter uppercase">
                        License <span className="text-luxury-gradient">Governance.</span>
                    </h1>
                    <p className="text-slate-400 font-medium tracking-wide">
                        Issue, update, and revoke organization licenses. Community plan = free up to 10 members.
                    </p>
                </div>
                <div className="flex items-center gap-3">
                    <button
                        onClick={fetchAll}
                        className="h-12 px-4 rounded-xl border border-white/[0.08] bg-white/[0.03] text-slate-400 hover:text-white transition-all"
                    >
                        <RefreshCw className="w-4 h-4" />
                    </button>
                    <button
                        onClick={() => setShowIssueForm((v) => !v)}
                        className="btn-luxury px-7 h-12 font-black uppercase tracking-widest text-xs flex items-center gap-2"
                    >
                        {showIssueForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                        {showIssueForm ? 'Cancel' : 'Issue License'}
                    </button>
                </div>
            </div>

            {error && (
                <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-rose-400 text-sm font-bold">
                    {error}
                </div>
            )}

            {/* Issue form */}
            {showIssueForm && (
                <div className="glass-card p-8 bg-white/[0.02] space-y-6">
                    <div className="text-xs font-black uppercase tracking-[0.2em] text-primary flex items-center gap-2">
                        <KeyRound className="w-4 h-4" /> Issue New License
                    </div>
                    {formError && (
                        <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400 text-xs font-bold">{formError}</div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Hub</label>
                            <select
                                className="glass-input h-12 bg-[#030612]/40"
                                value={form.orgId}
                                onChange={(e) => setForm({ ...form, orgId: e.target.value })}
                            >
                                <option value="">Select Hub…</option>
                                {orgs.map((o) => (
                                    <option key={o.id} value={o.id}>{o.name}{o.domain ? ` (${o.domain})` : ''}</option>
                                ))}
                            </select>
                        </div>
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Plan</label>
                            <select
                                className="glass-input h-12 bg-[#030612]/40"
                                value={form.plan}
                                onChange={(e) => setForm({ ...form, plan: e.target.value as LicensePlan })}
                            >
                                <option value="PROFESSIONAL">Professional</option>
                                <option value="ENTERPRISE">Enterprise (Unlimited)</option>
                                <option value="COMMUNITY">Community (Free)</option>
                            </select>
                        </div>
                        {form.plan !== 'ENTERPRISE' && (
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Max Members</label>
                                <input
                                    type="number"
                                    min={1}
                                    className="glass-input h-12 bg-[#030612]/40"
                                    value={form.maxMembers}
                                    onChange={(e) => setForm({ ...form, maxMembers: Number(e.target.value) })}
                                />
                            </div>
                        )}
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Expires At (optional)</label>
                            <input
                                type="date"
                                className="glass-input h-12 bg-[#030612]/40"
                                value={form.expiresAt}
                                onChange={(e) => setForm({ ...form, expiresAt: e.target.value })}
                            />
                        </div>
                        <div className="space-y-2 md:col-span-2">
                            <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Notes (optional)</label>
                            <input
                                type="text"
                                placeholder="e.g. Annual contract, reference PO-2026-001"
                                className="glass-input h-12 bg-[#030612]/40"
                                value={form.notes}
                                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                            />
                        </div>
                        <div className="space-y-2 md:col-span-2 lg:col-span-3">
                            <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Encrypted License Key</label>
                            <textarea
                                rows={3}
                                placeholder="LENS-LIC-v1..."
                                className="glass-input bg-[#030612]/40 font-mono text-[11px] leading-relaxed resize-y min-h-[92px]"
                                value={form.licenseKey}
                                onChange={(e) => setForm({ ...form, licenseKey: e.target.value })}
                            />
                        </div>
                    </div>
                    <div className="flex justify-end">
                        <button
                            onClick={handleIssue}
                            disabled={isSubmitting}
                            className="btn-luxury px-10 h-12 font-black uppercase tracking-widest text-xs flex items-center gap-2 disabled:opacity-50"
                        >
                            <Check className="w-4 h-4" />
                            {isSubmitting ? 'Issuing…' : 'Issue License'}
                        </button>
                    </div>
                </div>
            )}

            {/* License table */}
            <div className="rounded-2xl border border-white/[0.06] overflow-hidden">
                {/* Table header */}
                <div className="grid grid-cols-[2fr_1fr_1fr_1fr_1fr_auto] gap-4 px-6 py-3 bg-white/[0.02] border-b border-white/[0.06] text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">
                    <span>Hub</span>
                    <span>Plan</span>
                    <span>Status</span>
                    <span>Members</span>
                    <span>Expires</span>
                    <span className="w-20" />
                </div>

                {licenses.length === 0 ? (
                    <div className="p-12 text-center text-slate-500 text-sm font-bold uppercase tracking-widest">
                        No licenses found
                    </div>
                ) : (
                    licenses.map((lic) => (
                        <div key={lic.id} className="border-b border-white/[0.04] last:border-0">
                            {editId === lic.id ? (
                                /* Inline edit row */
                                <div className="p-6 space-y-4 bg-white/[0.02]">
                                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                        <div className="space-y-1.5">
                                            <label className="text-[9px] font-black uppercase tracking-[0.2em] text-primary">Plan</label>
                                            <select
                                                className="glass-input h-10 text-xs bg-[#030612]/40"
                                                value={editForm.plan ?? lic.plan}
                                                onChange={(e) => setEditForm({ ...editForm, plan: e.target.value as LicensePlan })}
                                            >
                                                <option value="PROFESSIONAL">Professional</option>
                                                <option value="ENTERPRISE">Enterprise</option>
                                                <option value="COMMUNITY">Community</option>
                                            </select>
                                        </div>
                                        <div className="space-y-1.5">
                                            <label className="text-[9px] font-black uppercase tracking-[0.2em] text-primary">Max Members</label>
                                            <input
                                                type="number"
                                                min={-1}
                                                className="glass-input h-10 text-xs bg-[#030612]/40"
                                                value={editForm.maxMembers ?? lic.maxMembers}
                                                onChange={(e) => setEditForm({ ...editForm, maxMembers: Number(e.target.value) })}
                                            />
                                        </div>
                                        <div className="space-y-1.5">
                                            <label className="text-[9px] font-black uppercase tracking-[0.2em] text-primary">Status</label>
                                            <select
                                                className="glass-input h-10 text-xs bg-[#030612]/40"
                                                value={editForm.status ?? lic.status}
                                                onChange={(e) => setEditForm({ ...editForm, status: e.target.value as LicenseStatus })}
                                            >
                                                <option value="ACTIVE">Active</option>
                                                <option value="EXPIRED">Expired</option>
                                                <option value="REVOKED">Revoked</option>
                                                <option value="PENDING">Pending</option>
                                            </select>
                                        </div>
                                        <div className="space-y-1.5">
                                            <label className="text-[9px] font-black uppercase tracking-[0.2em] text-primary">Expires At</label>
                                            <input
                                                type="date"
                                                className="glass-input h-10 text-xs bg-[#030612]/40"
                                                value={editForm.expiresAt ?? (lic.expiresAt ? lic.expiresAt.slice(0, 10) : '')}
                                                onChange={(e) => setEditForm({ ...editForm, expiresAt: e.target.value })}
                                            />
                                        </div>
                                        <div className="space-y-1.5 col-span-2">
                                            <label className="text-[9px] font-black uppercase tracking-[0.2em] text-primary">Notes</label>
                                            <input
                                                type="text"
                                                className="glass-input h-10 text-xs bg-[#030612]/40"
                                                value={editForm.notes ?? (lic.notes ?? '')}
                                                onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                                            />
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-3 justify-end">
                                        <button
                                            onClick={() => { setEditId(null); setFormError(null); }}
                                            className="h-9 px-5 rounded-xl border border-white/[0.08] text-slate-400 hover:text-white text-xs font-black uppercase tracking-widest"
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            onClick={() => handleUpdate(lic.id)}
                                            disabled={isSubmitting}
                                            className="h-9 px-6 rounded-xl bg-primary text-black font-black text-xs uppercase tracking-widest flex items-center gap-2 hover:bg-blue-400 transition-all disabled:opacity-50"
                                        >
                                            <Check className="w-3.5 h-3.5" /> Save
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                /* Display row */
                                <>
                                    <div
                                        className="grid grid-cols-[2fr_1fr_1fr_1fr_1fr_auto] gap-4 items-center px-6 py-4 hover:bg-white/[0.02] cursor-pointer transition-colors"
                                        onClick={() => setExpandedKey(expandedKey === lic.id ? null : lic.id)}
                                    >
                                        <div>
                                            <div className="text-sm font-bold text-white">{lic.organization.name}</div>
                                            <div className="text-[10px] text-slate-500 font-mono mt-0.5">{lic.organization.domain || lic.orgId.slice(0, 8)}</div>
                                        </div>
                                        <span className={cn('inline-flex items-center px-2.5 py-1 rounded-lg border text-[10px] font-black uppercase tracking-widest w-fit', PLAN_COLORS[lic.plan])}>
                                            {lic.plan}
                                        </span>
                                        <span className={cn('inline-flex items-center px-2.5 py-1 rounded-lg border text-[10px] font-black uppercase tracking-widest w-fit', STATUS_COLORS[lic.status])}>
                                            {lic.status}
                                        </span>
                                        <div className="flex items-center gap-2">
                                            <span className={cn('text-sm font-bold', lic.isAtLimit ? 'text-rose-400' : 'text-white')}>
                                                {lic.memberCount}
                                            </span>
                                            <span className="text-slate-500 text-xs">/</span>
                                            <span className="text-slate-400 text-xs font-mono">
                                                {lic.maxMembers === -1 ? <InfinityIcon className="w-3 h-3 inline" /> : lic.maxMembers}
                                            </span>
                                            {lic.isAtLimit && <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />}
                                        </div>
                                        <span className="text-xs text-slate-400 font-mono">{fmtDate(lic.expiresAt)}</span>
                                        <div className="flex items-center gap-2 w-20 justify-end" onClick={(e) => e.stopPropagation()}>
                                            <button
                                                onClick={() => { setEditId(lic.id); setEditForm({}); setFormError(null); }}
                                                className="w-8 h-8 rounded-xl border border-white/[0.08] flex items-center justify-center text-slate-400 hover:text-primary hover:border-primary/30 transition-all"
                                            >
                                                <Pencil className="w-3 h-3" />
                                            </button>
                                            {lic.status !== 'REVOKED' && (
                                                <button
                                                    onClick={() => handleRevoke(lic.id, lic.organization.name)}
                                                    className="w-8 h-8 rounded-xl border border-white/[0.08] flex items-center justify-center text-slate-400 hover:text-rose-400 hover:border-rose-500/30 transition-all"
                                                >
                                                    <Trash2 className="w-3 h-3" />
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {/* Expanded details */}
                                    {expandedKey === lic.id && (
                                        <div className="px-6 pb-5 bg-white/[0.01] border-t border-white/[0.04] space-y-3">
                                            <div className="grid grid-cols-2 md:grid-cols-3 gap-4 pt-4 text-xs">
                                                <div>
                                                    <div className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500 mb-1">License Key</div>
                                                    <div className="font-mono text-slate-300 bg-white/[0.04] px-2 py-1 rounded-lg text-[11px]">{lic.licenseKey}</div>
                                                </div>
                                                <div>
                                                    <div className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500 mb-1">Issued</div>
                                                    <div className="text-slate-300">{fmtDate(lic.issuedAt)}</div>
                                                </div>
                                                <div>
                                                    <div className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500 mb-1">Issued By</div>
                                                    <div className="text-slate-300">{lic.issuedBy || '—'}</div>
                                                </div>
                                                {lic.notes && (
                                                    <div className="col-span-2">
                                                        <div className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500 mb-1">Notes</div>
                                                        <div className="text-slate-300">{lic.notes}</div>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    ))
                )}
            </div>
        </div>
    );
};

export default LicenseManager;
