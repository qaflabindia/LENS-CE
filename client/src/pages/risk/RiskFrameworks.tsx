import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Plus, XCircle } from 'lucide-react';
import api from '../../lib/api';
import { EmptyState, MAPPING_STATUS_TONE, MicroLabel, Mono, Stamp } from './primitives';

interface FrameworkSummary {
    id: string;
    name: string;
    frameworkKey: string;
    versionLabel: string;
    status: string;
    _count: { requirements: number };
}

interface BuiltinPack {
    key: string;
    name: string;
    version: string;
}

interface CoverageRequirement {
    requirementId: string;
    ref: string;
    title: string;
    coverage: 'COVERED' | 'PARTIAL' | 'GAP';
    assurance: string | null;
}

interface Coverage {
    total: number;
    covered: number;
    coveredIndependentlyTested: number;
    partiallyCovered: number;
    gaps: number;
    requirements: CoverageRequirement[];
}

interface MappingRow {
    id: string;
    strength: 'FULL' | 'PARTIAL';
    status: 'PROPOSED' | 'CONFIRMED' | 'REJECTED';
    control: { id: string; name: string; status: string };
    requirement: { id: string; ref: string; title: string };
}

export default function RiskFrameworks() {
    const [frameworks, setFrameworks] = useState<FrameworkSummary[]>([]);
    const [selected, setSelected] = useState<string | null>(null);
    const [coverage, setCoverage] = useState<Coverage | null>(null);
    const [mappings, setMappings] = useState<MappingRow[]>([]);
    const [mappingFilter, setMappingFilter] = useState<'PROPOSED' | 'ALL'>('PROPOSED');
    const [packs, setPacks] = useState<BuiltinPack[]>([]);
    const [deploying, setDeploying] = useState<string | null>(null);
    const [banner, setBanner] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);

    const loadFrameworks = useCallback(() => {
        setLoading(true);
        Promise.all([
            api.get<FrameworkSummary[]>('/grc/frameworks'),
            api.get<BuiltinPack[]>('/grc/packs'),
        ])
            .then(([fw, p]) => { setFrameworks(fw.data); setPacks(p.data); })
            .finally(() => setLoading(false));
    }, []);

    useEffect(() => { loadFrameworks(); }, [loadFrameworks]);

    const loadDetail = useCallback((id: string, status: 'PROPOSED' | 'ALL') => {
        api.get<Coverage>(`/grc/frameworks/${id}/coverage`).then((res) => setCoverage(res.data));
        api.get<MappingRow[]>(`/grc/frameworks/${id}/mappings`, {
            params: status === 'ALL' ? {} : { status },
        }).then((res) => setMappings(res.data));
    }, []);

    useEffect(() => {
        if (selected) loadDetail(selected, mappingFilter);
    }, [selected, mappingFilter, loadDetail]);

    const deployPack = async (builtinKey: string) => {
        setDeploying(builtinKey);
        setBanner(null);
        try {
            const res = await api.post('/grc/frameworks/import', { builtinKey, materializeControls: true });
            setBanner(`${res.data.name} deployed — ${res.data.proposedMappingCount} suggested mapping(s) await review below.`);
            loadFrameworks();
        } catch (err: any) {
            setBanner(err?.response?.data?.error ?? 'Deploy failed.');
        } finally {
            setDeploying(null);
        }
    };

    const respondToMapping = async (id: string, action: 'confirm' | 'reject') => {
        await api.post(`/grc/mappings/${id}/${action}`);
        if (selected) loadDetail(selected, mappingFilter);
    };

    if (selected) {
        const fw = frameworks.find((f) => f.id === selected);
        return (
            <div className="space-y-6">
                <button onClick={() => { setSelected(null); setCoverage(null); }} className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:text-primary/80">
                    <ArrowLeft size={16} /> All frameworks
                </button>

                <div className="glass-card p-8">
                    <div className="flex items-start justify-between gap-4">
                        <div>
                            <div className="font-outfit text-xl font-black">{fw?.name}</div>
                            <div className="mt-1 text-xs text-text-muted">{fw?.versionLabel}</div>
                        </div>
                        {coverage && (
                            <div className="text-right">
                                <div className="font-outfit text-2xl font-black text-primary">
                                    {Math.round((coverage.covered / Math.max(1, coverage.total)) * 100)}%
                                </div>
                                <div className="font-mono text-xs text-text-muted">{coverage.covered}/{coverage.total}</div>
                            </div>
                        )}
                    </div>
                </div>

                {coverage && (
                    <div className="glass-card p-6">
                        <MicroLabel>Coverage — discrete counts, reconcile exactly</MicroLabel>
                        <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
                            <div><div className="font-outfit text-xl font-black text-success">{coverage.covered}</div><div className="text-xs text-text-muted">Covered</div></div>
                            <div><div className="font-outfit text-xl font-black text-primary">{coverage.coveredIndependentlyTested}</div><div className="text-xs text-text-muted">Independently tested</div></div>
                            <div><div className="font-outfit text-xl font-black text-warning">{coverage.partiallyCovered}</div><div className="text-xs text-text-muted">Partially covered</div></div>
                            <div><div className="font-outfit text-xl font-black text-danger">{coverage.gaps}</div><div className="text-xs text-text-muted">Gaps</div></div>
                        </div>
                        {coverage.gaps > 0 && (
                            <div className="mt-4 space-y-1.5">
                                <MicroLabel>Open requirements</MicroLabel>
                                {coverage.requirements.filter((r) => r.coverage === 'GAP').map((r) => (
                                    <div key={r.requirementId} className="flex items-center gap-2 text-sm text-text-secondary">
                                        <Mono>{r.ref}</Mono> {r.title}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                <div>
                    <div className="flex items-center justify-between">
                        <MicroLabel>Suggested mappings — propose and confirm</MicroLabel>
                        <div className="flex gap-2">
                            {(['PROPOSED', 'ALL'] as const).map((f) => (
                                <button key={f} onClick={() => setMappingFilter(f)}
                                    className={`rounded-xl border px-3 py-1 text-xs font-semibold ${mappingFilter === f ? 'border-primary/30 bg-primary/10 text-primary' : 'border-white/10 text-text-secondary'}`}>
                                    {f === 'PROPOSED' ? 'Pending' : 'All'}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div className="glass-card mt-2 divide-y divide-white/5 p-0">
                        {mappings.length === 0 ? (
                            <div className="px-6 py-5 text-sm text-text-secondary">Nothing to review.</div>
                        ) : mappings.map((m) => {
                            const st = MAPPING_STATUS_TONE[m.status];
                            return (
                                <div key={m.id} className="flex items-center gap-3 px-6 py-4">
                                    <div className="flex-1">
                                        <div className="text-sm font-semibold">
                                            <Mono>{m.requirement.ref}</Mono> {m.requirement.title}
                                        </div>
                                        <div className="mt-0.5 text-xs text-text-muted">
                                            → {m.control.name} · {m.strength === 'FULL' ? 'Full' : 'Partial'} strength
                                        </div>
                                    </div>
                                    <Stamp label={st.label} tone={st.tone} />
                                    {m.status === 'PROPOSED' && (
                                        <div className="flex gap-1.5">
                                            <button onClick={() => respondToMapping(m.id, 'confirm')} className="rounded-xl border border-success/30 bg-success/10 p-1.5 text-success hover:bg-success/20" title="Confirm">
                                                <CheckCircle2 size={16} />
                                            </button>
                                            <button onClick={() => respondToMapping(m.id, 'reject')} className="rounded-xl border border-danger/30 bg-danger/10 p-1.5 text-danger hover:bg-danger/20" title="Reject">
                                                <XCircle size={16} />
                                            </button>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                    <p className="mt-2 text-xs text-text-muted">Confirming attests the mapping on the agentic ledger — coverage recomputes instantly.</p>
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            {banner && (
                <div className="glass-card border-primary/20 bg-primary/5 p-4 text-sm text-primary">{banner}</div>
            )}
            <div>
                <MicroLabel>Deployed frameworks</MicroLabel>
                {loading ? (
                    <div className="glass-card mt-2 h-24 animate-pulse" />
                ) : frameworks.length === 0 ? (
                    <EmptyState title="No framework deployed yet" body="Deploy a pack below to generate the requirement tree and run the first gap assessment." />
                ) : (
                    <div className="mt-2 space-y-3">
                        {frameworks.map((f) => (
                            <button key={f.id} onClick={() => setSelected(f.id)} className="glass-card block w-full p-5 text-left transition hover:border-primary/30">
                                <div className="flex items-center justify-between">
                                    <div>
                                        <div className="font-semibold">{f.name}</div>
                                        <div className="text-xs text-text-muted">{f.versionLabel} · {f._count.requirements} requirements</div>
                                    </div>
                                    <Stamp label={f.status === 'ACTIVE' ? 'Active' : 'Archived'} tone={f.status === 'ACTIVE' ? 'success' : 'muted'} />
                                </div>
                            </button>
                        ))}
                    </div>
                )}
            </div>

            <div>
                <MicroLabel>Deploy a framework pack</MicroLabel>
                <div className="glass-card mt-2 flex flex-wrap gap-2 p-6">
                    {packs.length === 0 && !loading && (
                        <p className="text-sm text-text-secondary">No packs available in the content catalogue yet.</p>
                    )}
                    {packs.map((p) => (
                        <button key={p.key} onClick={() => deployPack(p.key)} disabled={deploying === p.key}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-1.5 text-sm font-semibold text-text-secondary hover:border-primary/30 hover:text-primary disabled:opacity-50">
                            <Plus size={14} /> {p.name} {deploying === p.key && '…'}
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
}
