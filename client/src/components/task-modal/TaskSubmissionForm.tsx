import { AlertCircle, ChevronRight, Clock, FileText, Hash, Send } from 'lucide-react';
import { cn } from '../../lib/utils';

export function TaskSubmissionForm({
    task,
    completionData,
    setCompletionData,
    handleSubmitForReview,
    isLoading,
    setMode,
}: {
    task: any;
    completionData: {
        actualQty: number;
        actualTime: number;
        hasError: boolean;
        errorQty: number;
        errorType: string;
        narration: string;
    };
    setCompletionData: React.Dispatch<React.SetStateAction<{
        actualQty: number;
        actualTime: number;
        hasError: boolean;
        errorQty: number;
        errorType: string;
        narration: string;
    }>>;
    handleSubmitForReview: () => void;
    isLoading: boolean;
    setMode: (mode: 'view' | 'submit' | 'result') => void;
}) {
    return (
        <div className="space-y-8">
            <div className="mb-2 flex items-center gap-2">
                <button onClick={() => setMode('view')} className="text-[10px] font-bold uppercase tracking-widest text-primary hover:underline">Back to view</button>
                <ChevronRight className="w-3 h-3 text-slate-600" />
                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Submission Form</span>
            </div>

            <div className="grid grid-cols-2 gap-6">
                <div className="space-y-2">
                    <label className="ml-4 text-[10px] font-bold uppercase tracking-widest text-slate-500">Actual Qty Produced</label>
                    <div className="relative">
                        <Hash className="absolute left-5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                        <input
                            type="number"
                            className="glass-input h-14 pl-14 text-sm font-bold"
                            value={completionData.actualQty}
                            onChange={(e) => setCompletionData({ ...completionData, actualQty: parseInt(e.target.value, 10) || 0 })}
                        />
                    </div>
                </div>
                <div className="space-y-2">
                    <label className="ml-4 text-[10px] font-bold uppercase tracking-widest text-slate-500">Actual Time Spent (Hrs)</label>
                    <div className="relative">
                        <Clock className="absolute left-5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                        <input
                            type="number"
                            step="0.5"
                            min="0"
                            className="glass-input h-14 pl-14 text-sm font-bold"
                            value={completionData.actualTime}
                            onChange={(e) => setCompletionData({ ...completionData, actualTime: parseFloat(e.target.value) || 0 })}
                        />
                    </div>
                </div>
            </div>

            {completionData.actualQty === task.standardQty && (
                <button
                    type="button"
                    onClick={() => setCompletionData((d) => ({ ...d, hasError: !d.hasError, errorType: '', errorQty: 0 }))}
                    className={cn(
                        "flex items-center gap-2 px-4 py-2 rounded-xl border text-[10px] font-black uppercase tracking-widest transition-all",
                        completionData.hasError
                            ? "border-rose-500/40 bg-rose-500/10 text-rose-400"
                            : "border-white/[0.08] bg-white/[0.02] text-slate-500 hover:text-slate-300"
                    )}
                >
                    <AlertCircle className="w-3.5 h-3.5" />
                    {completionData.hasError ? 'Error Reported' : 'Report Error'}
                </button>
            )}

            {(completionData.actualQty !== task.standardQty || completionData.hasError) && (
                <div className="space-y-4 rounded-2xl border border-rose-500/20 bg-rose-500/5 p-5">
                    <p className="text-[10px] font-black uppercase tracking-widest text-rose-400">Error Details</p>
                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <label className="ml-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">Error Qty</label>
                            <div className="relative">
                                <AlertCircle className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-rose-400" />
                                <input
                                    type="number"
                                    min={0}
                                    className="glass-input h-12 pl-12 text-sm font-bold border-rose-500/20"
                                    value={completionData.errorQty}
                                    onChange={(e) => setCompletionData({ ...completionData, errorQty: parseInt(e.target.value, 10) || 0 })}
                                />
                            </div>
                        </div>
                        <div className="space-y-2">
                            <label className="ml-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">Error Type</label>
                            <select
                                className="glass-input h-12 cursor-pointer appearance-none border-rose-500/20 px-4 text-sm font-bold"
                                value={completionData.errorType}
                                onChange={(e) => setCompletionData({ ...completionData, errorType: e.target.value })}
                            >
                                <option value="" disabled className="bg-[#030612]">Select type</option>
                                <option value="SELF_CORRECTION" className="bg-[#030612]">Type 1 — Self Corrected</option>
                                <option value="CLIENT_REPORTED" className="bg-[#030612]">Type 2 — Client / Audit</option>
                            </select>
                        </div>
                    </div>
                    <p className="text-[10px] text-slate-500">
                        Type 1: caught and corrected before delivery &nbsp;·&nbsp; Type 2: flagged by reviewer or client
                    </p>
                </div>
            )}

            <div className="space-y-2">
                <label className="ml-4 text-[10px] font-bold uppercase tracking-widest text-slate-500">Submission Notes</label>
                <div className="relative">
                    <FileText className="absolute left-5 top-5 w-4 h-4 text-slate-500" />
                    <textarea
                        className="glass-input h-24 resize-none pl-14 pt-4 text-sm font-medium"
                        placeholder="Final mission report..."
                        value={completionData.narration}
                        onChange={(e) => setCompletionData({ ...completionData, narration: e.target.value })}
                    />
                </div>
            </div>

            <button onClick={handleSubmitForReview} disabled={isLoading} className="btn-luxury flex h-16 w-full items-center justify-center gap-3">
                <Send className="w-4 h-4" />
                <span className="text-xs font-bold uppercase tracking-widest">
                    Complete Mission
                </span>
            </button>
        </div>
    );
}
