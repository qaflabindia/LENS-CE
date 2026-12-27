import { useCallback, useEffect, useState } from 'react';
import { CheckSquare, Plus, Square } from 'lucide-react';
import api from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import { EmptyState, FINDING_STATUS_TONE, LedgerBadge, MicroLabel, Mono, SEVERITY_TONE, Stamp, Bar } from './primitives';
import { useOrgUsers, userLabel } from './useOrgUsers';

interface RemediationTask {
    id: string;
    title: string;
    status: string;
    assignedTo: string | null;
    dueDate: string | null;
}

interface FindingSummary {
    id: string;
    title: string;
    severity: 'LOW' | 'MEDIUM' | 'HIGH';
    source: string;
    status: string;
    verifierId: string | null;
    control: { id: string; name: string } | null;
    dltTxId: string | null;
    anchorState: string;
}

interface FindingDetail extends FindingSummary {
    description: string | null;
    rootCause: string | null;
    remediationTasks: RemediationTask[];
    closureReady: boolean;
}

const STATUS_FILTERS = ['ALL', 'OPEN', 'REMEDIATION', 'VERIFICATION', 'CLOSED'] as const;

function NewFindingForm({ onCreated }: { onCreated: () => void }) {
    const users = useOrgUsers();
    const [open, setOpen] = useState(false);
    const [title, setTitle] = useState('');
    const [severity, setSeverity] = useState<'LOW' | 'MEDIUM' | 'HIGH'>('MEDIUM');
    const [source, setSource] = useState('');
    const [verifierId, setVerifierId] = useState('');
    const [rootCause, setRootCause] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const submit = async () => {
        setSaving(true);
        setError(null);
        try {
            await api.post('/grc/findings', { title, severity, source, verifierId, rootCause: rootCause || undefined });
            setOpen(false);
            setTitle(''); setSource(''); setVerifierId(''); setRootCause('');
            onCreated();
        } catch (err: any) {
            setError(err?.response?.data?.error ?? 'Could not initialize the finding.');
        } finally {
            setSaving(false);
        }
    };

    if (!open) {
        return (
            <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/20">
                <Plus size={14} /> Initialize finding
            </button>
        );
    }

    return (
        <div className="theme-panel space-y-3 rounded-2xl p-5">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Finding title" className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
            <div className="grid grid-cols-2 gap-3">
                <select value={severity} onChange={(e) => setSeverity(e.target.value as any)} className="rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm">
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                </select>
                <select value={verifierId} onChange={(e) => setVerifierId(e.target.value)} className="rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm">
                    <option value="">Verifier…</option>
                    {users.map((u) => <option key={u.id} value={u.id}>{userLabel(u)}</option>)}
                </select>
            </div>
            <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="Source (e.g. External audit, Internal review)" className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
            <textarea value={rootCause} onChange={(e) => setRootCause(e.target.value)} placeholder="Root cause (recommended)" className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" rows={2} />
            {error && <p className="text-xs text-danger">{error}</p>}
            <div className="flex gap-2">
                <button onClick={submit} disabled={saving || !title.trim() || !source.trim() || !verifierId}
                    className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">
                    Initialize
                </button>
                <button onClick={() => setOpen(false)} className="rounded-xl border border-white/10 px-4 py-2 text-sm text-text-secondary">Cancel</button>
            </div>
        </div>
    );
}

function RemediationForm({ findingId, onDispatched }: { findingId: string; onDispatched: () => void }) {
    const users = useOrgUsers();
    const [open, setOpen] = useState(false);
    const [title, setTitle] = useState('');
    const [assigneeId, setAssigneeId] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const submit = async () => {
        setSaving(true);
        setError(null);
        try {
            await api.post(`/grc/findings/${findingId}/remediation`, { title, assigneeId });
            setOpen(false);
            setTitle(''); setAssigneeId('');
            onDispatched();
        } catch (err: any) {
            setError(err?.response?.data?.error ?? 'Could not dispatch the remediation Mission.');
        } finally {
            setSaving(false);
        }
    };

    if (!open) {
        return (
            <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20">
                <Plus size={12} /> Dispatch remediation Mission
            </button>
        );
    }

    return (
        <div className="theme-panel space-y-2 rounded-2xl p-4">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Remediation Mission title" className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
            <select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm">
                <option value="">Assignee…</option>
                {users.map((u) => <option key={u.id} value={u.id}>{userLabel(u)}</option>)}
            </select>
            {error && <p className="text-xs text-danger">{error}</p>}
            <div className="flex gap-2">
                <button onClick={submit} disabled={saving || !title.trim() || !assigneeId}
                    className="rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
                    Dispatch
                </button>
                <button onClick={() => setOpen(false)} className="rounded-xl border border-white/10 px-3 py-1.5 text-xs text-text-secondary">Cancel</button>
            </div>
            <p className="text-xs text-text-muted">Due date defaults to the severity SLA; the verifier cannot be assigned this work.</p>
        </div>
    );
}

export default function RiskFindings() {
    const user = useAuthStore((s) => s.user);
    const isAdmin = user?.role === 'ADMIN' || user?.role === 'SOVEREIGN_ADMIN';
    const [findings, setFindings] = useState<FindingSummary[]>([]);
    const [statusFilter, setStatusFilter] = useState<typeof STATUS_FILTERS[number]>('ALL');
    const [openId, setOpenId] = useState<string | null>(null);
    const [detail, setDetail] = useState<FindingDetail | null>(null);
    const [closeError, setCloseError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [retryingId, setRetryingId] = useState<string | null>(null);

    const loadList = useCallback(() => {
        setLoading(true);
        api.get<FindingSummary[]>('/grc/findings', { params: statusFilter === 'ALL' ? {} : { status: statusFilter } })
            .then((res) => setFindings(res.data))
            .finally(() => setLoading(false));
    }, [statusFilter]);

    useEffect(() => { loadList(); }, [loadList]);

    const loadDetail = useCallback((id: string) => {
        api.get<FindingDetail>(`/grc/findings/${id}`).then((res) => setDetail(res.data));
    }, []);

    useEffect(() => { if (openId) loadDetail(openId); }, [openId, loadDetail]);

    const closeFinding = async (id: string) => {
        setCloseError(null);
        try {
            await api.post(`/grc/findings/${id}/close`);
            loadDetail(id);
            loadList();
        } catch (err: any) {
            setCloseError(err?.response?.data?.error ?? 'Could not close the finding.');
        }
    };

    const retryAnchor = async (findingId: string) => {
        setRetryingId(findingId);
        try {
            await api.post(`/grc/anchor/finding/${findingId}/retry`);
            loadDetail(findingId);
            loadList();
        } catch (err: any) {
            setCloseError(err?.response?.data?.error ?? 'Could not retry the anchor.');
        } finally {
            setRetryingId(null);
        }
    };

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <div className="flex gap-2 overflow-x-auto pb-1">
                    {STATUS_FILTERS.map((s) => (
                        <button key={s} onClick={() => setStatusFilter(s)}
                            className={`whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-semibold ${statusFilter === s ? 'border-primary/30 bg-primary/10 text-primary' : 'border-white/10 text-text-secondary'}`}>
                            {s === 'ALL' ? 'All' : FINDING_STATUS_TONE[s]?.label ?? s}
                        </button>
                    ))}
                </div>
                {isAdmin && <NewFindingForm onCreated={loadList} />}
            </div>

            {loading ? (
                <div className="glass-card h-40 animate-pulse" />
            ) : findings.length === 0 ? (
                <EmptyState title="No findings in this state" body="Findings raised from audits, control tests, or internal review appear here." />
            ) : (
                <div className="space-y-3">
                    {findings.map((f) => {
                        const expanded = openId === f.id;
                        const st = FINDING_STATUS_TONE[f.status];
                        const isVerifier = user?.id === f.verifierId;
                        return (
                            <div key={f.id} className={`glass-card p-0 ${f.status === 'CLOSED' ? 'opacity-60' : ''}`}>
                                <button onClick={() => setOpenId(expanded ? null : f.id)} className="w-full p-5 text-left">
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <div className="text-sm font-semibold">{f.title}</div>
                                            <div className="mt-0.5 text-xs text-text-muted">
                                                {f.source}{f.control ? ` · ${f.control.name}` : ''}
                                            </div>
                                        </div>
                                        <div className="flex shrink-0 items-center gap-1.5">
                                            {isVerifier && f.status === 'VERIFICATION' && (
                                                <Stamp label="Awaiting your verification" tone="primary" />
                                            )}
                                            <Stamp label={f.severity} tone={SEVERITY_TONE[f.severity]} />
                                            <Stamp label={st.label} tone={st.tone} />
                                            {f.anchorState !== 'NOT_REQUIRED' && (
                                                <LedgerBadge dltTxId={f.dltTxId} anchorState={f.anchorState} />
                                            )}
                                        </div>
                                    </div>
                                </button>
                                {expanded && detail?.id === f.id && (
                                    <div className="space-y-4 border-t border-white/5 px-5 pb-5 pt-4">
                                        {detail.rootCause && (
                                            <div>
                                                <MicroLabel>Root cause</MicroLabel>
                                                <p className="mt-1 text-sm text-text-secondary">{detail.rootCause}</p>
                                            </div>
                                        )}
                                        <div>
                                            <div className="flex items-center justify-between">
                                                <MicroLabel>Remediation Missions</MicroLabel>
                                                {isAdmin && f.status !== 'CLOSED' && (
                                                    <RemediationForm findingId={f.id} onDispatched={() => loadDetail(f.id)} />
                                                )}
                                            </div>
                                            {detail.remediationTasks.length === 0 ? (
                                                <p className="mt-2 text-sm text-text-secondary">No remediation Missions dispatched yet.</p>
                                            ) : (
                                                <div className="mt-2 space-y-2">
                                                    {detail.remediationTasks.map((t) => (
                                                        <div key={t.id} className="flex items-center gap-2 text-sm">
                                                            {t.status === 'COMPLETED'
                                                                ? <CheckSquare size={16} className="text-success" />
                                                                : <Square size={16} className="text-text-muted" />}
                                                            <span className={`flex-1 ${t.status === 'COMPLETED' ? 'text-text-muted line-through' : 'text-text-secondary'}`}>{t.title}</span>
                                                            <Mono>{t.dueDate ? new Date(t.dueDate).toLocaleDateString() : '—'}</Mono>
                                                        </div>
                                                    ))}
                                                    <Bar
                                                        pct={(detail.remediationTasks.filter((t) => t.status === 'COMPLETED').length / detail.remediationTasks.length) * 100}
                                                        tone="bg-success"
                                                    />
                                                </div>
                                            )}
                                        </div>
                                        {f.anchorState === 'FAILED' && isAdmin && (
                                            <div>
                                                <MicroLabel>Ledger anchor</MicroLabel>
                                                <div className="mt-1.5">
                                                    <LedgerBadge
                                                        dltTxId={f.dltTxId}
                                                        anchorState={f.anchorState}
                                                        onRetry={() => retryAnchor(f.id)}
                                                        retrying={retryingId === f.id}
                                                    />
                                                </div>
                                                <p className="mt-1.5 text-xs text-text-muted">The closure receipt could not be anchored and needs a manual retry.</p>
                                            </div>
                                        )}
                                        {f.status !== 'CLOSED' && (
                                            <div>
                                                {isVerifier ? (
                                                    <>
                                                        <button
                                                            onClick={() => closeFinding(f.id)}
                                                            disabled={!detail.closureReady}
                                                            className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"
                                                        >
                                                            Verify &amp; close
                                                        </button>
                                                        {!detail.closureReady && (
                                                            <p className="mt-1.5 text-xs text-text-muted">All remediation Missions must complete before closure.</p>
                                                        )}
                                                        {closeError && <p className="mt-1.5 text-xs text-danger">{closeError}</p>}
                                                    </>
                                                ) : (
                                                    <p className="text-xs text-text-muted">Only the assigned verifier can close this finding.</p>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
            <p className="text-xs text-text-muted">A finding can't close until every remediation Mission is complete and the verifier — who owns none of the work — signs off. Closure is attested on the ledger.</p>
        </div>
    );
}
