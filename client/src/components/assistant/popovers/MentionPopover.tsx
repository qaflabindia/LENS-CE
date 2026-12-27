import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import type { OrgUser } from '../assistant-types';

export function MentionPopover({
    query,
    users,
    onSelect,
    onClose,
}: {
    query: string;
    users: OrgUser[];
    onSelect(user: OrgUser): void;
    onClose(): void;
}) {
    const [focused, setFocused] = useState(0);
    const needle = query.toLowerCase();
    const filtered = users
        .filter((u) => {
            if (!needle) return true;
            return (
                u.firstName.toLowerCase().includes(needle) ||
                u.lastName.toLowerCase().includes(needle) ||
                u.email.toLowerCase().includes(needle)
            );
        })
        .slice(0, 6);

    useEffect(() => { setFocused(0); }, [query]);

    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setFocused((f) => Math.min(f + 1, filtered.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setFocused((f) => Math.max(f - 1, 0)); }
            else if (e.key === 'Tab' || e.key === 'Enter') {
                e.preventDefault();
                if (filtered[focused]) onSelect(filtered[focused]);
            } else if (e.key === 'Escape') { onClose(); }
        };
        window.addEventListener('keydown', handler, true);
        return () => window.removeEventListener('keydown', handler, true);
    }, [filtered, focused, onSelect, onClose]);

    if (filtered.length === 0) return null;

    return (
        <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.1 }}
            className="absolute bottom-full left-0 right-0 mb-2 bg-[#0e1018] border border-white/[0.09] rounded-xl overflow-hidden shadow-2xl"
        >
            <div className="px-3.5 py-1.5 border-b border-white/[0.06]">
                <span className="text-[9px] font-black uppercase tracking-[0.16em] text-primary/50">Mention a teammate</span>
            </div>
            {filtered.map((user, i) => (
                <button
                    key={user.id}
                    type="button"
                    onClick={() => onSelect(user)}
                    className={[
                        'w-full text-left px-3.5 py-2.5 flex items-center gap-3 transition-colors',
                        i === focused
                            ? 'bg-white/[0.05] text-white'
                            : 'text-slate-400 hover:text-white hover:bg-white/[0.03]',
                    ].join(' ')}
                >
                    <div className="w-7 h-7 rounded-xl bg-primary/15 border border-primary/20 flex items-center justify-center shrink-0">
                        <span className="text-[10px] font-black text-primary uppercase">
                            {user.firstName.charAt(0)}{user.lastName.charAt(0)}
                        </span>
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="text-[12px] font-semibold leading-tight">{user.firstName} {user.lastName}</div>
                        <div className="text-[10px] text-slate-600 truncate">{user.role.toLowerCase()}</div>
                    </div>
                </button>
            ))}
        </motion.div>
    );
}
