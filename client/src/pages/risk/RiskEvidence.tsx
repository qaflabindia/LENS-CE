import { useEffect, useState } from 'react';
import api from '../../lib/api';
import { EmptyState, FRESHNESS_TONE, LedgerBadge, Stamp } from './primitives';

interface EvidenceRow {
    id: string;
    name: string;
    source: string;
    state: string;
    collectedAt: string;
    refreshIntervalDays: number;
    dltTxId: string | null;
    control: { id: string; name: string; status: string };
}

const FILTERS = [
    ['ALL', 'All'],
    ['FRESH', 'Fresh'],
    ['EXPIRING', 'Expiring'],
    ['EXPIRED', 'Expired'],
] as const;

const SOURCE_LABEL: Record<string, string> = {
    MANUAL: 'Reference',
    LINK: 'Link',
    AGENT: 'Persona-collected',
};

export default function RiskEvidence({ onOpenControl }: { onOpenControl: (controlId: string) => void }) {
    const [rows, setRows] = useState<EvidenceRow[]>([]);
    const [filter, setFilter] = useState<typeof FILTERS[number][0]>('ALL');
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        setLoading(true);
        api.get<EvidenceRow[]>('/grc/evidence', { params: filter === 'ALL' ? {} : { state: filter } })
            .then((res) => setRows(res.data))
            .finally(() => setLoading(false));
    }, [filter]);

    return (
        <div className="space-y-4">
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
            ) : rows.length === 0 ? (
                <EmptyState title="No evidence in this state" body="Attach evidence from a control's detail page to build the repository." />
            ) : (
                <div className="space-y-2">
                    {rows.map((e) => {
                        const fr = FRESHNESS_TONE[e.state];
                        return (
                            <div key={e.id} className="glass-card p-5">
                                <div className="flex items-start justify-between gap-3">
                                    <div className="flex-1">
                                        <div className="text-sm font-semibold">{e.name}</div>
                                        <div className="mt-0.5 text-xs text-text-muted">
                                            {SOURCE_LABEL[e.source] ?? e.source} · collected {new Date(e.collectedAt).toDateString()} · refresh every {e.refreshIntervalDays}d
                                        </div>
                                        <button onClick={() => onOpenControl(e.control.id)} className="mt-1 text-xs text-primary hover:text-primary/80">
                                            supports {e.control.name} →
                                        </button>
                                    </div>
                                    <div className="flex shrink-0 gap-1.5">
                                        <LedgerBadge dltTxId={e.dltTxId} />
                                        <Stamp label={fr.label} tone={fr.tone} />
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
            <p className="text-xs text-text-muted">Owners get a refresh Mission at T-30 and again when evidence expires — no chasing required.</p>
        </div>
    );
}
