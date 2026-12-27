import React from 'react';
import { Bot, User } from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { SubjectType } from '../types';
import { avatarPalette, initials } from '../utils';

export function MiniAvatar({ name, isAgent, avatarUrl }: { name: string; isAgent: boolean; avatarUrl?: string | null }) {
    if (isAgent) {
        return (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-400/10 text-cyan-300">
                <Bot className="h-5 w-5" />
            </div>
        );
    }
    if (avatarUrl) {
        return <img src={avatarUrl} alt={name} className="h-10 w-10 shrink-0 rounded-full object-cover" />;
    }
    const pal = avatarPalette(name);
    return (
        <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-black', pal.bg, pal.text)}>
            {initials(name)}
        </div>
    );
}

export function LargeAvatar({ name, isAgent, avatarUrl }: { name: string; isAgent: boolean; avatarUrl?: string | null }) {
    if (isAgent) {
        return (
            <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-2xl border-4 border-[#030612] bg-cyan-500/20 text-cyan-300 ring-2 ring-cyan-400/30">
                <Bot className="h-14 w-14" />
            </div>
        );
    }
    if (avatarUrl) {
        return (
            <img
                src={avatarUrl}
                alt={name}
                className="h-28 w-28 shrink-0 rounded-full border-4 border-[#030612] object-cover ring-2 ring-white/10"
            />
        );
    }
    const pal = avatarPalette(name);
    return (
        <div className={cn(
            'flex h-28 w-28 shrink-0 items-center justify-center rounded-full border-4 border-[#030612] text-3xl font-black ring-2 ring-white/10',
            pal.bg, pal.text,
        )}>
            {initials(name)}
        </div>
    );
}

export function SubjectBadge({ subjectType, size = 'sm' }: { subjectType: SubjectType; size?: 'xs' | 'sm' }) {
    const isAgent = subjectType === 'AGENT';
    return (
        <span className={cn(
            'inline-flex items-center gap-1 rounded-md border font-black uppercase tracking-widest',
            isAgent ? 'border-cyan-400/30 bg-cyan-400/10 text-cyan-300' : 'border-primary/30 bg-primary/10 text-primary',
            size === 'xs' ? 'px-1.5 py-0.5 text-[8px]' : 'px-2 py-1 text-[9px]',
        )}>
            {isAgent ? <Bot className="h-2.5 w-2.5" /> : <User className="h-2.5 w-2.5" />}
            {isAgent ? 'Persona' : 'Human'}
        </span>
    );
}

export function SectionCard({ icon: Icon, title, count, children }: {
    icon: React.ElementType; title: string; count?: number; children: React.ReactNode;
}) {
    return (
        <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6">
            <div className="flex items-center gap-2">
                <Icon className="h-5 w-5 text-primary" />
                <h3 className="text-base font-black text-text-primary">
                    {title}
                    {count !== undefined && (
                        <span className="ml-2 text-sm font-bold text-slate-500">({count})</span>
                    )}
                </h3>
            </div>
            <div className="mt-5">{children}</div>
        </section>
    );
}

export function StatPill({ label, value, icon: Icon }: { label: string; value: number; icon: React.ElementType }) {
    return (
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-2.5">
            <div className="flex items-center gap-2">
                <Icon className="h-4 w-4 text-primary" />
                <span className="text-lg font-black text-text-primary">{value}</span>
            </div>
            <div className="mt-0.5 text-[9px] font-black uppercase tracking-widest text-slate-500">{label}</div>
        </div>
    );
}

export function SpecRow({ label, value }: { label: string; value: string }) {
    return (
        <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2">
            <div className="text-[9px] font-black uppercase tracking-widest text-slate-500">{label}</div>
            <div className="mt-0.5 text-sm font-black text-text-primary">{value}</div>
        </div>
    );
}

