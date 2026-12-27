import { useCallback, useEffect, useState } from 'react';
import {
    AlertCircle,
    Clock,
    Cpu,
    FileCheck2,
    Fingerprint,
    FilePenLine,
    GitBranch,
    KeyRound,
    Loader2,
    Network,
    Save,
    ShieldCheck,
    Wrench,
    X,
} from 'lucide-react';
import Layout from '../components/layout/Layout';
import RuntimePolicyManager from '../components/RuntimePolicyManager';
import { useAuthStore } from '../store/authStore';
import api from '../lib/api';

type PolicyManagementState = 'MANAGED_HERE' | 'MANAGED_ELSEWHERE' | 'PLATFORM_ENFORCED';

interface BuiltInPolicyFamily {
    id: string;
    name: string;
    description: string;
    version: number;
    builtIn: true;
    managementState: PolicyManagementState;
    controlPlane: string;
    enforcementPoints: string[];
    rules: string[];
    filename: string;
    updatedAt: string;
}

interface BuiltInPolicyDocument extends BuiltInPolicyFamily {
    markdown: string;
    body: string;
}

const FAMILY_ICONS = {
    'execution-validation': FileCheck2,
    'capability-access': Wrench,
    'models-cost': Cpu,
    'network-filesystem': Network,
    'secrets-credentials': KeyRound,
    'autonomy-approvals': Clock,
    'evidence-retention': Fingerprint,
    'precedence-exceptions': GitBranch,
} as const;

const STATE_LABELS: Record<PolicyManagementState, string> = {
    MANAGED_HERE: 'Managed here',
    MANAGED_ELSEWHERE: 'Managed across LENS',
    PLATFORM_ENFORCED: 'Platform enforced',
};

const STATE_STYLES: Record<PolicyManagementState, string> = {
    MANAGED_HERE: 'border-primary/30 bg-primary/10 text-primary',
    MANAGED_ELSEWHERE: 'border-sky-400/30 bg-sky-400/10 text-sky-400',
    PLATFORM_ENFORCED: 'border-amber-400/30 bg-amber-400/10 text-amber-400',
};

export default function PolicyHubPage() {
    const user = useAuthStore((state) => state.user);
    const isSovereign = user?.role === 'SOVEREIGN_ADMIN';
    const [families, setFamilies] = useState<BuiltInPolicyFamily[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [document, setDocument] = useState<BuiltInPolicyDocument | null>(null);
    const [markdownDraft, setMarkdownDraft] = useState('');
    const [documentLoadingId, setDocumentLoadingId] = useState<string | null>(null);
    const [documentSaving, setDocumentSaving] = useState(false);
    const [documentError, setDocumentError] = useState<string | null>(null);

    const loadCatalog = useCallback(() => api.get<{ data: BuiltInPolicyFamily[] }>('/policies/catalog')
            .then((response) => setFamilies(response.data.data))
            .catch(() => setError('The built-in policy catalog could not be loaded.'))
            .finally(() => setLoading(false)), []);

    useEffect(() => {
        void loadCatalog();
    }, [loadCatalog]);

    const openDocument = async (id: string) => {
        setDocumentLoadingId(id);
        setDocumentError(null);
        try {
            const response = await api.get<{ data: BuiltInPolicyDocument }>(`/policies/catalog/${id}`);
            setDocument(response.data.data);
            setMarkdownDraft(response.data.data.markdown);
        } catch {
            setError('The policy Markdown could not be loaded.');
        } finally {
            setDocumentLoadingId(null);
        }
    };

    const saveDocument = async () => {
        if (!document || !isSovereign) return;
        setDocumentSaving(true);
        setDocumentError(null);
        try {
            const response = await api.put<{ data: BuiltInPolicyDocument }>(`/policies/catalog/${document.id}`, {
                markdown: markdownDraft,
            });
            setDocument(response.data.data);
            setMarkdownDraft(response.data.data.markdown);
            await loadCatalog();
        } catch (saveError: unknown) {
            const response = saveError && typeof saveError === 'object'
                ? (saveError as { response?: { data?: { message?: string } } }).response
                : undefined;
            setDocumentError(response?.data?.message ?? 'The policy Markdown could not be saved.');
        } finally {
            setDocumentSaving(false);
        }
    };

    return (
        <Layout>
            <div className="mx-auto max-w-6xl flex-1 min-h-0 space-y-8 overflow-y-auto px-6 py-8">
                <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
                    <div className="space-y-3">
                        <div className="flex items-center gap-3">
                            <div className="rounded-xl border border-primary/30 bg-primary/10 p-2.5">
                                <ShieldCheck className="h-5 w-5 text-primary" />
                            </div>
                            <div>
                                <h1 className="text-2xl font-black tracking-tight text-white">Policy Hub</h1>
                                <p className="text-sm text-slate-400">Manage the execution rules applied to new agent sessions in this Hub.</p>
                            </div>
                        </div>
                        <p className="max-w-3xl text-xs leading-relaxed text-slate-500">
                            Policy profiles are resolved before work begins, snapshotted into the session, exposed to the LLM as mandatory instructions, and enforced again by runtime guards.
                        </p>
                    </div>
                    <RuntimePolicyManager isSovereign={isSovereign} />
                </div>

                {loading && (
                    <div className="glass-card flex min-h-48 items-center justify-center border-white/[0.06]">
                        <Loader2 className="h-6 w-6 animate-spin text-primary" />
                    </div>
                )}

                {error && (
                    <div className="flex items-center gap-3 rounded-xl border border-rose-500/20 bg-rose-500/10 px-5 py-4 text-sm text-rose-300">
                        <AlertCircle className="h-5 w-5" />{error}
                    </div>
                )}

                {!loading && !error && (
                    <div className="grid gap-4 lg:grid-cols-2">
                        {families.map((family) => {
                            const Icon = FAMILY_ICONS[family.id as keyof typeof FAMILY_ICONS] ?? ShieldCheck;
                            return (
                                <article key={family.id} className="glass-card space-y-5 border-white/[0.06] p-5">
                                    <div className="flex items-start justify-between gap-4">
                                        <div className="flex items-start gap-3">
                                            <div className="rounded-xl border border-primary/20 bg-primary/10 p-2 text-primary">
                                                <Icon className="h-4 w-4" />
                                            </div>
                                            <div>
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <h2 className="text-sm font-black text-white">{family.name}</h2>
                                                    <span className="rounded-xl border border-white/10 bg-white/5 px-2 py-0.5 text-[9px] font-black uppercase tracking-widest text-slate-400">
                                                        Built-in
                                                    </span>
                                                </div>
                                                <p className="mt-2 text-xs leading-relaxed text-slate-500">{family.description}</p>
                                            </div>
                                        </div>
                                        <span className={`shrink-0 rounded-xl border px-2 py-1 text-[9px] font-black uppercase tracking-widest ${STATE_STYLES[family.managementState]}`}>
                                            {STATE_LABELS[family.managementState]}
                                        </span>
                                    </div>

                                    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                                        <div className="text-[9px] font-black uppercase tracking-widest text-slate-600">Control plane</div>
                                        <div className="mt-1 text-xs font-semibold text-slate-300">{family.controlPlane}</div>
                                    </div>

                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <div>
                                            <div className="text-[9px] font-black uppercase tracking-widest text-slate-600">Built-in rules</div>
                                            <ul className="mt-2 space-y-1.5">
                                                {family.rules.map((rule) => (
                                                    <li key={rule} className="flex gap-2 text-[11px] leading-relaxed text-slate-400">
                                                        <ShieldCheck className="mt-0.5 h-3 w-3 shrink-0 text-primary" />{rule}
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                        <div>
                                            <div className="text-[9px] font-black uppercase tracking-widest text-slate-600">Enforcement points</div>
                                            <div className="mt-2 flex flex-wrap gap-1.5">
                                                {family.enforcementPoints.map((point) => (
                                                    <span key={point} className="rounded-xl border border-white/[0.06] bg-white/[0.03] px-2 py-1 text-[10px] text-slate-400">
                                                        {point}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between border-t border-white/[0.06] pt-4">
                                        <div className="text-[10px] text-slate-600">
                                            {family.filename} · v{family.version}
                                        </div>
                                        <button
                                            onClick={() => void openDocument(family.id)}
                                            disabled={documentLoadingId !== null}
                                            className="flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-[10px] font-semibold text-primary disabled:opacity-50"
                                        >
                                            {documentLoadingId === family.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FilePenLine className="h-3.5 w-3.5" />}
                                            Open .md
                                        </button>
                                    </div>
                                </article>
                            );
                        })}
                    </div>
                )}

                <div className="glass-card border-primary/20 bg-primary/[0.04] p-6">
                    <div className="flex items-start gap-4">
                        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                        <div>
                            <h2 className="text-sm font-black text-white">Platform invariants remain sovereign</h2>
                            <p className="mt-2 text-xs leading-relaxed text-slate-400">
                                Hub-managed profiles may strengthen execution requirements. They cannot disable source immutability, overwrite protection, restoration after mutation, or completion-time hash verification.
                            </p>
                            <p className="mt-3 text-[11px] text-slate-500">
                                Admins can create and update profiles. Only a Sovereign Admin can deactivate an existing profile.
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            {document && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/90 p-6 backdrop-blur-xl">
                    <div className="glass-card flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-white/10">
                        <div className="flex items-start justify-between gap-4 border-b border-white/10 p-5">
                            <div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <h2 className="text-lg font-black text-white">{document.name}</h2>
                                    <span className="rounded-xl border border-primary/30 bg-primary/10 px-2 py-1 text-[9px] font-black uppercase tracking-widest text-primary">
                                        {document.filename}
                                    </span>
                                </div>
                                <p className="mt-2 text-xs text-slate-500">
                                    This Markdown is read into the LLM policy prompt for new sessions. Runtime invariants remain code-enforced.
                                </p>
                            </div>
                            <button onClick={() => setDocument(null)} className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-400">
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <div className="min-h-0 flex-1 p-5">
                            {documentError && (
                                <div className="mb-4 rounded-xl border border-rose-500/20 bg-rose-500/10 p-3 text-xs text-rose-300">
                                    {documentError}
                                </div>
                            )}
                            <textarea
                                value={markdownDraft}
                                onChange={(event) => setMarkdownDraft(event.target.value)}
                                readOnly={!isSovereign}
                                spellCheck={false}
                                className="h-[62vh] w-full resize-none rounded-xl border border-white/10 bg-[#0a1020] p-4 font-mono text-xs leading-relaxed text-slate-200 outline-none focus:border-primary/30 read-only:text-slate-400"
                            />
                        </div>

                        <div className="flex items-center justify-between gap-4 border-t border-white/10 p-5">
                            <p className="text-[10px] text-slate-500">
                                {isSovereign ? 'Saving validates frontmatter and records an audit event.' : 'Built-in policy editing requires Sovereign Admin authority.'}
                            </p>
                            {isSovereign && (
                                <button
                                    onClick={() => void saveDocument()}
                                    disabled={documentSaving || markdownDraft === document.markdown}
                                    className="flex h-10 items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-5 text-xs font-semibold text-primary disabled:opacity-50"
                                >
                                    {documentSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                                    Save .md
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </Layout>
    );
}
