import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { SLASH_COMMANDS } from '../assistant-constants';

export function SlashCommandPopover({
    query,
    agentMode,
    onSelect,
    onClose,
}: {
    query: string;
    agentMode: boolean;
    onSelect(id: string): void;
    onClose(): void;
}) {
    const [focused, setFocused] = useState(0);
    const needle = query.slice(1).toLowerCase();
    const filtered = SLASH_COMMANDS.filter(
        (c) => (!c.agentOnly || agentMode)
            && (!needle || c.id.startsWith(needle) || c.label.startsWith('/' + needle)),
    );

    useEffect(() => { setFocused(0); }, [query]);

    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setFocused((f) => Math.min(f + 1, filtered.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setFocused((f) => Math.max(f - 1, 0)); }
            else if (e.key === 'Tab' || e.key === 'Enter') {
                e.preventDefault();
                if (filtered[focused]) onSelect(filtered[focused].id);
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
            {filtered.map((cmd, i) => (
                <button
                    key={cmd.id}
                    onClick={() => onSelect(cmd.id)}
                    className={[
                        'w-full text-left px-4 py-2.5 flex items-center gap-3 transition-colors',
                        i === focused
                            ? 'bg-white/[0.05] text-white'
                            : 'text-slate-400 hover:text-white hover:bg-white/[0.03]',
                    ].join(' ')}
                >
                    <span className="text-[12px] font-mono font-medium text-primary/90">{cmd.label}</span>
                    <span className="text-[11px] text-slate-600">{cmd.desc}</span>
                </button>
            ))}
        </motion.div>
    );
}
