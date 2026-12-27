import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Plus } from 'lucide-react';
import api from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import { EmptyState, MicroLabel, Mono, REQUEST_STATE_TONE, RequestThread, Stamp, type RequestMessage } from './primitives';
import { useOrgUsers, userLabel } from './useOrgUsers';

interface EngagementSummary {
    id: string;
    name: string;
    firm: string;
    periodStart: string;
    periodEnd: string;
    phase: string;
    auditorUserId: string | null;
    accessExpiresAt: string | null;
    _count: { requests: number };
}

interface RequestProjection {
    id: string;
    ref: string | null;
    title: string;
    description: string | null;
    taskId: string | null;
    lastAuditorNote: string | null;
    state: 'OPEN' | 'SUBMITTED' | 'CHANGES_REQUESTED' | 'ACCEPTED';
    assigneeId: string | null;
    dueAt: string | null;
}

interface EngagementDetail extends EngagementSummary {
    requests: RequestProjection[];
}

interface EvidenceOption {
    id: string;
    name: string;
    state: string;
    controlId: string;
}

const PHASE_TONE: Record<string, { label: string; tone: 'muted' | 'primary' | 'warning' | 'success' }> = {
    PLANNING: { label: 'Planning', tone: 'muted' },
    FIELDWORK: { label: 'Fieldwork', tone: 'primary' },
    REPORTING: { label: 'Reporting', tone: 'warning' },
    CLOSED: { label: 'Closed', tone: 'success' },
};

function NewEngagementForm({ onCreated }: { onCreated: () => void }) {
    const users = useOrgUsers();
    const [open, setOpen] = useState(false);
    const [name, setName] = useState('');
    const [firm, setFirm] = useState('');
    const [periodStart, setPeriodStart] = useState('');
    const [periodEnd, setPeriodEnd] = useState('');
    const [auditorUserId, setAuditorUserId] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const examiners = users.filter((u) => u.role === 'CLIENT');

    const submit = async () => {
        setSaving(true);
        setError(null);
        try {
            await api.post('/grc/engagements', { name, firm, periodStart, periodEnd, auditorUserId: auditorUserId || undefined });
            setOpen(false);
            setName(''); setFirm(''); setPeriodStart(''); setPeriodEnd(''); setAuditorUserId('');
            onCreated();
        } catch (err: any) {
            setError(err?.response?.data?.error ?? 'Could not initialize the engagement.');
        } finally {
            setSaving(false);
        }
    };

    if (!open) {
        return (
            <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/20">
                <Plus size={14} /> Initialize engagement
            </button>
        );
    }

    return (
        <div className="theme-panel space-y-3 rounded-2xl p-5">
            <div className="grid grid-cols-2 gap-3">
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Engagement name (e.g. SOC 2 Type II · FY26)" className="col-span-2 rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
                <input value={firm} onChange={(e) => setFirm(e.target.value)} placeholder="Firm" className="rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
                <select value={auditorUserId} onChange={(e) => setAuditorUserId(e.target.value)} className="rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm">
                    <option value="">Examiner seat…</option>
                    {examiners.map((u) => <option key={u.id} value={u.id}>{userLabel(u)}</option>)}
                </select>
                <label className="text-xs text-text-secondary">
                    Period start
                    <input type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
                </label>
                <label className="text-xs text-text-secondary">
                    Period end
                    <input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
                </label>
            </div>
            {examiners.length === 0 && (
                <p className="text-xs text-warning">No Receiver-role accounts exist yet to bind as the examiner seat — the engagement can be created and an examiner bound later.</p>
            )}
            {error && <p className="text-xs text-danger">{error}</p>}
            <div className="flex gap-2">
                <button onClick={submit} disabled={saving || !name.trim() || !firm.trim() || !periodStart || !periodEnd}
                    className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">
                    Initialize
                </button>
                <button onClick={() => setOpen(false)} className="rounded-xl border border-white/10 px-4 py-2 text-sm text-text-secondary">Cancel</button>
            </div>
            <p className="text-xs text-text-muted">Examiner access auto-expires at period end unless a different date is set later.</p>
        </div>
    );
}

function NewRequestForm({ engagementId, onCreated }: { engagementId: string; onCreated: () => void }) {
    const users = useOrgUsers();
    const [open, setOpen] = useState(false);
    const [title, setTitle] = useState('');
    const [ref, setRef] = useState('');
    const [assigneeId, setAssigneeId] = useState('');
    const [dueAt, setDueAt] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const submit = async () => {
        setSaving(true);
        setError(null);
        try {
            await api.post(`/grc/engagements/${engagementId}/requests`, {
                title, ref: ref || undefined, assigneeId, dueAt: dueAt || undefined,
            });
            setOpen(false);
            setTitle(''); setRef(''); setAssigneeId(''); setDueAt('');
            onCreated();
        } catch (err: any) {
            setError(err?.response?.data?.error ?? 'Could not issue the request.');
        } finally {
            setSaving(false);
        }
    };

    if (!open) {
        return (
            <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20">
                <Plus size={12} /> Issue request
            </button>
        );
    }

    return (
        <div className="theme-panel space-y-2 rounded-2xl p-4">
            <div className="grid grid-cols-3 gap-2">
                <input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Ref (optional)" className="rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
                <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Request title" className="col-span-2 rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-2">
                <select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} className="rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm">
                    <option value="">Assignee…</option>
                    {users.map((u) => <option key={u.id} value={u.id}>{userLabel(u)}</option>)}
                </select>
                <input type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} className="rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
            </div>
            {error && <p className="text-xs text-danger">{error}</p>}
            <div className="flex gap-2">
                <button onClick={submit} disabled={saving || !title.trim() || !assigneeId}
                    className="rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
                    Issue
                </button>
                <button onClick={() => setOpen(false)} className="rounded-xl border border-white/10 px-3 py-1.5 text-xs text-text-secondary">Cancel</button>
            </div>
        </div>
    );
}

function SubmitEvidenceForm({ requestId, onSubmitted }: { requestId: string; onSubmitted: () => void }) {
    const [open, setOpen] = useState(false);
    const [options, setOptions] = useState<EvidenceOption[]>([]);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!open) return;
        api.get<EvidenceOption[]>('/grc/evidence').then((res) => setOptions(res.data));
    }, [open]);

    const toggle = (id: string) => {
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
        });
    };

    const submit = async () => {
        setSaving(true);
        setError(null);
        try {
            await api.post(`/grc/requests/${requestId}/submit`, { evidenceIds: [...selected] });
            setOpen(false);
            setSelected(new Set());
            onSubmitted();
        } catch (err: any) {
            setError(err?.response?.data?.error ?? 'Could not submit the request.');
        } finally {
            setSaving(false);
        }
    };

    if (!open) {
        return (
            <button onClick={() => setOpen(true)} className="rounded-xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20">
                Fulfil from repository
            </button>
        );
    }

    return (
        <div className="theme-panel space-y-2 rounded-2xl p-4">
            <MicroLabel>Select evidence to submit</MicroLabel>
            {options.length === 0 ? (
                <p className="text-sm text-text-secondary">No evidence in the repository yet.</p>
            ) : (
                <div className="max-h-48 space-y-1 overflow-y-auto">
                    {options.map((e) => (
                        <label key={e.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-white/5">
                            <input type="checkbox" checked={selected.has(e.id)} onChange={() => toggle(e.id)} />
                            <span className="flex-1">{e.name}</span>
                            <Mono>{e.state}</Mono>
                        </label>
                    ))}
                </div>
            )}
            {error && <p className="text-xs text-danger">{error}</p>}
            <div className="flex gap-2">
                <button onClick={submit} disabled={saving || selected.size === 0} className="rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
                    Submit for review
                </button>
                <button onClick={() => setOpen(false)} className="rounded-xl border border-white/10 px-3 py-1.5 text-xs text-text-secondary">Cancel</button>
            </div>
        </div>
    );
}

function RequestMessagesPanel({ requestId }: { requestId: string }) {
    const [open, setOpen] = useState(false);
    const [messages, setMessages] = useState<RequestMessage[] | null>(null);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(() => {
        api.get<RequestMessage[]>(`/grc/requests/${requestId}/messages`).then((res) => setMessages(res.data));
    }, [requestId]);

    useEffect(() => { if (open) load(); }, [open, load]);

    const send = async (body: string) => {
        setSending(true);
        setError(null);
        try {
            await api.post(`/grc/requests/${requestId}/messages`, { body });
            load();
        } catch (err: any) {
            setError(err?.response?.data?.error ?? 'Could not send the message.');
        } finally {
            setSending(false);
        }
    };

    if (!open) {
        return (
            <button onClick={() => setOpen(true)} className="text-xs font-semibold text-primary hover:text-primary/80">
                Messages →
            </button>
        );
    }

    return (
        <div className="theme-panel mt-2 space-y-2 rounded-xl p-4">
            {messages === null ? (
                <div className="h-16 animate-pulse rounded-xl bg-white/5" />
            ) : (
                <RequestThread messages={messages} onSend={send} selfSide="INTERNAL" sending={sending} />
            )}
            {error && <p className="text-xs text-danger">{error}</p>}
            <button onClick={() => setOpen(false)} className="text-xs font-semibold text-text-secondary hover:text-text-primary">Collapse</button>
        </div>
    );
}

export default function RiskEngagements() {
    const user = useAuthStore((s) => s.user);
    const isAdmin = user?.role === 'ADMIN' || user?.role === 'SOVEREIGN_ADMIN';
    const [engagements, setEngagements] = useState<EngagementSummary[]>([]);
    const [selected, setSelected] = useState<string | null>(null);
    const [detail, setDetail] = useState<EngagementDetail | null>(null);
    const [loading, setLoading] = useState(true);

    const loadList = useCallback(() => {
        setLoading(true);
        api.get<EngagementSummary[]>('/grc/engagements').then((res) => setEngagements(res.data)).finally(() => setLoading(false));
    }, []);

    useEffect(() => { loadList(); }, [loadList]);

    const loadDetail = useCallback((id: string) => {
        api.get<EngagementDetail>(`/grc/engagements/${id}`).then((res) => setDetail(res.data));
    }, []);

    useEffect(() => { if (selected) loadDetail(selected); }, [selected, loadDetail]);

    if (selected && detail?.id === selected) {
        const counts = detail.requests.reduce<Record<string, number>>((acc, r) => {
            acc[r.state] = (acc[r.state] ?? 0) + 1;
            return acc;
        }, {});
        return (
            <div className="space-y-6">
                <button onClick={() => { setSelected(null); setDetail(null); }} className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:text-primary/80">
                    <ArrowLeft size={16} /> All engagements
                </button>

                <div className="glass-card p-8">
                    <div className="flex items-start justify-between gap-4">
                        <div>
                            <div className="font-outfit text-xl font-black">{detail.name}</div>
                            <div className="mt-1 text-xs text-text-muted">
                                {detail.firm} · {new Date(detail.periodStart).toDateString()} – {new Date(detail.periodEnd).toDateString()}
                            </div>
                        </div>
                        <Stamp label={PHASE_TONE[detail.phase].label} tone={PHASE_TONE[detail.phase].tone} />
                    </div>
                    <div className="mt-4 grid grid-cols-4 gap-2 text-center">
                        {(['ACCEPTED', 'SUBMITTED', 'CHANGES_REQUESTED', 'OPEN'] as const).map((s) => (
                            <div key={s} className="theme-panel rounded-xl py-3">
                                <div className="font-outfit text-lg font-black">{counts[s] ?? 0}</div>
                                <div className="text-[10px] font-black uppercase tracking-widest text-text-muted">{REQUEST_STATE_TONE[s].label}</div>
                            </div>
                        ))}
                    </div>
                </div>

                <div>
                    <div className="flex items-center justify-between">
                        <MicroLabel>Evidence requests (PBC)</MicroLabel>
                        {isAdmin && <NewRequestForm engagementId={detail.id} onCreated={() => loadDetail(detail.id)} />}
                    </div>
                    <div className="mt-2 space-y-2">
                        {detail.requests.length === 0 ? (
                            <EmptyState title="No requests yet" body="Issue a request against this engagement to open a fulfilment Mission." />
                        ) : detail.requests.map((r) => {
                            const st = REQUEST_STATE_TONE[r.state];
                            const isAssignee = user?.id === r.assigneeId;
                            return (
                                <div key={r.id} className="glass-card p-5">
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            {r.ref && <Mono>{r.ref}</Mono>}
                                            <div className="text-sm font-semibold">{r.title}</div>
                                            {r.dueAt && <div className="mt-0.5 text-xs text-text-muted">Due {new Date(r.dueAt).toDateString()}</div>}
                                        </div>
                                        <Stamp label={st.label} tone={st.tone} />
                                    </div>
                                    {r.lastAuditorNote && (
                                        <div className="mt-3 theme-panel rounded-xl p-3 text-sm text-text-secondary">
                                            <span className="font-semibold text-text-primary">Examiner note: </span>{r.lastAuditorNote}
                                        </div>
                                    )}
                                    {isAssignee && (r.state === 'OPEN' || r.state === 'CHANGES_REQUESTED') && (
                                        <div className="mt-3">
                                            <SubmitEvidenceForm requestId={r.id} onSubmitted={() => loadDetail(detail.id)} />
                                        </div>
                                    )}
                                    {(isAssignee || isAdmin) && (
                                        <div className="mt-3">
                                            <RequestMessagesPanel requestId={r.id} />
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
                <p className="text-xs text-text-muted">Every request state change is timestamped and attributed — this is a projection of the underlying Mission, never stored twice.</p>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <MicroLabel>Hub engagements</MicroLabel>
                {isAdmin && <NewEngagementForm onCreated={loadList} />}
            </div>
            {loading ? (
                <div className="glass-card h-40 animate-pulse" />
            ) : engagements.length === 0 ? (
                <EmptyState title="No engagements yet" body="Initialize an engagement to run an external audit or regulatory examination in-platform." />
            ) : (
                <div className="space-y-2">
                    {engagements.map((e) => (
                        <button key={e.id} onClick={() => setSelected(e.id)} className="glass-card block w-full p-5 text-left transition hover:border-primary/30">
                            <div className="flex items-center justify-between gap-3">
                                <div>
                                    <div className="text-sm font-semibold">{e.name}</div>
                                    <div className="mt-0.5 text-xs text-text-muted">{e.firm} · {e._count.requests} request{e._count.requests === 1 ? '' : 's'}</div>
                                </div>
                                <Stamp label={PHASE_TONE[e.phase].label} tone={PHASE_TONE[e.phase].tone} />
                            </div>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
