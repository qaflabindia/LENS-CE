import React, { useState } from 'react';

// Shared visual primitives for the Risk section — token-only, per
// docs/BRAND_STYLE.md (glass-card, rounded-xl, semantic color tokens).

export const MicroLabel = ({ children }: { children: React.ReactNode }) => (
    <div className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-500">{children}</div>
);

export type StampTone = 'success' | 'warning' | 'danger' | 'primary' | 'muted';

const TONE_CLASSES: Record<StampTone, string> = {
    success: 'text-success bg-success/10 border-success/30',
    warning: 'text-warning bg-warning/10 border-warning/30',
    danger:  'text-danger bg-danger/10 border-danger/30',
    primary: 'text-primary bg-primary/10 border-primary/30',
    muted:   'text-text-muted bg-surface border-white/10',
};

export const Stamp = ({ label, tone }: { label: string; tone: StampTone }) => (
    <span className={`inline-flex items-center whitespace-nowrap rounded-xl border px-2 py-0.5 text-[10px] font-black uppercase tracking-wide ${TONE_CLASSES[tone]}`}>
        {label}
    </span>
);

export const CONTROL_STATUS_TONE: Record<string, { label: string; tone: StampTone }> = {
    OPERATING:       { label: 'Operating', tone: 'success' },
    NEEDS_EVIDENCE:  { label: 'Needs evidence', tone: 'warning' },
    FAILING:         { label: 'Failing', tone: 'danger' },
    NOT_IMPLEMENTED: { label: 'Not implemented', tone: 'muted' },
};

export const FRESHNESS_TONE: Record<string, { label: string; tone: StampTone }> = {
    FRESH:    { label: 'Fresh', tone: 'success' },
    EXPIRING: { label: 'Expiring', tone: 'warning' },
    EXPIRED:  { label: 'Expired', tone: 'danger' },
};

export const ASSURANCE_TONE: Record<string, { label: string; tone: StampTone }> = {
    INDEPENDENTLY_TESTED: { label: 'Independently tested', tone: 'primary' },
    TEST_STALE:           { label: 'Test stale', tone: 'warning' },
    SELF_ATTESTED:        { label: 'Self-attested', tone: 'muted' },
};

export const MAPPING_STATUS_TONE: Record<string, { label: string; tone: StampTone }> = {
    PROPOSED: { label: 'Proposed', tone: 'warning' },
    CONFIRMED: { label: 'Confirmed', tone: 'success' },
    REJECTED: { label: 'Rejected', tone: 'muted' },
};

export const SEVERITY_TONE: Record<string, StampTone> = {
    HIGH: 'danger',
    MEDIUM: 'warning',
    LOW: 'muted',
};

export const FINDING_STATUS_TONE: Record<string, { label: string; tone: StampTone }> = {
    OPEN: { label: 'Open', tone: 'muted' },
    REMEDIATION: { label: 'Remediation', tone: 'warning' },
    VERIFICATION: { label: 'Awaiting verification', tone: 'primary' },
    CLOSED: { label: 'Closed', tone: 'success' },
};

export const RISK_STATUS_TONE: Record<string, { label: string; tone: StampTone }> = {
    IDENTIFIED: { label: 'Identified', tone: 'muted' },
    ASSESSED: { label: 'Assessed', tone: 'warning' },
    UNDER_TREATMENT: { label: 'Under treatment', tone: 'primary' },
    ACCEPTED: { label: 'Accepted', tone: 'success' },
    CLOSED: { label: 'Closed', tone: 'muted' },
};

export const RISK_BAND_TONE: Record<string, StampTone> = {
    CRITICAL: 'danger',
    HIGH: 'danger',
    MEDIUM: 'warning',
    LOW: 'success',
};

export const REQUEST_STATE_TONE: Record<string, { label: string; tone: StampTone }> = {
    OPEN: { label: 'Open', tone: 'muted' },
    SUBMITTED: { label: 'In review', tone: 'primary' },
    CHANGES_REQUESTED: { label: 'Changes requested', tone: 'warning' },
    ACCEPTED: { label: 'Accepted', tone: 'success' },
};

export function riskBand(score: number): 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' {
    if (score >= 20) return 'CRITICAL';
    if (score >= 13) return 'HIGH';
    if (score >= 6) return 'MEDIUM';
    return 'LOW';
}

export const Bar = ({ pct, tone = 'bg-primary' }: { pct: number; tone?: string }) => (
    <div className="h-2 w-full overflow-hidden rounded-full bg-surface">
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
);

export const Mono = ({ children }: { children: React.ReactNode }) => (
    <span className="font-mono text-xs text-text-muted">{children}</span>
);

export const LedgerBadge = ({
    dltTxId, anchorState, onRetry, retrying,
}: {
    dltTxId?:     string | null;
    anchorState?: string | null;
    onRetry?:     () => void;
    retrying?:    boolean;
}) => {
    if (anchorState === 'FAILED') {
        return (
            <div className="flex items-center gap-1.5">
                <Stamp label="Anchor failed" tone="danger" />
                {onRetry && (
                    <button
                        onClick={onRetry}
                        disabled={retrying}
                        className="rounded-xl border border-danger/30 bg-danger/10 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-danger hover:bg-danger/20 disabled:opacity-50"
                    >
                        {retrying ? 'Retrying…' : 'Retry'}
                    </button>
                )}
            </div>
        );
    }
    return dltTxId
        ? <Stamp label="Ledger-verified" tone="primary" />
        : <Stamp label="Pending anchor" tone="warning" />;
};

export const EmptyState = ({ title, body }: { title: string; body: string }) => (
    <div className="glass-card p-10 text-center">
        <h3 className="font-outfit text-lg font-black">{title}</h3>
        <p className="mx-auto mt-2 max-w-md text-sm text-text-secondary">{body}</p>
    </div>
);

export interface RequestMessage {
    id: string;
    side: 'INTERNAL' | 'AUDITOR';
    body: string;
    createdAt: string;
}

/** PBC request thread (P3) — a real two-way log, shared by the internal
 *  request card and the examiner's Engagement Room. `selfSide` decides which
 *  bubbles align right vs. left; it never decides who is allowed to post —
 *  that's enforced server-side. */
export const RequestThread = ({
    messages, onSend, selfSide, sending,
}: {
    messages:  RequestMessage[];
    onSend:    (body: string) => Promise<void>;
    selfSide:  'INTERNAL' | 'AUDITOR';
    sending?:  boolean;
}) => {
    const [draft, setDraft] = useState('');

    const submit = async () => {
        const body = draft.trim();
        if (!body) return;
        setDraft('');
        await onSend(body);
    };

    return (
        <div className="space-y-2">
            {messages.length === 0 ? (
                <p className="text-sm text-text-secondary">No messages yet.</p>
            ) : (
                <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                    {messages.map((m) => (
                        <div key={m.id} className={`rounded-xl p-3 text-sm ${m.side === selfSide ? 'ml-8 bg-primary/10' : 'mr-8 theme-panel'}`}>
                            <div className="text-[10px] font-black uppercase tracking-widest text-text-muted">
                                {m.side === 'AUDITOR' ? 'Examiner' : 'Internal'} · {new Date(m.createdAt).toLocaleString()}
                            </div>
                            <p className="mt-1 text-text-secondary">{m.body}</p>
                        </div>
                    ))}
                </div>
            )}
            <div className="flex gap-2">
                <input
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') submit(); }}
                    placeholder="Write a message…"
                    className="flex-1 rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm"
                />
                <button onClick={submit} disabled={sending || !draft.trim()} className="rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-black disabled:opacity-50">
                    Send
                </button>
            </div>
        </div>
    );
};
