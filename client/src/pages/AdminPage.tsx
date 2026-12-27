import React, { useState, useEffect } from 'react';
import {
    Building,
    Plus,
    Check,
    X,
    Users,
    Settings,
    Pencil,
    KeyRound,
    Save,
    ChevronDown,
    RefreshCw,
    Cpu,
    GitFork,
    ToggleLeft,
    ToggleRight,
    Layers,
    BarChart2,
    Image,
    Zap,
    Clock,
    DollarSign,
    ShieldCheck,
    AlertTriangle,
    Globe,
    Lock,
    CreditCard,
    ShieldAlert,
    CalendarDays,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuthStore } from '../store/authStore';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../lib/api';
import { cn } from '../lib/utils';
import PersonaHub from '../components/Admin/PersonaHub';
import MasterSetup from '../components/Admin/MasterSetup';
import HubCredentialsPanel, { type HubCredential } from '../components/Admin/HubCredentialsPanel';
import { DeviceGovernancePanel } from '../components/Admin/DeviceGovernancePanel';
import { HolidayGovernancePanel } from '../components/Admin/HolidayGovernancePanel';
import { resetRiskModuleProbeCache } from '../hooks/useRiskModule';
import LicenseManager from '../components/Admin/LicenseManager';
import SubscriptionPanel from '../components/SubscriptionPanel';
import UpgradeModal from '../components/UpgradeModal';
import Layout from '../components/layout/Layout';

interface Org {
    id: string;
    name: string;
    domain?: string;
    isActive: boolean;
    createdAt: string;
    fiscalYear?: string;
    fiscalYearStart?: string;
    fiscalYearEnd?: string;
}

interface AgentProviderConfig {
    providerKey: string;
    model: string;
    settings?: {
        baseUrl?: string;
    } | null;
    secretReference?: string | null;
}

interface AgentProviderMetadata {
    key: string;
    label: string;
    defaultModel: string;
    defaultBaseUrl: string;
    defaultSecretReference: string;
}

// ── Agent Loop Policy Panel ───────────────────────────────────────────────────

interface LoopSettings {
    enabled:          boolean;
    autoDelegate:     boolean;
    maxReworkCycles:  number;
    maxToolTurns:     number;
    dailyBudgetUsd:   number;
    sessionBudgetUsd: number;
    workerConcurrency: number;
}

interface MemorySettings {
    memoryProvider: string;
    memoryProviderConfig: Record<string, string>;
}

interface CompressionSettings {
    compressor: 'none' | 'llm' | 'llamaindex';
    threshold: number;
    config: Record<string, string>;
}

const MEMORY_PROVIDERS: { key: string; label: string; description: string; configFields: { key: string; label: string; placeholder: string; secret?: boolean }[] }[] = [
    {
        key: 'lens',
        label: 'LENS (Built-in)',
        description: 'Postgres-backed memory. No external dependencies. Learnings extracted per session and ranked by access frequency.',
        configFields: [],
    },
    {
        key: 'honcho',
        label: 'Honcho',
        description: 'User-aware memory layer by Plastic Labs. Per-user and per-org context graphs with dialectical reasoning.',
        configFields: [
            { key: 'apiKey', label: 'API Key', placeholder: 'honcho_...', secret: true },
            { key: 'appId', label: 'App ID', placeholder: 'app_...' },
        ],
    },
    {
        key: 'hindsight',
        label: 'Hindsight',
        description: 'Retrospective memory that scores and surfaces past decisions. Optimized for agentic post-mortem learning.',
        configFields: [
            { key: 'apiKey', label: 'API Key', placeholder: 'hind_...', secret: true },
            { key: 'projectId', label: 'Project ID', placeholder: 'proj_...' },
        ],
    },
    {
        key: 'mem0',
        label: 'Mem0',
        description: 'Hybrid vector + graph memory. Retrieves semantically relevant memories using embeddings.',
        configFields: [
            { key: 'apiKey', label: 'API Key', placeholder: 'mem0_...', secret: true },
        ],
    },
    {
        key: 'graphiti',
        label: 'Graphiti',
        description: 'Temporal knowledge graph by Zep. Tracks how facts and relationships evolve over time.',
        configFields: [
            { key: 'apiKey', label: 'API Key', placeholder: 'zep_...', secret: true },
            { key: 'graphUrl', label: 'Graph URL', placeholder: 'https://...' },
        ],
    },
    {
        key: 'langraph',
        label: 'LangGraph',
        description: 'LangGraph persistence layer. State-based memory scoped to agent threads and graph checkpoints.',
        configFields: [
            { key: 'apiKey', label: 'LangSmith API Key', placeholder: 'ls_...', secret: true },
            { key: 'projectName', label: 'Project Name', placeholder: 'my-project' },
        ],
    },
    {
        key: 'llamaindex',
        label: 'LlamaIndex (pgvector)',
        description: 'LlamaIndex VectorStoreIndex backed by pgvector. Semantic similarity search over extracted session learnings.',
        configFields: [
            { key: 'openaiApiKey', label: 'OpenAI API Key', placeholder: 'sk-...', secret: true },
            { key: 'postgresUrl', label: 'Postgres URL', placeholder: 'postgresql://... (defaults to DATABASE_URL)' },
            { key: 'embeddingModel', label: 'Embedding Model', placeholder: 'text-embedding-ada-002' },
        ],
    },
    {
        key: 'kuzu',
        label: 'Kuzu (embedded graph)',
        description: 'Kuzu embedded property-graph database. Zero-dependency, file-based, Cypher queries. One DB per org under dataDir. Visualise with: KUZU_ORG_ID=<id> docker compose -f docker-compose.kuzu.yml up',
        configFields: [
            { key: 'openaiApiKey',        label: 'OpenAI API Key',          placeholder: 'sk-...', secret: true },
            { key: 'embeddingModel',      label: 'Embedding Model',         placeholder: 'text-embedding-ada-002 (default)' },
            { key: 'similarityThreshold', label: 'Similarity Threshold',    placeholder: '0.85 — min score for SIMILAR edges' },
            { key: 'communityThreshold',  label: 'Community Threshold',     placeholder: '0.85 — min score to group into a community' },
            { key: 'topK',               label: 'Top-K',                   placeholder: '10 — memories per prefetch' },
            { key: 'dataDir',            label: 'Data Directory',          placeholder: './data/kuzu (default)' },
        ],
    },
];

const COMPRESSION_COMPRESSORS: {
    key: 'none' | 'llm' | 'llamaindex';
    label: string;
    description: string;
    configFields: { key: string; label: string; placeholder: string; secret?: boolean }[];
}[] = [
    {
        key: 'none',
        label: 'Disabled',
        description: 'No LLM-assisted compression. Falls back to the built-in character-based context trimmer.',
        configFields: [],
    },
    {
        key: 'llm',
        label: 'LLM-Assisted (recommended)',
        description: 'Uses an auxiliary model (Gemini Flash default) to summarise the middle turns. Preserves head + last 4 turns. Never touches the primary Claude cache.',
        configFields: [
            { key: 'auxApiKey', label: 'Auxiliary Model API Key', placeholder: 'AIza... (Gemini) or sk-... (OpenAI)', secret: true },
            { key: 'auxModel', label: 'Model', placeholder: 'gemini-2.0-flash' },
            { key: 'auxBaseUrl', label: 'Base URL (OpenAI-compat)', placeholder: 'https://generativelanguage.googleapis.com/v1beta/openai/' },
        ],
    },
    {
        key: 'llamaindex',
        label: 'LlamaIndex SummaryIndex',
        description: 'Uses LlamaIndex\'s SummaryIndex to build a structured tree over middle turns before summarising. Requires OpenAI API key.',
        configFields: [
            { key: 'openaiApiKey', label: 'OpenAI API Key', placeholder: 'sk-...', secret: true },
            { key: 'auxModel', label: 'Summarisation Model', placeholder: 'gpt-4o-mini' },
        ],
    },
];

const AgentLoopPanel: React.FC = () => {
    const [settings, setSettings] = useState<LoopSettings>({
        enabled: true,
        autoDelegate: false,
        maxReworkCycles: 3,
        maxToolTurns: 0,
        dailyBudgetUsd: 15,
        sessionBudgetUsd: 5,
        workerConcurrency: 4,
    });
    const [memSettings, setMemSettings] = useState<MemorySettings>({ memoryProvider: 'lens', memoryProviderConfig: {} });
    const [compSettings, setCompSettings] = useState<CompressionSettings>({ compressor: 'none', threshold: 0.85, config: {} });
    const [systemInfo, setSystemInfo] = useState<{ cpuCount: number; maxWorkers: number } | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [memSaving, setMemSaving] = useState(false);
    const [memSaved, setMemSaved] = useState(false);
    const [compSaving, setCompSaving] = useState(false);
    const [compSaved, setCompSaved] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [memError, setMemError] = useState<string | null>(null);
    const [compError, setCompError] = useState<string | null>(null);

    useEffect(() => {
        Promise.all([
            api.get('/admin/agent-loop'),
            api.get('/admin/memory-settings'),
            api.get('/admin/context-compression'),
        ]).then(([loopRes, memRes, compRes]) => {
            setSettings(loopRes.data.data);
            setSystemInfo(loopRes.data.systemInfo);
            setMemSettings(memRes.data.data);
            setCompSettings(compRes.data.data);
        }).catch(() => setError('Failed to load settings'))
          .finally(() => setLoading(false));
    }, []);


    const handleSaveLoop = async () => {
        setSaving(true); setError(null); setSaved(false);
        try {
            const r = await api.patch('/admin/agent-loop', settings);
            setSettings(r.data.data);
            setSaved(true);
            setTimeout(() => setSaved(false), 3000);
        } catch (err: any) {
            setError(err.response?.data?.message || 'Save failed');
        } finally { setSaving(false); }
    };

    const handleSaveMem = async () => {
        setMemSaving(true); setMemError(null); setMemSaved(false);
        try {
            const r = await api.patch('/admin/memory-settings', memSettings);
            setMemSettings(r.data.data);
            setMemSaved(true);
            setTimeout(() => setMemSaved(false), 3000);
        } catch (err: any) {
            setMemError(err.response?.data?.message || 'Save failed');
        } finally { setMemSaving(false); }
    };

    const handleSaveComp = async () => {
        setCompSaving(true); setCompError(null); setCompSaved(false);
        try {
            const r = await api.patch('/admin/context-compression', compSettings);
            setCompSettings(r.data.data);
            setCompSaved(true);
            setTimeout(() => setCompSaved(false), 3000);
        } catch (err: any) {
            setCompError(err.response?.data?.message || 'Save failed');
        } finally { setCompSaving(false); }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center p-20">
                <div className="w-8 h-8 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
            </div>
        );
    }

    const maxWorkers = systemInfo?.maxWorkers ?? 16;
    const cpuCount = systemInfo?.cpuCount ?? 1;
    const activeProvider = MEMORY_PROVIDERS.find((p) => p.key === memSettings.memoryProvider) ?? MEMORY_PROVIDERS[0];
    const activeCompressor = COMPRESSION_COMPRESSORS.find((c) => c.key === compSettings.compressor) ?? COMPRESSION_COMPRESSORS[0];

    return (
        <div className="space-y-8">
            <div className="space-y-4">
                <h1 className="text-6xl font-extrabold font-outfit tracking-tighter uppercase">
                    Loop <span className="text-luxury-gradient">Policy.</span>
                </h1>
                <p className="text-slate-400 text-lg font-medium tracking-wide">
                    Control how the DOER → REVIEWER → DOER cycle advances and how many parallel workers run concurrently.
                </p>
            </div>

            {/* System Info Banner */}
            {systemInfo && (
                <div className="flex items-center gap-4 px-6 py-4 rounded-2xl bg-white/[0.03] border border-white/[0.05]">
                    <Cpu className="w-5 h-5 text-primary shrink-0" />
                    <div className="text-xs text-slate-400 font-medium">
                        <span className="text-white font-bold">{cpuCount} CPU core{cpuCount !== 1 ? 's' : ''}</span>
                        {' '}detected — max <span className="text-primary font-bold">{maxWorkers}</span> parallel workers
                        <span className="text-slate-600 ml-2">(2× cores, agent runs are I/O-bound)</span>
                    </div>
                </div>
            )}

            <div className="glass-card p-10 bg-primary/5 border-primary/20 space-y-10">
                {/* Loop Enabled Toggle */}
                <div className="flex items-center justify-between">
                    <div>
                        <div className="text-[10px] font-black uppercase tracking-[0.25em] text-primary mb-1 flex items-center gap-2">
                            <GitFork className="w-3 h-3" />
                            Agent Loop
                        </div>
                        <div className="text-sm text-slate-300 font-medium">
                            Master switch. When off, no post-session side effects run — memory extraction
                            and delegation signals are both suppressed.
                        </div>
                    </div>
                    <button
                        onClick={() => setSettings((s) => ({ ...s, enabled: !s.enabled }))}
                        className="shrink-0 ml-8"
                    >
                        {settings.enabled
                            ? <ToggleRight className="w-10 h-10 text-primary" />
                            : <ToggleLeft className="w-10 h-10 text-slate-600" />}
                    </button>
                </div>

                <div className="border-t border-white/[0.06]" />

                {/* Auto-Delegate Toggle */}
                <div className="flex items-center justify-between">
                    <div>
                        <div className="text-[10px] font-black uppercase tracking-[0.25em] text-primary mb-1 flex items-center gap-2">
                            <GitFork className="w-3 h-3" />
                            Autonomous Delegation
                        </div>
                        <div className="text-sm text-slate-300 font-medium">
                            When on, the system auto-spawns the next agent role after each completion
                            (DOER done → REVIEWER; REVIEWER rejects → DOER up to max cycles).
                            When off, every delegation requires explicit human action — Reviewer or
                            Doer must manually delegate to their agent.
                        </div>
                    </div>
                    <button
                        onClick={() => setSettings((s) => ({ ...s, autoDelegate: !s.autoDelegate }))}
                        className="shrink-0 ml-8"
                        disabled={!settings.enabled}
                    >
                        {settings.autoDelegate && settings.enabled
                            ? <ToggleRight className="w-10 h-10 text-primary" />
                            : <ToggleLeft className={`w-10 h-10 ${settings.enabled ? 'text-slate-600' : 'text-slate-800'}`} />}
                    </button>
                </div>

                <div className="border-t border-white/[0.06]" />

                {/* Max Rework Cycles — only applies when autoDelegate is on */}
                <div className={`space-y-4 transition-opacity ${settings.autoDelegate && settings.enabled ? 'opacity-100' : 'opacity-30 pointer-events-none'}`}>
                    <div className="flex items-center justify-between">
                        <label className="text-[10px] font-black uppercase tracking-[0.25em] text-primary flex items-center gap-2">
                            <RefreshCw className="w-3 h-3" />
                            Max Rework Cycles
                        </label>
                        <span className="text-2xl font-extrabold text-white tabular-nums">
                            {settings.maxReworkCycles}
                        </span>
                    </div>
                    <input
                        type="range"
                        min={1}
                        max={10}
                        value={settings.maxReworkCycles}
                        onChange={(e) => setSettings((s) => ({ ...s, maxReworkCycles: Number(e.target.value) }))}
                        className="w-full accent-primary h-2 rounded-full cursor-pointer"
                    />
                    <div className="flex justify-between text-[9px] font-bold text-slate-600 uppercase tracking-widest px-0.5">
                        <span>1 cycle</span>
                        <span className="text-slate-500">
                            Max auto DOER attempts before task escalates to human review
                        </span>
                        <span>10 cycles</span>
                    </div>
                </div>

                <div className="border-t border-white/[0.06]" />

                {/* Max Agentic Tool Turns */}
                <div className="space-y-4">
                    <div className="flex items-center justify-between">
                        <div>
                            <label className="text-[10px] font-black uppercase tracking-[0.25em] text-primary flex items-center gap-2">
                                <Zap className="w-3 h-3" />
                                Max Agentic Tool Turns
                            </label>
                            <div className="mt-1 text-sm text-slate-300 font-medium">
                                Max tool calls a Persona can make per session before a forced stop.
                                Set to 0 to use role defaults (Receiver: 8 · Doer: 20 · Reviewer: 10).
                            </div>
                        </div>
                        <span className="shrink-0 ml-8 text-2xl font-extrabold tabular-nums text-white">
                            {settings.maxToolTurns === 0
                                ? <span className="text-slate-500 text-sm font-black uppercase tracking-widest">Role Defaults</span>
                                : settings.maxToolTurns}
                        </span>
                    </div>
                    <input
                        type="range"
                        min={0}
                        max={50}
                        value={settings.maxToolTurns}
                        onChange={(e) => setSettings((s) => ({ ...s, maxToolTurns: Number(e.target.value) }))}
                        className="w-full accent-primary h-2 rounded-full cursor-pointer"
                    />
                    <div className="flex justify-between text-[9px] font-bold text-slate-600 uppercase tracking-widest px-0.5">
                        <span>0 — Role defaults</span>
                        <span className="text-slate-500">Hard ceiling across all Persona roles</span>
                        <span>50 turns</span>
                    </div>
                </div>

                <div className="border-t border-white/[0.06]" />

                {/* Spend Guardrails */}
                <div className="space-y-4">
                    <div>
                        <label className="text-[10px] font-black uppercase tracking-[0.25em] text-primary flex items-center gap-2">
                            <DollarSign className="w-3 h-3" />
                            Token Spend Guardrails
                        </label>
                        <div className="mt-2 text-sm text-slate-300 font-medium">
                            Provider calls stop before the next model turn once either cap is reached. Turn-budget continuations can still checkpoint without buying more tokens.
                        </div>
                    </div>
                    <div className="grid gap-4 md:grid-cols-2">
                        <label className="space-y-2">
                            <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Daily Org Cap</span>
                            <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-black/20 px-4 py-3">
                                <DollarSign className="w-4 h-4 text-amber-300" />
                                <input
                                    type="number"
                                    min={0.01}
                                    step={0.01}
                                    value={settings.dailyBudgetUsd}
                                    onChange={(e) => setSettings((s) => ({ ...s, dailyBudgetUsd: Number(e.target.value) }))}
                                    className="w-full bg-transparent text-sm font-bold text-slate-100 outline-none"
                                />
                            </div>
                        </label>
                        <label className="space-y-2">
                            <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Per Session Cap</span>
                            <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-black/20 px-4 py-3">
                                <DollarSign className="w-4 h-4 text-amber-300" />
                                <input
                                    type="number"
                                    min={0.01}
                                    step={0.01}
                                    value={settings.sessionBudgetUsd}
                                    onChange={(e) => setSettings((s) => ({ ...s, sessionBudgetUsd: Number(e.target.value) }))}
                                    className="w-full bg-transparent text-sm font-bold text-slate-100 outline-none"
                                />
                            </div>
                        </label>
                    </div>
                </div>

                <div className="border-t border-white/[0.06]" />

                {/* Worker Concurrency */}
                <div className="space-y-4">
                    <div className="flex items-center justify-between">
                        <label className="text-[10px] font-black uppercase tracking-[0.25em] text-primary flex items-center gap-2">
                            <Cpu className="w-3 h-3" />
                            Parallel Workers
                        </label>
                        <div className="flex items-baseline gap-2">
                            <span className="text-2xl font-extrabold text-white tabular-nums">
                                {settings.workerConcurrency}
                            </span>
                            <span className="text-[9px] text-slate-600 font-bold uppercase tracking-widest">
                                / {maxWorkers} max
                            </span>
                        </div>
                    </div>
                    <input
                        type="range"
                        min={1}
                        max={maxWorkers}
                        value={Math.min(settings.workerConcurrency, maxWorkers)}
                        onChange={(e) => setSettings((s) => ({ ...s, workerConcurrency: Number(e.target.value) }))}
                        className="w-full accent-primary h-2 rounded-full cursor-pointer"
                    />
                    <div className="flex justify-between text-[9px] font-bold text-slate-600 uppercase tracking-widest px-0.5">
                        <span>1 worker</span>
                        <span className="text-slate-500">
                            Applied immediately — active jobs complete before reload
                        </span>
                        <span>{maxWorkers} workers</span>
                    </div>
                </div>

                <div className="border-t border-white/[0.06]" />

                <div className="flex items-center gap-4">
                    <button
                        onClick={handleSaveLoop}
                        disabled={saving}
                        className="h-14 px-10 btn-luxury bg-primary text-black font-black uppercase tracking-widest text-xs flex items-center gap-2"
                    >
                        {saving
                            ? <div className="w-5 h-5 border-2 border-black/20 border-t-black rounded-full animate-spin" />
                            : saved
                                ? <><Check className="w-4 h-4" /> Applied</>
                                : <><Save className="w-4 h-4" /> Save Policy</>}
                    </button>
                    {error && <span className="text-rose-400 text-[10px] font-bold uppercase tracking-widest">{error}</span>}
                    {saved && <span className="text-emerald-400 text-[10px] font-bold uppercase tracking-widest">Worker reloaded — policy active</span>}
                </div>
            </div>

            {/* Memory Provider */}
            <div className="glass-card p-10 bg-white/[0.015] border-white/[0.05] space-y-8">
                <div>
                    <div className="text-[10px] font-black uppercase tracking-[0.25em] text-primary mb-1">Memory Backend</div>
                    <div className="text-sm text-slate-400 font-medium">
                        Where the agent stores and retrieves org-level learnings across sessions.
                    </div>
                </div>

                {/* Provider cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {MEMORY_PROVIDERS.map((p) => (
                        <button
                            key={p.key}
                            onClick={() => setMemSettings((s) => ({ ...s, memoryProvider: p.key, memoryProviderConfig: p.key === s.memoryProvider ? s.memoryProviderConfig : {} }))}
                            className={cn(
                                'text-left p-5 rounded-2xl border transition-all space-y-2',
                                memSettings.memoryProvider === p.key
                                    ? 'bg-primary/10 border-primary/40 text-white'
                                    : 'bg-white/[0.02] border-white/[0.06] text-slate-400 hover:border-white/20'
                            )}
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-[10px] font-black uppercase tracking-widest">{p.label}</span>
                                {memSettings.memoryProvider === p.key && <Check className="w-3.5 h-3.5 text-primary" />}
                            </div>
                            <p className="text-[11px] leading-relaxed opacity-70">{p.description}</p>
                        </button>
                    ))}
                </div>

                {/* Dynamic config fields for the selected provider */}
                {activeProvider.configFields.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {activeProvider.configFields.map((field) => (
                            <div key={field.key} className="space-y-2">
                                <label className="text-[10px] font-black uppercase tracking-[0.2em] text-primary ml-1">{field.label}</label>
                                <input
                                    type={field.secret ? 'password' : 'text'}
                                    placeholder={field.placeholder}
                                    className="glass-input h-12 bg-[#030612]/40 text-sm"
                                    value={memSettings.memoryProviderConfig[field.key] ?? ''}
                                    onChange={(e) => setMemSettings((s) => ({
                                        ...s,
                                        memoryProviderConfig: { ...s.memoryProviderConfig, [field.key]: e.target.value },
                                    }))}
                                />
                            </div>
                        ))}
                    </div>
                )}

                <div className="flex items-center gap-4">
                    <button
                        onClick={handleSaveMem}
                        disabled={memSaving}
                        className="h-12 px-8 btn-luxury bg-primary text-black font-black uppercase tracking-widest text-xs flex items-center gap-2"
                    >
                        {memSaving
                            ? <div className="w-4 h-4 border-2 border-black/20 border-t-black rounded-full animate-spin" />
                            : memSaved
                                ? <><Check className="w-4 h-4" /> Saved</>
                                : <><Save className="w-4 h-4" /> Save Backend</>}
                    </button>
                    {memError && <span className="text-rose-400 text-[10px] font-bold uppercase tracking-widest">{memError}</span>}
                    {memSaved && <span className="text-emerald-400 text-[10px] font-bold uppercase tracking-widest">Memory backend updated</span>}
                </div>
            </div>

            {/* Context Compression */}
            <div className="glass-card p-10 bg-white/[0.015] border-white/[0.05] space-y-8">
                <div>
                    <div className="text-[10px] font-black uppercase tracking-[0.25em] text-primary mb-1 flex items-center gap-2">
                        <Layers className="w-3 h-3" />
                        Context Compression
                    </div>
                    <div className="text-sm text-slate-400 font-medium">
                        When the agent conversation history exceeds the threshold, an auxiliary model summarises
                        the middle turns — preserving the head prompt and last 4 turns.
                        The primary Claude prompt-cache key is never modified.
                    </div>
                </div>

                {/* Compressor selector cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {COMPRESSION_COMPRESSORS.map((c) => (
                        <button
                            key={c.key}
                            onClick={() => setCompSettings((s) => ({
                                ...s,
                                compressor: c.key,
                                config: c.key === s.compressor ? s.config : {},
                            }))}
                            className={cn(
                                'text-left p-5 rounded-2xl border transition-all space-y-2',
                                compSettings.compressor === c.key
                                    ? 'bg-primary/10 border-primary/40 text-white'
                                    : 'bg-white/[0.02] border-white/[0.06] text-slate-400 hover:border-white/20',
                            )}
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-[10px] font-black uppercase tracking-widest">{c.label}</span>
                                {compSettings.compressor === c.key && <Check className="w-3.5 h-3.5 text-primary" />}
                            </div>
                            <p className="text-[11px] leading-relaxed opacity-70">{c.description}</p>
                        </button>
                    ))}
                </div>

                {/* Threshold slider — shown only when a compressor is active */}
                {compSettings.compressor !== 'none' && (
                    <div className="space-y-4">
                        <div className="flex items-center justify-between">
                            <label className="text-[10px] font-black uppercase tracking-[0.25em] text-primary">
                                Compression Threshold
                            </label>
                            <span className="text-2xl font-extrabold text-white tabular-nums">
                                {Math.round(compSettings.threshold * 100)}%
                            </span>
                        </div>
                        <input
                            type="range"
                            min={50}
                            max={95}
                            step={5}
                            value={Math.round(compSettings.threshold * 100)}
                            onChange={(e) => setCompSettings((s) => ({ ...s, threshold: Number(e.target.value) / 100 }))}
                            className="w-full accent-primary h-2 rounded-full cursor-pointer"
                        />
                        <div className="flex justify-between text-[9px] font-bold text-slate-600 uppercase tracking-widest px-0.5">
                            <span>50% (aggressive)</span>
                            <span className="text-slate-500">% of history token budget that triggers summarisation</span>
                            <span>95% (conservative)</span>
                        </div>
                    </div>
                )}

                {/* Dynamic config fields for the selected compressor */}
                {activeCompressor.configFields.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {activeCompressor.configFields.map((field) => (
                            <div key={field.key} className="space-y-2">
                                <label className="text-[10px] font-black uppercase tracking-[0.2em] text-primary ml-1">
                                    {field.label}
                                </label>
                                <input
                                    type={field.secret ? 'password' : 'text'}
                                    placeholder={field.placeholder}
                                    className="glass-input h-12 bg-[#030612]/40 text-sm"
                                    value={compSettings.config[field.key] ?? ''}
                                    onChange={(e) => setCompSettings((s) => ({
                                        ...s,
                                        config: { ...s.config, [field.key]: e.target.value },
                                    }))}
                                />
                            </div>
                        ))}
                    </div>
                )}

                <div className="flex items-center gap-4">
                    <button
                        onClick={handleSaveComp}
                        disabled={compSaving}
                        className="h-12 px-8 btn-luxury bg-primary text-black font-black uppercase tracking-widest text-xs flex items-center gap-2"
                    >
                        {compSaving
                            ? <div className="w-4 h-4 border-2 border-black/20 border-t-black rounded-full animate-spin" />
                            : compSaved
                                ? <><Check className="w-4 h-4" /> Saved</>
                                : <><Save className="w-4 h-4" /> Save Compression</>}
                    </button>
                    {compError && <span className="text-rose-400 text-[10px] font-bold uppercase tracking-widest">{compError}</span>}
                    {compSaved && <span className="text-emerald-400 text-[10px] font-bold uppercase tracking-widest">Compression settings updated</span>}
                </div>
            </div>
        </div>
    );
};

// ── Usage Analytics Panel ─────────────────────────────────────────────────────

interface UsageTotals {
    runs: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    estimatedCost: number;
    avgLatencyMs: number;
}
interface UsageByModel {
    model: string;
    provider: string;
    runs: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    estimatedCost: number;
}
interface PricingRow {
    prefix: string;
    inputPerMTok: number;
    outputPerMTok: number;
}
interface EvidenceRecord {
    id: string;
    taskId?: string;
    taskTitle?: string;
    sessionKey?: string;
    agentRole?: string;
    imageUrl?: string;
    description?: string;
    hash?: string;
    timestamp: string;
}

const fmt = (n: number, decimals = 2) => n.toFixed(decimals);
const fmtCost = (n: number) => `$${n.toFixed(4)}`;
const fmtTokens = (n: number) => n >= 1_000_000 ? `${(n/1_000_000).toFixed(2)}M` : n >= 1_000 ? `${(n/1_000).toFixed(1)}K` : String(n);

const UsageAnalyticsPanel: React.FC = () => {
    const [days, setDays] = useState(7);
    const [totals, setTotals] = useState<UsageTotals | null>(null);
    const [byModel, setByModel] = useState<UsageByModel[]>([]);
    const [pricingTable, setPricingTable] = useState<PricingRow[]>([]);
    const [evidence, setEvidence] = useState<EvidenceRecord[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [showPricing, setShowPricing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        setIsLoading(true);
        setError(null);
        Promise.all([
            api.get(`/admin/usage?days=${days}`),
            api.get('/admin/evidence?limit=20'),
        ]).then(([usageRes, evidenceRes]) => {
            const d = usageRes.data?.data;
            setTotals(d?.totals ?? null);
            setByModel(d?.byModel ?? []);
            setPricingTable(d?.pricingTable ?? []);
            setEvidence(evidenceRes.data?.data?.records ?? []);
        }).catch((err) => {
            setError(err.response?.data?.message || 'Failed to load analytics');
        }).finally(() => setIsLoading(false));
    }, [days]);

    if (isLoading) {
        return (
            <div className="flex items-center justify-center py-32">
                <div className="w-10 h-10 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
            </div>
        );
    }

    if (error) {
        return (
            <div className="rounded-3xl border border-rose-500/20 bg-rose-500/5 p-8 text-center text-rose-400 text-sm">
                {error}
            </div>
        );
    }

    return (
        <div className="space-y-10">
            <div className="flex items-end justify-between">
                <div className="space-y-4">
                    <h1 className="text-6xl font-extrabold font-outfit tracking-tighter uppercase">
                        Usage <span className="text-luxury-gradient">Analytics.</span>
                    </h1>
                    <p className="text-slate-400 text-lg font-medium tracking-wide">
                        Provider token consumption, cost attribution, and evidence trail.
                    </p>
                </div>
                <div className="flex gap-1 bg-white/[0.03] p-1 rounded-2xl border border-white/[0.05]">
                    {[3, 7, 14, 30].map((d) => (
                        <button
                            key={d}
                            onClick={() => setDays(d)}
                            className={cn(
                                'px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all',
                                days === d ? 'bg-primary text-black' : 'text-slate-500 hover:text-slate-300',
                            )}
                        >
                            {d}d
                        </button>
                    ))}
                </div>
            </div>

            {/* Totals grid */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
                {[
                    { icon: <Zap className="w-4 h-4" />, label: 'Agent Runs', value: String(totals?.runs ?? 0), color: 'text-primary' },
                    { icon: <BarChart2 className="w-4 h-4" />, label: 'Total Tokens', value: fmtTokens(totals?.totalTokens ?? 0), color: 'text-slate-100' },
                    { icon: <BarChart2 className="w-4 h-4" />, label: 'Input Tokens', value: fmtTokens(totals?.promptTokens ?? 0), color: 'text-slate-300' },
                    { icon: <BarChart2 className="w-4 h-4" />, label: 'Output Tokens', value: fmtTokens(totals?.completionTokens ?? 0), color: 'text-slate-300' },
                    { icon: <DollarSign className="w-4 h-4" />, label: 'Est. Cost', value: fmtCost(totals?.estimatedCost ?? 0), color: 'text-amber-300' },
                    { icon: <Clock className="w-4 h-4" />, label: 'Avg Latency', value: `${totals?.avgLatencyMs ?? 0}ms`, color: 'text-emerald-300' },
                ].map((stat) => (
                    <div key={stat.label} className="rounded-3xl border border-white/[0.08] bg-white/[0.025] p-5">
                        <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.22em] text-slate-500">
                            {stat.icon}
                            {stat.label}
                        </div>
                        <div className={`mt-3 text-2xl font-bold ${stat.color}`}>{stat.value}</div>
                    </div>
                ))}
            </div>

            {/* Per-model breakdown */}
            <div className="glass-card p-6 bg-white/[0.02] border-white/[0.06] space-y-5">
                <div className="flex items-center gap-3">
                    <Cpu className="w-4 h-4 text-primary" />
                    <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">Per-Model Breakdown</div>
                </div>
                {byModel.length === 0 ? (
                    <div className="py-12 text-center text-[10px] font-black uppercase tracking-[0.3em] text-slate-600">
                        No usage recorded in this period.
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                            <thead>
                                <tr className="border-b border-white/[0.06] text-[9px] font-black uppercase tracking-[0.22em] text-slate-500">
                                    <th className="text-left pb-3 pr-4">Model</th>
                                    <th className="text-left pb-3 pr-4">Provider</th>
                                    <th className="text-right pb-3 pr-4">Runs</th>
                                    <th className="text-right pb-3 pr-4">Input Tokens</th>
                                    <th className="text-right pb-3 pr-4">Output Tokens</th>
                                    <th className="text-right pb-3">Est. Cost</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-white/[0.04]">
                                {byModel.map((row) => (
                                    <tr key={`${row.provider}:${row.model}`}>
                                        <td className="py-3 pr-4 font-mono font-bold text-slate-200">{row.model}</td>
                                        <td className="py-3 pr-4 text-slate-400 uppercase tracking-widest">{row.provider}</td>
                                        <td className="py-3 pr-4 text-right text-slate-300">{row.runs}</td>
                                        <td className="py-3 pr-4 text-right text-slate-300">{fmtTokens(row.promptTokens)}</td>
                                        <td className="py-3 pr-4 text-right text-slate-300">{fmtTokens(row.completionTokens)}</td>
                                        <td className="py-3 text-right font-bold text-amber-300">{fmtCost(row.estimatedCost)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Pricing table toggle */}
            <div className="glass-card p-6 bg-white/[0.02] border-white/[0.06] space-y-4">
                <button
                    onClick={() => setShowPricing((v) => !v)}
                    className="flex items-center gap-3 w-full"
                >
                    <DollarSign className="w-4 h-4 text-amber-300" />
                    <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">
                        Configurable Pricing Table
                    </div>
                    <ChevronDown className={cn('w-4 h-4 text-slate-500 ml-auto transition-transform', showPricing ? 'rotate-180' : '')} />
                </button>
                {showPricing && (
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                            <thead>
                                <tr className="border-b border-white/[0.06] text-[9px] font-black uppercase tracking-[0.22em] text-slate-500">
                                    <th className="text-left pb-3 pr-6">Model Prefix</th>
                                    <th className="text-right pb-3 pr-6">Input ($/MTok)</th>
                                    <th className="text-right pb-3">Output ($/MTok)</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-white/[0.03]">
                                {pricingTable.map((row) => (
                                    <tr key={row.prefix}>
                                        <td className="py-2.5 pr-6 font-mono text-slate-300">{row.prefix}</td>
                                        <td className="py-2.5 pr-6 text-right text-slate-400">${fmt(row.inputPerMTok, 4)}</td>
                                        <td className="py-2.5 text-right text-slate-400">${fmt(row.outputPerMTok, 4)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        <p className="mt-4 text-[10px] text-slate-600 font-medium">
                            Rates are matched by longest model-ID prefix. To override, update MODEL_PRICING in
                            server/src/services/provider-usage.service.ts.
                        </p>
                    </div>
                )}
            </div>

            {/* Evidence records */}
            <div className="glass-card p-6 bg-white/[0.02] border-white/[0.06] space-y-5">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <Image className="w-4 h-4 text-sky-400" />
                        <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">Evidence Records</div>
                    </div>
                    <div className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-600">
                        {evidence.length} recent
                    </div>
                </div>
                {evidence.length === 0 ? (
                    <div className="py-12 text-center text-[10px] font-black uppercase tracking-[0.3em] text-slate-600">
                        No evidence submitted yet.
                    </div>
                ) : (
                    <div className="space-y-3">
                        {evidence.map((rec) => (
                            <div key={rec.id} className="rounded-2xl border border-sky-500/10 bg-sky-500/5 p-4 flex flex-wrap gap-4">
                                <div className="flex-1 min-w-0">
                                    <div className="text-sm font-bold text-slate-200 truncate">
                                        {rec.description || 'Visual evidence'}
                                    </div>
                                    <div className="mt-1 flex flex-wrap gap-3 text-[10px] text-slate-500">
                                        {rec.taskTitle && <span>{rec.taskTitle}</span>}
                                        {rec.agentRole && (
                                            <span className="uppercase tracking-widest">{rec.agentRole}</span>
                                        )}
                                        <span>{new Date(rec.timestamp).toLocaleString()}</span>
                                    </div>
                                    {rec.hash && (
                                        <div className="mt-2 font-mono text-[9px] text-slate-600 truncate">
                                            SHA: {rec.hash}
                                        </div>
                                    )}
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                                    {rec.imageUrl && (
                                        <a
                                            href={rec.imageUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-[10px] font-black uppercase tracking-[0.2em] text-sky-400 hover:underline"
                                        >
                                            View
                                        </a>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

// ── Hub Status Widget (Tenant Admin) ─────────────────────────────────────────

interface HubStatus {
    tier: 'TRIAL' | 'TRIAL_EXPIRED' | 'PRO';
    plan: string;
    status: string;
    humanUserCount: number;
    totalSeats: number;
    trialDaysLeft: number | null;
    trialExpiresAt: string | null;
    periodEnd: string | null;
}

const fmtDate = (d: string) =>
    new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

const HubStatusWidget: React.FC = () => {
    const [sub, setSub] = useState<HubStatus | null>(null);
    const [showUpgrade, setShowUpgrade] = useState(false);
    useEffect(() => {
        api.get('/subscriptions/status').then(r => setSub(r.data.data)).catch(() => {});
    }, []);
    if (!sub) return null;

    const isPro      = sub.tier === 'PRO';
    const isExpired  = sub.tier === 'TRIAL_EXPIRED';
    const pct        = sub.totalSeats > 0 ? Math.round((sub.humanUserCount / sub.totalSeats) * 100) : 0;
    const isFull     = sub.humanUserCount >= sub.totalSeats;

    const tierBadge = isPro
        ? <span className="text-[9px] font-black uppercase tracking-[0.22em] px-2 py-1 rounded-lg bg-primary/15 text-primary border border-primary/25">ACTIVE · expires {sub.periodEnd ? fmtDate(sub.periodEnd) : '—'}</span>
        : isExpired
            ? <span className="text-[9px] font-black uppercase tracking-[0.22em] px-2 py-1 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/25">TRIAL EXPIRED</span>
            : <span className="text-[9px] font-black uppercase tracking-[0.22em] px-2 py-1 rounded-lg bg-amber-500/15 text-amber-400 border border-amber-500/25">TRIAL · {sub.trialDaysLeft ?? 0} days left</span>;

    return (
        <>
        <div className="glass-card p-8 bg-white/[0.02] space-y-6 max-w-4xl">
            <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                        <ShieldCheck className="w-5 h-5 text-primary" />
                    </div>
                    <div>
                        <div className="text-sm font-black uppercase tracking-widest text-white">Hub Subscription</div>
                        <div className="text-xs text-slate-500 font-medium mt-0.5">{tierBadge}</div>
                    </div>
                </div>
                <button
                    onClick={() => setShowUpgrade(true)}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl btn-luxury text-[10px] font-black uppercase tracking-[0.18em] shrink-0"
                >
                    <CreditCard className="w-3.5 h-3.5" />
                    {isPro ? 'Renew / Upgrade' : 'Subscribe'}
                </button>
            </div>

            <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-slate-500 uppercase tracking-widest text-[9px]">Seat Usage</span>
                    <span className={isFull ? 'text-rose-400' : 'text-slate-300'}>
                        {sub.humanUserCount} / {sub.totalSeats}
                    </span>
                </div>
                <div className="h-2 rounded-full bg-white/[0.05] overflow-hidden">
                    <div
                        className={`h-full rounded-full transition-all ${isFull ? 'bg-rose-500' : pct >= 80 ? 'bg-amber-500' : 'bg-primary'}`}
                        style={{ width: `${Math.min(pct, 100)}%` }}
                    />
                </div>
                {isFull && (
                    <p className="text-rose-400 text-xs flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Hub is at capacity. Subscribe for more seats.
                    </p>
                )}
                {isExpired && (
                    <p className="text-amber-400 text-xs flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Trial ended — agentic features are locked. Subscribe to restore access.
                    </p>
                )}
            </div>
        </div>
        <UpgradeModal
            isOpen={showUpgrade}
            onClose={() => setShowUpgrade(false)}
            onSuccess={() => { setShowUpgrade(false); api.get('/subscriptions/status').then(r => setSub(r.data.data)).catch(() => {}); }}
            orgId=""
            currentCount={sub.humanUserCount}
            limit={sub.totalSeats}
        />
        </>
    );
};

// ── Main AdminPage ────────────────────────────────────────────────────────────

const AdminPage: React.FC = () => {
    const { user, activeOrgId } = useAuthStore();
    const location = useLocation();
    const isSovereign = user?.role === 'SOVEREIGN_ADMIN';
    const [view, setView] = useState<'organizations' | 'licenses' | 'personas' | 'users' | 'ai-personas' | 'setup' | 'loop' | 'usage' | 'subscription' | 'holidays'>('organizations');

    useEffect(() => {
        const params = new URLSearchParams(location.search);
        const viewParam = params.get('view');
        const isSov = user?.role === 'SOVEREIGN_ADMIN';
        if (viewParam === 'personas') {
            setView('personas');
        } else if (viewParam === 'ai-personas') {
            setView('ai-personas');
        } else if (viewParam === 'users') {
            setView('users');
        } else if (viewParam === 'setup') {
            setView('setup');
        } else if (viewParam === 'loop') {
            setView('loop');
        } else if (viewParam === 'usage') {
            setView('usage');
        } else if (viewParam === 'organizations') {
            setView('organizations');
        } else if (viewParam === 'licenses') {
            setView('licenses');
        } else if (viewParam === 'subscription') {
            setView('subscription');
        } else if (viewParam === 'holidays') {
            setView('holidays');
        } else {
            // Tenant admin defaults to Master Setup; Sovereign Admin defaults to Organizations
            setView(isSov ? 'organizations' : 'setup');
        }
    }, [location.search, user?.role]);

    const [organizations, setOrganizations] = useState<Org[]>([]);
    const [isCreatingOrg, setIsCreatingOrg] = useState(false);
    const [providerMetadata, setProviderMetadata] = useState<AgentProviderMetadata[]>([]);
    const [createdHub, setCreatedHub] = useState<{ name: string; credentials: HubCredential[] } | null>(null);
    const [newOrg, setNewOrg] = useState({
        name: '',
        domain: '',
        fiscalYear: '2026-27',
        fiscalYearStart: '2026-04-01',
        fiscalYearEnd: '2027-03-31',
        providerKind: '',
        providerModel: '',
        providerBaseUrl: '',
        providerAuthReference: '',
        providerSecretValue: '',
    });
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // ── Edit org state ────────────────────────────────────────────────────────
    const [editingOrgId, setEditingOrgId] = useState<string | null>(null);
    const [editForm, setEditForm] = useState({
        name: '',
        domain: '',
        fiscalYear: '',
        fiscalYearStart: '',
        fiscalYearEnd: '',
        providerKind: '',
        providerModel: '',
        providerBaseUrl: '',
        providerAuthReference: '',
        providerSecretValue: '',
    });
    const [isEditLoading, setIsEditLoading] = useState(false);
    const [editError, setEditError] = useState<string | null>(null);
    const [editSuccess, setEditSuccess] = useState(false);
    const [savedProviders, setSavedProviders] = useState<AgentProviderConfig[]>([]);

    // ── Tenant Admin — org info edit state ────────────────────────────────────
    const [orgInfoForm, setOrgInfoForm] = useState({ name: '', domain: '', fiscalYear: '', fiscalYearStart: '', fiscalYearEnd: '' });
    const [orgInfoLoading, setOrgInfoLoading] = useState(false);
    const [orgInfoError, setOrgInfoError] = useState<string | null>(null);
    const [orgInfoSuccess, setOrgInfoSuccess] = useState(false);

    // ── Tenant Admin — registration policy state ──────────────────────────────
    const [regPolicy, setRegPolicy] = useState({ allowSelfSignup: false, allowedEmailDomains: [] as string[], requireDomainMatch: false });
    const [regPolicyLoading, setRegPolicyLoading] = useState(false);
    const [regPolicySuccess, setRegPolicySuccess] = useState(false);
    const [regDomainInput, setRegDomainInput] = useState('');
    const COMMON_EMAIL_DOMAINS = ['*.gmail.com', '*.outlook.com', '*.icloud.com', '*.yahoo.com', '*.hotmail.com'];

    // ── Tenant Admin — risk module state ───────────────────────────────────────
    const [riskEnabled, setRiskEnabled] = useState(false);
    const [riskLoading, setRiskLoading] = useState(false);
    const [riskSuccess, setRiskSuccess] = useState(false);

    const openEditPanel = (org: Org) => {
        setEditingOrgId(org.id);
        setEditError(null);
        setEditSuccess(false);
        setEditForm((f) => ({
            ...f,
            name: org.name,
            domain: org.domain || '',
            fiscalYear: org.fiscalYear || '',
            fiscalYearStart: org.fiscalYearStart ? new Date(org.fiscalYearStart).toISOString().split('T')[0] : '',
            fiscalYearEnd: org.fiscalYearEnd ? new Date(org.fiscalYearEnd).toISOString().split('T')[0] : '',
        }));
    };

    const handleUpdateOrg = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingOrgId) return;
        setIsEditLoading(true);
        setEditError(null);
        setEditSuccess(false);
        try {
            await api.patch(`/organizations/${editingOrgId}`, {
                name: editForm.name,
                domain: editForm.domain,
                fiscalYear: editForm.fiscalYear,
                fiscalYearStart: editForm.fiscalYearStart,
                fiscalYearEnd: editForm.fiscalYearEnd,
            });
            setEditSuccess(true);
            fetchOrganizations();
            setTimeout(() => setEditSuccess(false), 3000);
        } catch (err: any) {
            setEditError(err.response?.data?.message || 'Update failed');
        } finally {
            setIsEditLoading(false);
        }
    };

    const fetchOrganizations = async () => {
        try {
            const response = await api.get('/organizations');
            setOrganizations(response.data.data);
        } catch (err) {
            console.error('Failed to fetch clusters');
        }
    };

    useEffect(() => {
        fetchOrganizations();
    }, []);

    useEffect(() => {
        api.get('/admin/agent-providers/metadata').then((res) => {
            const metadata: AgentProviderMetadata[] = res.data?.data || [];
            setProviderMetadata(metadata);
            const first = metadata[0];
            if (!first) return;
            setNewOrg((current) => current.providerKind ? current : {
                ...current,
                providerKind: first.key,
                providerModel: first.defaultModel,
                providerBaseUrl: first.defaultBaseUrl,
                providerAuthReference: first.defaultSecretReference,
            });
            setEditForm((current) => current.providerKind ? current : {
                ...current,
                providerKind: first.key,
                providerModel: first.defaultModel,
                providerBaseUrl: first.defaultBaseUrl,
                providerAuthReference: first.defaultSecretReference,
            });
        }).catch(() => {
            setError('Provider metadata could not be loaded.');
        });
    }, []);

    // Auto-load registration policy for tenant ADMIN
    useEffect(() => {
        if (isSovereign || view !== 'setup') return;
        const orgId = organizations[0]?.id || user?.orgId;
        if (!orgId) return;
        setRegPolicyLoading(true);
        api.get(`/organizations/${orgId}/registration-policy`)
            .then((res) => setRegPolicy(res.data.data))
            .catch(() => {})
            .finally(() => setRegPolicyLoading(false));
    }, [view, isSovereign, organizations, user?.orgId]);

    // Auto-load risk module flag for tenant ADMIN
    useEffect(() => {
        if (isSovereign || view !== 'setup') return;
        const orgId = organizations[0]?.id || user?.orgId;
        if (!orgId) return;
        setRiskLoading(true);
        api.get(`/organizations/${orgId}/risk-policy`)
            .then((res) => setRiskEnabled(Boolean(res.data.data.enabled)))
            .catch(() => {})
            .finally(() => setRiskLoading(false));
    }, [view, isSovereign, organizations, user?.orgId]);

    // Auto-load provider config for tenant ADMIN when they land on Master Setup
    useEffect(() => {
        if (isSovereign || view !== 'setup') return;
        api.get('/admin/agent-providers').then((res) => {
            const providers: AgentProviderConfig[] = res.data?.data || [];
            setSavedProviders(providers);
            const first = providers[0];
            if (first) {
                const metadata = providerMetadata.find((provider) => provider.key === first.providerKey);
                setEditForm((f) => ({
                    ...f,
                    providerKind: first.providerKey,
                    providerModel: first.model || metadata?.defaultModel || '',
                    providerBaseUrl: first.settings?.baseUrl || metadata?.defaultBaseUrl || '',
                    providerAuthReference: first.secretReference || metadata?.defaultSecretReference || '',
                }));
            }
        }).catch(() => {});
    }, [view, isSovereign, providerMetadata]);

    const handleSaveProviderConfig = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsEditLoading(true);
        setEditError(null);
        setEditSuccess(false);
        try {
            await api.put('/admin/agent-providers', {
                providerKey: editForm.providerKind,
                model: editForm.providerModel,
                enabled: true,
                settings: editForm.providerBaseUrl.trim() ? { baseUrl: editForm.providerBaseUrl.trim() } : {},
                secretReference: editForm.providerAuthReference,
                secretValue: editForm.providerSecretValue || undefined,
            });
            setEditSuccess(true);
            setEditForm((f) => ({ ...f, providerSecretValue: '' }));
            setTimeout(() => setEditSuccess(false), 3000);
            const refreshed = await api.get('/admin/agent-providers');
            setSavedProviders(refreshed.data?.data || []);
        } catch (err: any) {
            setEditError(err.response?.data?.message || 'Failed to save provider config');
        } finally {
            setIsEditLoading(false);
        }
    };

    const handleCreateOrg = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        setError(null);
        try {
            const res = await api.post('/organizations', newOrg);
            const credentials: HubCredential[] = res.data.data.defaults.newCredentials;
            setCreatedHub(credentials.length > 0 ? { name: newOrg.name, credentials } : null);
            setIsCreatingOrg(false);
            const firstProvider = providerMetadata[0];
            setNewOrg({
                name: '',
                domain: '',
                fiscalYear: '2026-27',
                fiscalYearStart: '2026-04-01',
                fiscalYearEnd: '2027-03-31',
                providerKind: firstProvider?.key || '',
                providerModel: firstProvider?.defaultModel || '',
                providerBaseUrl: firstProvider?.defaultBaseUrl || '',
                providerAuthReference: firstProvider?.defaultSecretReference || '',
                providerSecretValue: '',
            });
            fetchOrganizations();
        } catch (err: any) {
            setError(err.response?.data?.message || 'Cluster initialization failed');
        } finally {
            setIsLoading(false);
        }
    };

    // Populate org info form for tenant admin when their org loads
    useEffect(() => {
        if (isSovereign || organizations.length === 0) return;
        const org = organizations[0];
        setOrgInfoForm({
            name: org.name,
            domain: org.domain || '',
            fiscalYear: org.fiscalYear || '',
            fiscalYearStart: org.fiscalYearStart ? new Date(org.fiscalYearStart).toISOString().split('T')[0] : '',
            fiscalYearEnd: org.fiscalYearEnd ? new Date(org.fiscalYearEnd).toISOString().split('T')[0] : '',
        });
    }, [organizations, isSovereign]);

    const handleUpdateOwnOrg = async (e: React.FormEvent) => {
        e.preventDefault();
        const orgId = organizations[0]?.id;
        if (!orgId) return;
        setOrgInfoLoading(true);
        setOrgInfoError(null);
        setOrgInfoSuccess(false);
        try {
            await api.patch(`/organizations/${orgId}`, orgInfoForm);
            setOrgInfoSuccess(true);
            fetchOrganizations();
            setTimeout(() => setOrgInfoSuccess(false), 3000);
        } catch (err: any) {
            setOrgInfoError(err.response?.data?.message || 'Update failed');
        } finally {
            setOrgInfoLoading(false);
        }
    };

    const handleSaveRegPolicy = async () => {
        const orgId = organizations[0]?.id || user?.orgId;
        if (!orgId) return;
        setRegPolicyLoading(true);
        try {
            const res = await api.patch(`/organizations/${orgId}/registration-policy`, regPolicy);
            setRegPolicy(res.data.data);
            setRegPolicySuccess(true);
            setTimeout(() => setRegPolicySuccess(false), 3000);
        } catch {
            // silent
        } finally {
            setRegPolicyLoading(false);
        }
    };

    const handleToggleRisk = async () => {
        const orgId = organizations[0]?.id || user?.orgId;
        if (!orgId) return;
        const next = !riskEnabled;
        setRiskLoading(true);
        try {
            const res = await api.patch(`/organizations/${orgId}/risk-policy`, { enabled: next });
            setRiskEnabled(Boolean(res.data.data.enabled));
            resetRiskModuleProbeCache();
            setRiskSuccess(true);
            setTimeout(() => setRiskSuccess(false), 3000);
        } catch {
            // silent
        } finally {
            setRiskLoading(false);
        }
    };

    const addRegDomain = (domain: string) => {
        const trimmed = domain.trim().toLowerCase();
        if (!trimmed || regPolicy.allowedEmailDomains.includes(trimmed)) return;
        setRegPolicy(p => ({ ...p, allowedEmailDomains: [...p.allowedEmailDomains, trimmed] }));
        setRegDomainInput('');
    };

    const removeRegDomain = (domain: string) => {
        setRegPolicy(p => ({ ...p, allowedEmailDomains: p.allowedEmailDomains.filter(d => d !== domain) }));
    };

    const navigate = useNavigate();

    return (
        <Layout>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 pt-4 sm:p-6 lg:p-12 space-y-10">
                {/* NAV TABS */}
                <div className="flex gap-1 bg-white/[0.03] p-1.5 rounded-2xl w-fit border border-white/[0.05]">
                    {/* Sovereign Admin tabs */}
                    {isSovereign && (
                        <>
                            <button
                                onClick={() => navigate('/admin?view=organizations')}
                                className={cn(
                                    "px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                                    view === 'organizations' ? "bg-primary text-black" : "text-slate-500 hover:text-slate-300"
                                )}
                            >
                                <Building className="w-3.5 h-3.5" />
                                Hubs
                            </button>
                            <button
                                onClick={() => navigate('/admin?view=licenses')}
                                className={cn(
                                    "px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                                    view === 'licenses' ? "bg-primary text-black" : "text-slate-500 hover:text-slate-300"
                                )}
                            >
                                <ShieldCheck className="w-3.5 h-3.5" />
                                Licensing
                            </button>
                            <button
                                onClick={() => navigate('/admin?view=holidays')}
                                className={cn(
                                    "px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                                    view === 'holidays' ? "bg-primary text-black" : "text-slate-500 hover:text-slate-300"
                                )}
                            >
                                <CalendarDays className="w-3.5 h-3.5" />
                                Holidays
                            </button>
                            <button
                                onClick={() => navigate('/admin?view=setup')}
                                className={cn(
                                    "px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                                    view === 'setup' ? "bg-primary text-black" : "text-slate-500 hover:text-slate-300"
                                )}
                            >
                                <Settings className="w-3.5 h-3.5" />
                                Master Setup
                            </button>
                        </>
                    )}
                    {/* Tenant Admin tabs */}
                    {!isSovereign && (
                        <>
                            <button
                                onClick={() => navigate('/admin?view=personas')}
                                className={cn(
                                    "px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                                    (view === 'personas' || view === 'users' || view === 'ai-personas') ? "bg-primary text-black" : "text-slate-500 hover:text-slate-300"
                                )}
                            >
                                <Users className="w-3.5 h-3.5" />
                                Personas
                            </button>
                            <button
                                onClick={() => navigate('/admin?view=loop')}
                                className={cn(
                                    "px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                                    view === 'loop' ? "bg-primary text-black" : "text-slate-500 hover:text-slate-300"
                                )}
                            >
                                <RefreshCw className="w-3.5 h-3.5" />
                                Loop Policy
                            </button>
                            <button
                                onClick={() => navigate('/admin?view=usage')}
                                className={cn(
                                    "px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                                    view === 'usage' ? "bg-primary text-black" : "text-slate-500 hover:text-slate-300"
                                )}
                            >
                                <BarChart2 className="w-3.5 h-3.5" />
                                Usage &amp; Cost
                            </button>
                            {!isSovereign && (
                                <button
                                    onClick={() => navigate('/admin?view=subscription')}
                                    className={cn(
                                        "px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                                        view === 'subscription' ? "bg-primary text-black" : "text-slate-500 hover:text-slate-300"
                                    )}
                                >
                                    <CreditCard className="w-3.5 h-3.5" />
                                    Subscription
                                </button>
                            )}
                            <button
                                onClick={() => navigate('/admin?view=holidays')}
                                className={cn(
                                    "px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                                    view === 'holidays' ? "bg-primary text-black" : "text-slate-500 hover:text-slate-300"
                                )}
                            >
                                <CalendarDays className="w-3.5 h-3.5" />
                                Holidays
                            </button>
                            <button
                                onClick={() => navigate('/admin?view=setup')}
                                className={cn(
                                    "px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                                    view === 'setup' ? "bg-primary text-black" : "text-slate-500 hover:text-slate-300"
                                )}
                            >
                                <Settings className="w-3.5 h-3.5" />
                                Master Setup
                            </button>
                        </>
                    )}
                </div>

                {view === 'organizations' ? (
                    <>
                        <div className="flex items-end justify-between">
                            <div className="space-y-4">
                                <h1 className="text-6xl font-extrabold font-outfit tracking-tighter uppercase">
                                    Hub <span className="text-luxury-gradient">Governance.</span>
                                </h1>
                                <p className="text-slate-400 text-lg font-medium tracking-wide">Orchestrate Hubs and sovereign infrastructure.</p>
                            </div>

                            {isSovereign && (!isCreatingOrg ? (
                                <button
                                    onClick={() => setIsCreatingOrg(true)}
                                    className="btn-luxury px-8 h-14 font-black uppercase tracking-widest text-xs flex items-center gap-3"
                                >
                                    <Plus className="w-4 h-4" />
                                    <span>Initialize Hub</span>
                                </button>
                            ) : (
                                <button
                                    onClick={() => setIsCreatingOrg(false)}
                                    className="px-8 h-14 bg-white/[0.03] border border-white/[0.08] rounded-2xl font-black uppercase tracking-widest text-xs flex items-center gap-3 hover:bg-rose-500/10 hover:text-rose-400 transition-all"
                                >
                                    <X className="w-4 h-4" />
                                    <span>Cancel</span>
                                </button>
                            ))}
                        </div>

                        <AnimatePresence>
                            {isCreatingOrg && (
                                <motion.div
                                    initial={{ height: 0, opacity: 0 }}
                                    animate={{ height: 'auto', opacity: 1 }}
                                    exit={{ height: 0, opacity: 0 }}
                                    className="overflow-hidden"
                                >
                                    <div className="glass-card p-10 bg-primary/5 border-primary/20">
                                        <form onSubmit={handleCreateOrg} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-end">
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Hub Name</label>
                                                <input
                                                    required
                                                    type="text"
                                                    placeholder="e.g. Acme Corp"
                                                    className="glass-input h-14 bg-[#030612]/40"
                                                    value={newOrg.name}
                                                    onChange={(e) => setNewOrg({ ...newOrg, name: e.target.value })}
                                                />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Subdomain / Domain</label>
                                                <input
                                                    type="text"
                                                    placeholder="acme.lens.com"
                                                    className="glass-input h-14 bg-[#030612]/40"
                                                    value={newOrg.domain}
                                                    onChange={(e) => setNewOrg({ ...newOrg, domain: e.target.value })}
                                                />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Fiscal Year</label>
                                                <input
                                                    type="text"
                                                    placeholder="2026-27"
                                                    className="glass-input h-14 bg-[#030612]/40"
                                                    value={newOrg.fiscalYear}
                                                    onChange={(e) => setNewOrg({ ...newOrg, fiscalYear: e.target.value })}
                                                />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">FY Start Date</label>
                                                <input
                                                    type="date"
                                                    className="glass-input h-14 bg-[#030612]/40"
                                                    value={newOrg.fiscalYearStart}
                                                    onChange={(e) => setNewOrg({ ...newOrg, fiscalYearStart: e.target.value })}
                                                />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">FY End Date</label>
                                                <input
                                                    type="date"
                                                    className="glass-input h-14 bg-[#030612]/40"
                                                    value={newOrg.fiscalYearEnd}
                                                    onChange={(e) => setNewOrg({ ...newOrg, fiscalYearEnd: e.target.value })}
                                                />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Provider Kind</label>
                                                <select
                                                    className="glass-input h-14 bg-[#030612]/40"
                                                    value={newOrg.providerKind}
                                                    onChange={(e) => {
                                                        const metadata = providerMetadata.find((provider) => provider.key === e.target.value);
                                                        if (!metadata) return;
                                                        setNewOrg({
                                                            ...newOrg,
                                                            providerKind: metadata.key,
                                                            providerModel: metadata.defaultModel,
                                                            providerBaseUrl: metadata.defaultBaseUrl,
                                                            providerAuthReference: metadata.defaultSecretReference,
                                                        });
                                                    }}
                                                >
                                                    {providerMetadata.map(({ key, label }) => (
                                                        <option key={key} value={key}>{label}</option>
                                                    ))}
                                                </select>
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Provider Model</label>
                                                <input
                                                    type="text"
                                                    className="glass-input h-14 bg-[#030612]/40"
                                                    value={newOrg.providerModel}
                                                    onChange={(e) => setNewOrg({ ...newOrg, providerModel: e.target.value })}
                                                />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Provider Base URL</label>
                                                <input
                                                    type="text"
                                                    placeholder="Optional custom provider endpoint"
                                                    className="glass-input h-14 bg-[#030612]/40"
                                                    value={newOrg.providerBaseUrl}
                                                    onChange={(e) => setNewOrg({ ...newOrg, providerBaseUrl: e.target.value })}
                                                />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Vault Alias</label>
                                                <input
                                                    type="text"
                                                    className="glass-input h-14 bg-[#030612]/40"
                                                    value={newOrg.providerAuthReference}
                                                    onChange={(e) => setNewOrg({ ...newOrg, providerAuthReference: e.target.value })}
                                                />
                                            </div>
                                            <div className="space-y-2 lg:col-span-2">
                                                <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Hub Provider API Key</label>
                                                <input
                                                    type="password"
                                                    placeholder="Stored in the Hub vault with AES-256 encryption"
                                                    className="glass-input h-14 bg-[#030612]/40"
                                                    value={newOrg.providerSecretValue}
                                                    onChange={(e) => setNewOrg({ ...newOrg, providerSecretValue: e.target.value })}
                                                />
                                            </div>
                                            <button
                                                disabled={isLoading}
                                                className="h-14 btn-luxury bg-primary text-black font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2"
                                            >
                                                {isLoading ? <div className="w-5 h-5 border-2 border-black/20 border-t-black rounded-full animate-spin" /> : <><Check className="w-4 h-4" /> Create Hub</>}
                                            </button>
                                        </form>
                                        {error && <p className="mt-4 text-rose-400 text-[10px] font-bold uppercase tracking-widest px-2">{error}</p>}
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>

                        {createdHub && (
                            <HubCredentialsPanel
                                key={createdHub.credentials[0].email}
                                hubName={createdHub.name}
                                credentials={createdHub.credentials}
                                onDismiss={() => setCreatedHub(null)}
                            />
                        )}

                        {/* ORGS TABLE */}
                        <div className="glass-card overflow-hidden bg-white/[0.015] border-white/[0.05]">
                            <div className="grid grid-cols-[1fr_1fr_120px_140px_56px] p-6 border-b border-white/[0.05] bg-white/[0.02]">
                                {['Hub Entity', 'Domain', 'Status', 'Creation Date', ''].map(h => (
                                    <div key={h} className="text-[10px] font-black text-slate-500 uppercase tracking-[0.3em]">{h}</div>
                                ))}
                            </div>
                            <div className="max-h-[58vh] overflow-y-auto custom-scrollbar divide-y divide-white/5">
                                {organizations.map((org) => (
                                    <div key={org.id} className={cn(
                                        "grid grid-cols-[1fr_1fr_120px_140px_56px] p-8 hover:bg-white/[0.02] transition-colors group",
                                        editingOrgId === org.id && "bg-primary/[0.04] border-l-2 border-primary"
                                    )}>
                                        <div className="flex items-center gap-4">
                                            <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                                                <Building className="w-5 h-5 text-primary" />
                                            </div>
                                            <span className="font-bold text-slate-200">{org.name}</span>
                                        </div>
                                        <div className="flex items-center text-sm text-slate-500 font-medium">{org.domain || 'N/A'}</div>
                                        <div className="flex items-center">
                                            <span className="px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[9px] font-black uppercase tracking-widest">Active</span>
                                        </div>
                                        <div className="flex items-center text-xs text-slate-600 font-bold">{new Date(org.createdAt).toLocaleDateString()}</div>
                                        <div className="flex items-center justify-end">
                                            {isSovereign && (
                                                <button
                                                    onClick={() => editingOrgId === org.id ? setEditingOrgId(null) : openEditPanel(org)}
                                                    className={cn(
                                                        "w-9 h-9 rounded-xl border flex items-center justify-center transition-all",
                                                        editingOrgId === org.id
                                                            ? "border-primary/40 bg-primary/15 text-primary"
                                                            : "border-white/[0.08] bg-white/[0.03] text-slate-500 opacity-0 group-hover:opacity-100 hover:text-primary hover:border-primary/30"
                                                    )}
                                                    title="Edit Hub settings"
                                                >
                                                    {editingOrgId === org.id ? <ChevronDown className="w-4 h-4" /> : <Pencil className="w-3.5 h-3.5" />}
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* EDIT PANEL — same layout as create form */}
                        <AnimatePresence>
                            {editingOrgId && (
                                <motion.div
                                    initial={{ height: 0, opacity: 0 }}
                                    animate={{ height: 'auto', opacity: 1 }}
                                    exit={{ height: 0, opacity: 0 }}
                                    className="overflow-hidden"
                                >
                                    <div className="glass-card p-10 bg-primary/5 border-primary/20">
                                        <div className="flex items-center justify-between mb-8">
                                            <div>
                                                <div className="text-[10px] font-black uppercase tracking-[0.25em] text-primary mb-1">Edit Hub Settings</div>
                                                <div className="text-lg font-bold text-white">
                                                    {organizations.find(o => o.id === editingOrgId)?.name}
                                                </div>
                                            </div>
                                            <button
                                                onClick={() => setEditingOrgId(null)}
                                                className="px-5 h-10 bg-white/[0.03] border border-white/[0.08] rounded-xl font-black uppercase tracking-widest text-xs flex items-center gap-2 hover:bg-rose-500/10 hover:text-rose-400 transition-all"
                                            >
                                                <X className="w-3.5 h-3.5" /> Close
                                            </button>
                                        </div>

                                        <form onSubmit={handleUpdateOrg} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-end">
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Hub Name</label>
                                                <input
                                                    required
                                                    type="text"
                                                    placeholder="e.g. Acme Corp"
                                                    className="glass-input h-14 bg-[#030612]/40"
                                                    value={editForm.name}
                                                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                                                />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Subdomain / Domain</label>
                                                <input
                                                    type="text"
                                                    placeholder="acme.lens.com"
                                                    className="glass-input h-14 bg-[#030612]/40"
                                                    value={editForm.domain}
                                                    onChange={(e) => setEditForm({ ...editForm, domain: e.target.value })}
                                                />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Fiscal Year</label>
                                                <input
                                                    type="text"
                                                    placeholder="2026-27"
                                                    className="glass-input h-14 bg-[#030612]/40"
                                                    value={editForm.fiscalYear}
                                                    onChange={(e) => setEditForm({ ...editForm, fiscalYear: e.target.value })}
                                                />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">FY Start Date</label>
                                                <input
                                                    type="date"
                                                    className="glass-input h-14 bg-[#030612]/40"
                                                    value={editForm.fiscalYearStart}
                                                    onChange={(e) => setEditForm({ ...editForm, fiscalYearStart: e.target.value })}
                                                />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">FY End Date</label>
                                                <input
                                                    type="date"
                                                    className="glass-input h-14 bg-[#030612]/40"
                                                    value={editForm.fiscalYearEnd}
                                                    onChange={(e) => setEditForm({ ...editForm, fiscalYearEnd: e.target.value })}
                                                />
                                            </div>
                                            <button
                                                type="submit"
                                                disabled={isEditLoading}
                                                className="h-14 btn-luxury bg-primary text-black font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2"
                                            >
                                                {isEditLoading
                                                    ? <div className="w-5 h-5 border-2 border-black/20 border-t-black rounded-full animate-spin" />
                                                    : editSuccess
                                                        ? <><Check className="w-4 h-4" /> Saved</>
                                                        : <><Save className="w-4 h-4" /> Update Hub</>
                                                }
                                            </button>
                                        </form>
                                        {editError && <p className="mt-4 text-rose-400 text-[10px] font-bold uppercase tracking-widest px-2">{editError}</p>}
                                        {editSuccess && <p className="mt-4 text-emerald-400 text-[10px] font-bold uppercase tracking-widest px-2">Hub settings updated successfully.</p>}
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </>
                ) : view === 'licenses' ? (
                    <LicenseManager />
                ) : (view === 'personas' || view === 'users' || view === 'ai-personas') ? (
                    <PersonaHub />
                ) : view === 'loop' ? (
                    <AgentLoopPanel />
                ) : view === 'usage' ? (
                    <UsageAnalyticsPanel />
                ) : view === 'subscription' ? (
                    <SubscriptionPanel />
                ) : view === 'holidays' ? (
                    <HolidayGovernancePanel />
                ) : isSovereign ? (
                    /* Sovereign Admin — fiscal year / infrastructure */
                    organizations.length > 0 ? (
                        <MasterSetup
                            org={organizations.find(o => o.id === (activeOrgId || user?.orgId)) || organizations[0]}
                            onUpdate={fetchOrganizations}
                        />
                    ) : (
                        <div className="flex flex-col items-center justify-center p-20 gap-4">
                            <div className="w-12 h-12 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
                            <span className="text-xs font-black uppercase tracking-[0.3em] text-slate-500">Synchronizing Hubs...</span>
                        </div>
                    )
                ) : (
                    /* Tenant Admin — org info + LLM provider configuration */
                    <div className="space-y-10">
                        {/* Hub Status */}
                        <HubStatusWidget />

                        {/* Org Information */}
                        <div className="flex items-center gap-4">
                            <div className="w-16 h-16 rounded-3xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                                <Building className="w-8 h-8 text-primary" />
                            </div>
                            <div>
                                <h2 className="text-4xl font-extrabold uppercase tracking-tighter">Organisation <span className="text-luxury-gradient">Settings.</span></h2>
                                <p className="text-slate-400 font-medium">Update your organisation name, domain, and fiscal year.</p>
                            </div>
                        </div>
                        <form onSubmit={handleUpdateOwnOrg} className="glass-card p-10 bg-white/[0.02] max-w-4xl">
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-end">
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Hub Name</label>
                                    <input
                                        required
                                        type="text"
                                        placeholder="e.g. Acme Corp"
                                        className="glass-input h-14 bg-[#030612]/40"
                                        value={orgInfoForm.name}
                                        onChange={(e) => setOrgInfoForm({ ...orgInfoForm, name: e.target.value })}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Subdomain / Domain</label>
                                    <input
                                        type="text"
                                        placeholder="acme.lens.com"
                                        className="glass-input h-14 bg-[#030612]/40"
                                        value={orgInfoForm.domain}
                                        onChange={(e) => setOrgInfoForm({ ...orgInfoForm, domain: e.target.value })}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Fiscal Year</label>
                                    <input
                                        type="text"
                                        placeholder="2026-27"
                                        className="glass-input h-14 bg-[#030612]/40"
                                        value={orgInfoForm.fiscalYear}
                                        onChange={(e) => setOrgInfoForm({ ...orgInfoForm, fiscalYear: e.target.value })}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">FY Start Date</label>
                                    <input
                                        type="date"
                                        className="glass-input h-14 bg-[#030612]/40"
                                        value={orgInfoForm.fiscalYearStart}
                                        onChange={(e) => setOrgInfoForm({ ...orgInfoForm, fiscalYearStart: e.target.value })}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">FY End Date</label>
                                    <input
                                        type="date"
                                        className="glass-input h-14 bg-[#030612]/40"
                                        value={orgInfoForm.fiscalYearEnd}
                                        onChange={(e) => setOrgInfoForm({ ...orgInfoForm, fiscalYearEnd: e.target.value })}
                                    />
                                </div>
                                <button
                                    type="submit"
                                    disabled={orgInfoLoading}
                                    className="h-14 btn-luxury bg-primary text-black font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2"
                                >
                                    {orgInfoLoading
                                        ? <div className="w-5 h-5 border-2 border-black/20 border-t-black rounded-full animate-spin" />
                                        : orgInfoSuccess
                                            ? <><Check className="w-4 h-4" /> Saved</>
                                            : <><Save className="w-4 h-4" /> Save Changes</>
                                    }
                                </button>
                            </div>
                            {orgInfoError && <p className="mt-4 text-rose-400 text-[10px] font-bold uppercase tracking-widest">{orgInfoError}</p>}
                            {orgInfoSuccess && <p className="mt-4 text-emerald-400 text-[10px] font-bold uppercase tracking-widest">Organisation settings updated.</p>}
                        </form>

                        {/* Registration Policy */}
                        <div className="flex items-center gap-4">
                            <div className="w-16 h-16 rounded-3xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                                <Users className="w-8 h-8 text-primary" />
                            </div>
                            <div>
                                <h2 className="text-4xl font-extrabold uppercase tracking-tighter">Registration <span className="text-luxury-gradient">Policy.</span></h2>
                                <p className="text-slate-400 font-medium">Control who can self-register and which email domains are permitted.</p>
                            </div>
                        </div>

                        <div className="glass-card p-10 bg-white/[0.02] max-w-4xl space-y-8">
                            {regPolicyLoading && regPolicy.allowedEmailDomains.length === 0 ? (
                                <div className="flex justify-center py-8">
                                    <div className="w-6 h-6 border-2 border-primary/20 border-t-primary rounded-full animate-spin" />
                                </div>
                            ) : (
                                <>
                                    <div className="flex items-center justify-between p-5 rounded-2xl bg-white/[0.02] border border-white/[0.05]">
                                        <div>
                                            <p className="text-sm font-bold text-slate-200">Allow Public Self-Registration</p>
                                            <p className="text-xs text-slate-500 mt-0.5">Org appears in public hub list; anyone matching the domain policy can register.</p>
                                        </div>
                                        <button type="button" onClick={() => setRegPolicy(p => ({ ...p, allowSelfSignup: !p.allowSelfSignup }))} className="flex-shrink-0 ml-4">
                                            {regPolicy.allowSelfSignup ? <ToggleRight className="w-10 h-10 text-primary" /> : <ToggleLeft className="w-10 h-10 text-slate-600" />}
                                        </button>
                                    </div>

                                    <div className="flex items-center justify-between p-5 rounded-2xl bg-white/[0.02] border border-white/[0.05]">
                                        <div>
                                            <p className="text-sm font-bold text-slate-200">Enforce Org Domain Match</p>
                                            <p className="text-xs text-slate-500 mt-0.5">Only emails matching the org domain are accepted. Overrides the allowed list below.</p>
                                        </div>
                                        <button type="button" onClick={() => setRegPolicy(p => ({ ...p, requireDomainMatch: !p.requireDomainMatch }))} className="flex-shrink-0 ml-4">
                                            {regPolicy.requireDomainMatch ? <ToggleRight className="w-10 h-10 text-amber-400" /> : <ToggleLeft className="w-10 h-10 text-slate-600" />}
                                        </button>
                                    </div>

                                    <div className="space-y-4">
                                        <div className="flex items-center gap-2">
                                            <Globe className="w-4 h-4 text-primary" />
                                            <label className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em]">Allowed Email Domains</label>
                                            {regPolicy.allowedEmailDomains.length === 0 && (
                                                <span className="text-[9px] text-emerald-400 font-bold uppercase tracking-widest ml-2">Open (any domain)</span>
                                            )}
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                            {COMMON_EMAIL_DOMAINS.map(d => (
                                                <button key={d} type="button" onClick={() => addRegDomain(d)} disabled={regPolicy.allowedEmailDomains.includes(d)}
                                                    className={cn("px-3 py-1.5 rounded-xl text-[10px] font-bold uppercase tracking-wider border transition-all",
                                                        regPolicy.allowedEmailDomains.includes(d)
                                                            ? "border-primary/30 bg-primary/10 text-primary cursor-default"
                                                            : "border-white/10 bg-white/[0.03] text-slate-400 hover:border-primary/30 hover:text-primary"
                                                    )}>
                                                    {regPolicy.allowedEmailDomains.includes(d) ? <Check className="w-3 h-3 inline mr-1" /> : <Plus className="w-3 h-3 inline mr-1" />}
                                                    {d}
                                                </button>
                                            ))}
                                        </div>
                                        <div className="flex gap-3">
                                            <input type="text" className="glass-input h-12 flex-1 text-sm bg-[#030612]/40" placeholder="*.company.com or company.com"
                                                value={regDomainInput} onChange={e => setRegDomainInput(e.target.value)}
                                                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addRegDomain(regDomainInput); } }} />
                                            <button type="button" onClick={() => addRegDomain(regDomainInput)}
                                                className="h-12 px-5 rounded-xl bg-primary/10 border border-primary/30 text-primary text-xs font-black uppercase tracking-widest hover:bg-primary/20 transition-all">
                                                Add
                                            </button>
                                        </div>
                                        {regPolicy.allowedEmailDomains.length > 0 && (
                                            <div className="flex flex-wrap gap-2 p-4 rounded-2xl bg-white/[0.02] border border-white/[0.05]">
                                                {regPolicy.allowedEmailDomains.map(d => (
                                                    <div key={d} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary/10 border border-primary/20 text-xs font-bold text-primary">
                                                        <Lock className="w-3 h-3 opacity-60" />
                                                        {d}
                                                        <button type="button" onClick={() => removeRegDomain(d)} className="ml-1 hover:text-rose-400 transition-colors">
                                                            <X className="w-3 h-3" />
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                        <p className="text-[9px] text-slate-600 italic px-1">Use <code>*.gmail.com</code> for wildcard subdomains. Leave the list empty to accept any email domain.</p>
                                    </div>

                                    <button type="button" onClick={handleSaveRegPolicy} disabled={regPolicyLoading}
                                        className="h-14 w-full btn-luxury bg-primary text-black font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2">
                                        {regPolicyLoading
                                            ? <div className="w-5 h-5 border-2 border-black/20 border-t-black rounded-full animate-spin" />
                                            : regPolicySuccess
                                                ? <><Check className="w-4 h-4" /> Policy Saved</>
                                                : <><Save className="w-4 h-4" /> Save Registration Policy</>
                                        }
                                    </button>
                                </>
                            )}
                        </div>

                        {/* Risk Module */}
                        <div className="flex items-center gap-4">
                            <div className="w-16 h-16 rounded-3xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                                <ShieldAlert className="w-8 h-8 text-primary" />
                            </div>
                            <div>
                                <h2 className="text-4xl font-extrabold uppercase tracking-tighter">Risk <span className="text-luxury-gradient">Module.</span></h2>
                                <p className="text-slate-400 font-medium">Surface the Risk &amp; Compliance (GRC) workspace in the navbar.</p>
                            </div>
                        </div>

                        <div className="glass-card p-10 bg-white/[0.02] max-w-4xl">
                            <div className="flex items-center justify-between p-5 rounded-2xl bg-white/[0.02] border border-white/[0.05]">
                                <div>
                                    <p className="text-sm font-bold text-slate-200">Enable Risk &amp; Compliance (GRC)</p>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        Surfaces the Risk workspace (register, controls, findings, evidence, frameworks) for Admin and Reviewer roles.
                                        {riskSuccess && <span className="text-emerald-400 font-bold ml-2">Saved.</span>}
                                    </p>
                                </div>
                                <button type="button" onClick={handleToggleRisk} disabled={riskLoading} className="flex-shrink-0 ml-4 disabled:opacity-50">
                                    {riskEnabled ? <ToggleRight className="w-10 h-10 text-primary" /> : <ToggleLeft className="w-10 h-10 text-slate-600" />}
                                </button>
                            </div>
                        </div>

                        <DeviceGovernancePanel />

                        {/* LLM Provider */}
                        <div className="flex items-center gap-4">
                            <div className="w-16 h-16 rounded-3xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                                <Settings className="w-8 h-8 text-primary" />
                            </div>
                            <div>
                                <h2 className="text-4xl font-extrabold uppercase tracking-tighter">Provider <span className="text-luxury-gradient">Configuration.</span></h2>
                                <p className="text-slate-400 font-medium">Configure the AI provider and credentials for your organisation.</p>
                            </div>
                        </div>

                        <form onSubmit={handleSaveProviderConfig} className="glass-card p-10 space-y-6 bg-white/[0.02] max-w-4xl">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Provider Kind</label>
                                    <select
                                        className="glass-input h-14 bg-[#030612]/40"
                                        value={editForm.providerKind}
                                        onChange={(e) => {
                                            const key = e.target.value;
                                            const stored = savedProviders.find((p) => p.providerKey === key);
                                            const metadata = providerMetadata.find((provider) => provider.key === key);
                                            if (!metadata) return;
                                            setEditForm({
                                                ...editForm,
                                                providerKind: key,
                                                providerModel: stored?.model || metadata.defaultModel,
                                                providerBaseUrl: stored?.settings?.baseUrl || metadata.defaultBaseUrl,
                                                providerAuthReference: stored?.secretReference || metadata.defaultSecretReference,
                                                providerSecretValue: '',
                                            });
                                        }}
                                    >
                                        {providerMetadata.map(({ key, label }) => (
                                            <option key={key} value={key}>{label}</option>
                                        ))}
                                    </select>
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Provider Model</label>
                                    <input
                                        type="text"
                                        className="glass-input h-14 bg-[#030612]/40"
                                        value={editForm.providerModel}
                                        onChange={(e) => setEditForm({ ...editForm, providerModel: e.target.value })}
                                        placeholder="e.g. claude-opus-5"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Provider Base URL</label>
                                    <input
                                        type="text"
                                        className="glass-input h-14 bg-[#030612]/40"
                                        value={editForm.providerBaseUrl}
                                        onChange={(e) => setEditForm({ ...editForm, providerBaseUrl: e.target.value })}
                                        placeholder="Optional custom endpoint"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2">Vault Alias</label>
                                    <input
                                        type="text"
                                        className="glass-input h-14 bg-[#030612]/40"
                                        value={editForm.providerAuthReference}
                                        onChange={(e) => setEditForm({ ...editForm, providerAuthReference: e.target.value })}
                                    />
                                </div>
                                <div className="space-y-2 md:col-span-2">
                                    <label className="text-[10px] font-black text-primary uppercase tracking-[0.2em] ml-2 flex items-center gap-2">
                                        <KeyRound className="w-3 h-3" /> Provider API Key
                                    </label>
                                    <input
                                        type="password"
                                        className="glass-input h-14 bg-[#030612]/40"
                                        value={editForm.providerSecretValue}
                                        onChange={(e) => setEditForm({ ...editForm, providerSecretValue: e.target.value })}
                                        placeholder="Leave blank to keep existing key — paste to rotate"
                                    />
                                </div>
                            </div>
                            <div className="pt-4 border-t border-white/5">
                                <button
                                    type="submit"
                                    disabled={isEditLoading}
                                    className="btn-luxury h-14 px-12 text-xs tracking-[0.3em] font-black flex items-center gap-3"
                                >
                                    {isEditLoading
                                        ? <div className="w-5 h-5 border-2 border-black/20 border-t-black rounded-full animate-spin" />
                                        : editSuccess
                                            ? <><Check className="w-4 h-4" /> Saved</>
                                            : <><Save className="w-4 h-4" /> Save Provider Config</>
                                    }
                                </button>
                                {editError && <p className="mt-4 text-rose-400 text-[10px] font-bold uppercase tracking-widest">{editError}</p>}
                                {editSuccess && <p className="mt-4 text-emerald-400 text-[10px] font-bold uppercase tracking-widest">Provider configuration saved.</p>}
                            </div>
                        </form>

                        {/* Holiday Calendars */}
                        <HolidayGovernancePanel />
                    </div>
                )}
            </div>
        </Layout>
    );
};

export default AdminPage;
