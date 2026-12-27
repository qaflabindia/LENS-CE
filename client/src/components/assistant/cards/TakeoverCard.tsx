import type { ChatHolder } from '../assistant-types';
import { formatTime } from '../assistant-constants';

function describeHolder(holder: ChatHolder): string {
    const since = formatTime(Date.parse(holder.since));
    return holder.kind === 'autopilot'
        ? `An auto-pilot run has been working on it since ${since}.`
        : `${holder.name ?? 'Another person'}'s chat has been working on it since ${since}.`;
}

export function TakeoverCard({ holders, state, busy, onAnswer }: {
    holders: ChatHolder[];
    state: 'waiting' | 'taken_over';
    busy: boolean;
    onAnswer: (takeOver: boolean) => void;
}) {
    return (
        <div className="glass-card rounded-xl border border-primary/30 bg-primary/10 p-4">
            <div className="text-[10px] font-black uppercase tracking-[0.18em] text-primary">This task is in use</div>
            <ul className="mt-1.5 space-y-1 text-[13px] leading-relaxed text-white">
                {holders.map((holder) => (
                    <li key={`${holder.kind}-${holder.name ?? ''}-${holder.since}`}>{describeHolder(holder)}</li>
                ))}
            </ul>
            {state === 'waiting' ? (
                <>
                    <div className="mt-2 text-[12px] leading-relaxed text-slate-400">
                        Taking over stops that work and sends your message.
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => onAnswer(true)}
                            className="rounded-xl bg-primary px-3 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-primary/80 disabled:opacity-40"
                        >
                            Take over
                        </button>
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => onAnswer(false)}
                            className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[11px] font-bold text-slate-300 transition-colors hover:bg-white/[0.06] disabled:opacity-40"
                        >
                            Cancel
                        </button>
                    </div>
                </>
            ) : (
                <div className="mt-3 text-[11px] font-semibold text-slate-400">You took over this task.</div>
            )}
        </div>
    );
}
