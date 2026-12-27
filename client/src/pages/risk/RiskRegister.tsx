import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Plus } from 'lucide-react';
import api from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import {
    CONTROL_STATUS_TONE,
    EmptyState,
    LedgerBadge,
    MicroLabel,
    RISK_BAND_TONE,
    RISK_STATUS_TONE,
    Stamp,
    riskBand,
} from './primitives';
import { useOrgUsers, userLabel } from './useOrgUsers';

interface RiskLinkedControl {
    control: { id: string; name: string; status: string };
}

interface RiskSummary {
    id: string;
    title: string;
    category: string;
    ownerId: string;
    status: string;
    treatment: string | null;
    inherentScore: number;
    residualScore: number;
    appetiteBreach: boolean;
    acceptedUntil: string | null;
    controls: RiskLinkedControl[];
}

interface Assessment {
    id: string;
    likelihood: number;
    impact: number;
    inherentScore: number;
    residualScore: number;
    methodVersion: string;
    rationale: string;
    assessorId: string;
    eventType: string;
    dltTxId: string | null;
    anchorState: string;
    createdAt: string;
}

interface RiskDetail extends RiskSummary {
    description: string;
    assessments: Assessment[];
}

const STATUS_FILTERS = ['ALL', 'IDENTIFIED', 'ASSESSED', 'UNDER_TREATMENT', 'ACCEPTED', 'CLOSED'] as const;

function NewRiskForm({ onCreated }: { onCreated: () => void }) {
    const users = useOrgUsers();
    const [open, setOpen] = useState(false);
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [category, setCategory] = useState('');
    const [ownerId, setOwnerId] = useState('');
    const [reviewIntervalDays, setReviewIntervalDays] = useState<number | ''>(365);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const submit = async () => {
        setSaving(true);
        setError(null);
        try {
            await api.post('/grc/risks', {
                title, description, category, ownerId,
                reviewIntervalDays: reviewIntervalDays || undefined,
            });
            setOpen(false);
            setTitle(''); setDescription(''); setCategory(''); setOwnerId('');
            onCreated();
        } catch (err: any) {
            setError(err?.response?.data?.error ?? 'Could not initialize the risk.');
        } finally {
            setSaving(false);
        }
    };

    if (!open) {
        return (
            <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/20">
                <Plus size={14} /> Initialize risk
            </button>
        );
    }

    return (
        <div className="theme-panel space-y-3 rounded-2xl p-5">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Risk title" className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description" className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" rows={2} />
            <div className="grid grid-cols-2 gap-3">
                <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category (e.g. cyber, financial)" className="rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
                <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className="rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm">
                    <option value="">Owner…</option>
                    {users.map((u) => <option key={u.id} value={u.id}>{userLabel(u)}</option>)}
                </select>
            </div>
            <div className="flex items-center gap-2">
                <span className="text-sm text-text-secondary">Review every</span>
                <input type="number" min={1} value={reviewIntervalDays} onChange={(e) => setReviewIntervalDays(e.target.value ? Number(e.target.value) : '')} className="w-24 rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
                <span className="text-sm text-text-secondary">days</span>
            </div>
            {error && <p className="text-xs text-danger">{error}</p>}
            <div className="flex gap-2">
                <button onClick={submit} disabled={saving || !title.trim() || !description.trim() || !category.trim() || !ownerId}
                    className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">
                    Initialize
                </button>
                <button onClick={() => setOpen(false)} className="rounded-xl border border-white/10 px-4 py-2 text-sm text-text-secondary">Cancel</button>
            </div>
        </div>
    );
}

function AssessForm({ riskId, onAssessed }: { riskId: string; onAssessed: () => void }) {
    const [open, setOpen] = useState(false);
    const [likelihood, setLikelihood] = useState(3);
    const [impact, setImpact] = useState(3);
    const [rationale, setRationale] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const submit = async () => {
        setSaving(true);
        setError(null);
        try {
            await api.post(`/grc/risks/${riskId}/assess`, { likelihood, impact, rationale });
            setOpen(false);
            setRationale('');
            onAssessed();
        } catch (err: any) {
            setError(err?.response?.data?.error ?? 'Could not record the assessment.');
        } finally {
            setSaving(false);
        }
    };

    if (!open) {
        return (
            <button onClick={() => setOpen(true)} className="rounded-xl border border-primary/30 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/20">
                Assess
            </button>
        );
    }

    return (
        <div className="theme-panel space-y-3 rounded-2xl p-5">
            <div className="grid grid-cols-2 gap-3">
                <label className="text-sm text-text-secondary">
                    Likelihood (1–5)
                    <input type="number" min={1} max={5} value={likelihood} onChange={(e) => setLikelihood(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
                </label>
                <label className="text-sm text-text-secondary">
                    Impact (1–5)
                    <input type="number" min={1} max={5} value={impact} onChange={(e) => setImpact(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
                </label>
            </div>
            <div className="text-xs text-text-muted">Inherent score: {likelihood * impact} / 25</div>
            <textarea value={rationale} onChange={(e) => setRationale(e.target.value)} placeholder="Rationale" className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" rows={2} />
            {error && <p className="text-xs text-danger">{error}</p>}
            <div className="flex gap-2">
                <button onClick={submit} disabled={saving || !rationale.trim()} className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">
                    Save assessment
                </button>
                <button onClick={() => setOpen(false)} className="rounded-xl border border-white/10 px-4 py-2 text-sm text-text-secondary">Cancel</button>
            </div>
        </div>
    );
}

function AcceptForm({ risk, onAccepted }: { risk: RiskDetail; onAccepted: () => void }) {
    const [open, setOpen] = useState(false);
    const [waiverJustification, setWaiverJustification] = useState('');
    const [acceptUntilDays, setAcceptUntilDays] = useState<number | ''>('');
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const submit = async () => {
        setSaving(true);
        setError(null);
        try {
            await api.post(`/grc/risks/${risk.id}/accept`, {
                waiverJustification: waiverJustification || undefined,
                acceptUntilDays: acceptUntilDays || undefined,
            });
            setOpen(false);
            onAccepted();
        } catch (err: any) {
            setError(err?.response?.data?.error ?? 'Could not accept the risk.');
        } finally {
            setSaving(false);
        }
    };

    if (!open) {
        return (
            <button onClick={() => setOpen(true)} className="rounded-xl border border-success/30 bg-success/10 px-4 py-2 text-sm font-semibold text-success hover:bg-success/20">
                Accept
            </button>
        );
    }

    return (
        <div className="theme-panel space-y-3 rounded-2xl p-5">
            {risk.appetiteBreach && (
                <p className="text-xs text-danger">
                    Residual {risk.residualScore} exceeds this Hub's appetite for {risk.category} — a waiver justification is required.
                </p>
            )}
            <textarea value={waiverJustification} onChange={(e) => setWaiverJustification(e.target.value)} placeholder={risk.appetiteBreach ? 'Waiver justification (required)' : 'Justification (optional)'}
                className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" rows={2} />
            <div className="flex items-center gap-2">
                <span className="text-sm text-text-secondary">Re-review after</span>
                <input type="number" min={1} value={acceptUntilDays} onChange={(e) => setAcceptUntilDays(e.target.value ? Number(e.target.value) : '')} placeholder="365" className="w-24 rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
                <span className="text-sm text-text-secondary">days</span>
            </div>
            {error && <p className="text-xs text-danger">{error}</p>}
            <div className="flex gap-2">
                <button onClick={submit} disabled={saving || (risk.appetiteBreach && !waiverJustification.trim())}
                    className="rounded-xl bg-success px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">
                    Confirm acceptance
                </button>
                <button onClick={() => setOpen(false)} className="rounded-xl border border-white/10 px-4 py-2 text-sm text-text-secondary">Cancel</button>
            </div>
            <p className="text-xs text-text-muted">Acceptance is never permanent — it expires and returns for re-review.</p>
        </div>
    );
}

function CloseRiskForm({ riskId, onClosed }: { riskId: string; onClosed: () => void }) {
    const [open, setOpen] = useState(false);
    const [rationale, setRationale] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const submit = async () => {
        setSaving(true);
        setError(null);
        try {
            await api.post(`/grc/risks/${riskId}/close`, { rationale });
            setOpen(false);
            onClosed();
        } catch (err: any) {
            setError(err?.response?.data?.error ?? 'Could not close the risk.');
        } finally {
            setSaving(false);
        }
    };

    if (!open) {
        return (
            <button onClick={() => setOpen(true)} className="rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-text-secondary hover:bg-white/5">
                Close risk
            </button>
        );
    }

    return (
        <div className="theme-panel space-y-3 rounded-2xl p-5">
            <textarea value={rationale} onChange={(e) => setRationale(e.target.value)} placeholder="Closure rationale (required)" className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" rows={2} />
            {error && <p className="text-xs text-danger">{error}</p>}
            <div className="flex gap-2">
                <button onClick={submit} disabled={saving || !rationale.trim()} className="rounded-xl bg-danger/80 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                    Confirm closure
                </button>
                <button onClick={() => setOpen(false)} className="rounded-xl border border-white/10 px-4 py-2 text-sm text-text-secondary">Cancel</button>
            </div>
        </div>
    );
}

export default function RiskRegister() {
    const user = useAuthStore((s) => s.user);
    const isAdmin = user?.role === 'ADMIN' || user?.role === 'SOVEREIGN_ADMIN';
    const users = useOrgUsers();
    const [risks, setRisks] = useState<RiskSummary[]>([]);
    const [statusFilter, setStatusFilter] = useState<typeof STATUS_FILTERS[number]>('ALL');
    const [selected, setSelected] = useState<string | null>(null);
    const [detail, setDetail] = useState<RiskDetail | null>(null);
    const [treatError, setTreatError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [retryingAssessmentId, setRetryingAssessmentId] = useState<string | null>(null);

    const loadList = useCallback(() => {
        setLoading(true);
        api.get<RiskSummary[]>('/grc/risks', { params: statusFilter === 'ALL' ? {} : { status: statusFilter } })
            .then((res) => setRisks(res.data))
            .finally(() => setLoading(false));
    }, [statusFilter]);

    useEffect(() => { loadList(); }, [loadList]);

    const loadDetail = useCallback((id: string) => {
        api.get<RiskDetail>(`/grc/risks/${id}`).then((res) => setDetail(res.data));
    }, []);

    useEffect(() => { if (selected) loadDetail(selected); }, [selected, loadDetail]);

    const setTreatment = async (treatment: 'MITIGATE' | 'TRANSFER' | 'AVOID') => {
        if (!selected) return;
        setTreatError(null);
        try {
            await api.post(`/grc/risks/${selected}/treatment`, { treatment });
            loadDetail(selected);
        } catch (err: any) {
            setTreatError(err?.response?.data?.error ?? 'Could not set treatment.');
        }
    };

    const retryAnchor = async (assessmentId: string) => {
        setRetryingAssessmentId(assessmentId);
        try {
            await api.post(`/grc/anchor/riskAssessment/${assessmentId}/retry`);
            if (selected) loadDetail(selected);
        } catch (err: any) {
            setTreatError(err?.response?.data?.error ?? 'Could not retry the anchor.');
        } finally {
            setRetryingAssessmentId(null);
        }
    };

    const ownerName = (id: string) => {
        const u = users.find((u) => u.id === id);
        return u ? userLabel(u) : id.slice(0, 8);
    };

    if (selected && detail?.id === selected) {
        const isOwner = user?.id === detail.ownerId;
        const canGovern = isAdmin && !isOwner;
        return (
            <div className="space-y-6">
                <button onClick={() => { setSelected(null); setDetail(null); }} className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:text-primary/80">
                    <ArrowLeft size={16} /> All risks
                </button>

                <div className="glass-card p-8">
                    <div className="flex items-start justify-between gap-4">
                        <div>
                            <div className="font-outfit text-xl font-black">{detail.title}</div>
                            <div className="mt-1 text-xs text-text-muted">{detail.category} · owner {ownerName(detail.ownerId)}</div>
                            <p className="mt-3 text-sm text-text-secondary">{detail.description}</p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                            <Stamp label={RISK_STATUS_TONE[detail.status].label} tone={RISK_STATUS_TONE[detail.status].tone} />
                            {detail.appetiteBreach && <Stamp label="Above appetite" tone="danger" />}
                        </div>
                    </div>
                    <div className="mt-5 flex items-end gap-6">
                        <div>
                            <MicroLabel>Inherent → residual</MicroLabel>
                            <div className="font-outfit text-2xl font-black">
                                {detail.inherentScore} → <span className={RISK_BAND_TONE[riskBand(detail.residualScore)] === 'danger' ? 'text-danger' : RISK_BAND_TONE[riskBand(detail.residualScore)] === 'warning' ? 'text-warning' : 'text-success'}>{detail.residualScore}</span>
                            </div>
                        </div>
                        <Stamp label={riskBand(detail.residualScore)} tone={RISK_BAND_TONE[riskBand(detail.residualScore)]} />
                        {detail.acceptedUntil && (
                            <div className="text-xs text-text-muted">Re-review by {new Date(detail.acceptedUntil).toDateString()}</div>
                        )}
                    </div>
                    {detail.controls.length > 0 && (
                        <div className="mt-4 flex flex-wrap gap-1.5">
                            {detail.controls.map((l, i) => {
                                const st = CONTROL_STATUS_TONE[l.control.status];
                                return (
                                    <span key={i} className="inline-flex items-center gap-1 rounded-xl bg-white/5 px-2 py-1 text-xs">
                                        {l.control.name} <Stamp label={st.label} tone={st.tone} />
                                    </span>
                                );
                            })}
                        </div>
                    )}
                </div>

                {detail.status !== 'CLOSED' && (
                    <div className="glass-card p-6">
                        <MicroLabel>Governance actions</MicroLabel>
                        <div className="mt-3 flex flex-wrap gap-2">
                            <AssessForm riskId={detail.id} onAssessed={() => loadDetail(detail.id)} />
                            {detail.assessments.length > 0 && detail.status !== 'ACCEPTED' && canGovern && (
                                <AcceptForm risk={detail} onAccepted={() => loadDetail(detail.id)} />
                            )}
                            {isAdmin && detail.status !== 'ACCEPTED' && (
                                <>
                                    <button onClick={() => setTreatment('MITIGATE')} className="rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-text-secondary hover:bg-white/5">Mitigate</button>
                                    <button onClick={() => setTreatment('TRANSFER')} className="rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-text-secondary hover:bg-white/5">Transfer</button>
                                    <button onClick={() => setTreatment('AVOID')} className="rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-text-secondary hover:bg-white/5">Avoid</button>
                                </>
                            )}
                            {canGovern && <CloseRiskForm riskId={detail.id} onClosed={() => loadDetail(detail.id)} />}
                        </div>
                        {isOwner && <p className="mt-2 text-xs text-text-muted">The risk owner cannot accept or close their own risk — maker-checker applies.</p>}
                        {treatError && <p className="mt-2 text-xs text-danger">{treatError}</p>}
                    </div>
                )}

                <div>
                    <MicroLabel>Assessment history</MicroLabel>
                    <div className="glass-card mt-2 divide-y divide-white/5 p-0">
                        {detail.assessments.length === 0 ? (
                            <div className="px-6 py-5 text-sm text-text-secondary">No assessments recorded yet.</div>
                        ) : detail.assessments.map((a) => (
                            <div key={a.id} className="flex items-start gap-3 px-6 py-4">
                                <div className="flex-1">
                                    <div className="text-sm font-medium">
                                        {a.eventType === 'RISK_ACCEPTED' ? 'Acceptance' : a.eventType === 'RISK_TREATMENT_CLOSED' ? 'Closure' : 'Assessment'}
                                        {' · '}L{a.likelihood} × I{a.impact} = {a.inherentScore} → {a.residualScore}
                                        {' · '}method {a.methodVersion}
                                    </div>
                                    <div className="mt-0.5 text-xs text-text-muted">{ownerName(a.assessorId)} · {new Date(a.createdAt).toLocaleString()}</div>
                                    <p className="mt-1 text-sm text-text-secondary">{a.rationale}</p>
                                </div>
                                <LedgerBadge
                                    dltTxId={a.dltTxId}
                                    anchorState={a.anchorState}
                                    onRetry={isAdmin ? () => retryAnchor(a.id) : undefined}
                                    retrying={retryingAssessmentId === a.id}
                                />
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <div className="flex gap-2 overflow-x-auto pb-1">
                    {STATUS_FILTERS.map((s) => (
                        <button key={s} onClick={() => setStatusFilter(s)}
                            className={`whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-semibold ${statusFilter === s ? 'border-primary/30 bg-primary/10 text-primary' : 'border-white/10 text-text-secondary'}`}>
                            {s === 'ALL' ? 'All' : RISK_STATUS_TONE[s]?.label ?? s}
                        </button>
                    ))}
                </div>
                {isAdmin && <NewRiskForm onCreated={loadList} />}
            </div>

            {loading ? (
                <div className="glass-card h-40 animate-pulse" />
            ) : risks.length === 0 ? (
                <EmptyState title="No risks in this state" body="Initialize a risk to start tracking it on the register, sorted worst residual first." />
            ) : (
                <div className="space-y-2">
                    {risks.map((r) => {
                        const st = RISK_STATUS_TONE[r.status];
                        const band = riskBand(r.residualScore);
                        return (
                            <button key={r.id} onClick={() => setSelected(r.id)} className="glass-card block w-full p-5 text-left transition hover:border-primary/30">
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <div className="text-sm font-semibold">{r.title}</div>
                                        <div className="mt-0.5 text-xs text-text-muted">{r.category} · owner {ownerName(r.ownerId)}</div>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-2">
                                        <div className="text-right">
                                            <div className="font-outfit text-lg font-black">{r.inherentScore} → {r.residualScore}</div>
                                        </div>
                                        <Stamp label={band} tone={RISK_BAND_TONE[band]} />
                                        {r.appetiteBreach && <Stamp label="Above appetite" tone="danger" />}
                                        <Stamp label={st.label} tone={st.tone} />
                                    </div>
                                </div>
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
