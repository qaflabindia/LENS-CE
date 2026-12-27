import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { ChatMessage } from '../assistant-types';

export function ThinkingCard({ message, isGrouped }: { message: ChatMessage; isGrouped: boolean }) {
    const [expanded, setExpanded] = useState(false);
    const preview = message.content.length > 96 ? `${message.content.slice(0, 96)}…` : message.content;

    return (
        <div className={isGrouped ? 'mt-1.5' : 'mt-3'}>
            <button
                type="button"
                onClick={() => setExpanded((value) => !value)}
                className="flex w-full min-w-0 items-center gap-2 rounded-xl border border-primary/15 bg-primary/[0.04] px-3 py-2 text-left text-[11px] text-primary/80"
            >
                <ChevronRight className={['h-3 w-3 shrink-0 transition-transform', expanded ? 'rotate-90' : ''].join(' ')} />
                <span className="font-semibold">Thinking</span>
                <span className="min-w-0 truncate text-slate-400">{preview}</span>
            </button>
            {expanded && (
                <div className="mt-1.5 rounded-xl border border-white/[0.06] bg-black/20 px-3 py-2 text-[11px] leading-relaxed text-slate-400 whitespace-pre-wrap">
                    {message.content}
                </div>
            )}
        </div>
    );
}
