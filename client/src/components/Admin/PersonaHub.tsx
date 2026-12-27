import React, { useState, useEffect, useRef } from 'react';
import {
    Users,
    Bot,
    Plus,
    Trash2,
    Pause,
    Play,
    Shield,
    Lock,
    Upload,
    Download,
    CheckCircle,
    XCircle,
    SkipForward,
    ChevronDown,
    ChevronUp,
    Zap,
    X,
    Search,
    AlertTriangle,
    Pencil,
} from 'lucide-react';
import api from '../../lib/api';
import { cn } from '../../lib/utils';
import DataTable, { type Column } from '../ui/DataTable';
import UserModal from './UserModal';

// ─── types ────────────────────────────────────────────────────────────────────

interface HumanUser {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
    role: string;
    isActive: boolean;
    createdAt: string;
    organization: { name: string };
}

interface AgentPersona {
    id: string;
    name: string;
    role: 'DOER' | 'REVIEWER';
    title: string | null;
    status: 'ACTIVE' | 'PAUSED';
    budgetLimit: number | null;
    spendToDate: number;
    createdAt: string;
    capabilities?: Record<string, unknown> | null;
}

interface EditingPersonaState {
    id: string;
    name: string;
    role: 'DOER' | 'REVIEWER';
    title: string;
    budgetLimit: string;
    allowedSkills: string[];
}

interface ImportRowResult {
    row: number;
    email: string;
    status: 'created' | 'skipped' | 'failed';
    teamName?: string;
    teamCreated?: boolean;
    error?: string;
}

interface ImportSummary {
    created: number;
    skipped: number;
    failed: number;
    teamsCreated: number;
    results: ImportRowResult[];
}

// ─── helpers ──────────────────────────────────────────────────────────────────

const isBuiltInAgent = (email: string) =>
    email.toLowerCase().startsWith('agent-doer@') ||
    email.toLowerCase().startsWith('agent-reviewer@');

interface SkillMeta { name: string; description: string; }

const EMPTY_PERSONA_FORM = {
    name: '',
    role: 'DOER' as 'DOER' | 'REVIEWER',
    title: '',
    budgetLimit: '',
    allowedSkills: [] as string[],
};

// ─── component ────────────────────────────────────────────────────────────────

const PersonaHub: React.FC = () => {
    const [segment, setSegment] = useState<'HUMAN' | 'AI'>('HUMAN');

    // ── human state ──
    const [humanUsers, setHumanUsers] = useState<HumanUser[]>([]);
    const [builtInAgents, setBuiltInAgents] = useState<HumanUser[]>([]);
    const [usersLoading, setUsersLoading] = useState(true);
    const [usersError, setUsersError] = useState<string | null>(null);
    const [selectedUser, setSelectedUser] = useState<HumanUser | undefined>();
    const [isUserModalOpen, setIsUserModalOpen] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isImporting, setIsImporting] = useState(false);
    const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
    const [importError, setImportError] = useState<string | null>(null);
    const [showFailedRows, setShowFailedRows] = useState(false);

    // ── ai persona state ──
    const [personas, setPersonas] = useState<AgentPersona[]>([]);
    const [personasLoading, setPersonasLoading] = useState(true);
    const [personasError, setPersonasError] = useState<string | null>(null);
    const [showCreatePersona, setShowCreatePersona] = useState(false);
    const [personaForm, setPersonaForm] = useState(EMPTY_PERSONA_FORM);
    const [isCreatingPersona, setIsCreatingPersona] = useState(false);
    const [editingPersona, setEditingPersona] = useState<EditingPersonaState | null>(null);
    const [isSavingPersona, setIsSavingPersona] = useState(false);
    const [editSkillQuery, setEditSkillQuery] = useState('');
    const [editSkillDropOpen, setEditSkillDropOpen] = useState(false);
    const editSkillInputRef = useRef<HTMLInputElement>(null);

    // ── skill picker state ──
    const [allSkills, setAllSkills] = useState<SkillMeta[]>([]);
    const [skillQuery, setSkillQuery] = useState('');
    const [skillDropOpen, setSkillDropOpen] = useState(false);
    const skillInputRef = useRef<HTMLInputElement>(null);

    // ── license state ──
    const [licenseInfo, setLicenseInfo] = useState<{ memberCount: number; isAtLimit: boolean; plan: string; maxMembers: number } | null>(null);

    useEffect(() => { fetchAll(); fetchLicense(); }, []);

    const fetchAll = async () => {
        setUsersLoading(true);
        setPersonasLoading(true);
        try {
            const [usersRes, personasRes, skillsRes] = await Promise.all([
                api.get('/users'),
                api.get('/agents/personas'),
                api.get('/skills'),
            ]);
            const allUsers: HumanUser[] = usersRes.data.data || [];
            setHumanUsers(allUsers.filter((u) => !isBuiltInAgent(u.email)));
            setBuiltInAgents(allUsers.filter((u) => isBuiltInAgent(u.email)));
            setPersonas(personasRes.data.personas || []);
            setAllSkills(skillsRes.data.skills || skillsRes.data.data || []);
        } catch (err: any) {
            setUsersError(err.response?.data?.message || 'Failed to load personas');
        } finally {
            setUsersLoading(false);
            setPersonasLoading(false);
        }
    };

    const fetchLicense = async () => {
        try {
            const res = await api.get('/licenses/my');
            const { license, memberCount, isAtLimit } = res.data.data;
            setLicenseInfo({ memberCount, isAtLimit, plan: license.plan, maxMembers: license.maxMembers });
        } catch {
            // non-critical — fail silently
        }
    };

    // ── human actions ──────────────────────────────────────────────────────────

    const handleToggleUserStatus = async (user: HumanUser) => {
        try {
            await api.patch(`/users/${user.id}`, { isActive: !user.isActive });
            fetchAll();
        } catch (err: any) {
            alert(err.response?.data?.message || 'Failed to update status');
        }
    };

    const handleDeleteUser = async (id: string) => {
        if (!confirm('Delete this persona? This cannot be undone.')) return;
        try {
            await api.delete(`/users/${id}`);
            fetchAll();
        } catch (err: any) {
            alert(err.response?.data?.message || 'Failed to delete persona');
        }
    };

    const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        setIsImporting(true);
        setImportSummary(null);
        setImportError(null);
        setShowFailedRows(false);
        const form = new FormData();
        form.append('file', file);
        try {
            const res = await api.post('/users/import', form, { headers: { 'Content-Type': 'multipart/form-data' } });
            setImportSummary(res.data.data);
            fetchAll();
        } catch (err: any) {
            setImportError(err.response?.data?.message || 'Import failed');
        } finally {
            setIsImporting(false);
        }
    };

    const TEMPLATE_CSV = [
        'firstName,lastName,email,role,teamName,isReviewer,phone,password',
        'John,Doe,john.doe@acme.com,DOER,Engineering,false,+91 98765 43210,',
        'Jane,Smith,jane.smith@acme.com,REVIEWER,Engineering,true,,',
    ].join('\n');

    const downloadTemplate = () => {
        const blob = new Blob([TEMPLATE_CSV], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'lens-org-import-template.csv';
        a.click();
        URL.revokeObjectURL(url);
    };

    // ── ai persona actions ─────────────────────────────────────────────────────

    const handleCreatePersona = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!personaForm.name.trim()) return;
        setIsCreatingPersona(true);
        setPersonasError(null);
        try {
            await api.post('/agents/personas', {
                name: personaForm.name.trim(),
                role: personaForm.role,
                title: personaForm.title.trim() || null,
                budgetLimit: personaForm.budgetLimit ? parseFloat(personaForm.budgetLimit) : null,
                capabilities: {
                    allowedSkills: personaForm.allowedSkills,
                },
            });
            setPersonaForm(EMPTY_PERSONA_FORM);
            setSkillQuery('');
            setShowCreatePersona(false);
            fetchAll();
        } catch (err: any) {
            setPersonasError(err.response?.data?.message || 'Failed to create AI persona');
        } finally {
            setIsCreatingPersona(false);
        }
    };

    // ── skill picker helpers ───────────────────────────────────────────────────

    const filteredSkills = allSkills.filter(
        (s) => !personaForm.allowedSkills.includes(s.name) &&
               s.name.toLowerCase().includes(skillQuery.toLowerCase()),
    );

    const addSkill = (name: string) => {
        setPersonaForm((prev) => ({ ...prev, allowedSkills: [...prev.allowedSkills, name] }));
        setSkillQuery('');
        skillInputRef.current?.focus();
    };

    const removeSkill = (name: string) => {
        setPersonaForm((prev) => ({ ...prev, allowedSkills: prev.allowedSkills.filter((s) => s !== name) }));
    };

    const handleDeletePersona = async (id: string) => {
        if (!confirm('Delete this AI persona? Active step assignments will fall back to the default LENS AI Agent.')) return;
        try {
            await api.delete(`/agents/personas/${id}`);
            fetchAll();
        } catch (err: any) {
            alert(err.response?.data?.message || 'Failed to delete persona');
        }
    };

    const handleTogglePersonaStatus = async (persona: AgentPersona) => {
        try {
            if (persona.status === 'ACTIVE') {
                await api.post(`/agents/personas/${persona.id}/pause`, { reason: 'Paused by admin' });
            } else {
                await api.post(`/agents/personas/${persona.id}/resume`);
            }
            fetchAll();
        } catch (err: any) {
            alert(err.response?.data?.message || 'Failed to update status');
        }
    };

    const handleStartEditPersona = (p: AgentPersona) => {
        const currentSkills = Array.isArray((p.capabilities as any)?.allowedSkills)
            ? ((p.capabilities as any).allowedSkills as string[])
            : [];
        setEditingPersona({
            id: p.id,
            name: p.name,
            role: p.role,
            title: p.title || '',
            budgetLimit: p.budgetLimit != null ? String(p.budgetLimit) : '',
            allowedSkills: [...currentSkills],
        });
        setEditSkillQuery('');
        setEditSkillDropOpen(false);
    };

    const handleUpdatePersona = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingPersona || !editingPersona.name.trim()) return;
        setIsSavingPersona(true);
        setPersonasError(null);
        try {
            await api.put(`/agents/personas/${editingPersona.id}`, {
                name: editingPersona.name.trim(),
                role: editingPersona.role,
                title: editingPersona.title.trim() || null,
                budgetLimit: editingPersona.budgetLimit ? parseFloat(editingPersona.budgetLimit) : null,
                capabilities: {
                    allowedSkills: editingPersona.allowedSkills,
                },
            });
            setEditingPersona(null);
            fetchAll();
        } catch (err: any) {
            setPersonasError(err.response?.data?.message || 'Failed to update AI persona');
        } finally {
            setIsSavingPersona(false);
        }
    };

    // ── import result grouping ─────────────────────────────────────────────────

    const teamGroups: [string, ImportRowResult[]][] = importSummary
        ? Object.entries(
            importSummary.results.reduce<Record<string, ImportRowResult[]>>((acc, r) => {
                const key = r.teamName ?? '__unallocated__';
                (acc[key] ??= []).push(r);
                return acc;
            }, {})
        ).sort(([a], [b]) => {
            if (a === '__unallocated__') return 1;
            if (b === '__unallocated__') return -1;
            return a.localeCompare(b);
        })
        : [];
    const nonOkRows = importSummary?.results.filter((r) => r.status !== 'created') ?? [];

    // ── columns ───────────────────────────────────────────────────────────────

    const humanColumns: Column<HumanUser>[] = [
        {
            header: 'Identity',
            accessorKey: 'email',
            sortable: true,
            cell: (u) => (
                <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                        <Users className="w-5 h-5 text-primary" />
                    </div>
                    <div>
                        <div className="font-bold text-slate-200">{u.firstName} {u.lastName}</div>
                        <div className="text-[10px] text-slate-500 font-bold uppercase tracking-tight">{u.email}</div>
                    </div>
                </div>
            ),
        },
        {
            header: 'Role',
            accessorKey: 'role',
            sortable: true,
            cell: (u) => (
                <div className={cn(
                    'inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[9px] font-black uppercase tracking-widest',
                    u.role === 'CLIENT'   ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' :
                    u.role === 'ADMIN'    ? 'bg-fuchsia-500/10 text-fuchsia-400 border-fuchsia-500/20' :
                    u.role === 'REVIEWER' ? 'bg-violet-500/10 text-violet-400 border-violet-500/20' :
                                           'bg-primary/10 text-primary border-primary/20',
                )}>
                    <Shield className="w-3 h-3" />
                    {u.role}
                </div>
            ),
        },
        {
            header: 'Status',
            accessorKey: 'isActive',
            sortable: true,
            cell: (u) => (
                <button
                    onClick={() => handleToggleUserStatus(u)}
                    className={cn(
                        'px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest transition-all border',
                        u.isActive
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                            : 'bg-rose-500/10 text-rose-400 border-rose-500/20',
                    )}
                >
                    {u.isActive ? 'Active' : 'Suspended'}
                </button>
            ),
        },
        {
            header: 'Actions',
            accessorKey: 'id',
            cell: (u) => (
                <div className="flex items-center gap-2">
                    <button
                        onClick={() => { setSelectedUser(u); setIsUserModalOpen(true); }}
                        className="p-2 rounded-lg bg-white/[0.03] border border-white/[0.08] text-slate-500 hover:bg-primary/10 hover:text-primary transition-all opacity-0 group-hover:opacity-100"
                        title="Edit"
                    >
                        <Shield className="w-4 h-4" />
                    </button>
                    <button
                        onClick={() => handleDeleteUser(u.id)}
                        className="p-2 rounded-lg bg-white/[0.03] border border-white/[0.08] text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 transition-all opacity-0 group-hover:opacity-100"
                        title="Delete"
                    >
                        <Trash2 className="w-4 h-4" />
                    </button>
                </div>
            ),
        },
    ];

    const builtInColumns: Column<HumanUser>[] = [
        {
            header: 'Identity',
            accessorKey: 'email',
            sortable: true,
            cell: (u) => (
                <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center shrink-0">
                        <Zap className="w-5 h-5 text-emerald-400" />
                    </div>
                    <div>
                        <div className="font-bold text-slate-200">{u.firstName} {u.lastName}</div>
                        <div className="text-[10px] text-slate-500 font-mono">{u.email}</div>
                    </div>
                </div>
            ),
        },
        {
            header: 'Lane',
            accessorKey: 'role',
            sortable: true,
            cell: (u) => (
                <div className={cn(
                    'inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[9px] font-black uppercase tracking-widest',
                    u.role === 'REVIEWER'
                        ? 'bg-violet-500/10 text-violet-400 border-violet-500/20'
                        : 'bg-primary/10 text-primary border-primary/20',
                )}>
                    <Shield className="w-3 h-3" />
                    {u.role}
                </div>
            ),
        },
        {
            header: 'Status',
            accessorKey: 'isActive',
            cell: (u) => (
                <span className={cn(
                    'px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest border',
                    u.isActive
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                        : 'bg-rose-500/10 text-rose-400 border-rose-500/20',
                )}>
                    {u.isActive ? 'Active' : 'Suspended'}
                </span>
            ),
        },
        {
            header: '',
            accessorKey: 'id',
            cell: () => (
                <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-800/60 border border-white/[0.06]">
                    <Lock className="w-3 h-3 text-slate-500" />
                    <span className="text-[9px] font-black uppercase tracking-widest text-slate-500">Provisioned</span>
                </div>
            ),
        },
    ];

    const personaColumns: Column<AgentPersona>[] = [
        {
            header: 'Persona',
            accessorKey: 'name',
            sortable: true,
            cell: (p) => (
                <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                        <Bot className="w-5 h-5 text-primary" />
                    </div>
                    <div>
                        <div className="font-bold text-slate-200">{p.name}</div>
                        {p.title && <div className="text-[10px] text-slate-500 font-bold uppercase tracking-tight">{p.title}</div>}
                    </div>
                </div>
            ),
        },
        {
            header: 'Lane',
            accessorKey: 'role',
            sortable: true,
            cell: (p) => (
                <div className={cn(
                    'inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[9px] font-black uppercase tracking-widest',
                    p.role === 'REVIEWER'
                        ? 'bg-violet-500/10 text-violet-400 border-violet-500/20'
                        : 'bg-primary/10 text-primary border-primary/20',
                )}>
                    <Bot className="w-3 h-3" />
                    {p.role}
                </div>
            ),
        },
        {
            header: 'Status',
            accessorKey: 'status',
            sortable: true,
            cell: (p) => (
                <button
                    onClick={() => handleTogglePersonaStatus(p)}
                    className={cn(
                        'px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest transition-all border',
                        p.status === 'ACTIVE'
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                            : 'bg-amber-500/10 text-amber-400 border-amber-500/20',
                    )}
                >
                    {p.status === 'ACTIVE' ? 'Active' : 'Paused'}
                </button>
            ),
        },
        {
            header: 'Skill Pool',
            accessorKey: 'budgetLimit',
            cell: (p: any) => {
                const skills: string[] = (p.capabilities as any)?.allowedSkills ?? [];
                if (skills.length === 0) {
                    return <span className="text-[10px] font-black uppercase tracking-widest text-amber-500/70">No skills assigned</span>;
                }
                return (
                    <div className="flex flex-wrap gap-1 max-w-[220px]">
                        {skills.slice(0, 3).map((s: string) => (
                            <span key={s} className="px-1.5 py-0.5 rounded bg-primary/10 border border-primary/20 text-[9px] font-black uppercase tracking-widest text-primary">{s}</span>
                        ))}
                        {skills.length > 3 && (
                            <span className="px-1.5 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] text-[9px] font-black text-slate-500">+{skills.length - 3}</span>
                        )}
                    </div>
                );
            },
        },
        {
            header: 'Budget',
            accessorKey: 'spendToDate',
            cell: (p) => (
                <span className="text-sm text-slate-400 font-mono">
                    {p.budgetLimit != null ? `₹${p.budgetLimit.toLocaleString()}` : '—'}
                </span>
            ),
        },
        {
            header: 'Actions',
            accessorKey: 'id',
            cell: (p) => (
                <div className="flex items-center gap-2">
                    <button
                        onClick={() => handleStartEditPersona(p)}
                        className="p-2 rounded-lg bg-white/[0.03] border border-white/[0.08] text-slate-500 hover:bg-primary/10 hover:text-primary transition-all opacity-0 group-hover:opacity-100"
                        title="Edit Persona"
                    >
                        <Pencil className="w-4 h-4" />
                    </button>
                    <button
                        onClick={() => handleTogglePersonaStatus(p)}
                        className="p-2 rounded-lg bg-white/[0.03] border border-white/[0.08] text-slate-500 hover:text-amber-400 hover:bg-amber-500/10 transition-all opacity-0 group-hover:opacity-100"
                        title={p.status === 'ACTIVE' ? 'Pause' : 'Resume'}
                    >
                        {p.status === 'ACTIVE' ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    </button>
                    <button
                        onClick={() => handleDeletePersona(p.id)}
                        className="p-2 rounded-lg bg-white/[0.03] border border-white/[0.08] text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-all opacity-0 group-hover:opacity-100"
                        title="Delete"
                    >
                        <Trash2 className="w-4 h-4" />
                    </button>
                </div>
            ),
        },
    ];

    // ── render ────────────────────────────────────────────────────────────────

    return (
        <div className="space-y-8">
            {/* ── Header ─────────────────────────────────────────────────────── */}
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
                <div className="space-y-2">
                    <h1 className="text-5xl font-extrabold font-outfit tracking-tighter uppercase">
                        Persona <span className="text-luxury-gradient">Directory.</span>
                    </h1>
                    <p className="text-slate-400 text-lg font-medium tracking-wide">
                        Human operators and AI agents across Doer, Reviewer, Client, and Admin lanes.
                    </p>
                </div>

                {/* Segmented control */}
                <div className="flex items-center bg-white/[0.03] border border-white/[0.08] rounded-2xl p-1.5 gap-1 shrink-0">
                    <button
                        onClick={() => setSegment('HUMAN')}
                        className={cn(
                            'flex items-center gap-2 px-5 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all',
                            segment === 'HUMAN' ? 'bg-primary text-black' : 'text-slate-500 hover:text-slate-300',
                        )}
                    >
                        <Users className="w-3.5 h-3.5" />
                        Human
                    </button>
                    <button
                        onClick={() => setSegment('AI')}
                        className={cn(
                            'flex items-center gap-2 px-5 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all',
                            segment === 'AI' ? 'bg-primary text-black' : 'text-slate-500 hover:text-slate-300',
                        )}
                    >
                        <Bot className="w-3.5 h-3.5" />
                        AI Persona
                    </button>
                </div>
            </div>

            {/* ── HUMAN segment ──────────────────────────────────────────────── */}
            {segment === 'HUMAN' && (
                <div className="space-y-6">
                    {/* Action bar */}
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                            <Users className="w-3.5 h-3.5 text-slate-500" />
                            <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                                Roles: DOER · REVIEWER · CLIENT · ADMIN
                            </span>
                        </div>
                        <div className="flex items-center gap-3">
                            <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleImportFile} />
                            <button
                                onClick={downloadTemplate}
                                className="h-12 px-5 rounded-2xl border border-white/[0.08] bg-white/[0.03] text-slate-400 hover:text-white hover:bg-white/[0.06] font-black text-xs uppercase tracking-widest flex items-center gap-2 transition-all active:scale-95"
                            >
                                <Download className="w-4 h-4" /> Template
                            </button>
                            <button
                                onClick={() => fileInputRef.current?.click()}
                                disabled={isImporting || !!licenseInfo?.isAtLimit}
                                title={licenseInfo?.isAtLimit ? 'Member limit reached — upgrade to add more' : undefined}
                                className={cn(
                                    'h-12 px-5 rounded-2xl border font-black text-xs uppercase tracking-widest flex items-center gap-2 transition-all active:scale-95',
                                    (isImporting || licenseInfo?.isAtLimit) ? 'border-white/10 text-slate-600 cursor-not-allowed' : 'border-white/[0.12] bg-white/[0.04] text-slate-300 hover:bg-white/[0.08] hover:text-white',
                                )}
                            >
                                <Upload className="w-4 h-4" />
                                {isImporting ? 'Importing…' : 'Import Roster'}
                            </button>
                            <button
                                onClick={() => { setSelectedUser(undefined); setIsUserModalOpen(true); }}
                                disabled={!!licenseInfo?.isAtLimit}
                                title={licenseInfo?.isAtLimit ? 'Member limit reached — upgrade to add more' : undefined}
                                className={cn(
                                    'h-12 px-6 rounded-2xl font-black text-xs uppercase tracking-widest flex items-center gap-2 transition-all active:scale-95',
                                    licenseInfo?.isAtLimit
                                        ? 'bg-white/[0.05] border border-white/[0.08] text-slate-500 cursor-not-allowed'
                                        : 'bg-primary text-black shadow-[0_10px_30px_rgba(0,120,255,0.2)] hover:bg-blue-400',
                                )}
                            >
                                <Plus className="w-4 h-4" /> Add Human Persona
                            </button>
                        </div>
                    </div>

                    {/* Paywall banner */}
                    {licenseInfo?.isAtLimit && (
                        <div className="flex items-center gap-4 p-4 bg-amber-500/10 border border-amber-500/20 rounded-2xl">
                            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                            <div className="flex-1">
                                <div className="text-xs font-black uppercase tracking-widest text-amber-400">
                                    Member Limit Reached — {licenseInfo.memberCount} / {licenseInfo.maxMembers} {licenseInfo.plan === 'COMMUNITY' ? '(Free Community Plan)' : ''}
                                </div>
                                <div className="text-xs text-slate-400 mt-0.5">
                                    Contact <span className="text-white font-bold">QAF Lab India</span> at{' '}
                                    <span className="text-primary font-mono">contact@qaflabindia.com</span> to obtain or upgrade your license.
                                </div>
                            </div>
                        </div>
                    )}

                    {importError && (
                        <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-rose-400 text-sm font-bold uppercase tracking-widest">{importError}</div>
                    )}
                    {importSummary && (
                        <div className="border border-white/[0.08] rounded-2xl overflow-hidden">
                            <div className="flex items-center gap-5 flex-wrap px-5 py-4 bg-white/[0.02] border-b border-white/[0.06]">
                                <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">Import Result</span>
                                <div className="flex items-center gap-1.5"><CheckCircle className="w-4 h-4 text-emerald-400" /><span className="text-sm font-bold text-emerald-400">{importSummary.created} Deployed</span></div>
                                {importSummary.skipped > 0 && <div className="flex items-center gap-1.5"><SkipForward className="w-4 h-4 text-amber-400" /><span className="text-sm font-bold text-amber-400">{importSummary.skipped} Skipped</span></div>}
                                {importSummary.failed > 0 && <div className="flex items-center gap-1.5"><XCircle className="w-4 h-4 text-rose-400" /><span className="text-sm font-bold text-rose-400">{importSummary.failed} Failed</span></div>}
                                {importSummary.teamsCreated > 0 && <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">· {importSummary.teamsCreated} cluster{importSummary.teamsCreated !== 1 ? 's' : ''} created</span>}
                                {nonOkRows.length > 0 && (
                                    <button onClick={() => setShowFailedRows((v) => !v)} className="ml-auto flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-slate-500 hover:text-slate-300 transition-colors">
                                        {showFailedRows ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                        {showFailedRows ? 'Hide' : 'Show'} details
                                    </button>
                                )}
                            </div>
                            {showFailedRows && (
                                <div className="divide-y divide-white/[0.05]">
                                    {teamGroups.map(([teamKey, rows]) => (
                                        <div key={teamKey}>
                                            <div className="flex items-center gap-2 px-5 py-2.5 bg-white/[0.01]">
                                                <Users className="w-3.5 h-3.5 text-slate-600" />
                                                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">{teamKey === '__unallocated__' ? 'Unallocated' : teamKey}</span>
                                                {rows[0]?.teamCreated && <span className="text-[9px] font-black uppercase tracking-widest text-primary bg-primary/10 border border-primary/20 px-1.5 py-0.5 rounded-full">New</span>}
                                            </div>
                                            {rows.map((r) => (
                                                <div key={r.row} className={cn('flex items-center gap-3 px-8 py-2 text-xs font-mono', r.status === 'created' ? 'text-emerald-400/80' : r.status === 'skipped' ? 'text-amber-400/80' : 'text-rose-400/80')}>
                                                    {r.status === 'created' && <CheckCircle className="w-3 h-3 shrink-0" />}
                                                    {r.status === 'skipped' && <SkipForward className="w-3 h-3 shrink-0" />}
                                                    {r.status === 'failed' && <XCircle className="w-3 h-3 shrink-0" />}
                                                    <span className="text-slate-300 truncate flex-1">{r.email}</span>
                                                    {r.error && <span className="text-[10px] opacity-60 shrink-0 truncate max-w-[200px]" title={r.error}>{r.error}</span>}
                                                    <span className="text-slate-700 shrink-0">row {r.row}</span>
                                                </div>
                                            ))}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {usersError && <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-rose-400 text-sm font-bold">{usersError}</div>}

                    <DataTable
                        columns={humanColumns}
                        data={humanUsers}
                        isLoading={usersLoading}
                        searchPlaceholder="Search by name or email…"
                        emptyMessage="No human personas found."
                        rowClassName="group"
                    />

                    <UserModal
                        isOpen={isUserModalOpen}
                        onClose={() => setIsUserModalOpen(false)}
                        onSuccess={fetchAll}
                        user={selectedUser}
                    />
                </div>
            )}

            {/* ── AI AGENT segment ───────────────────────────────────────────── */}
            {segment === 'AI' && (
                <div className="space-y-8">
                    {/* Roles note */}
                    <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.06] w-fit">
                        <Bot className="w-3.5 h-3.5 text-slate-500" />
                        <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                            Lanes: DOER · REVIEWER only — no login, no CLIENT / ADMIN roles
                        </span>
                    </div>

                    {/* ── Built-in provisioned agents ─── */}
                    <div className="space-y-3">
                        <div className="flex items-center gap-2">
                            <Lock className="w-3.5 h-3.5 text-slate-500" />
                            <span className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-500">Built-in LENS AI Agents</span>
                            <span className="text-[9px] font-black uppercase tracking-widest text-slate-600 px-2 py-0.5 rounded-full bg-white/[0.03] border border-white/[0.06]">Auto-provisioned · Read-only</span>
                        </div>
                        <DataTable
                            columns={builtInColumns}
                            data={builtInAgents}
                            isLoading={usersLoading}
                            emptyMessage="No built-in agents provisioned for this org."
                            rowClassName="group"
                        />
                    </div>

                    {/* ── Custom AI personas ─── */}
                    <div className="space-y-3">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <Bot className="w-3.5 h-3.5 text-primary" />
                                <span className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-300">Custom AI Personas</span>
                                <span className="text-[9px] font-black uppercase tracking-widest text-slate-600 px-2 py-0.5 rounded-full bg-white/[0.03] border border-white/[0.06]">Selectable in step executor</span>
                            </div>
                            <button
                                onClick={() => setShowCreatePersona((v) => !v)}
                                className="h-10 px-5 rounded-xl bg-primary text-black font-black text-xs uppercase tracking-widest flex items-center gap-2 shadow-[0_8px_20px_rgba(0,120,255,0.2)] hover:bg-blue-400 transition-all active:scale-95"
                            >
                                <Plus className="w-3.5 h-3.5" /> New Persona
                            </button>
                        </div>

                        {/* Create form */}
                        {showCreatePersona && (
                            <div className="bg-[#0a0f1e] border border-primary/20 rounded-2xl p-6 space-y-5">
                                <h3 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary">Register Custom AI Persona</h3>
                                <form onSubmit={handleCreatePersona} className="grid grid-cols-2 gap-4">
                                    <div className="col-span-2 space-y-1">
                                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Name</label>
                                        <input
                                            className="glass-input h-12 w-full"
                                            placeholder="e.g. Invoice Processor Doer"
                                            value={personaForm.name}
                                            onChange={(e) => setPersonaForm({ ...personaForm, name: e.target.value })}
                                            required
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Lane Role</label>
                                        <select
                                            className="glass-input h-12 w-full appearance-none"
                                            value={personaForm.role}
                                            onChange={(e) => setPersonaForm({ ...personaForm, role: e.target.value as 'DOER' | 'REVIEWER' })}
                                        >
                                            <option value="DOER">DOER — Execution Lane</option>
                                            <option value="REVIEWER">REVIEWER — Validation Lane</option>
                                        </select>
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Title (optional)</label>
                                        <input
                                            className="glass-input h-12 w-full"
                                            placeholder="e.g. Senior AP Specialist"
                                            value={personaForm.title}
                                            onChange={(e) => setPersonaForm({ ...personaForm, title: e.target.value })}
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Budget Limit (optional)</label>
                                        <input
                                            type="number"
                                            className="glass-input h-12 w-full font-mono"
                                            placeholder="e.g. 5000"
                                            value={personaForm.budgetLimit}
                                            onChange={(e) => setPersonaForm({ ...personaForm, budgetLimit: e.target.value })}
                                            min="0"
                                        />
                                    </div>

                                    {/* ── ASI Skill Pool picker ─────────────────────────────── */}
                                    <div className="col-span-2 space-y-2">
                                        <div className="flex items-center justify-between">
                                            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">
                                                Skill Pool <span className="text-primary">(ASI)</span>
                                            </label>
                                            <span className="text-[9px] font-black uppercase tracking-widest text-slate-600">
                                                {personaForm.allowedSkills.length === 0 ? 'No skills — add at least one' : `${personaForm.allowedSkills.length} skill${personaForm.allowedSkills.length !== 1 ? 's' : ''} selected`}
                                            </span>
                                        </div>

                                        {/* Chips */}
                                        {personaForm.allowedSkills.length > 0 && (
                                            <div className="flex flex-wrap gap-1.5 p-2 bg-black/20 rounded-xl border border-white/[0.06] min-h-[40px]">
                                                {personaForm.allowedSkills.map((name) => (
                                                    <span key={name} className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary/10 border border-primary/20 text-[10px] font-black uppercase tracking-widest text-primary">
                                                        {name}
                                                        <button type="button" onClick={() => removeSkill(name)} className="hover:text-rose-400 transition-colors ml-0.5">
                                                            <X className="w-3 h-3" />
                                                        </button>
                                                    </span>
                                                ))}
                                            </div>
                                        )}

                                        {/* Typeahead */}
                                        <div className="relative">
                                            <div className="flex items-center gap-2 glass-input h-11 px-3">
                                                <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                                <input
                                                    ref={skillInputRef}
                                                    type="text"
                                                    className="flex-1 bg-transparent text-sm font-bold text-slate-200 placeholder:text-slate-600 outline-none"
                                                    placeholder="Type to search skills…"
                                                    value={skillQuery}
                                                    onChange={(e) => { setSkillQuery(e.target.value); setSkillDropOpen(true); }}
                                                    onFocus={() => setSkillDropOpen(true)}
                                                    onBlur={() => setTimeout(() => setSkillDropOpen(false), 150)}
                                                />
                                            </div>
                                            {skillDropOpen && skillQuery.length > 0 && (
                                                <div className="absolute z-20 w-full mt-1 bg-[#0d1526] border border-white/[0.1] rounded-xl shadow-2xl overflow-hidden max-h-48 overflow-y-auto">
                                                    {filteredSkills.length === 0 ? (
                                                        <div className="px-4 py-3 text-[10px] font-black uppercase tracking-widest text-slate-500">No matching skills</div>
                                                    ) : (
                                                        filteredSkills.map((s) => (
                                                            <button
                                                                key={s.name}
                                                                type="button"
                                                                onMouseDown={() => addSkill(s.name)}
                                                                className="w-full px-4 py-2.5 text-left hover:bg-primary/10 transition-colors"
                                                            >
                                                                <div className="text-xs font-black text-slate-200">{s.name}</div>
                                                                {s.description && (
                                                                    <div className="text-[10px] text-slate-500 truncate mt-0.5">{s.description}</div>
                                                                )}
                                                            </button>
                                                        ))
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                        <p className="text-[10px] text-slate-600 ml-1">AGI (built-in agents) see all skills. Only custom ASI personas are restricted to this pool.</p>
                                    </div>

                                    <div className="col-span-2 flex justify-end gap-3">
                                        <button
                                            type="button"
                                            onClick={() => { setShowCreatePersona(false); setPersonaForm(EMPTY_PERSONA_FORM); }}
                                            className="px-5 py-2.5 rounded-xl bg-white/[0.05] border border-white/[0.1] text-xs font-black uppercase tracking-widest hover:bg-white/[0.1] transition-all"
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            type="submit"
                                            disabled={isCreatingPersona || !personaForm.name.trim()}
                                            className="px-7 py-2.5 rounded-xl bg-primary text-black font-black text-xs uppercase tracking-[0.2em] hover:bg-blue-400 transition-all active:scale-95 disabled:opacity-50"
                                        >
                                            {isCreatingPersona ? 'Creating…' : 'Create'}
                                        </button>
                                    </div>
                                </form>
                                {personasError && <p className="text-rose-400 text-xs font-bold">{personasError}</p>}
                            </div>
                        )}

                        {personasError && !showCreatePersona && (
                            <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-rose-400 text-sm font-bold">{personasError}</div>
                        )}

                        <DataTable
                            columns={personaColumns}
                            data={personas}
                            isLoading={personasLoading}
                            emptyMessage="No custom AI personas yet. Create one to pin it to specific workflow steps."
                            rowClassName="group"
                        />
                    </div>
                </div>
            )}

            {/* ── Edit AI Persona Modal ───────────────────────────────────────── */}
            {editingPersona && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
                    <div
                        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
                        onClick={() => !isSavingPersona && setEditingPersona(null)}
                    />
                    <div className="relative z-10 w-full max-w-2xl bg-[#0a0f1e] border border-primary/30 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6 max-h-[90vh] overflow-y-auto">
                        <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                                    <Bot className="w-5 h-5 text-primary" />
                                </div>
                                <div>
                                    <h2 className="text-lg font-black uppercase tracking-wider text-slate-100">
                                        Edit AI Persona
                                    </h2>
                                    <p className="text-xs text-slate-500 font-medium">
                                        Update persona attributes and configure the ASI skill pool
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => !isSavingPersona && setEditingPersona(null)}
                                className="p-2 rounded-xl bg-white/[0.03] border border-white/[0.08] text-slate-400 hover:text-white hover:bg-white/[0.06] transition-all"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <form onSubmit={handleUpdatePersona} className="space-y-5">
                            <div className="grid grid-cols-2 gap-4">
                                <div className="col-span-2 space-y-1">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Name</label>
                                    <input
                                        className="glass-input h-12 w-full"
                                        value={editingPersona.name}
                                        onChange={(e) => setEditingPersona({ ...editingPersona, name: e.target.value })}
                                        required
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Lane Role</label>
                                    <select
                                        className="glass-input h-12 w-full appearance-none"
                                        value={editingPersona.role}
                                        onChange={(e) => setEditingPersona({ ...editingPersona, role: e.target.value as 'DOER' | 'REVIEWER' })}
                                    >
                                        <option value="DOER">DOER — Execution Lane</option>
                                        <option value="REVIEWER">REVIEWER — Validation Lane</option>
                                    </select>
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Title</label>
                                    <input
                                        className="glass-input h-12 w-full"
                                        placeholder="e.g. Senior AP Specialist"
                                        value={editingPersona.title}
                                        onChange={(e) => setEditingPersona({ ...editingPersona, title: e.target.value })}
                                    />
                                </div>
                                <div className="col-span-2 space-y-1">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Budget Limit</label>
                                    <input
                                        type="number"
                                        className="glass-input h-12 w-full font-mono"
                                        placeholder="e.g. 5000"
                                        value={editingPersona.budgetLimit}
                                        onChange={(e) => setEditingPersona({ ...editingPersona, budgetLimit: e.target.value })}
                                        min="0"
                                    />
                                </div>

                                {/* ASI Skill Pool Picker */}
                                <div className="col-span-2 space-y-2">
                                    <div className="flex items-center justify-between">
                                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">
                                            Skill Pool <span className="text-primary">(ASI)</span>
                                        </label>
                                        <span className="text-[9px] font-black uppercase tracking-widest text-slate-600">
                                            {editingPersona.allowedSkills.length} skill{editingPersona.allowedSkills.length !== 1 ? 's' : ''} assigned
                                        </span>
                                    </div>

                                    {/* Removable chips */}
                                    {editingPersona.allowedSkills.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5 p-2 bg-black/20 rounded-xl border border-white/[0.06] min-h-[40px] max-h-36 overflow-y-auto">
                                            {editingPersona.allowedSkills.map((name) => (
                                                <span key={name} className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary/10 border border-primary/20 text-[10px] font-black uppercase tracking-widest text-primary">
                                                    {name}
                                                    <button
                                                        type="button"
                                                        onClick={() => setEditingPersona({
                                                            ...editingPersona,
                                                            allowedSkills: editingPersona.allowedSkills.filter((s) => s !== name),
                                                        })}
                                                        className="hover:text-rose-400 transition-colors ml-0.5"
                                                    >
                                                        <X className="w-3 h-3" />
                                                    </button>
                                                </span>
                                            ))}
                                        </div>
                                    )}

                                    {/* Searchable typeahead dropdown */}
                                    <div className="relative">
                                        <div className="flex items-center gap-2 glass-input h-11 px-3">
                                            <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                            <input
                                                ref={editSkillInputRef}
                                                type="text"
                                                className="flex-1 bg-transparent text-sm font-bold text-slate-200 placeholder:text-slate-600 outline-none"
                                                placeholder="Search skills to add to pool…"
                                                value={editSkillQuery}
                                                onChange={(e) => { setEditSkillQuery(e.target.value); setEditSkillDropOpen(true); }}
                                                onFocus={() => setEditSkillDropOpen(true)}
                                                onBlur={() => setTimeout(() => setEditSkillDropOpen(false), 150)}
                                            />
                                        </div>
                                        {editSkillDropOpen && editSkillQuery.length > 0 && (
                                            <div className="absolute z-20 w-full mt-1 bg-[#0d1526] border border-white/[0.1] rounded-xl shadow-2xl overflow-hidden max-h-48 overflow-y-auto">
                                                {allSkills
                                                    .filter((s) => !editingPersona.allowedSkills.includes(s.name) && s.name.toLowerCase().includes(editSkillQuery.toLowerCase()))
                                                    .map((s) => (
                                                        <button
                                                            key={s.name}
                                                            type="button"
                                                            onMouseDown={() => {
                                                                setEditingPersona({
                                                                    ...editingPersona,
                                                                    allowedSkills: [...editingPersona.allowedSkills, s.name],
                                                                });
                                                                setEditSkillQuery('');
                                                                editSkillInputRef.current?.focus();
                                                            }}
                                                            className="w-full px-4 py-2.5 text-left hover:bg-primary/10 transition-colors"
                                                        >
                                                            <div className="text-xs font-black text-slate-200">{s.name}</div>
                                                            {s.description && (
                                                                <div className="text-[10px] text-slate-500 truncate mt-0.5">{s.description}</div>
                                                            )}
                                                        </button>
                                                    ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>

                            <div className="flex justify-end gap-3 pt-2 border-t border-white/[0.08]">
                                <button
                                    type="button"
                                    onClick={() => !isSavingPersona && setEditingPersona(null)}
                                    className="px-5 py-2.5 rounded-xl bg-white/[0.05] border border-white/[0.1] text-xs font-black uppercase tracking-widest hover:bg-white/[0.1] transition-all"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSavingPersona || !editingPersona.name.trim()}
                                    className="px-6 py-2.5 rounded-xl bg-primary text-black font-black text-xs uppercase tracking-widest hover:bg-blue-400 transition-all disabled:opacity-50"
                                >
                                    {isSavingPersona ? 'Saving…' : 'Save Changes'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default PersonaHub;
