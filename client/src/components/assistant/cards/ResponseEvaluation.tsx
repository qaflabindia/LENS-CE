import { BarChart3, Loader2 } from 'lucide-react';
import type { ChatMessage } from '../assistant-types';
import { formatEvaluation } from '../assistant-constants';

export function ResponseEvaluation({
    message,
    onEvaluate,
}: {
    message: ChatMessage;
    onEvaluate: () => void;
}) {
    if (message.evaluationLoading) {
        return (
            <div className="mt-3 flex items-center gap-2 text-xs font-semibold text-text-muted">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                Calculating RAGAS metrics on demand…
            </div>
        );
    }
    if (!message.evaluation) {
        return (
            <div className="mt-3">
                {message.evaluationError && (
                    <p className="mb-2 text-xs font-semibold text-destructive">{message.evaluationError}</p>
                )}
                <button
                    type="button"
                    onClick={onEvaluate}
                    className="flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-bold text-primary transition-colors hover:bg-primary/20"
                    title="Uses one evaluator model call only when requested"
                >
                    <BarChart3 className="h-4 w-4" />
                    Evaluate response
                </button>
            </div>
        );
    }
    if (message.evaluation.status === 'unavailable') {
        return (
            <div className="mt-3 rounded-xl border border-primary/30 bg-primary/10 p-3">
                <p className="text-xs font-semibold text-text-secondary">
                    RAGAS score unavailable: {message.evaluationError ?? message.evaluation.reason.replaceAll('_', ' ')}
                </p>
                <button
                    type="button"
                    onClick={onEvaluate}
                    className="mt-2 rounded-xl border border-primary/30 px-3 py-1.5 text-xs font-bold text-primary"
                >
                    Try again
                </button>
            </div>
        );
    }
    const score = message.evaluation;
    return (
        <div className="glass-card mt-3 border-primary/30 bg-primary/10 p-3">
            <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                    <BarChart3 className="h-4 w-4 text-primary" />
                    <span className="text-xs font-black uppercase tracking-wider text-primary">RAGAS score</span>
                </div>
                <span className="text-sm font-black text-text-primary">{formatEvaluation(score.overall)}</span>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
                <MetricPill label="Relevance" value={score.answerRelevancy} />
                <MetricPill label="Faithfulness" value={score.faithfulness} />
                <MetricPill label="Entity recall" value={score.contextEntityRecall} />
            </div>
        </div>
    );
}

export function MetricPill({ label, value }: { label: string; value: number | null }) {
    return (
        <div className="rounded-xl border border-primary/30 bg-primary/10 p-2 text-center">
            <div className="text-[10px] font-semibold text-text-muted">{label}</div>
            <div className="mt-1 text-xs font-black text-text-primary">{value === null ? 'N/A' : formatEvaluation(value)}</div>
        </div>
    );
}
