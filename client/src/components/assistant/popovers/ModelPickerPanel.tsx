import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Search, X } from 'lucide-react';
import type { ProviderConfig } from '../assistant-types';
import { BACKEND_SUPPORTED, MODEL_CATALOG } from '../assistant-constants';

export function ModelPickerPanel({
    providers,
    selectedProvider,
    selectedModel,
    onSelect,
    onClose,
}: {
    providers: ProviderConfig[];
    selectedProvider: string;
    selectedModel: string;
    onSelect(providerKey: string, model: string): void;
    onClose(): void;
}) {
    const [activeProvider, setActiveProvider] = useState(selectedProvider || providers[0]?.providerKey || 'anthropic');
    const [query, setQuery] = useState('');
    const searchRef = useRef<HTMLInputElement>(null);

    useEffect(() => { searchRef.current?.focus(); }, []);

    const needle = query.trim().toLowerCase();
    const catalogEntry = MODEL_CATALOG[activeProvider];
    const isSupported = BACKEND_SUPPORTED.has(activeProvider);

    const filteredModels = (catalogEntry?.models ?? []).filter(
        (m) => !needle || m.id.includes(needle) || m.desc.toLowerCase().includes(needle),
    );

    // Deduplicate: if org has no providers, show ANTHROPIC as fallback
    const displayProviders = providers.length > 0 ? providers : [{ providerKey: 'anthropic', model: 'claude-opus-5', enabled: true }];

    return (
        <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.12 }}
            className="absolute top-full left-0 right-0 z-50 mt-1.5 bg-[#0e1018] border border-white/[0.1] shadow-2xl rounded-xl overflow-hidden"
        >
            {/* Search bar */}
            <div className="flex items-center gap-2 px-3 py-2.5 border-b border-white/[0.06]">
                <Search className="h-3.5 w-3.5 text-slate-600 shrink-0" />
                <input
                    ref={searchRef}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Filter providers and models…"
                    className="flex-1 bg-transparent text-[12px] text-white placeholder-slate-700 outline-none"
                />
                <button onClick={onClose} className="text-slate-600 hover:text-slate-400 transition-colors">
                    <X className="h-3.5 w-3.5" />
                </button>
            </div>

            {/* Two-column layout */}
            <div className="grid grid-cols-[140px_1fr] max-h-60 overflow-hidden">
                {/* Providers */}
                <div className="border-r border-white/[0.06] overflow-y-auto">
                    {displayProviders.map((p) => {
                        const meta = MODEL_CATALOG[p.providerKey];
                        const isActive = p.providerKey === activeProvider;
                        const supported = BACKEND_SUPPORTED.has(p.providerKey);
                        return (
                            <button
                                key={p.providerKey}
                                onClick={() => setActiveProvider(p.providerKey)}
                                className={[
                                    'w-full text-left px-3 py-2.5 border-l-2 transition-colors',
                                    isActive
                                        ? 'border-l-primary bg-white/[0.04] text-white'
                                        : 'border-l-transparent text-slate-500 hover:text-slate-300 hover:bg-white/[0.02]',
                                ].join(' ')}
                            >
                                <div className="text-[11px] font-medium truncate">{meta?.label ?? p.providerKey}</div>
                                {!supported && (
                                    <div className="text-[9px] text-slate-700 uppercase tracking-wider mt-0.5">coming soon</div>
                                )}
                            </button>
                        );
                    })}
                </div>

                {/* Models */}
                <div className="overflow-y-auto">
                    {!isSupported ? (
                        <div className="flex flex-col items-center justify-center h-full py-8 gap-2">
                            <span className="text-[11px] text-slate-600 italic">Multi-provider coming soon</span>
                        </div>
                    ) : filteredModels.length === 0 ? (
                        <div className="px-3 py-6 text-center text-[11px] text-slate-600 italic">No models match</div>
                    ) : (
                        filteredModels.map((m) => {
                            const isCurrent = m.id === selectedModel && activeProvider === selectedProvider;
                            return (
                                <button
                                    key={m.id}
                                    onClick={() => { onSelect(activeProvider, m.id); onClose(); }}
                                    className={[
                                        'w-full text-left px-3 py-2.5 flex items-start gap-2 transition-colors',
                                        isCurrent
                                            ? 'bg-primary/10 text-primary'
                                            : 'text-slate-300 hover:text-white hover:bg-white/[0.03]',
                                    ].join(' ')}
                                >
                                    <div className="flex-1 min-w-0">
                                        <div className="text-[11px] font-mono truncate">{m.id}</div>
                                        <div className="text-[10px] text-slate-600 truncate">{m.desc}</div>
                                    </div>
                                    {isCurrent && (
                                        <span className="text-[9px] text-primary/70 uppercase tracking-wider shrink-0 mt-0.5">active</span>
                                    )}
                                </button>
                            );
                        })
                    )}
                </div>
            </div>
        </motion.div>
    );
}
