import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Landmark, ShieldCheck } from 'lucide-react';
import api from '../lib/api';
import Layout from '../components/layout/Layout';
import { EmptyState, LedgerBadge, MicroLabel, Mono, REQUEST_STATE_TONE, RequestThread, Stamp, type RequestMessage } from './risk/primitives';

interface EngagementSummary {
    id: string;
    name: string;
    firm: string;
    periodStart: string;
    periodEnd: string;
    phase: string;
    accessExpiresAt: string | null;
}

interface RequestProjection {
    id: string;
    ref: string | null;
    title: string;
    description: string | null;
    lastAuditorNote: string | null;
    state: 'OPEN' | 'SUBMITTED' | 'CHANGES_REQUESTED' | 'ACCEPTED';
    dueAt: string | null;
}

interface EngagementDetail extends EngagementSummary {
    requests: RequestProjection[];
}

interface SubmittedEvidence {
    id: string;
    name: string;
    source: string;
    uri: string | null;
    collectedAt: string;
    state: string;
    artifactHash: string | null;
    dltTxId: string | null;
    control: { id: string; name: string };
}

function AcceptButton({ requestId, onDone }: { requestId: string; onDone: () => void }) {
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const submit = async () => {
        setSaving(true);
        setError(null);
        try {
            await api.post(`/grc/auditor/requests/${requestId}/accept`);
            onDone();
        } catch (err: any) {
            setError(err?.response?.data?.error ?? 'Could not accept.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div>
            <button onClick={submit} disabled={saving} className="rounded-xl bg-success px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">
                Accept
            </button>
            {error && <p className="mt-1.5 text-xs text-danger">{error}</p>}
        </div>
    );
}

function RequestChangesForm({ requestId, onDone }: { requestId: string; onDone: () => void }) {
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const submit = async () => {
        setSaving(true);
        setError(null);
        try {
            await api.post(`/grc/auditor/requests/${requestId}/request-changes`, { note });
            setOpen(false);
            setNote('');
            onDone();
        } catch (err: any) {
            setError(err?.response?.data?.error ?? 'Could not record the response.');
        } finally {
            setSaving(false);
        }
    };

    if (!open) {
        return (
            <button onClick={() => setOpen(true)} className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-2 text-sm font-semibold text-warning hover:bg-warning/20">
                Request changes
            </button>
        );
    }

    return (
        <div className="theme-panel space-y-2 rounded-2xl p-4">
            <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Explain what's needed (required)" className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" rows={2} />
            {error && <p className="text-xs text-danger">{error}</p>}
            <div className="flex gap-2">
                <button onClick={submit} disabled={saving || !note.trim()} className="rounded-xl bg-warning px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
                    Send
                </button>
                <button onClick={() => setOpen(false)} className="rounded-xl border border-white/10 px-3 py-1.5 text-xs text-text-secondary">Cancel</button>
            </div>
        </div>
    );
}

async function downloadEvidenceArtifact(evidenceId: string, name: string) {
    const res = await api.get(`/grc/auditor/evidence/${evidenceId}/download`, { responseType: 'blob' });
    if (String(res.headers['content-type'] ?? '').includes('application/json')) {
        const text = await (res.data as Blob).text();
        const { downloadUrl } = JSON.parse(text);
        window.open(downloadUrl, '_blank', 'noopener');
        return;
    }
    const url = URL.createObjectURL(res.data as Blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    a.click();
    URL.revokeObjectURL(url);
}

function SubmittedEvidencePanel({ requestId }: { requestId: string }) {
    const [evidence, setEvidence] = useState<SubmittedEvidence[] | null>(null);
    const [receipts, setReceipts] = useState<Record<string, any[]>>({});

    useEffect(() => {
        api.get<SubmittedEvidence[]>(`/grc/auditor/requests/${requestId}/evidence`).then((res) => setEvidence(res.data));
    }, [requestId]);

    const loadReceipts = async (evidenceId: string) => {
        const res = await api.get(`/grc/auditor/evidence/${evidenceId}/receipts`);
        setReceipts((prev) => ({ ...prev, [evidenceId]: res.data }));
    };

    if (evidence === null) return <div className="h-16 animate-pulse rounded-xl bg-white/5" />;
    if (evidence.length === 0) {
        return <p className="text-sm text-text-secondary">No evidence submitted yet.</p>;
    }

    return (
        <div className="space-y-2">
            {evidence.map((e) => (
                <div key={e.id} className="theme-panel rounded-xl p-3">
                    <div className="flex items-center justify-between gap-2">
                        <div>
                            <div className="text-sm font-medium">{e.name}</div>
                            <div className="mt-0.5 text-xs text-text-muted">
                                {e.control.name} · {e.source} · collected {new Date(e.collectedAt).toDateString()}
                            </div>
                        </div>
                        <LedgerBadge dltTxId={e.dltTxId} />
                    </div>
                    {e.artifactHash && <Mono>sha256:{e.artifactHash.slice(0, 16)}…</Mono>}
                    <div className="mt-2 flex items-center gap-3">
                        {e.source !== 'LINK' && (
                            <button onClick={() => downloadEvidenceArtifact(e.id, e.name)} className="text-xs font-semibold text-primary hover:text-primary/80">
                                Download
                            </button>
                        )}
                        <button onClick={() => loadReceipts(e.id)} className="text-xs font-semibold text-primary hover:text-primary/80">
                            {receipts[e.id] ? `${receipts[e.id].length} receipt(s) on the ledger` : 'Verify receipt chain →'}
                        </button>
                    </div>
                </div>
            ))}
        </div>
    );
}

function RequestMessagesPanel({ requestId }: { requestId: string }) {
    const [messages, setMessages] = useState<RequestMessage[] | null>(null);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(() => {
        api.get<RequestMessage[]>(`/grc/auditor/requests/${requestId}/messages`).then((res) => setMessages(res.data));
    }, [requestId]);

    useEffect(() => { load(); }, [load]);

    const send = async (body: string) => {
        setSending(true);
        setError(null);
        try {
            await api.post(`/grc/auditor/requests/${requestId}/messages`, { body });
            load();
        } catch (err: any) {
            setError(err?.response?.data?.error ?? 'Could not send the message.');
        } finally {
            setSending(false);
        }
    };

    return (
        <div>
            <MicroLabel>Messages</MicroLabel>
            <div className="mt-1.5">
                {messages === null ? (
                    <div className="h-16 animate-pulse rounded-xl bg-white/5" />
                ) : (
                    <RequestThread messages={messages} onSend={send} selfSide="AUDITOR" sending={sending} />
                )}
                {error && <p className="mt-1.5 text-xs text-danger">{error}</p>}
            </div>
        </div>
    );
}

export default function EngagementRoomPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const [engagements, setEngagements] = useState<EngagementSummary[] | null>(null);
    const [detail, setDetail] = useState<EngagementDetail | null>(null);
    const [openRequest, setOpenRequest] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const loadDetail = useCallback((engagementId: string) => {
        api.get<EngagementDetail>(`/grc/auditor/engagements/${engagementId}`)
            .then((res) => setDetail(res.data))
            .catch((err) => setError(err?.response?.data?.error ?? 'Could not load this engagement.'));
    }, []);

    useEffect(() => {
        if (id) { loadDetail(id); return; }
        api.get<EngagementSummary[]>('/grc/auditor/engagements').then((res) => setEngagements(res.data));
    }, [id, loadDetail]);

    if (!id) {
        return (
            <Layout>
                <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
                    <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
                        <div>
                            <MicroLabel>Examiner workspace</MicroLabel>
                            <h1 className="mt-1 font-outfit text-3xl font-black">Engagement Room</h1>
                        </div>
                        {engagements === null ? (
                            <div className="glass-card h-32 animate-pulse" />
                        ) : engagements.length === 0 ? (
                            <EmptyState title="No engagements" body="You are not currently bound to any engagement." />
                        ) : (
                            <div className="space-y-2">
                                {engagements.map((e) => (
                                    <button key={e.id} onClick={() => navigate(`/engagement-room/${e.id}`)} className="glass-card block w-full p-5 text-left hover:border-primary/30">
                                        <div className="text-sm font-semibold">{e.name}</div>
                                        <div className="mt-0.5 text-xs text-text-muted">{e.firm} · {e.phase}</div>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </Layout>
        );
    }

    return (
        <Layout>
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
                <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
                    <button onClick={() => navigate('/engagement-room')} className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:text-primary/80">
                        <ArrowLeft size={16} /> All engagements
                    </button>

                    {error ? (
                        <div className="glass-card p-8 text-sm text-text-secondary">{error}</div>
                    ) : !detail ? (
                        <div className="glass-card h-40 animate-pulse" />
                    ) : (
                        <>
                            <div className="glass-card p-8 border-primary/20 bg-primary/5">
                                <div className="flex items-start justify-between gap-4">
                                    <div>
                                        <div className="font-outfit text-xl font-black">{detail.name}</div>
                                        <div className="mt-1 text-xs text-text-muted">
                                            {detail.firm} · {new Date(detail.periodStart).toDateString()} – {new Date(detail.periodEnd).toDateString()}
                                        </div>
                                    </div>
                                    <Landmark className="h-8 w-8 shrink-0 text-primary" />
                                </div>
                                {detail.accessExpiresAt && (
                                    <p className="mt-3 text-xs text-text-muted">Access expires {new Date(detail.accessExpiresAt).toDateString()}.</p>
                                )}
                            </div>

                            <div>
                                <MicroLabel>Evidence requests</MicroLabel>
                                <div className="mt-2 space-y-3">
                                    {detail.requests.map((r) => {
                                        const st = REQUEST_STATE_TONE[r.state];
                                        const expanded = openRequest === r.id;
                                        return (
                                            <div key={r.id} className="glass-card p-0">
                                                <button onClick={() => setOpenRequest(expanded ? null : r.id)} className="w-full p-5 text-left">
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div>
                                                            {r.ref && <Mono>{r.ref}</Mono>}
                                                            <div className="text-sm font-semibold">{r.title}</div>
                                                            {r.dueAt && <div className="mt-0.5 text-xs text-text-muted">Due {new Date(r.dueAt).toDateString()}</div>}
                                                        </div>
                                                        <Stamp label={st.label} tone={st.tone} />
                                                    </div>
                                                </button>
                                                {expanded && (
                                                    <div className="space-y-4 border-t border-white/5 px-5 pb-5 pt-4">
                                                        <SubmittedEvidencePanel requestId={r.id} />
                                                        {r.state === 'SUBMITTED' && (
                                                            <div className="flex gap-2">
                                                                <AcceptButton requestId={r.id} onDone={() => loadDetail(id)} />
                                                                <RequestChangesForm requestId={r.id} onDone={() => loadDetail(id)} />
                                                            </div>
                                                        )}
                                                        <RequestMessagesPanel requestId={r.id} />
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                            <p className="flex items-center gap-1.5 text-xs text-text-muted">
                                <ShieldCheck size={13} /> Every request, submission, and acceptance is logged immutably on the ledger.
                            </p>
                        </>
                    )}
                </div>
            </div>
        </Layout>
    );
}
