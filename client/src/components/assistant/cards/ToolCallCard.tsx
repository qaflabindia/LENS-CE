import { useState } from 'react';
import { Check, ChevronRight, X } from 'lucide-react';
import type { ChatMessage } from '../assistant-types';
import { toolLabel } from '../assistant-constants';

export function ToolCallCard({ message, isGrouped }: { message: ChatMessage; isGrouped: boolean }) {
    const [expanded, setExpanded] = useState(false);

    const label = toolLabel(message.toolName);
    const isRunning = message.toolStatus === 'running';
    const isError = message.toolStatus === 'error';
    const toolAction = typeof message.toolInput?.action === 'string' ? message.toolInput.action : null;

    const durationLabel = message.toolDurationMs != null
        ? message.toolDurationMs < 1000
            ? `${message.toolDurationMs}ms`
            : `${(message.toolDurationMs / 1000).toFixed(1)}s`
        : null;

    const resultContent = message.toolResult?.content ?? '';
    const hasOutput = Boolean(resultContent);

    return (
        <div className={isGrouped ? 'mt-1.5' : 'mt-3'}>
            <div className={[
                'flex w-full min-w-0 flex-col rounded-xl border px-3 py-2',
                isRunning
                    ? 'border-primary/20 bg-primary/5'
                    : isError
                        ? 'border-rose-500/25 bg-rose-500/[0.06]'
                        : 'border-white/[0.08] bg-white/[0.025]',
            ].join(' ')}>
                {/* Header row */}
                <div className="flex items-center gap-2">
                    {isRunning ? (
                        <span className="flex gap-0.5">
                            {[0, 120, 240].map((delay, i) => (
                                <span
                                    key={i}
                                    className="w-1 h-1 rounded-full bg-primary/60 animate-bounce"
                                    style={{ animationDelay: `${delay}ms`, animationDuration: '1s' }}
                                />
                            ))}
                        </span>
                    ) : isError ? (
                        <X className="h-3 w-3 shrink-0 text-rose-400" />
                    ) : (
                        <Check className="h-3 w-3 shrink-0 text-emerald-400" />
                    )}

                    <span className={[
                        'text-[11px] font-medium tracking-wide',
                        isRunning ? 'text-primary/80' : isError ? 'text-rose-300' : 'text-slate-300',
                    ].join(' ')}>
                        {label}
                    </span>

                    {/* Sub-action badge (e.g. "inspect", "plan", "execute") */}
                    {toolAction && (
                        <span className="px-1.5 py-0.5 rounded bg-white/[0.05] text-slate-500 text-[9px] font-mono leading-none">
                            {toolAction}
                        </span>
                    )}

                    {durationLabel && (
                        <span className="ml-1 text-[9px] text-slate-600 tabular-nums">{durationLabel}</span>
                    )}
                </div>

                {/* Expandable output — success only */}
                {!isRunning && hasOutput && !isError && (
                    <div className="mt-1.5">
                        <button
                            onClick={() => setExpanded((v) => !v)}
                            className="flex items-center gap-1 text-[10px] text-slate-600 hover:text-slate-400 transition-colors"
                        >
                            <ChevronRight className={['h-3 w-3 shrink-0 transition-transform', expanded ? 'rotate-90' : ''].join(' ')} />
                            {expanded ? 'Hide' : 'Show'} output
                        </button>
                        {expanded && (
                            <pre className="mt-1.5 rounded-lg bg-black/30 p-2 text-[10px] text-slate-400 font-mono leading-relaxed overflow-x-auto max-h-40 overflow-y-auto whitespace-pre-wrap break-all">
                                {resultContent.length > 1500
                                    ? resultContent.slice(0, 1500) + '\n…(truncated)'
                                    : resultContent}
                            </pre>
                        )}
                    </div>
                )}

                {/* Error details — always visible */}
                {isError && hasOutput && (
                    <div className="mt-1.5 text-[10px] text-rose-300/80 leading-relaxed">
                        {resultContent.length > 300 ? resultContent.slice(0, 300) + '…' : resultContent}
                    </div>
                )}
            </div>
        </div>
    );
}
