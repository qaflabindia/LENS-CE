import type { ApprovalRequest, ApprovalState } from '../assistant-types';

const APPROVAL_OUTCOMES: Record<Exclude<ApprovalState, 'waiting'>, string> = {
    approved_once: 'Approved once.',
    approved_run: 'Approved for the rest of this run.',
    denied: 'Denied.',
    superseded: 'Not approved: you sent a new message instead.',
    expired: 'This approval is no longer waiting.',
};

export function ApprovalCard({ approval, agentLabel, busy, onAnswer }: {
    approval: ApprovalRequest & { state: ApprovalState };
    agentLabel: string;
    busy: boolean;
    onAnswer: (decision: 'approve' | 'deny', scope: 'once' | 'run') => void;
}) {
    const action = approval.capabilityName.replace(/_/g, ' ');
    return (
        <div className="glass-card rounded-xl border border-primary/30 bg-primary/10 p-4">
            <div className="text-[10px] font-black uppercase tracking-[0.18em] text-primary">Approval needed</div>
            <div className="mt-1.5 text-[13px] leading-relaxed text-white">
                {agentLabel} wants to run <span className="font-semibold">{action}</span>.
            </div>
            {approval.message && (
                <div className="mt-2 whitespace-pre-wrap text-[12.5px] leading-relaxed text-slate-300">{approval.message}</div>
            )}
            {Object.keys(approval.input).length > 0 && (
                <details className="mt-3">
                    <summary className="cursor-pointer text-[11px] font-semibold text-primary/80">Details</summary>
                    <pre className="mt-2 max-h-48 overflow-auto rounded-xl bg-[#0a1020] p-3 text-[11px] leading-relaxed text-slate-300">
                        {JSON.stringify(approval.input, null, 2)}
                    </pre>
                </details>
            )}
            {approval.state === 'waiting' ? (
                <div className="mt-3 flex flex-wrap gap-2">
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => onAnswer('approve', 'once')}
                        className="rounded-xl bg-primary px-3 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-primary/80 disabled:opacity-40"
                    >
                        Approve once
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => onAnswer('approve', 'run')}
                        title={`Run ${action} without asking again for the rest of this run`}
                        className="rounded-xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-[11px] font-bold text-primary transition-colors hover:bg-primary/20 disabled:opacity-40"
                    >
                        Approve for this run
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => onAnswer('deny', 'once')}
                        className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-1.5 text-[11px] font-bold text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-40"
                    >
                        Deny
                    </button>
                </div>
            ) : (
                <div className="mt-3 text-[11px] font-semibold text-slate-400">{APPROVAL_OUTCOMES[approval.state]}</div>
            )}
        </div>
    );
}
