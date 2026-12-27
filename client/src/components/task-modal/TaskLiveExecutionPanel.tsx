import { Orbit } from 'lucide-react';
import { cn } from '../../lib/utils';
import { describeAgentEvent, describeAgentEventLabel } from './task-modal-types';

export function TaskLiveExecutionPanel({
    hasActiveAgentLane,
    backendStepEvents,
    onOpenWorkbench,
}: {
    hasActiveAgentLane: boolean;
    backendStepEvents: any[];
    onOpenWorkbench: () => void;
}) {
    return (
        <div className="space-y-5 rounded-[2rem] border border-primary/15 bg-primary/[0.04] p-6">
            <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <div className="relative flex h-12 w-12 items-center justify-center">
                        <div className={cn(
                            'absolute inset-0 rounded-full border border-primary/30',
                            hasActiveAgentLane ? 'animate-ping bg-primary/10' : 'bg-white/[0.02]',
                        )} />
                        <div className="absolute h-8 w-8 rounded-full border border-primary/50 bg-[#030612]" />
                        <div className={cn(
                            'absolute h-3.5 w-3.5 rounded-full bg-primary shadow-[0_0_22px_rgba(0,225,255,0.75)]',
                            hasActiveAgentLane ? 'animate-pulse' : '',
                        )} />
                    </div>
                    <div>
                        <div className="text-[10px] font-black uppercase tracking-[0.24em] text-primary">Live Execution</div>
                        <div className="mt-1 text-xs text-slate-400">Agent steps streaming in real time.</div>
                    </div>
                </div>
                <button
                    onClick={onOpenWorkbench}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-primary/20 bg-primary/10 px-3 text-[10px] font-black uppercase tracking-[0.18em] text-primary"
                >
                    <Orbit className="h-4 w-4" />
                    Console
                </button>
            </div>

            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {backendStepEvents.length ? backendStepEvents.map((event) => (
                    <div key={event.id} className="rounded-xl border border-white/[0.06] bg-black/20 px-4 py-3">
                        <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0 truncate text-xs font-bold text-slate-200">
                                {describeAgentEventLabel(event)}
                            </div>
                            <div className="shrink-0 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-600">
                                {new Date(event.timestamp).toLocaleTimeString()}
                            </div>
                        </div>
                        <div className="mt-1 text-xs leading-5 text-slate-400">
                            {describeAgentEvent(event)}
                        </div>
                        <div className="mt-1 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-600">
                            {event.delegationLabel}
                        </div>
                    </div>
                )) : (
                    <div className="py-8 text-center text-[10px] font-black uppercase tracking-[0.24em] text-slate-600">
                        Awaiting agent backend activity.
                    </div>
                )}
            </div>
        </div>
    );
}
