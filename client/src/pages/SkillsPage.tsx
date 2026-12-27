import React, { useState, useEffect, useCallback } from 'react';
import {
    BookOpen, Plus, Search, Tag, Trash2, Edit3, Eye,
    X, CheckCircle2, AlertCircle, Loader2, Sparkles,
    ChevronRight, RefreshCw, FileText, Cpu, Shield,
    Save, Copy, Clock,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import Layout from '../components/layout/Layout';
import api from '../lib/api';
import { useAuthStore } from '../store/authStore';
import { cn } from '../lib/utils';

// ── Types ─────────────────────────────────────────────────────────────────────

interface SkillMeta {
    name: string;
    description: string;
    version: string;
    category: string;
    tags: string[];
    state: 'active' | 'stale' | 'archived';
    createdBy: 'system' | 'agent';
    useCount: number;
    lastActivityAt: string | null;
    pinned: boolean;
}

interface SkillDetail extends SkillMeta {
    body: string;
    frontmatter: Record<string, unknown>;
    path: string;
}

type PanelState =
    | { mode: 'view'; name: string }
    | { mode: 'edit'; name: string }
    | { mode: 'create' }
    | null;

// ── SKILL.md template builder ─────────────────────────────────────────────────

function buildSkillContent(fields: {
    name: string;
    description: string;
    version: string;
    category: string;
    tags: string;
    body: string;
}): string {
    const tagList = fields.tags
        ? `[${fields.tags.split(',').map(t => t.trim()).filter(Boolean).join(', ')}]`
        : '[]';

    return `---
name: ${fields.name}
description: ${fields.description}
version: ${fields.version || '1.0.0'}
metadata:
  lens:
    category: ${fields.category || 'domain'}
    tags: ${tagList}
---

${fields.body}`.trimEnd();
}

const DEFAULT_BODY = `## Purpose
Describe what this skill is for and when an agent should use it.

## Procedure

1. Step one — describe the first action.
2. Step two — describe the next action.
3. Submit with \`submit_task\` when complete.

## Constraints

- List any invariants, limits, or rules the agent must respect.
`;

// ── Category chip ─────────────────────────────────────────────────────────────

const CATEGORY_COLORS: Record<string, string> = {
    'lens-agent-identity': 'text-primary border-primary/30 bg-primary/10',
    'domain': 'text-violet-400 border-violet-400/30 bg-violet-400/10',
    'data': 'text-amber-400 border-amber-400/30 bg-amber-400/10',
    'review': 'text-rose-400 border-rose-400/30 bg-rose-400/10',
    'ops': 'text-sky-400 border-sky-400/30 bg-sky-400/10',
    'custom': 'text-emerald-400 border-emerald-400/30 bg-emerald-400/10',
};

function CategoryChip({ category }: { category: string }) {
    const cls = CATEGORY_COLORS[category] ?? 'text-slate-400 border-slate-400/30 bg-slate-400/10';
    return (
        <span className={cn('px-2 py-0.5 text-[10px] font-black uppercase tracking-widest border rounded-full', cls)}>
            {category}
        </span>
    );
}

// ── State badge ───────────────────────────────────────────────────────────────

function StateBadge({ state }: { state: string }) {
    if (state === 'active') return (
        <span className="flex items-center gap-1 text-[10px] font-bold text-emerald-400">
            <CheckCircle2 className="w-3 h-3" />Active
        </span>
    );
    if (state === 'stale') return (
        <span className="flex items-center gap-1 text-[10px] font-bold text-amber-400">
            <Clock className="w-3 h-3" />Stale
        </span>
    );
    return (
        <span className="flex items-center gap-1 text-[10px] font-bold text-slate-500">
            <AlertCircle className="w-3 h-3" />Archived
        </span>
    );
}

// ── Skill card ────────────────────────────────────────────────────────────────

interface SkillCardProps {
    skill: SkillMeta;
    canMutate: boolean;
    onView: (name: string) => void;
    onEdit: (name: string) => void;
    onDelete: (name: string) => void;
}

function SkillCard({ skill, canMutate, onView, onEdit, onDelete }: SkillCardProps) {
    return (
        <motion.div
            layout
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="glass-card border-white/[0.06] bg-white/[0.02] p-5 flex flex-col gap-3 group hover:border-white/[0.12] hover:bg-white/[0.04] transition-all"
        >
            <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                    {skill.createdBy === 'system'
                        ? <Shield className="w-4 h-4 text-primary shrink-0" />
                        : <Cpu className="w-4 h-4 text-violet-400 shrink-0" />
                    }
                    <span className="font-bold text-sm text-white truncate">{skill.name}</span>
                </div>
                <StateBadge state={skill.state} />
            </div>

            <p className="text-xs text-slate-400 leading-relaxed line-clamp-2">{skill.description}</p>

            <div className="flex items-center gap-2 flex-wrap">
                <CategoryChip category={skill.category} />
                {skill.tags.slice(0, 3).map(tag => (
                    <span key={tag} className="flex items-center gap-1 text-[10px] text-slate-500 px-2 py-0.5 bg-white/[0.03] border border-white/[0.06] rounded-full">
                        <Tag className="w-2.5 h-2.5" />{tag}
                    </span>
                ))}
            </div>

            <div className="flex items-center justify-between pt-1 border-t border-white/[0.05]">
                <div className="flex items-center gap-3 text-[10px] text-slate-600 font-bold">
                    <span>v{skill.version}</span>
                    <span>{skill.useCount} uses</span>
                </div>
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                        onClick={() => onView(skill.name)}
                        className="p-1.5 rounded-xl hover:bg-white/[0.06] text-slate-400 hover:text-white transition-colors"
                        title="View"
                    >
                        <Eye className="w-3.5 h-3.5" />
                    </button>
                    {canMutate && skill.createdBy !== 'system' && (
                        <>
                            <button
                                onClick={() => onEdit(skill.name)}
                                className="p-1.5 rounded-xl hover:bg-white/[0.06] text-slate-400 hover:text-white transition-colors"
                                title="Edit"
                            >
                                <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                                onClick={() => onDelete(skill.name)}
                                className="p-1.5 rounded-xl hover:bg-rose-500/10 text-slate-400 hover:text-rose-400 transition-colors"
                                title="Archive"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                            </button>
                        </>
                    )}
                </div>
            </div>
        </motion.div>
    );
}

// ── Skill detail drawer ───────────────────────────────────────────────────────

interface SkillDrawerProps {
    name: string;
    onClose: () => void;
    onEdit: (name: string) => void;
}

function SkillDrawer({ name, onClose, onEdit }: SkillDrawerProps) {
    const [detail, setDetail] = useState<SkillDetail | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        setLoading(true);
        api.get(`/skills/${encodeURIComponent(name)}`)
            .then(r => setDetail(r.data.data))
            .catch(() => setDetail(null))
            .finally(() => setLoading(false));
    }, [name]);

    return (
        <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className="fixed right-0 top-0 bottom-0 w-[560px] z-50 bg-surface/95 border-l border-white/[0.08] flex flex-col shadow-2xl backdrop-blur-2xl"
        >
            <div className="flex items-center justify-between px-6 py-5 border-b border-white/[0.06] shrink-0">
                <div className="flex items-center gap-3">
                    <BookOpen className="w-5 h-5 text-primary" />
                    <span className="font-bold text-white">{name}</span>
                </div>
                <div className="flex items-center gap-2">
                    {detail && detail.createdBy !== 'system' && (
                        <button
                            onClick={() => onEdit(name)}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-white/[0.04] border border-white/[0.08] rounded-xl text-xs font-bold text-slate-300 hover:text-white hover:border-white/[0.15] transition-all"
                        >
                            <Edit3 className="w-3.5 h-3.5" />Edit
                        </button>
                    )}
                    <button onClick={onClose} className="p-1.5 rounded-xl hover:bg-white/[0.06] text-slate-400 hover:text-white transition-colors">
                        <X className="w-4 h-4" />
                    </button>
                </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
                {loading && (
                    <div className="flex items-center justify-center h-40">
                        <Loader2 className="w-6 h-6 animate-spin text-primary" />
                    </div>
                )}
                {!loading && !detail && (
                    <div className="flex flex-col items-center justify-center h-40 gap-2 text-slate-500">
                        <AlertCircle className="w-6 h-6" />
                        <span className="text-sm">Skill not found</span>
                    </div>
                )}
                {detail && (
                    <div className="space-y-5">
                        <div className="flex flex-wrap gap-2 items-center">
                            <CategoryChip category={detail.category} />
                            <StateBadge state={detail.state} />
                            {detail.tags.map(t => (
                                <span key={t} className="flex items-center gap-1 text-[10px] text-slate-500 px-2 py-0.5 bg-white/[0.03] border border-white/[0.06] rounded-full">
                                    <Tag className="w-2.5 h-2.5" />{t}
                                </span>
                            ))}
                        </div>
                        <p className="text-sm text-slate-300 leading-relaxed">{detail.description}</p>
                        <div className="grid grid-cols-3 gap-3">
                            {[
                                { label: 'Version', value: `v${detail.version}` },
                                { label: 'Uses', value: String(detail.useCount) },
                                { label: 'Source', value: detail.createdBy },
                            ].map(({ label, value }) => (
                                <div key={label} className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-3">
                                    <div className="text-[10px] font-black uppercase tracking-widest text-slate-600 mb-1">{label}</div>
                                    <div className="text-sm font-bold text-white">{value}</div>
                                </div>
                            ))}
                        </div>
                        <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl overflow-hidden">
                            <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.06]">
                                <div className="flex items-center gap-2 text-xs font-bold text-slate-400">
                                    <FileText className="w-3.5 h-3.5" />SKILL.md
                                </div>
                                <button
                                    onClick={() => navigator.clipboard.writeText(detail.body)}
                                    className="p-1 rounded hover:bg-white/[0.06] text-slate-500 hover:text-slate-300 transition-colors"
                                    title="Copy body"
                                >
                                    <Copy className="w-3.5 h-3.5" />
                                </button>
                            </div>
                            <pre className="p-4 text-xs text-slate-300 leading-relaxed overflow-x-auto whitespace-pre-wrap font-mono">
                                {detail.body}
                            </pre>
                        </div>
                    </div>
                )}
            </div>
        </motion.div>
    );
}

// ── Skill editor panel ────────────────────────────────────────────────────────

interface SkillEditorProps {
    editingName: string | null; // null = create mode
    onClose: () => void;
    onSaved: () => void;
}

function SkillEditor({ editingName, onClose, onSaved }: SkillEditorProps) {
    const isEdit = editingName !== null;

    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [version, setVersion] = useState('1.0.0');
    const [category, setCategory] = useState('domain');
    const [tags, setTags] = useState('');
    const [body, setBody] = useState(DEFAULT_BODY);
    const [rawMode, setRawMode] = useState(false);
    const [rawContent, setRawContent] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (!isEdit) return;
        setLoading(true);
        api.get(`/skills/${encodeURIComponent(editingName!)}`)
            .then(r => {
                const d: SkillDetail = r.data.data;
                setName(d.name);
                setDescription(d.description);
                setVersion(d.version);
                setCategory(d.category);
                setTags((d.tags ?? []).join(', '));
                setBody(d.body);
            })
            .catch(() => setError('Failed to load skill'))
            .finally(() => setLoading(false));
    }, [editingName, isEdit]);

    const toggleRaw = () => {
        if (!rawMode) {
            setRawContent(buildSkillContent({ name, description, version, category, tags, body }));
        }
        setRawMode(m => !m);
    };

    const handleSave = async () => {
        setError('');
        const content = rawMode
            ? rawContent
            : buildSkillContent({ name, description, version, category, tags, body });

        setSaving(true);
        try {
            if (isEdit) {
                await api.put(`/skills/${encodeURIComponent(editingName!)}`, { content });
            } else {
                await api.post('/skills', { name, content });
            }
            onSaved();
        } catch (err: any) {
            setError(err?.response?.data?.error ?? 'Save failed');
        } finally {
            setSaving(false);
        }
    };

    return (
        <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className="fixed right-0 top-0 bottom-0 w-[640px] z-50 bg-surface/95 border-l border-white/[0.08] flex flex-col shadow-2xl backdrop-blur-2xl"
        >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-5 border-b border-white/[0.06] shrink-0">
                <div className="flex items-center gap-3">
                    {isEdit
                        ? <Edit3 className="w-5 h-5 text-primary" />
                        : <Sparkles className="w-5 h-5 text-primary" />
                    }
                    <span className="font-bold text-white">
                        {isEdit ? `Edit — ${editingName}` : 'New Skill'}
                    </span>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        onClick={toggleRaw}
                        className={cn(
                            'flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all border',
                            rawMode
                                ? 'bg-primary/10 border-primary/30 text-primary'
                                : 'bg-white/[0.04] border-white/[0.08] text-slate-400 hover:text-white'
                        )}
                    >
                        <FileText className="w-3.5 h-3.5" />Raw
                    </button>
                    <button onClick={onClose} className="p-1.5 rounded-xl hover:bg-white/[0.06] text-slate-400 hover:text-white transition-colors">
                        <X className="w-4 h-4" />
                    </button>
                </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
                {loading ? (
                    <div className="flex items-center justify-center h-40">
                        <Loader2 className="w-6 h-6 animate-spin text-primary" />
                    </div>
                ) : rawMode ? (
                    <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-400 uppercase tracking-widest">Raw SKILL.md</label>
                        <textarea
                            value={rawContent}
                            onChange={e => setRawContent(e.target.value)}
                            rows={28}
                            className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl p-4 text-xs text-slate-200 font-mono leading-relaxed resize-none outline-none focus:border-primary/40 transition-colors"
                            placeholder="Paste or type your SKILL.md content…"
                        />
                    </div>
                ) : (
                    <>
                        <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                                <label className="text-xs font-bold text-slate-400 uppercase tracking-widest">Skill Name *</label>
                                <input
                                    value={name}
                                    onChange={e => setName(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''))}
                                    disabled={isEdit}
                                    placeholder="e.g. payroll-processing"
                                    className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-4 py-3 text-sm text-white outline-none focus:border-primary/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                />
                            </div>
                            <div className="space-y-1.5">
                                <label className="text-xs font-bold text-slate-400 uppercase tracking-widest">Version</label>
                                <input
                                    value={version}
                                    onChange={e => setVersion(e.target.value)}
                                    placeholder="1.0.0"
                                    className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-4 py-3 text-sm text-white outline-none focus:border-primary/40 transition-colors"
                                />
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <label className="text-xs font-bold text-slate-400 uppercase tracking-widest">Description *</label>
                            <textarea
                                value={description}
                                onChange={e => setDescription(e.target.value)}
                                rows={2}
                                placeholder="One-sentence description of what this skill does and when to use it."
                                className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-4 py-3 text-sm text-white outline-none focus:border-primary/40 transition-colors resize-none"
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                                <label className="text-xs font-bold text-slate-400 uppercase tracking-widest">Category</label>
                                <select
                                    value={category}
                                    onChange={e => setCategory(e.target.value)}
                                    className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-4 py-3 text-sm text-white outline-none focus:border-primary/40 transition-colors"
                                >
                                    {['domain', 'data', 'review', 'ops', 'custom'].map(c => (
                                        <option key={c} value={c}>{c}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="space-y-1.5">
                                <label className="text-xs font-bold text-slate-400 uppercase tracking-widest">Tags (comma-separated)</label>
                                <input
                                    value={tags}
                                    onChange={e => setTags(e.target.value)}
                                    placeholder="payroll, finance, csv"
                                    className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-4 py-3 text-sm text-white outline-none focus:border-primary/40 transition-colors"
                                />
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                                <label className="text-xs font-bold text-slate-400 uppercase tracking-widest">Skill Body (Markdown)</label>
                                <span className="text-[10px] text-slate-600">{body.length} chars</span>
                            </div>
                            <textarea
                                value={body}
                                onChange={e => setBody(e.target.value)}
                                rows={18}
                                className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl p-4 text-sm text-slate-200 font-mono leading-relaxed resize-none outline-none focus:border-primary/40 transition-colors"
                            />
                        </div>
                    </>
                )}
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-white/[0.06] shrink-0 space-y-3">
                {error && (
                    <div className="flex items-center gap-2 text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-4 py-2.5">
                        <AlertCircle className="w-4 h-4 shrink-0" />{error}
                    </div>
                )}
                <div className="flex items-center gap-3">
                    <button onClick={onClose} className="flex-1 py-3 rounded-xl border border-white/[0.08] text-sm font-bold text-slate-400 hover:text-white hover:border-white/[0.15] transition-all">
                        Cancel
                    </button>
                    <button
                        onClick={handleSave}
                        disabled={saving || loading}
                        className="flex-1 py-3 rounded-xl bg-primary/10 border border-primary/30 text-primary text-sm font-bold hover:bg-primary/20 transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                        {saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Skill'}
                    </button>
                </div>
            </div>
        </motion.div>
    );
}

// ── Delete confirm modal ──────────────────────────────────────────────────────

function DeleteConfirmModal({ name, onConfirm, onCancel, deleting }: {
    name: string;
    onConfirm: () => void;
    onCancel: () => void;
    deleting: boolean;
}) {
    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm">
            <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="bg-surface border border-white/[0.08] rounded-2xl p-6 w-[400px] shadow-2xl"
            >
                <div className="flex items-center gap-3 mb-4">
                    <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center">
                        <Trash2 className="w-5 h-5 text-rose-400" />
                    </div>
                    <div>
                        <div className="font-bold text-white">Archive Skill</div>
                        <div className="text-xs text-slate-500">Recoverable from .archive/</div>
                    </div>
                </div>
                <p className="text-sm text-slate-400 mb-6">
                    Archive <span className="font-bold text-white">{name}</span>? It will be removed from the active library but kept in .archive/ for recovery.
                </p>
                <div className="flex gap-3">
                    <button
                        onClick={onCancel}
                        className="flex-1 py-2.5 rounded-xl border border-white/[0.08] text-sm font-bold text-slate-400 hover:text-white transition-all"
                    >
                        Cancel
                    </button>
                    <button
                        onClick={onConfirm}
                        disabled={deleting}
                        className="flex-1 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-sm font-bold hover:bg-rose-500/20 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                        {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                        {deleting ? 'Archiving…' : 'Archive'}
                    </button>
                </div>
            </motion.div>
        </div>
    );
}

// ── Main page ─────────────────────────────────────────────────────────────────

const SkillsPage: React.FC = () => {
    const user = useAuthStore(s => s.user);
    const isAdmin = user?.role === 'ADMIN';

    const [skills, setSkills] = useState<SkillMeta[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [filterCategory, setFilterCategory] = useState('all');
    const [panel, setPanel] = useState<PanelState>(null);
    const [deletingName, setDeletingName] = useState<string | null>(null);
    const [deleteInProgress, setDeleteInProgress] = useState(false);

    const fetchSkills = useCallback(() => {
        setLoading(true);
        api.get('/skills')
            .then(r => setSkills(r.data.data ?? []))
            .catch(() => setSkills([]))
            .finally(() => setLoading(false));
    }, []);

    useEffect(() => { fetchSkills(); }, [fetchSkills]);

    const categories = ['all', ...Array.from(new Set(skills.map(s => s.category)))];

    const filtered = skills.filter(s => {
        const q = search.toLowerCase();
        const matchesSearch = !q ||
            s.name.includes(q) ||
            s.description.toLowerCase().includes(q) ||
            s.tags.some(t => t.toLowerCase().includes(q));
        const matchesCat = filterCategory === 'all' || s.category === filterCategory;
        return matchesSearch && matchesCat;
    });

    const pinnedSkills = filtered.filter(s => s.pinned);
    const otherSkills = filtered.filter(s => !s.pinned);

    const handleDelete = async () => {
        if (!deletingName) return;
        setDeleteInProgress(true);
        try {
            await api.delete(`/skills/${encodeURIComponent(deletingName)}`);
            setDeletingName(null);
            fetchSkills();
        } catch {
            // keep modal open on error
        } finally {
            setDeleteInProgress(false);
        }
    };

    return (
        <Layout>
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {/* Page header */}
                <div className="px-10 pt-6 pb-5 shrink-0 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                        <div className="w-12 h-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                            <BookOpen className="w-6 h-6 text-primary" />
                        </div>
                        <div>
                            <h1 className="text-2xl font-black text-white tracking-tight">Skills Hub</h1>
                            <p className="text-xs text-slate-500 font-bold mt-0.5">{skills.length} skills registered</p>
                        </div>
                    </div>

                    <div className="flex items-center gap-3">
                        <button
                            onClick={fetchSkills}
                            className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06] text-slate-400 hover:text-white hover:border-white/[0.12] transition-all"
                        >
                            <RefreshCw className={cn('w-4 h-4', loading && 'animate-spin')} />
                        </button>
                        <button
                            onClick={() => setPanel({ mode: 'create' })}
                            className="flex items-center gap-2 px-4 py-2.5 bg-primary/10 border border-primary/30 text-primary rounded-xl text-sm font-bold hover:bg-primary/20 transition-all"
                        >
                            <Plus className="w-4 h-4" />New Skill
                        </button>
                    </div>
                </div>

                {/* Filters */}
                <div className="px-10 pb-4 shrink-0 flex items-center gap-3 flex-wrap">
                    <div className="relative">
                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                        <input
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            placeholder="Search skills…"
                            className="bg-white/[0.03] border border-white/[0.06] h-10 w-56 rounded-xl pl-10 pr-4 text-sm outline-none focus:border-primary/40 transition-colors"
                        />
                    </div>
                    <div className="flex items-center gap-2">
                        {categories.map(cat => (
                            <button
                                key={cat}
                                onClick={() => setFilterCategory(cat)}
                                className={cn(
                                    'px-3 py-1.5 rounded-xl text-xs font-bold transition-all border',
                                    filterCategory === cat
                                        ? 'bg-primary/10 border-primary/30 text-primary'
                                        : 'bg-white/[0.03] border-white/[0.06] text-slate-400 hover:text-white hover:border-white/[0.12]'
                                )}
                            >
                                {cat === 'all' ? 'All' : cat}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Grid */}
                <div className="flex-1 overflow-y-auto px-10 pb-10">
                    {loading ? (
                        <div className="flex items-center justify-center h-48">
                            <Loader2 className="w-7 h-7 animate-spin text-primary" />
                        </div>
                    ) : filtered.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-48 gap-3 text-slate-500">
                            <BookOpen className="w-10 h-10 opacity-30" />
                            <span className="text-sm font-bold">No skills found</span>
                            <button
                                onClick={() => setPanel({ mode: 'create' })}
                                className="flex items-center gap-1.5 text-xs text-primary hover:underline"
                            >
                                <Plus className="w-3.5 h-3.5" />Create your first skill
                            </button>
                        </div>
                    ) : (
                        <div className="space-y-6">
                            {pinnedSkills.length > 0 && (
                                <section>
                                    <div className="flex items-center gap-2 mb-3">
                                        <Shield className="w-3.5 h-3.5 text-primary" />
                                        <span className="text-[11px] font-black text-slate-500 uppercase tracking-widest">Identity Skills</span>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                                        <AnimatePresence mode="popLayout">
                                            {pinnedSkills.map(s => (
                                                <SkillCard
                                                    key={s.name}
                                                    skill={s}
                                                    canMutate={isAdmin}
                                                    onView={n => setPanel({ mode: 'view', name: n })}
                                                    onEdit={n => setPanel({ mode: 'edit', name: n })}
                                                    onDelete={setDeletingName}
                                                />
                                            ))}
                                        </AnimatePresence>
                                    </div>
                                </section>
                            )}

                            {otherSkills.length > 0 && (
                                <section>
                                    <div className="flex items-center gap-2 mb-3">
                                        <Cpu className="w-3.5 h-3.5 text-violet-400" />
                                        <span className="text-[11px] font-black text-slate-500 uppercase tracking-widest">Domain Skills</span>
                                        <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
                                        <span className="text-[11px] text-slate-600">{otherSkills.length}</span>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                                        <AnimatePresence mode="popLayout">
                                            {otherSkills.map(s => (
                                                <SkillCard
                                                    key={s.name}
                                                    skill={s}
                                                    canMutate={isAdmin}
                                                    onView={n => setPanel({ mode: 'view', name: n })}
                                                    onEdit={n => setPanel({ mode: 'edit', name: n })}
                                                    onDelete={setDeletingName}
                                                />
                                            ))}
                                        </AnimatePresence>
                                    </div>
                                </section>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* Side panels */}
            <AnimatePresence>
                {panel?.mode === 'view' && (
                    <SkillDrawer
                        key="view-drawer"
                        name={panel.name}
                        onClose={() => setPanel(null)}
                        onEdit={n => setPanel({ mode: 'edit', name: n })}
                    />
                )}
                {(panel?.mode === 'edit' || panel?.mode === 'create') && (
                    <SkillEditor
                        key="skill-editor"
                        editingName={panel.mode === 'edit' ? panel.name : null}
                        onClose={() => setPanel(null)}
                        onSaved={() => { setPanel(null); fetchSkills(); }}
                    />
                )}
            </AnimatePresence>

            {/* Delete confirm modal */}
            {deletingName && (
                <DeleteConfirmModal
                    name={deletingName}
                    onConfirm={handleDelete}
                    onCancel={() => setDeletingName(null)}
                    deleting={deleteInProgress}
                />
            )}
        </Layout>
    );
};

export default SkillsPage;
