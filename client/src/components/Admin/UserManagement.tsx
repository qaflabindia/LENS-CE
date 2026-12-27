import React, { useState, useEffect, useRef } from 'react';
import {
    Users as UsersIcon,
    Shield,
    Trash2,
    Upload,
    Download,
    CheckCircle,
    XCircle,
    SkipForward,
    ChevronDown,
    ChevronUp,
} from 'lucide-react';
import api from '../../lib/api';
import { cn } from '../../lib/utils';
import UserModal from './UserModal';
import { Plus } from 'lucide-react';
import DataTable, { type Column } from '../ui/DataTable';

interface User {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
    role: string;
    isActive: boolean;
    createdAt: string;
    organization: {
        name: string;
    };
    holidaySetId?: string | null;
    holidaySet?: {
        id: string;
        name: string;
        code: string;
    } | null;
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

const UserManagement: React.FC = () => {
    const [users, setUsers] = useState<User[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [selectedUser, setSelectedUser] = useState<User | undefined>(undefined);

    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isImporting, setIsImporting] = useState(false);
    const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
    const [importError, setImportError] = useState<string | null>(null);
    const [showFailedRows, setShowFailedRows] = useState(false);

    useEffect(() => {
        fetchUsers();
    }, []);

    const fetchUsers = async () => {
        setIsLoading(true);
        try {
            const response = await api.get('/users');
            setUsers(response.data.data);
        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to fetch users');
        } finally {
            setIsLoading(false);
        }
    };

    const handleToggleStatus = async (user: User) => {
        try {
            await api.patch(`/users/${user.id}`, { isActive: !user.isActive });
            fetchUsers();
        } catch (err: any) {
            alert(err.response?.data?.message || 'Failed to update user status');
        }
    };

    const handleDeleteUser = async (id: string) => {
        if (!confirm('Are you sure you want to delete this user?')) return;
        try {
            await api.delete(`/users/${id}`);
            fetchUsers();
        } catch (err: any) {
            alert(err.response?.data?.message || 'Failed to delete user');
        }
    };

    const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!e.target.files) return;
        e.target.value = '';
        if (!file) return;

        setIsImporting(true);
        setImportSummary(null);
        setImportError(null);
        setShowFailedRows(false);

        const form = new FormData();
        form.append('file', file);

        try {
            const res = await api.post('/users/import', form, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            setImportSummary(res.data.data);
            fetchUsers();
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

    // Group results by cluster for structured display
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

    const columns: Column<User>[] = [
        {
            header: 'Identity',
            accessorKey: 'email',
            sortable: true,
            cell: (user) => (
                <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                        <UsersIcon className="w-5 h-5 text-primary" />
                    </div>
                    <div className="flex flex-col">
                        <span className="font-bold text-slate-200">
                            {user.firstName} {user.lastName}
                        </span>
                        <span className="text-[10px] text-slate-500 font-bold uppercase tracking-tight">{user.email}</span>
                    </div>
                </div>
            )
        },
        {
            header: 'Hub',
            accessorKey: 'organization.name',
            sortable: true,
            cell: (user) => (
                <span className="text-sm text-slate-500 font-medium whitespace-nowrap">
                    {user.organization.name}
                </span>
            )
        },
        {
            header: 'Role',
            accessorKey: 'role',
            sortable: true,
            cell: (user) => (
                <div className="flex items-center">
                    <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 border border-primary/20">
                        <Shield className="w-3 h-3 text-primary" />
                        <span className="text-[9px] font-black uppercase tracking-widest text-primary">{user.role}</span>
                    </div>
                </div>
            )
        },
        {
            header: 'Status',
            accessorKey: 'isActive',
            sortable: true,
            cell: (user) => (
                <button
                    onClick={() => handleToggleStatus(user)}
                    className={cn(
                        "px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest transition-all",
                        user.isActive
                            ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                            : "bg-rose-500/10 text-rose-400 border border-rose-500/20"
                    )}
                >
                    {user.isActive ? 'Active' : 'Suspended'}
                </button>
            )
        },
        {
            header: 'Actions',
            accessorKey: 'id',
            cell: (user) => (
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => {
                            setSelectedUser(user);
                            setIsModalOpen(true);
                        }}
                        className="p-2 rounded-lg bg-white/[0.03] border border-white/[0.08] text-slate-500 hover:bg-primary/10 hover:text-primary transition-all opacity-0 group-hover:opacity-100"
                    >
                        <Shield className="w-4 h-4" />
                    </button>
                    <button
                        onClick={() => handleDeleteUser(user.id)}
                        className="p-2 rounded-lg bg-white/[0.03] border border-white/[0.08] text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 transition-all opacity-0 group-hover:opacity-100"
                    >
                        <Trash2 className="w-4 h-4" />
                    </button>
                </div>
            )
        }
    ];

    return (
        <div className="space-y-8">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="space-y-2">
                    <h1 className="text-5xl font-extrabold font-outfit tracking-tighter uppercase">
                        User <span className="text-luxury-gradient">Directory.</span>
                    </h1>
                    <p className="text-slate-400 text-lg font-medium tracking-wide">Manage access control and identity across the ecosystem.</p>
                </div>

                <div className="flex items-center gap-3">
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept=".xlsx,.xls,.csv"
                        className="hidden"
                        onChange={handleImportFile}
                    />

                    <button
                        onClick={downloadTemplate}
                        className="h-14 px-5 rounded-2xl border border-white/[0.08] bg-white/[0.03] text-slate-400 hover:text-white hover:bg-white/[0.06] font-black text-xs uppercase tracking-widest flex items-center gap-2 transition-all active:scale-95"
                        title="Download CSV template"
                    >
                        <Download className="w-4 h-4" />
                        Template
                    </button>

                    <button
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isImporting}
                        className={cn(
                            "h-14 px-6 rounded-2xl border font-black text-sm uppercase tracking-widest flex items-center gap-2 transition-all active:scale-95",
                            isImporting
                                ? "border-white/10 text-slate-600 cursor-not-allowed"
                                : "border-white/[0.12] bg-white/[0.04] text-slate-300 hover:bg-white/[0.08] hover:text-white"
                        )}
                    >
                        <Upload className="w-4 h-4" />
                        {isImporting ? 'Importing…' : 'Import Roster'}
                    </button>

                    <button
                        onClick={() => {
                            setSelectedUser(undefined);
                            setIsModalOpen(true);
                        }}
                        className="h-14 px-8 rounded-2xl bg-primary text-black font-black text-sm uppercase tracking-widest flex items-center gap-3 shadow-[0_20px_40px_rgba(0,120,255,0.2)] hover:bg-blue-400 transition-all active:scale-95"
                    >
                        <Plus className="w-5 h-5" /> Initialize Persona
                    </button>
                </div>
            </div>

            {/* Import error banner */}
            {importError && (
                <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-rose-400 text-sm font-bold uppercase tracking-widest">
                    {importError}
                </div>
            )}

            {/* Import results — grouped by team */}
            {importSummary && (
                <div className="border border-white/[0.08] rounded-2xl overflow-hidden">
                    {/* Summary bar */}
                    <div className="flex items-center gap-5 flex-wrap px-5 py-4 bg-white/[0.02] border-b border-white/[0.06]">
                        <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">Deployment Result</span>
                        <div className="flex items-center gap-1.5">
                            <CheckCircle className="w-4 h-4 text-emerald-400" />
                            <span className="text-sm font-bold text-emerald-400">{importSummary.created} Deployed</span>
                        </div>
                        {importSummary.skipped > 0 && (
                            <div className="flex items-center gap-1.5">
                                <SkipForward className="w-4 h-4 text-amber-400" />
                                <span className="text-sm font-bold text-amber-400">{importSummary.skipped} Skipped</span>
                            </div>
                        )}
                        {importSummary.failed > 0 && (
                            <div className="flex items-center gap-1.5">
                                <XCircle className="w-4 h-4 text-rose-400" />
                                <span className="text-sm font-bold text-rose-400">{importSummary.failed} Failed</span>
                            </div>
                        )}
                        {importSummary.teamsCreated > 0 && (
                            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                                · {importSummary.teamsCreated} cluster{importSummary.teamsCreated !== 1 ? 's' : ''} initialised
                            </span>
                        )}
                        {nonOkRows.length > 0 && (
                            <button
                                onClick={() => setShowFailedRows((v) => !v)}
                                className="ml-auto flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-slate-500 hover:text-slate-300 transition-colors"
                            >
                                {showFailedRows ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                {showFailedRows ? 'Hide' : 'Show'} details
                            </button>
                        )}
                    </div>

                    {/* Cluster groups (expanded when details toggled) */}
                    {showFailedRows && (
                        <div className="divide-y divide-white/[0.05]">
                            {teamGroups.map(([teamKey, rows]) => {
                                const isNone = teamKey === '__unallocated__';
                                const label = isNone ? 'Unallocated' : teamKey;
                                const wasCreated = !isNone && rows[0]?.teamCreated;
                                return (
                                    <div key={teamKey}>
                                        <div className="flex items-center gap-2 px-5 py-2.5 bg-white/[0.01]">
                                            <UsersIcon className="w-3.5 h-3.5 text-slate-600" />
                                            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">{label}</span>
                                            {wasCreated && (
                                                <span className="text-[9px] font-black uppercase tracking-widest text-primary bg-primary/10 border border-primary/20 px-1.5 py-0.5 rounded-full">New</span>
                                            )}
                                        </div>
                                        {rows.map((r) => (
                                            <div
                                                key={r.row}
                                                className={cn(
                                                    "flex items-center gap-3 px-8 py-2 text-xs font-mono",
                                                    r.status === 'created' ? "text-emerald-400/80" :
                                                    r.status === 'skipped' ? "text-amber-400/80" : "text-rose-400/80"
                                                )}
                                            >
                                                {r.status === 'created' && <CheckCircle className="w-3 h-3 shrink-0" />}
                                                {r.status === 'skipped' && <SkipForward className="w-3 h-3 shrink-0" />}
                                                {r.status === 'failed'  && <XCircle    className="w-3 h-3 shrink-0" />}
                                                <span className="text-slate-300 truncate flex-1">{r.email}</span>
                                                {r.error && <span className="text-[10px] opacity-60 shrink-0 truncate max-w-[200px]" title={r.error}>{r.error}</span>}
                                                <span className="text-slate-700 shrink-0">row {r.row}</span>
                                            </div>
                                        ))}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {error && (
                <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-rose-400 text-sm font-bold uppercase tracking-widest">
                    {error}
                </div>
            )}

            <DataTable
                data={users}
                columns={columns}
                isLoading={isLoading}
                searchPlaceholder="Identify user or organization..."
                emptyMessage="No users found in matrix"
            />

            <UserModal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                onSuccess={fetchUsers}
                user={selectedUser}
            />
        </div>
    );
};

export default UserManagement;
