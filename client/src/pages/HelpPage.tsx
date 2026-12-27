import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LifeBuoy, Search } from 'lucide-react';
import Layout from '../components/layout/Layout';
import { HELP_CATEGORIES, HELP_TOPICS, type HelpTopic } from '../content/helpContent';
import { cn } from '../lib/utils';

const HelpPage: React.FC = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const [query, setQuery] = useState(searchParams.get('q') ?? '');
    const [category, setCategory] = useState<string>('all');
    const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
    const highlightTopic = searchParams.get('topic');

    useEffect(() => {
        if (!highlightTopic) return;
        const el = sectionRefs.current[highlightTopic];
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [highlightTopic]);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return HELP_TOPICS.filter((topic) => {
            const matchesCategory = category === 'all' || topic.category === category;
            if (!matchesCategory) return false;
            if (!q) return true;
            return (
                topic.title.toLowerCase().includes(q) ||
                topic.summary.toLowerCase().includes(q) ||
                topic.keywords.some((k) => k.toLowerCase().includes(q)) ||
                topic.body.some((line) => line.toLowerCase().includes(q))
            );
        });
    }, [query, category]);

    const grouped = useMemo(() => {
        const map = new Map<string, HelpTopic[]>();
        for (const topic of filtered) {
            const list = map.get(topic.category) ?? [];
            list.push(topic);
            map.set(topic.category, list);
        }
        return map;
    }, [filtered]);

    return (
        <Layout>
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                <div className="px-10 pt-6 pb-5 shrink-0 flex items-center gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                        <LifeBuoy className="w-6 h-6 text-primary" />
                    </div>
                    <div>
                        <h1 className="text-2xl font-black tracking-tight text-white">Help Center</h1>
                        <p className="text-sm text-slate-400">Search or browse everything LENS can do.</p>
                    </div>
                </div>

                <div className="px-10 pb-5 shrink-0 space-y-4">
                    <div className="relative max-w-xl">
                        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                        <input
                            type="text"
                            value={query}
                            onChange={(e) => {
                                setQuery(e.target.value);
                                setSearchParams(e.target.value ? { q: e.target.value } : {}, { replace: true });
                            }}
                            placeholder="Search features, terminology, screens…"
                            className="w-full bg-white/[0.03] border border-white/[0.08] h-12 rounded-xl pl-11 pr-4 text-sm text-white outline-none focus:border-primary/40 transition-colors"
                        />
                    </div>

                    <div className="flex flex-wrap gap-2">
                        <button
                            onClick={() => setCategory('all')}
                            className={cn(
                                'px-3 py-1.5 rounded-xl text-[11px] font-bold uppercase tracking-widest border transition-colors',
                                category === 'all' ? 'border-primary/30 bg-primary/10 text-primary' : 'border-white/[0.08] bg-white/[0.03] text-slate-400 hover:text-slate-200',
                            )}
                        >
                            All
                        </button>
                        {HELP_CATEGORIES.map((c) => (
                            <button
                                key={c}
                                onClick={() => setCategory(c)}
                                className={cn(
                                    'px-3 py-1.5 rounded-xl text-[11px] font-bold uppercase tracking-widest border transition-colors',
                                    category === c ? 'border-primary/30 bg-primary/10 text-primary' : 'border-white/[0.08] bg-white/[0.03] text-slate-400 hover:text-slate-200',
                                )}
                            >
                                {c}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto px-10 pb-12 space-y-10">
                    {filtered.length === 0 && (
                        <div className="glass-card border-white/[0.06] p-8 text-center text-sm text-slate-400">
                            No help topics match "{query}". Try a different term, or clear the filter above.
                        </div>
                    )}

                    {Array.from(grouped.entries()).map(([cat, topics]) => (
                        <section key={cat} className="space-y-5">
                            <h2 className="text-[11px] font-black uppercase tracking-widest text-slate-500">{cat}</h2>
                            <div className="space-y-6">
                                {topics.map((topic) => (
                                    <article
                                        key={topic.id}
                                        id={topic.id}
                                        ref={(el) => { sectionRefs.current[topic.id] = el; }}
                                        className={cn(
                                            'glass-card border-white/[0.06] p-6 space-y-4 transition-shadow',
                                            highlightTopic === topic.id && 'border-primary/40 shadow-[0_0_0_1px_rgb(var(--color-primary-glow)/0.4)]',
                                        )}
                                    >
                                        <div className="flex items-start justify-between gap-4">
                                            <div>
                                                <h3 className="text-lg font-bold text-white">{topic.title}</h3>
                                                <p className="text-sm text-slate-400 mt-1">{topic.summary}</p>
                                            </div>
                                            {topic.path && (
                                                <a
                                                    href={topic.path}
                                                    className="shrink-0 rounded-xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-primary hover:bg-primary/20 transition-colors"
                                                >
                                                    Open
                                                </a>
                                            )}
                                        </div>

                                        {topic.screenshot && (
                                            <img
                                                src={topic.screenshot}
                                                alt={`${topic.title} screenshot`}
                                                className="w-full rounded-xl border border-white/[0.08]"
                                                loading="lazy"
                                            />
                                        )}

                                        <ul className="space-y-2">
                                            {topic.body.map((line, i) => (
                                                <li key={i} className="text-sm text-slate-300 leading-relaxed flex gap-2">
                                                    <span className="text-primary/60 shrink-0">–</span>
                                                    <span>{line}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </article>
                                ))}
                            </div>
                        </section>
                    ))}
                </div>
            </div>
        </Layout>
    );
};

export default HelpPage;
