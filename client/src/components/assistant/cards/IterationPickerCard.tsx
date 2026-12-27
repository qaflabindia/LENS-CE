import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { SkillProposal } from '../assistant-types';

const PICKER_ALLOWED_ROLES = new Set(['DOER', 'REVIEWER', 'ADMIN', 'SOVEREIGN_ADMIN']);

export function IterationPickerCard({
    proposals,
    skillName,
    userRole,
    onApply,
}: {
    proposals: SkillProposal[];
    skillName: string;
    userRole?: string;
    onApply: (proposal: SkillProposal) => void;
}) {
    const [selectedIdx, setSelectedIdx] = useState<number | null>(proposals.length === 1 ? 0 : null);
    const [applied, setApplied] = useState(false);

    if (!PICKER_ALLOWED_ROLES.has(userRole ?? '')) return null;
    if (proposals.length === 0) return null;

    const handleApply = () => {
        if (selectedIdx === null) return;
        onApply(proposals[selectedIdx]);
        setApplied(true);
    };

    return (
        <div className="mt-3 rounded-2xl border border-primary/20 bg-primary/[0.04] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-primary/10">
                <div className="flex items-center gap-2">
                    <Sparkles className="h-3.5 w-3.5 text-primary" />
                    <span className="text-[11px] font-black uppercase tracking-[0.18em] text-primary">
                        Select Best Iteration
                    </span>
                    <span className="text-[10px] font-bold text-text-muted">
                        · {proposals.length} proposal{proposals.length !== 1 ? 's' : ''} for <code className="text-primary/80">{skillName}</code>
                    </span>
                </div>
                {applied && (
                    <span className="text-[10px] font-black uppercase tracking-[0.14em] text-emerald-400">Applied ✓</span>
                )}
            </div>

            <div className="divide-y divide-white/[0.04]">
                {proposals.map((p, idx) => {
                    const isSelected = selectedIdx === idx;
                    const pct = Math.round(p.confidence * 100);
                    return (
                        <button
                            key={idx}
                            type="button"
                            onClick={() => !applied && setSelectedIdx(idx)}
                            disabled={applied}
                            className={[
                                'w-full text-left px-4 py-3 transition-colors',
                                isSelected
                                    ? 'bg-primary/10'
                                    : 'hover:bg-white/[0.02]',
                                applied ? 'opacity-60 cursor-default' : 'cursor-pointer',
                            ].join(' ')}
                        >
                            <div className="flex items-start gap-3">
                                {/* Selection indicator */}
                                <div className={[
                                    'mt-0.5 h-4 w-4 shrink-0 rounded-full border-2 flex items-center justify-center transition-colors',
                                    isSelected ? 'border-primary bg-primary/20' : 'border-white/20',
                                ].join(' ')}>
                                    {isSelected && <div className="h-1.5 w-1.5 rounded-full bg-primary" />}
                                </div>

                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 mb-1">
                                        <span className="text-[11px] font-black text-text-primary">{p.skillName}</span>
                                        {/* Confidence bar */}
                                        <div className="flex items-center gap-1">
                                            <div className="h-1 w-16 rounded-full bg-white/[0.06] overflow-hidden">
                                                <div
                                                    className="h-full rounded-full bg-gradient-to-r from-primary to-violet-400"
                                                    style={{ width: `${pct}%` }}
                                                />
                                            </div>
                                            <span className={[
                                                'text-[10px] font-black tabular-nums',
                                                pct >= 85 ? 'text-emerald-400' : pct >= 70 ? 'text-primary' : 'text-text-muted',
                                            ].join(' ')}>{pct}%</span>
                                        </div>
                                    </div>
                                    <p className="text-[12px] text-text-secondary leading-snug mb-1">{p.change}</p>
                                    <p className="text-[11px] text-text-muted italic leading-snug">{p.rationale}</p>
                                </div>
                            </div>
                        </button>
                    );
                })}
            </div>

            <div className="px-4 py-3 flex items-center justify-between border-t border-white/[0.04]">
                <span className="text-[10px] text-text-muted">
                    {selectedIdx === null ? 'Select a proposal above' : `Iteration ${selectedIdx + 1} selected`}
                </span>
                <button
                    type="button"
                    onClick={handleApply}
                    disabled={selectedIdx === null || applied}
                    className="flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-4 py-2 text-[10px] font-black uppercase tracking-[0.2em] text-primary hover:bg-primary/20 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                    <Sparkles className="h-3 w-3" />
                    {applied ? 'Applied' : 'Apply Selected'}
                </button>
            </div>
        </div>
    );
}
