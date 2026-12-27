import { MessageSquare } from 'lucide-react';
import type { TaskFeedbackEntry } from './task-modal-types';

export function TaskFeedbackThread({
    feedbackEntries,
    feedbackMessage,
    setFeedbackMessage,
    isSubmittingFeedback,
    handleAddFeedback,
}: {
    feedbackEntries: TaskFeedbackEntry[];
    feedbackMessage: string;
    setFeedbackMessage: (v: string) => void;
    isSubmittingFeedback: boolean;
    handleAddFeedback: () => void;
}) {
    return (
        <div className="space-y-5 rounded-[2rem] border border-white/[0.06] bg-[#060917] p-6">
            <div className="flex items-center gap-3">
                <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-3 text-slate-100">
                    <MessageSquare className="w-5 h-5" />
                </div>
                <div>
                    <div className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-400">Feedback Thread</div>
                </div>
            </div>

            <div className="space-y-3 max-h-56 overflow-y-auto pr-1">
                {feedbackEntries.length ? feedbackEntries.map((entry) => (
                    <div key={entry.id} className="rounded-2xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
                        <div className="flex items-center justify-between gap-3">
                            <div className="text-xs font-black uppercase tracking-[0.18em] text-slate-400">
                                {[entry.author?.firstName, entry.author?.lastName].filter(Boolean).join(' ') || entry.author?.email || 'Task participant'}
                            </div>
                            <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">
                                {new Date(entry.createdAt).toLocaleString()}
                            </div>
                        </div>
                        <div className="mt-2 text-sm leading-relaxed text-slate-200">{entry.message}</div>
                    </div>
                )) : (
                    <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] px-4 py-5 text-xs text-slate-400">
                        No feedback yet. Use this thread for client notes, reviewer guidance, and handoff clarity.
                    </div>
                )}
            </div>

            <div className="space-y-3">
                <textarea
                    value={feedbackMessage}
                    onChange={(event) => setFeedbackMessage(event.target.value)}
                    rows={3}
                    placeholder="Add feedback, correction notes, or execution guidance"
                    className="w-full rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-primary/40 focus:outline-none"
                />
                <button
                    onClick={handleAddFeedback}
                    disabled={isSubmittingFeedback || !feedbackMessage.trim()}
                    className="w-full rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-xs font-black uppercase tracking-[0.2em] text-slate-100 disabled:opacity-50"
                >
                    Add Feedback
                </button>
            </div>
        </div>
    );
}
