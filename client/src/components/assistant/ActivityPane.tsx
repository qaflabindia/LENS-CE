import type { RefObject } from 'react';
import { ChevronRight } from 'lucide-react';
import type { ChatMessage } from './assistant-types';
import { isGrouped } from './assistant-constants';
import { MessageBubble } from './MessageBubble';

export function ActivityPane({ messages, bottomRef, collapsed, onToggle }: {
    messages: ChatMessage[];
    bottomRef: RefObject<HTMLDivElement>;
    collapsed: boolean;
    onToggle: () => void;
}) {
    if (collapsed) {
        return (
            <aside className="hidden w-12 shrink-0 border-l border-white/[0.06] bg-[#0a1020]/80 lg:flex lg:flex-col lg:items-center">
                <button
                    type="button"
                    onClick={onToggle}
                    className="mt-3 flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-primary/70 transition-colors hover:border-primary/30 hover:bg-primary/10 hover:text-primary"
                    title="Expand activity pane"
                >
                    <ChevronRight className="h-3.5 w-3.5 rotate-180" />
                </button>
                <div className="mt-3 [writing-mode:vertical-rl] rotate-180 text-[10px] font-black uppercase tracking-[0.18em] text-primary/60">
                    Activity
                </div>
                {messages.length > 0 && (
                    <div className="mt-3 rounded-xl border border-primary/20 bg-primary/10 px-1.5 py-1 text-[10px] font-bold text-primary/80">
                        {messages.length}
                    </div>
                )}
            </aside>
        );
    }

    return (
        <aside className="hidden w-[340px] shrink-0 border-l border-white/[0.06] bg-[#0a1020]/80 lg:flex lg:flex-col">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
                <div className="min-w-0">
                    <div className="text-[10px] font-black uppercase tracking-[0.18em] text-primary/70">Activity</div>
                    <div className="mt-0.5 text-[11px] text-slate-600">Step actions and results</div>
                </div>
                <button
                    type="button"
                    onClick={onToggle}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-slate-500 transition-colors hover:border-primary/30 hover:bg-primary/10 hover:text-primary"
                    title="Collapse activity pane"
                >
                    <ChevronRight className="h-3.5 w-3.5" />
                </button>
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-3">
                {messages.length === 0 ? (
                    <div className="rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-3 text-[11px] leading-relaxed text-slate-600">
                        Step actions and results will appear here while the agent works.
                    </div>
                ) : (
                    messages.map((msg, idx) => (
                        <MessageBubble
                            key={msg.id}
                            message={msg}
                            isGrouped={isGrouped(messages, idx)}
                            agentLabel="Activity"
                            onApplyProposal={() => {}}
                            onEvaluateResponse={() => {}}
                        />
                    ))
                )}
                <div ref={bottomRef} className="h-1" />
            </div>
        </aside>
    );
}
