import React, { useState } from 'react';
import { ArrowRight, ChevronDown, Package, Server, User, Users, Workflow } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { SipocParty, SipocPartyType, StepSipoc } from './task-modal-types';

const SIPOC_PARTY_ICON: Record<SipocPartyType, React.ReactNode> = {
    user:         <User className="w-3 h-3" />,
    system:       <Server className="w-3 h-3" />,
    team:         <Users className="w-3 h-3" />,
    process_step: <Workflow className="w-3 h-3" />,
};

const SIPOC_PARTY_COLOR: Record<SipocPartyType, string> = {
    user:         'text-sky-400 border-sky-500/25 bg-sky-500/10',
    system:       'text-violet-400 border-violet-500/25 bg-violet-500/10',
    team:         'text-amber-400 border-amber-500/25 bg-amber-500/10',
    process_step: 'text-primary border-primary/25 bg-primary/10',
};

export function SipocPartyBadge({ party }: { party: SipocParty }) {
    const colorClass = SIPOC_PARTY_COLOR[party.type] ?? 'text-slate-400 border-slate-500/20 bg-slate-500/10';
    return (
        <span className={cn('inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-semibold', colorClass)}>
            {SIPOC_PARTY_ICON[party.type]}
            {party.label}
        </span>
    );
}

export function SipocCard({ sipoc }: { sipoc: StepSipoc }) {
    const [expanded, setExpanded] = useState(false);
    return (
        <div className="rounded-xl border border-white/[0.06] bg-black/20 overflow-hidden">
            {/* Header row — always visible */}
            <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="w-full flex items-center justify-between gap-3 px-3 py-2 text-left hover:bg-white/[0.03] transition-colors"
            >
                {/* Supplier → … → Customer summary */}
                <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <SipocPartyBadge party={sipoc.supplier} />
                    <ArrowRight className="w-3 h-3 text-slate-600 shrink-0" />
                    <span className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-500 shrink-0">
                        {sipoc.inputs.length} in · {sipoc.outputs.length} out
                    </span>
                    <ArrowRight className="w-3 h-3 text-slate-600 shrink-0" />
                    <SipocPartyBadge party={sipoc.customer} />
                </div>
                <ChevronDown className={cn('w-3.5 h-3.5 text-slate-600 shrink-0 transition-transform', expanded && 'rotate-180')} />
            </button>

            {/* Expanded detail */}
            {expanded && (
                <div className="border-t border-white/[0.05] px-3 py-3 space-y-3">
                    {/* S — Supplier */}
                    <div className="grid grid-cols-[5rem_1fr] gap-2 items-start">
                        <span className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-600 pt-0.5">Supplier</span>
                        <SipocPartyBadge party={sipoc.supplier} />
                    </div>

                    {/* I — Inputs */}
                    <div className="grid grid-cols-[5rem_1fr] gap-2 items-start">
                        <span className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-600 pt-0.5">Input</span>
                        <div className="flex flex-wrap gap-1">
                            {sipoc.inputs.map((item, i) => (
                                <span key={i} className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                                    <Package className="w-2.5 h-2.5" />
                                    {item}
                                </span>
                            ))}
                        </div>
                    </div>

                    {/* P — Process (the step itself) */}
                    <div className="grid grid-cols-[5rem_1fr] gap-2 items-center">
                        <span className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-600">Process</span>
                        <span className="text-[10px] font-black uppercase tracking-[0.12em] text-primary">↑ this step</span>
                    </div>

                    {/* O — Outputs */}
                    <div className="grid grid-cols-[5rem_1fr] gap-2 items-start">
                        <span className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-600 pt-0.5">Output</span>
                        <div className="flex flex-wrap gap-1">
                            {sipoc.outputs.map((item, i) => (
                                <span key={i} className="inline-flex items-center gap-1 rounded-lg border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                                    <Package className="w-2.5 h-2.5" />
                                    {item}
                                </span>
                            ))}
                        </div>
                    </div>

                    {/* C — Customer */}
                    <div className="grid grid-cols-[5rem_1fr] gap-2 items-start">
                        <span className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-600 pt-0.5">Customer</span>
                        <SipocPartyBadge party={sipoc.customer} />
                    </div>
                </div>
            )}
        </div>
    );
}
