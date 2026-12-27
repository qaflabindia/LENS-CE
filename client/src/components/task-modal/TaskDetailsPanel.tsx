import { Calendar, Clock, Repeat, User } from 'lucide-react';

export function TaskDetailsPanel({
    task,
    stepExecutions,
}: {
    task: any;
    stepExecutions: any[];
}) {
    return (
        <div className="space-y-10">
            {/* Standard Qty & Time */}
            <div className="grid grid-cols-2 gap-4">
                <div className="rounded-2xl border border-white/[0.05] bg-white/[0.02] p-5">
                    <div className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">Standard Qty</div>
                    <div className="text-xl font-bold">{task.standardQty} Units</div>
                </div>
                <div className="rounded-2xl border border-white/[0.05] bg-white/[0.02] p-5">
                    <div className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">Standard Time</div>
                    <div className="text-xl font-bold">{(task.standardTime / 60).toFixed(1)}h</div>
                </div>
            </div>

            {/* Task Details Grid */}
            <div className="space-y-6 rounded-3xl border border-primary/10 bg-primary/5 p-6">
                <div className="mb-2 flex items-center gap-3">
                    <div className="h-6 w-1.5 rounded-full bg-primary" />
                    <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">Task Details</h3>
                </div>

                <div className="grid grid-cols-2 gap-x-8 gap-y-6">
                    <div className="space-y-1">
                        <div className="flex items-center gap-2 text-slate-500">
                            <Clock className="w-3.5 h-3.5" />
                            <span className="text-[9px] font-bold uppercase tracking-widest">Requested At</span>
                        </div>
                        <div className="text-xs font-bold text-slate-300">
                            {new Date(task.createdAt).toLocaleString()}
                        </div>
                    </div>

                    <div className="space-y-1">
                        <div className="flex items-center gap-2 text-primary">
                            <Calendar className="w-3.5 h-3.5" />
                            <span className="text-[9px] font-bold uppercase tracking-widest">Deliver On / Before</span>
                        </div>
                        <div className="text-xs font-bold italic text-primary underline underline-offset-4">
                            {task.dueDate ? new Date(task.dueDate).toLocaleString() : 'N/A'}
                        </div>
                    </div>

                    <div className="space-y-1">
                        <div className="flex items-center gap-2 text-slate-500">
                            <User className="w-3.5 h-3.5" />
                            <span className="text-[9px] font-bold uppercase tracking-widest">Assignee</span>
                        </div>
                        <div className="text-xs font-bold text-slate-300">
                            {task.assignee ? `${task.assignee.firstName} ${task.assignee.lastName}` : 'Unassigned'}
                        </div>
                    </div>

                    <div className="space-y-1">
                        <div className="flex items-center gap-2 text-slate-500">
                            <Repeat className="w-3.5 h-3.5" />
                            <span className="text-[9px] font-bold uppercase tracking-widest">Schedule</span>
                        </div>
                        <div className="text-xs font-mono font-bold text-slate-300">
                            {task.scheduleRequest?.frequency || 'One-time'}
                            {task.scheduleRequest?.dueTime && ` (Due ${task.scheduleRequest.dueTime})`}
                        </div>
                    </div>
                </div>
            </div>

            {/* Narration / Context */}
            {task.narration && (
                <div className="space-y-2">
                    <div className="ml-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">Context</div>
                    <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-5 text-sm leading-relaxed text-slate-300 space-y-2">
                        {task.narration.split('\n').map((line: string, i: number) => {
                            const fileMatch = line.match(/exports\/[\w.-]+/);
                            if (fileMatch) {
                                return (
                                    <div key={i} className="flex items-center gap-2">
                                        <span className="text-slate-500">{line.replace(fileMatch[0], '').trim()}</span>
                                        <a
                                            href={`/api/shared/${fileMatch[0]}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-primary/10 border border-primary/20 text-[10px] font-bold text-primary hover:bg-primary/20 transition-colors"
                                        >
                                            ↓ {fileMatch[0].split('/').pop()}
                                        </a>
                                    </div>
                                );
                            }
                            return line ? <p key={i}>{line}</p> : null;
                        })}
                    </div>
                </div>
            )}

            {/* Execution Result Outputs */}
            {stepExecutions.some((e: any) => e.outputSummary) && (
                <div className="space-y-2">
                    <div className="ml-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">Execution Result</div>
                    <div className="rounded-2xl border border-emerald-500/10 bg-emerald-500/[0.04] p-5 space-y-4">
                        {stepExecutions
                            .filter((e: any) => e.outputSummary)
                            .map((e: any) => (
                                <div key={e.id} className="space-y-1">
                                    {e.sequenceStep?.title && (
                                        <div className="text-[9px] font-black uppercase tracking-[0.18em] text-emerald-400/70">
                                            {e.sequenceStep.title}
                                        </div>
                                    )}
                                    <div className="text-sm leading-relaxed text-slate-300 space-y-1">
                                        {String(e.outputSummary).split('\n').map((line: string, i: number) => {
                                            const fileMatch = line.match(/exports\/[\w.-]+/);
                                            if (fileMatch) {
                                                return (
                                                    <div key={i} className="flex items-center gap-2">
                                                        <span className="text-slate-500">{line.replace(fileMatch[0], '').trim()}</span>
                                                        <a
                                                            href={`/api/shared/${fileMatch[0]}`}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-primary/10 border border-primary/20 text-[10px] font-bold text-primary hover:bg-primary/20 transition-colors"
                                                        >
                                                            ↓ {fileMatch[0].split('/').pop()}
                                                        </a>
                                                    </div>
                                                );
                                            }
                                            return line ? <p key={i}>{line}</p> : null;
                                        })}
                                    </div>
                                </div>
                            ))
                        }
                    </div>
                </div>
            )}
        </div>
    );
}
