import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Plus, Search } from 'lucide-react';
import api from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import {
    ASSURANCE_TONE,
    CONTROL_STATUS_TONE,
    EmptyState,
    FRESHNESS_TONE,
    LedgerBadge,
    MicroLabel,
    Mono,
    Stamp,
} from './primitives';

interface ControlMappingRow {
    strength: 'FULL' | 'PARTIAL';
    requirement: { ref: string; frameworkVersionId: string };
}

interface ControlSummary {
    id: string;
    name: string;
    domain: string;
    status: string;
    assurance: string;
    ownerId: string | null;
    mappings: ControlMappingRow[];
}

interface EvidenceRow {
    id: string;
    name: string;
    source: string;
    state: string;
    collectedAt: string;
    refreshIntervalDays: number;
    dltTxId: string | null;
}

async function downloadEvidenceArtifact(evidenceId: string, name: string) {
    const res = await api.get(`/grc/evidence/${evidenceId}/download`, { responseType: 'blob' });
    if (String(res.headers['content-type'] ?? '').includes('application/json')) {
        // GCS mode: server returns a signed URL to follow, not the bytes.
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

interface FindingRow {
    id: string;
    title: string;
    severity: 'LOW' | 'MEDIUM' | 'HIGH';
    status: string;
}

interface ControlTestRow {
    id: string;
    testType: 'DESIGN' | 'OPERATING';
    result: 'EFFECTIVE' | 'INEFFECTIVE';
    periodStart: string;
    periodEnd: string;
    testerId: string;
    rationale: string;
    dltTxId: string | null;
    createdAt: string;
}

const FILTERS = [
    ['ALL', 'All'],
    ['OPERATING', 'Operating'],
    ['NEEDS_EVIDENCE', 'Needs evidence'],
    ['FAILING', 'Failing'],
    ['NOT_IMPLEMENTED', 'Not implemented'],
] as const;

function RecordTestForm({ controlId, onRecorded }: { controlId: string; onRecorded: () => void }) {
    const [open, setOpen] = useState(false);
    const [testType, setTestType] = useState<'DESIGN' | 'OPERATING'>('OPERATING');
    const [result, setResult] = useState<'EFFECTIVE' | 'INEFFECTIVE'>('EFFECTIVE');
    const [periodStart, setPeriodStart] = useState('');
    const [periodEnd, setPeriodEnd] = useState('');
    const [rationale, setRationale] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const submit = async () => {
        setSaving(true);
        setError(null);
        try {
            await api.post(`/grc/controls/${controlId}/tests`, { testType, result, periodStart, periodEnd, rationale });
            setOpen(false);
            setRationale('');
            onRecorded();
        } catch (err: any) {
            setError(err?.response?.data?.error ?? 'Could not record the test.');
        } finally {
            setSaving(false);
        }
    };

    if (!open) {
        return (
            <button onClick={() => setOpen(true)} className="rounded-xl border border-primary/30 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/20">
                Record test
            </button>
        );
    }

    return (
        <div className="theme-panel space-y-3 rounded-2xl p-5">
            <div className="grid grid-cols-2 gap-3">
                <select value={testType} onChange={(e) => setTestType(e.target.value as any)} className="rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm">
                    <option value="DESIGN">Test of design</option>
                    <option value="OPERATING">Test of operating effectiveness</option>
                </select>
                <select value={result} onChange={(e) => setResult(e.target.value as any)} className="rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm">
                    <option value="EFFECTIVE">Effective</option>
                    <option value="INEFFECTIVE">Ineffective</option>
                </select>
                <input type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} className="rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
                <input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} className="rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
            </div>
            <textarea value={rationale} onChange={(e) => setRationale(e.target.value)} placeholder="Rationale — sample basis, what was observed"
                className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" rows={2} />
            {error && <p className="text-xs text-danger">{error}</p>}
            <div className="flex gap-2">
                <button onClick={submit} disabled={saving || !periodStart || !periodEnd || !rationale.trim()}
                    className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">
                    Save test
                </button>
                <button onClick={() => setOpen(false)} className="rounded-xl border border-white/10 px-4 py-2 text-sm text-text-secondary">Cancel</button>
            </div>
            <p className="text-xs text-text-muted">The control owner cannot test their own control — tester independence is enforced.</p>
        </div>
    );
}

async function sha256Hex(file: File): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

interface UploadTarget {
    mode:      'gcs' | 'local';
    objectKey: string | null;
    uploadUrl: string;
    expiresAt: string | null;
}

/** Uploads the file bytes to wherever the mint call says to, returning the object key and hash to cite in the attach call. */
async function uploadEvidenceFile(file: File): Promise<{ objectKey: string; sha256: string }> {
    const sha256 = await sha256Hex(file);
    const { data: target } = await api.post<UploadTarget>('/grc/evidence/upload-url', {
        sha256, contentType: file.type || 'application/octet-stream',
    });

    if (target.mode === 'gcs') {
        // Signed Google URL — must not carry our own auth/tenant headers.
        const res = await fetch(target.uploadUrl, {
            method:  'PUT',
            headers: { 'Content-Type': file.type || 'application/octet-stream' },
            body:    file,
        });
        if (!res.ok) throw new Error(`Upload to cloud storage failed (${res.status})`);
        return { objectKey: target.objectKey!, sha256 };
    }

    const { data } = await api.put<{ objectKey: string; sha256: string }>(target.uploadUrl, file, {
        headers: { 'Content-Type': 'application/octet-stream' },
    });
    return data;
}

function AttachEvidenceForm({ controlId, onAttached }: { controlId: string; onAttached: () => void }) {
    const [open, setOpen] = useState(false);
    const [mode, setMode] = useState<'upload' | 'link'>('upload');
    const [name, setName] = useState('');
    const [file, setFile] = useState<File | null>(null);
    const [uri, setUri] = useState('');
    const [artifactHash, setArtifactHash] = useState('');
    const [refreshIntervalDays, setRefreshIntervalDays] = useState(90);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const submit = async () => {
        setSaving(true);
        setError(null);
        try {
            if (mode === 'upload' && file) {
                const { objectKey, sha256 } = await uploadEvidenceFile(file);
                await api.post('/grc/evidence', { controlId, name: name || file.name, objectKey, artifactHash: sha256, refreshIntervalDays });
            } else {
                await api.post('/grc/evidence', { controlId, name, uri: uri || undefined, artifactHash: artifactHash || undefined, refreshIntervalDays });
            }
            setOpen(false);
            setName(''); setFile(null); setUri(''); setArtifactHash('');
            onAttached();
        } catch (err: any) {
            setError(err?.response?.data?.error ?? err?.message ?? 'Could not attach evidence.');
        } finally {
            setSaving(false);
        }
    };

    if (!open) {
        return (
            <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/20">
                <Plus size={14} /> Attach evidence
            </button>
        );
    }

    const canSubmit = name.trim() && refreshIntervalDays && (mode === 'upload' ? !!file : true);

    return (
        <div className="theme-panel space-y-3 rounded-2xl p-5">
            <div className="flex gap-2">
                <button onClick={() => setMode('upload')} className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${mode === 'upload' ? 'border-primary/30 bg-primary/10 text-primary' : 'border-white/10 text-text-secondary'}`}>Upload file</button>
                <button onClick={() => setMode('link')} className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${mode === 'link' ? 'border-primary/30 bg-primary/10 text-primary' : 'border-white/10 text-text-secondary'}`}>Link</button>
            </div>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Evidence name" className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
            {mode === 'upload' ? (
                <div>
                    <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="w-full text-sm text-text-secondary file:mr-3 file:rounded-xl file:border-0 file:bg-primary/10 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-primary" />
                    <p className="mt-1 text-xs text-text-muted">Hashed client-side (sha256) before upload; the hash is anchored on the ledger as provenance.</p>
                </div>
            ) : (
                <>
                    <input value={uri} onChange={(e) => setUri(e.target.value)} placeholder="Link" className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
                    <input value={artifactHash} onChange={(e) => setArtifactHash(e.target.value)} placeholder="SHA-256 (optional — anchored on the ledger)" className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm font-mono" />
                </>
            )}
            <div className="flex items-center gap-2">
                <span className="text-sm text-text-secondary">Refresh every</span>
                <input type="number" min={1} value={refreshIntervalDays} onChange={(e) => setRefreshIntervalDays(Number(e.target.value))} className="w-20 rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm" />
                <span className="text-sm text-text-secondary">days</span>
            </div>
            {error && <p className="text-xs text-danger">{error}</p>}
            <div className="flex gap-2">
                <button onClick={submit} disabled={saving || !canSubmit}
                    className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">
                    {saving ? 'Uploading…' : 'Attach'}
                </button>
                <button onClick={() => setOpen(false)} className="rounded-xl border border-white/10 px-4 py-2 text-sm text-text-secondary">Cancel</button>
            </div>
        </div>
    );
}

interface RiskControlsProps {
    initialControlId?: string | null;
    onConsumedInitial?: () => void;
}

export default function RiskControls({ initialControlId, onConsumedInitial }: RiskControlsProps) {
    const user = useAuthStore((s) => s.user);
    const [controls, setControls] = useState<ControlSummary[]>([]);
    const [filter, setFilter] = useState<typeof FILTERS[number][0]>('ALL');
    const [q, setQ] = useState('');
    const [selected, setSelected] = useState<string | null>(initialControlId ?? null);

    useEffect(() => {
        if (initialControlId) {
            setSelected(initialControlId);
            onConsumedInitial?.();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [initialControlId]);
    const [evidence, setEvidence] = useState<EvidenceRow[]>([]);
    const [findings, setFindings] = useState<FindingRow[]>([]);
    const [tests, setTests] = useState<ControlTestRow[]>([]);
    const [loading, setLoading] = useState(true);

    const loadControls = useCallback(() => {
        setLoading(true);
        api.get<ControlSummary[]>('/grc/controls').then((res) => setControls(res.data)).finally(() => setLoading(false));
    }, []);

    useEffect(() => { loadControls(); }, [loadControls]);

    const loadDetail = useCallback((id: string) => {
        api.get<EvidenceRow[]>('/grc/evidence').then((res) => setEvidence(res.data.filter((e: any) => e.control?.id === id || e.controlId === id)));
        api.get<FindingRow[]>('/grc/findings').then((res) => setFindings(res.data.filter((f: any) => f.control?.id === id || f.controlId === id)));
        api.get<ControlTestRow[]>(`/grc/controls/${id}/tests`).then((res) => setTests(res.data));
    }, []);

    useEffect(() => { if (selected) loadDetail(selected); }, [selected, loadDetail]);

    const control = controls.find((c) => c.id === selected);
    const canTest = control && control.ownerId !== user?.id;

    const list = useMemo(() => controls.filter((c) =>
        (filter === 'ALL' || c.status === filter)
        && (q === '' || (c.name + c.domain).toLowerCase().includes(q.toLowerCase())),
    ), [controls, filter, q]);

    if (selected && control) {
        const st = CONTROL_STATUS_TONE[control.status];
        const as = ASSURANCE_TONE[control.assurance];
        return (
            <div className="space-y-6">
                <button onClick={() => setSelected(null)} className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:text-primary/80">
                    <ArrowLeft size={16} /> All controls
                </button>

                <div className="glass-card p-8">
                    <div className="flex items-start justify-between gap-4">
                        <div>
                            <div className="font-outfit text-xl font-black">{control.name}</div>
                            <div className="mt-1 text-xs text-text-muted">{control.domain}</div>
                        </div>
                        <div className="flex gap-2">
                            <Stamp label={st.label} tone={st.tone} />
                            <Stamp label={as.label} tone={as.tone} />
                        </div>
                    </div>
                    {control.mappings.length > 0 && (
                        <div className="mt-4 flex flex-wrap gap-1.5">
                            {control.mappings.map((m, i) => (
                                <span key={i} className="rounded-xl bg-white/5 px-2 py-1 text-xs text-text-secondary">
                                    <Mono>{m.requirement.ref}</Mono> · {m.strength === 'FULL' ? 'Full' : 'Partial'}
                                </span>
                            ))}
                        </div>
                    )}
                </div>

                <div>
                    <div className="flex items-center justify-between">
                        <MicroLabel>Evidence</MicroLabel>
                        <AttachEvidenceForm controlId={control.id} onAttached={() => { loadDetail(control.id); loadControls(); }} />
                    </div>
                    <div className="glass-card mt-2 divide-y divide-white/5 p-0">
                        {evidence.length === 0 ? (
                            <div className="px-6 py-5 text-sm text-text-secondary">No evidence yet.</div>
                        ) : evidence.map((e) => {
                            const fr = FRESHNESS_TONE[e.state];
                            return (
                                <div key={e.id} className="flex items-center gap-3 px-6 py-4">
                                    <div className="flex-1">
                                        <div className="text-sm font-medium">{e.name}</div>
                                        <div className="mt-0.5 text-xs text-text-muted">
                                            {e.source === 'AGENT' ? 'Persona-collected' : e.source === 'LINK' ? 'Link' : 'Reference'} · collected {new Date(e.collectedAt).toDateString()}
                                        </div>
                                    </div>
                                    {e.source !== 'LINK' && (
                                        <button onClick={() => downloadEvidenceArtifact(e.id, e.name)} className="text-xs font-semibold text-primary hover:text-primary/80">
                                            Download
                                        </button>
                                    )}
                                    <LedgerBadge dltTxId={e.dltTxId} />
                                    <Stamp label={fr.label} tone={fr.tone} />
                                </div>
                            );
                        })}
                    </div>
                </div>

                <div>
                    <div className="flex items-center justify-between">
                        <MicroLabel>Design &amp; operating effectiveness tests</MicroLabel>
                        {canTest ? (
                            <RecordTestForm controlId={control.id} onRecorded={() => { loadDetail(control.id); loadControls(); }} />
                        ) : (
                            <span className="text-xs text-text-muted">Owners cannot test their own control</span>
                        )}
                    </div>
                    <div className="glass-card mt-2 divide-y divide-white/5 p-0">
                        {tests.length === 0 ? (
                            <div className="px-6 py-5 text-sm text-text-secondary">No tests recorded yet.</div>
                        ) : tests.map((t) => (
                            <div key={t.id} className="flex items-center gap-3 px-6 py-4">
                                <div className="flex-1">
                                    <div className="text-sm font-medium">
                                        {t.testType === 'DESIGN' ? 'Test of design' : 'Test of operating effectiveness'}
                                        {' · '}{new Date(t.periodStart).toLocaleDateString()}–{new Date(t.periodEnd).toLocaleDateString()}
                                    </div>
                                    <div className="mt-0.5 text-xs text-text-muted">{t.rationale}</div>
                                </div>
                                <LedgerBadge dltTxId={t.dltTxId} />
                                <Stamp label={t.result === 'EFFECTIVE' ? 'Effective' : 'Ineffective'} tone={t.result === 'EFFECTIVE' ? 'success' : 'danger'} />
                            </div>
                        ))}
                    </div>
                </div>

                {findings.length > 0 && (
                    <div>
                        <MicroLabel>Findings on this control</MicroLabel>
                        <div className="glass-card mt-2 divide-y divide-white/5 p-0">
                            {findings.map((f) => (
                                <div key={f.id} className="flex items-center justify-between gap-3 px-6 py-4">
                                    <span className="text-sm">{f.title}</span>
                                    <Stamp label={f.severity} tone={f.severity === 'HIGH' ? 'danger' : f.severity === 'MEDIUM' ? 'warning' : 'muted'} />
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>
        );
    }

    return (
        <div className="space-y-4">
            <div className="glass-card flex items-center gap-2 px-4 py-3">
                <Search size={16} className="text-text-muted" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search controls"
                    className="w-full bg-transparent text-sm outline-none placeholder:text-text-muted" />
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
                {FILTERS.map(([k, label]) => (
                    <button key={k} onClick={() => setFilter(k)}
                        className={`whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-semibold ${filter === k ? 'border-primary/30 bg-primary/10 text-primary' : 'border-white/10 text-text-secondary'}`}>
                        {label}
                    </button>
                ))}
            </div>
            {loading ? (
                <div className="glass-card h-40 animate-pulse" />
            ) : list.length === 0 ? (
                <EmptyState title="No controls match" body="Clear the search or filter to see the full control library." />
            ) : (
                <div className="space-y-2">
                    {list.map((c) => {
                        const st = CONTROL_STATUS_TONE[c.status];
                        const as = ASSURANCE_TONE[c.assurance];
                        return (
                            <button key={c.id} onClick={() => setSelected(c.id)} className="glass-card block w-full p-5 text-left transition hover:border-primary/30">
                                <div className="flex items-start justify-between gap-2">
                                    <div>
                                        <div className="text-sm font-semibold">{c.name}</div>
                                        <div className="mt-0.5 text-xs text-text-muted">{c.domain}</div>
                                    </div>
                                    <div className="flex shrink-0 gap-1.5">
                                        <Stamp label={st.label} tone={st.tone} />
                                        <Stamp label={as.label} tone={as.tone} />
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
