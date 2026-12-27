import { Bot, CheckCircle, FileText, MessageSquare, Play } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { AgentAuthorityMode } from './task-modal-types';

export function TaskActionFooter({
    task,
    user,
    agentAuthorityMode,
    flowIsConfirmed,
    agentIsExecutingDoerLane,
    agentIsExecutingReviewerLane,
    reviewerStepIsAgentic,
    canStartTaskNow,
    canSubmitResults,
    isLoading,
    handleStart,
    setMode,
    handleApprove,
    openWorkbench,
    clientRating,
    setClientRating,
    ratingFeedback,
    setRatingFeedback,
    ratingHover,
    setRatingHover,
    ratingSubmitted,
    isRatingSubmitting,
    handleRate,
}: {
    task: any;
    user: any;
    agentAuthorityMode: AgentAuthorityMode;
    flowIsConfirmed: boolean;
    agentIsExecutingDoerLane: boolean;
    agentIsExecutingReviewerLane: boolean;
    reviewerStepIsAgentic: boolean;
    canStartTaskNow: boolean;
    canSubmitResults: boolean;
    isLoading: boolean;
    handleStart: () => Promise<boolean>;
    setMode: (mode: 'view' | 'submit' | 'result') => void;
    handleApprove: () => void;
    openWorkbench: () => void;
    clientRating: number;
    setClientRating: (v: number) => void;
    ratingFeedback: string;
    setRatingFeedback: (v: string) => void;
    ratingHover: number;
    setRatingHover: (v: number) => void;
    ratingSubmitted: boolean;
    isRatingSubmitting: boolean;
    handleRate: (rating: number) => void;
}) {
    const isAutonomousMode = agentAuthorityMode === 'AUTONOMOUS';

    return (
        <div className="space-y-3">
            <div className="flex gap-4">
                {agentIsExecutingDoerLane && (
                    <div className="flex h-16 flex-1 items-center gap-3 rounded-[1.25rem] border border-primary/20 bg-primary/[0.06] px-5">
                        <Bot className="w-4 h-4 text-primary shrink-0 animate-pulse" />
                        <div>
                            <div className="text-xs font-black uppercase tracking-widest text-primary">Agent Executing</div>
                            <div className="text-[10px] text-slate-400">Agent is actively working this step.</div>
                        </div>
                    </div>
                )}
                {agentIsExecutingReviewerLane && (
                    <div className="flex h-16 flex-1 items-center gap-3 rounded-[1.25rem] border border-amber-500/20 bg-amber-500/[0.06] px-5">
                        <Bot className="w-4 h-4 text-amber-400 shrink-0 animate-pulse" />
                        <div>
                            <div className="text-xs font-black uppercase tracking-widest text-amber-400">Agent Reviewing</div>
                            <div className="text-[10px] text-slate-400">Agent is actively reviewing this step.</div>
                        </div>
                    </div>
                )}
                {!agentIsExecutingDoerLane && user?.role === 'DOER' && task.status === 'PENDING' && (
                    isAutonomousMode && flowIsConfirmed ? null :
                    agentAuthorityMode === 'SUPERVISED' ? (
                        <button
                            onClick={async () => {
                                const started = await handleStart();
                                if (started) openWorkbench();
                            }}
                            disabled={isLoading}
                            className="btn-luxury flex h-16 flex-1 items-center justify-center gap-3 disabled:opacity-50"
                        >
                            <MessageSquare className="w-4 h-4" />
                            <span className="text-xs font-bold uppercase tracking-widest">Open in Agent Chat</span>
                        </button>
                    ) : (
                        <button
                            onClick={handleStart}
                            disabled={isLoading || !canStartTaskNow}
                            className="btn-luxury flex h-16 flex-1 items-center justify-center gap-3 disabled:opacity-50"
                        >
                            <Play className="w-4 h-4" />
                            <span className="text-xs font-bold uppercase tracking-widest">Pick Up Task</span>
                        </button>
                    )
                )}

                {(() => {
                    const notYetSubmitted = task.status === 'IN_PROGRESS' || (task as any).actualQty == null;
                    const submitButton = (
                        <button
                            onClick={() => setMode('submit')}
                            disabled={!canSubmitResults}
                            title={!canSubmitResults ? 'Add steps and complete the final step before submitting' : undefined}
                            className="btn-luxury flex h-16 flex-1 items-center justify-center gap-3 disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                            <CheckCircle className="w-4 h-4" />
                            <span className="text-xs font-bold uppercase tracking-widest">Submit Results</span>
                        </button>
                    );
                    if (!agentIsExecutingDoerLane && user?.role === 'DOER' && agentAuthorityMode === 'SUPERVISED'
                        && (task.status === 'IN_PROGRESS' || task.status === 'PENDING_REVIEW')) {
                        return (
                            <>
                                <button onClick={() => openWorkbench()} className="btn-luxury flex h-16 flex-1 items-center justify-center gap-3">
                                    <MessageSquare className="w-4 h-4" />
                                    <span className="text-xs font-bold uppercase tracking-widest">Open in Agent Chat</span>
                                </button>
                                {notYetSubmitted && submitButton}
                            </>
                        );
                    }
                    if (!agentIsExecutingDoerLane && user?.role === 'DOER' && notYetSubmitted
                        && (task.status === 'IN_PROGRESS' || task.status === 'PENDING_REVIEW')) {
                        return submitButton;
                    }
                    return null;
                })()}

                {!agentIsExecutingDoerLane && user?.role === 'DOER' && task.status === 'COMPLETED' && (
                    <button onClick={() => setMode('result')} className="btn-luxury flex h-16 flex-1 items-center justify-center gap-3">
                        <FileText className="w-4 h-4" />
                        <span className="text-xs font-bold uppercase tracking-widest">View Results</span>
                    </button>
                )}

                {!agentIsExecutingReviewerLane && user?.role === 'REVIEWER' && task.status === 'PENDING_REVIEW' && !reviewerStepIsAgentic && (
                    <button onClick={handleApprove} disabled={isLoading} className="btn-luxury flex h-16 flex-1 items-center justify-center gap-3 border-emerald-500/20 text-emerald-400">
                        <CheckCircle className="w-4 h-4" />
                        <span className="text-xs font-bold uppercase tracking-widest">Complete Review</span>
                    </button>
                )}
            </div>

            {/* Rate this Mission */}
            {user?.role === 'CLIENT' && task.status === 'COMPLETED' && (
                <div className="mt-4 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5 space-y-3">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                        {ratingSubmitted ? 'Your Rating' : 'Rate this Mission'}
                    </p>
                    <div className="flex items-center gap-2">
                        {[1, 2, 3, 4, 5].map((star) => {
                            const filled = star <= (ratingHover || clientRating);
                            return (
                                <button
                                    key={star}
                                    disabled={ratingSubmitted || isRatingSubmitting}
                                    onClick={() => !ratingSubmitted && setClientRating(star)}
                                    onMouseEnter={() => !ratingSubmitted && setRatingHover(star)}
                                    onMouseLeave={() => setRatingHover(0)}
                                    className={cn(
                                        "text-2xl transition-all leading-none",
                                        ratingSubmitted ? "cursor-default" : "cursor-pointer hover:scale-110 active:scale-95",
                                        filled ? "text-amber-400" : "text-slate-700"
                                    )}
                                >
                                    ★
                                </button>
                            );
                        })}
                        <span className="ml-2 text-[10px] font-black uppercase tracking-widest text-slate-500">
                            {ratingSubmitted
                                ? ['', 'Very Poor', 'Poor', 'Good', 'Very Good', 'Excellent'][clientRating]
                                : ratingHover
                                    ? ['', 'Very Poor', 'Poor', 'Good', 'Very Good', 'Excellent'][ratingHover]
                                    : 'Select rating'}
                        </span>
                    </div>
                    <textarea
                        value={ratingFeedback}
                        onChange={(event) => setRatingFeedback(event.target.value)}
                        disabled={ratingSubmitted || isRatingSubmitting}
                        rows={3}
                        placeholder="Add feedback about the completed work"
                        className="w-full rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-xs font-medium text-slate-100 placeholder:text-slate-500 focus:border-primary/40 focus:outline-none disabled:opacity-60"
                    />
                    {!ratingSubmitted && (
                        <button
                            type="button"
                            onClick={() => handleRate(clientRating)}
                            disabled={!clientRating || isRatingSubmitting}
                            className="btn-luxury flex h-10 items-center justify-center px-4 text-[10px] font-black uppercase tracking-[0.18em] disabled:opacity-40"
                        >
                            {isRatingSubmitting ? 'Submitting' : 'Submit Rating'}
                        </button>
                    )}
                    {ratingSubmitted && (
                        <p className="text-[10px] text-emerald-400 font-bold uppercase tracking-widest">Rating submitted.</p>
                    )}
                </div>
            )}
        </div>
    );
}
