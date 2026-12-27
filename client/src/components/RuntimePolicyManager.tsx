import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Loader2, Plus, Save, ShieldCheck, X } from 'lucide-react';
import api from '../lib/api';

interface RuntimePolicySettings {
    additionalProtectedExtensions: string[];
    requireRoundTripCheck: boolean;
    requireValidatorExitCodeZero: boolean;
    requireSeparateValidatedOutput: boolean;
    requireVisualEvidence: boolean;
}

interface RuntimePolicyProfile {
    id: string;
    name: string;
    agentRole: 'RECEIVER' | 'DOER' | 'REVIEWER';
    taskType: string | null;
    priority: string | null;
    isActive: boolean;
    isDefault: boolean;
    version: number;
    rationale: string | null;
    settings: RuntimePolicySettings;
}

interface RuntimePolicyManagerProps {
    isSovereign: boolean;
}

const EMPTY_SETTINGS: RuntimePolicySettings = {
    additionalProtectedExtensions: [],
    requireRoundTripCheck: true,
    requireValidatorExitCodeZero: true,
    requireSeparateValidatedOutput: true,
    requireVisualEvidence: false,
};

const NEW_PROFILE: Omit<RuntimePolicyProfile, 'id' | 'version'> = {
    name: 'Spreadsheet protection',
    agentRole: 'DOER',
    taskType: null,
    priority: null,
    isActive: true,
    isDefault: true,
    rationale: 'Protect source data and templates during spreadsheet processing.',
    settings: EMPTY_SETTINGS,
};

function errorMessage(error: unknown): string {
    if (!error || typeof error !== 'object') return 'Runtime policy operation failed.';
    const response = (error as { response?: { data?: { message?: string } } }).response;
    return response?.data?.message ?? 'Runtime policy operation failed.';
}

const Toggle: React.FC<{
    label: string;
    description: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
}> = ({ label, description, checked, onChange }) => (
    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-white/10 bg-white/5 p-3">
        <span>
            <span className="block text-xs font-semibold text-slate-200">{label}</span>
            <span className="mt-0.5 block text-[10px] leading-relaxed text-slate-500">{description}</span>
        </span>
        <input
            type="checkbox"
            checked={checked}
            onChange={(event) => onChange(event.target.checked)}
            className="mt-1 h-4 w-4 accent-primary"
        />
    </label>
);

const RuntimePolicyManager: React.FC<RuntimePolicyManagerProps> = ({ isSovereign }) => {
    const [open, setOpen] = useState(false);
    const [profiles, setProfiles] = useState<RuntimePolicyProfile[]>([]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [draft, setDraft] = useState<Omit<RuntimePolicyProfile, 'id' | 'version'>>(NEW_PROFILE);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async (preferredId: string | null = null) => {
        setLoading(true);
        setError(null);
        try {
            const response = await api.get('/policies');
            const data = (response.data.data ?? []) as RuntimePolicyProfile[];
            setProfiles(data);
            if (!preferredId && data[0]) {
                setSelectedId(data[0].id);
                setDraft({
                    name: data[0].name,
                    agentRole: data[0].agentRole,
                    taskType: data[0].taskType,
                    priority: data[0].priority,
                    isActive: data[0].isActive,
                    isDefault: data[0].isDefault,
                    rationale: data[0].rationale,
                    settings: data[0].settings,
                });
            }
        } catch (loadError: unknown) {
            setError(errorMessage(loadError));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (open) void load(null);
    }, [load, open]);

    const select = (profile: RuntimePolicyProfile) => {
        setSelectedId(profile.id);
        setDraft({
            name: profile.name,
            agentRole: profile.agentRole,
            taskType: profile.taskType,
            priority: profile.priority,
            isActive: profile.isActive,
            isDefault: profile.isDefault,
            rationale: profile.rationale,
            settings: profile.settings,
        });
    };

    const newProfile = () => {
        setSelectedId(null);
        setDraft({ ...NEW_PROFILE, settings: { ...EMPTY_SETTINGS } });
    };

    const save = async () => {
        setSaving(true);
        setError(null);
        try {
            if (selectedId) {
                await api.put(`/policies/${selectedId}`, draft);
            } else {
                await api.post('/policies', draft);
            }
            await load(selectedId);
        } catch (saveError: unknown) {
            setError(errorMessage(saveError));
        } finally {
            setSaving(false);
        }
    };

    const deactivate = async () => {
        if (!selectedId || !isSovereign) return;
        setSaving(true);
        setError(null);
        try {
            await api.delete(`/policies/${selectedId}`);
            setSelectedId(null);
            setDraft({ ...NEW_PROFILE, settings: { ...EMPTY_SETTINGS } });
            await load(null);
        } catch (deactivateError: unknown) {
            setError(errorMessage(deactivateError));
        } finally {
            setSaving(false);
        }
    };

    const setPolicySetting = <K extends keyof RuntimePolicySettings>(key: K, value: RuntimePolicySettings[K]) => {
        setDraft((current) => ({
            ...current,
            settings: { ...current.settings, [key]: value },
        }));
    };

    return (
        <>
            <button
                onClick={() => setOpen(true)}
                className="flex h-10 items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-4 text-xs font-semibold text-primary transition-colors hover:bg-primary/20"
            >
                <ShieldCheck className="h-4 w-4" /> Manage policies
            </button>

            {open && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/90 p-6 backdrop-blur-xl">
                    <div className="glass-card flex max-h-[90vh] w-full max-w-6xl overflow-hidden rounded-xl border border-white/10">
                        <aside className="w-72 shrink-0 overflow-y-auto border-r border-white/10 p-4">
                            <div className="mb-4 flex items-center justify-between">
                                <div>
                                    <div className="text-sm font-black uppercase tracking-widest text-slate-100">Runtime Policies</div>
                                    <div className="mt-1 text-[10px] text-slate-500">Hub-managed, session-snapshotted</div>
                                </div>
                                <button onClick={newProfile} className="rounded-xl border border-primary/30 bg-primary/10 p-2 text-primary">
                                    <Plus className="h-4 w-4" />
                                </button>
                            </div>
                            {loading ? (
                                <Loader2 className="mx-auto mt-12 h-5 w-5 animate-spin text-primary" />
                            ) : (
                                <div className="space-y-2">
                                    {profiles.map((profile) => (
                                        <button
                                            key={profile.id}
                                            onClick={() => select(profile)}
                                            className={`w-full rounded-xl border p-3 text-left ${selectedId === profile.id ? 'border-primary/30 bg-primary/10' : 'border-white/10 bg-white/5'}`}
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="truncate text-xs font-semibold text-slate-200">{profile.name}</span>
                                                {profile.isDefault && <Check className="h-3.5 w-3.5 text-primary" />}
                                            </div>
                                            <div className="mt-1 text-[10px] uppercase tracking-widest text-slate-500">
                                                {profile.agentRole} · v{profile.version} · {profile.isActive ? 'active' : 'inactive'}
                                            </div>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </aside>

                        <section className="flex-1 overflow-y-auto p-6">
                            <div className="mb-6 flex items-start justify-between">
                                <div>
                                    <h2 className="text-xl font-black text-slate-100">Execution policy profile</h2>
                                    <p className="mt-1 text-xs text-slate-500">Profiles apply to new sessions by role, task type, and priority.</p>
                                </div>
                                <button onClick={() => setOpen(false)} className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-400">
                                    <X className="h-4 w-4" />
                                </button>
                            </div>

                            <div className="mb-5 rounded-xl border border-amber-500/20 bg-amber-500/10 p-4">
                                <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                                    <AlertTriangle className="h-4 w-4" /> Platform invariants cannot be disabled
                                </div>
                                <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
                                    Always enabled by default. Discovered spreadsheet inputs are hashed, protected from overwrite, restored after mutation, and rechecked before completion.
                                </p>
                            </div>

                            {error && <div className="mb-4 rounded-xl border border-rose-500/20 bg-rose-500/10 p-3 text-xs text-rose-300">{error}</div>}

                            <div className="grid grid-cols-2 gap-4">
                                <label className="space-y-1 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                                    Name
                                    <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm normal-case tracking-normal text-slate-100" />
                                </label>
                                <label className="space-y-1 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                                    Persona role
                                    <select value={draft.agentRole} onChange={(event) => setDraft({ ...draft, agentRole: event.target.value as RuntimePolicyProfile['agentRole'] })} className="w-full rounded-xl border border-white/10 bg-background px-3 py-2 text-sm text-slate-100">
                                        <option value="RECEIVER">Receiver</option><option value="DOER">Doer</option><option value="REVIEWER">Reviewer</option>
                                    </select>
                                </label>
                                <label className="space-y-1 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                                    Task type
                                    <select value={draft.taskType ?? ''} onChange={(event) => setDraft({ ...draft, taskType: event.target.value || null })} className="w-full rounded-xl border border-white/10 bg-background px-3 py-2 text-sm text-slate-100">
                                        <option value="">All task types</option><option value="ADHOC">Ad hoc</option><option value="SLA">SLA</option><option value="PROJECT">Project</option><option value="CALL">Call</option><option value="MEETING">Meeting</option><option value="TRAINING">Training</option><option value="DOWNTIME">Downtime</option>
                                    </select>
                                </label>
                                <label className="space-y-1 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                                    Priority
                                    <select value={draft.priority ?? ''} onChange={(event) => setDraft({ ...draft, priority: event.target.value || null })} className="w-full rounded-xl border border-white/10 bg-background px-3 py-2 text-sm text-slate-100">
                                        <option value="">All priorities</option><option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option><option value="CRITICAL">Critical</option>
                                    </select>
                                </label>
                            </div>

                            <label className="mt-4 block space-y-1 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                                Additional protected extensions
                                <input
                                    value={draft.settings.additionalProtectedExtensions.join(', ')}
                                    onChange={(event) => setPolicySetting('additionalProtectedExtensions', event.target.value.split(',').map((value) => value.trim()).filter(Boolean))}
                                    placeholder=".json, .pdf"
                                    className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm normal-case tracking-normal text-slate-100"
                                />
                            </label>

                            <div className="mt-5 grid grid-cols-2 gap-3">
                                <Toggle label="Template round-trip" description="Require a disposable load/save structural comparison." checked={draft.settings.requireRoundTripCheck} onChange={(value) => setPolicySetting('requireRoundTripCheck', value)} />
                                <Toggle label="Validator exit gate" description="Require the independent validator to exit zero." checked={draft.settings.requireValidatorExitCodeZero} onChange={(value) => setPolicySetting('requireValidatorExitCodeZero', value)} />
                                <Toggle label="Separate validated output" description="Require a final artifact distinct from source and template." checked={draft.settings.requireSeparateValidatedOutput} onChange={(value) => setPolicySetting('requireSeparateValidatedOutput', value)} />
                                <Toggle label="Visual evidence" description="Require rendered management-facing sheets before completion." checked={draft.settings.requireVisualEvidence} onChange={(value) => setPolicySetting('requireVisualEvidence', value)} />
                            </div>

                            <div className="mt-5 flex items-center gap-4">
                                <label className="flex items-center gap-2 text-xs font-semibold text-slate-300"><input type="checkbox" checked={draft.isDefault} onChange={(event) => setDraft({ ...draft, isDefault: event.target.checked })} className="accent-primary" /> Default for matching role</label>
                                <label className="flex items-center gap-2 text-xs font-semibold text-slate-300"><input type="checkbox" checked={draft.isActive} onChange={(event) => setDraft({ ...draft, isActive: event.target.checked })} className="accent-primary" /> Active</label>
                            </div>

                            <div className="mt-6 flex gap-3">
                                <button disabled={saving || !draft.name.trim()} onClick={save} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 text-xs font-semibold text-primary disabled:opacity-50">
                                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save policy
                                </button>
                                {selectedId && isSovereign && (
                                    <button disabled={saving} onClick={deactivate} className="h-11 rounded-xl border border-rose-500/30 bg-rose-500/10 px-5 text-xs font-semibold text-rose-300 disabled:opacity-50">Deactivate</button>
                                )}
                            </div>
                        </section>
                    </div>
                </div>
            )}
        </>
    );
};

export default RuntimePolicyManager;
