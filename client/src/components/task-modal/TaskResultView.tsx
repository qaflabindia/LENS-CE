import { CheckCircle, ChevronRight } from 'lucide-react';

export function TaskResultView({
    task,
    stepExecutions,
    setMode,
    onClose,
}: {
    task: any;
    stepExecutions: any[];
    setMode: (mode: 'view' | 'submit' | 'result') => void;
    onClose: () => void;
}) {
    return (
        <div className="space-y-8">
            <div className="mb-2 flex items-center gap-2">
                <button onClick={() => setMode('view')} className="text-[10px] font-bold uppercase tracking-widest text-primary hover:underline">Back to view</button>
                <ChevronRight className="w-3 h-3 text-slate-600" />
                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Task Results</span>
            </div>

            <div className="rounded-[1.5rem] border border-emerald-500/20 bg-emerald-500/[0.06] p-6 flex items-center gap-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/10">
                    <CheckCircle className="w-5 h-5 text-emerald-400" />
                </div>
                <div>
                    <div className="text-sm font-black uppercase tracking-widest text-emerald-400">Mission Complete</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{task.title} — all steps executed and signed off.</div>
                </div>
            </div>

            {((task as any).actualQty || (task as any).actualHours) && (
                <div className="grid grid-cols-2 gap-4">
                    {(task as any).actualQty && (
                        <div className="rounded-[1.25rem] border border-white/[0.06] bg-white/[0.02] p-5 space-y-1">
                            <div className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">Qty Produced</div>
                            <div className="text-2xl font-black text-slate-100">{(task as any).actualQty}</div>
                            <div className="text-[10px] text-slate-500">target: {task.standardQty}</div>
                        </div>
                    )}
                    {(task as any).actualHours && (
                        <div className="rounded-[1.25rem] border border-white/[0.06] bg-white/[0.02] p-5 space-y-1">
                            <div className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">Time Spent</div>
                            <div className="text-2xl font-black text-slate-100">{((task as any).actualHours / 60).toFixed(1)}h</div>
                            <div className="text-[10px] text-slate-500">standard: {(task.standardTime / 60).toFixed(1)}h</div>
                        </div>
                    )}
                </div>
            )}

            {stepExecutions.some((e: any) => e.outputSummary) && (
                <div className="space-y-3">
                    <div className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">Step Outputs</div>
                    {stepExecutions.filter((e: any) => e.outputSummary).map((e: any) => (
                        <div key={e.id} className="rounded-[1.25rem] border border-white/[0.06] bg-white/[0.02] p-5 space-y-2">
                            <div className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                                {e.sequenceStep?.title || 'Step'}
                            </div>
                            <div className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">{e.outputSummary}</div>
                        </div>
                    ))}
                </div>
            )}

            {(task as any).narration && (
                <div className="space-y-2">
                    <div className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">Submission Notes</div>
                    <div className="rounded-[1.25rem] border border-white/[0.06] bg-white/[0.02] p-5 text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">
                        {(task as any).narration}
                    </div>
                </div>
            )}

            <button onClick={onClose} className="btn-luxury flex h-14 w-full items-center justify-center gap-3">
                <CheckCircle className="w-4 h-4" />
                <span className="text-xs font-bold uppercase tracking-widest">Close</span>
            </button>
        </div>
    );
}
