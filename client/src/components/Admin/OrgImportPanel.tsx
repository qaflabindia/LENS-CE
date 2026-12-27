import React, { useState, useRef, useCallback } from 'react';
import {
    X, Upload, Download, CheckCircle, XCircle, SkipForward,
    ChevronDown, ChevronUp, Users, Plus, FileSpreadsheet, BookOpen,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import api from '../../lib/api';
import { cn } from '../../lib/utils';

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

const TEMPLATE_CSV = [
    'firstName,lastName,email,role,teamName,isReviewer,phone,password',
    'John,Doe,john.doe@acme.com,DOER,Alpha Cluster,false,+91 98765 43210,',
    'Jane,Smith,jane.smith@acme.com,REVIEWER,Alpha Cluster,true,,',
    'Alice,Wong,alice.wong@acme.com,CLIENT,Sales Cluster,false,,',
    'Bob,Chen,bob.chen@acme.com,DOER,,false,,',
].join('\n');

const SCHEMA = [
    { field: 'firstName',  aliases: 'First Name',                       req: true,  spec: 'Max 100 chars' },
    { field: 'lastName',   aliases: 'Last Name',                        req: true,  spec: 'Max 100 chars' },
    { field: 'email',      aliases: 'Email',                            req: true,  spec: 'Unique · valid format' },
    { field: 'role',       aliases: 'Role',                             req: true,  spec: 'DOER · REVIEWER · CLIENT · ADMIN' },
    { field: 'teamName',   aliases: 'Team Name · Team',                 req: false, spec: 'Cluster auto-initialised if new' },
    { field: 'isReviewer', aliases: 'Is Reviewer',                      req: false, spec: 'true / yes / 1' },
    { field: 'phone',      aliases: 'Phone · Mobile · Contact Number',  req: false, spec: '+91 98765 43210' },
    { field: 'password',   aliases: 'Password',                         req: false, spec: 'Auto-generated (12 chars) if omitted' },
];

interface Props {
    isOpen: boolean;
    onClose: () => void;
    onImported?: () => void;
}

const OrgImportPanel: React.FC<Props> = ({ isOpen, onClose, onImported }) => {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [dragActive, setDragActive] = useState(false);
    const [isImporting, setIsImporting] = useState(false);
    const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
    const [importError, setImportError] = useState<string | null>(null);
    const [showSchema, setShowSchema] = useState(false);
    const [expandedClusters, setExpandedClusters] = useState<Set<string>>(new Set());

    const downloadTemplate = () => {
        const blob = new Blob([TEMPLATE_CSV], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'lens-roster-template.csv';
        a.click();
        URL.revokeObjectURL(url);
    };

    const submitFile = useCallback(async (file: File) => {
        setIsImporting(true);
        setImportSummary(null);
        setImportError(null);
        setExpandedClusters(new Set());

        const form = new FormData();
        form.append('file', file);

        try {
            const res = await api.post('/users/import', form, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            setImportSummary(res.data.data);
            onImported?.();
        } catch (err: any) {
            setImportError(err.response?.data?.message ?? 'Roster deployment failed — verify file format and retry.');
        } finally {
            setIsImporting(false);
        }
    }, [onImported]);

    const handleDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        setDragActive(false);
        const file = e.dataTransfer.files?.[0];
        if (file) submitFile(file);
    }, [submitFile]);

    const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) submitFile(file);
    }, [submitFile]);

    const toggleCluster = (key: string) =>
        setExpandedClusters((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key); else next.add(key);
            return next;
        });

    const clusterGroups: [string, ImportRowResult[]][] = importSummary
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

    const reset = () => { setImportSummary(null); setImportError(null); };

    return (
        <AnimatePresence>
            {isOpen && (
                <>
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40"
                        onClick={onClose}
                    />

                    <motion.div
                        initial={{ x: '100%' }}
                        animate={{ x: 0 }}
                        exit={{ x: '100%' }}
                        transition={{ type: 'spring', damping: 30, stiffness: 300 }}
                        className="fixed right-0 top-0 h-full w-full max-w-xl bg-[#070c1a] border-l border-white/[0.06] z-50 flex flex-col shadow-[-40px_0_80px_rgba(0,0,0,0.5)]"
                    >
                        {/* Header */}
                        <div className="flex items-center justify-between px-8 py-6 border-b border-white/[0.06] shrink-0">
                            <div className="flex items-center gap-4">
                                <div className="w-10 h-10 rounded-xl bg-secondary/10 border border-secondary/20 flex items-center justify-center">
                                    <FileSpreadsheet className="w-5 h-5 text-secondary" />
                                </div>
                                <div>
                                    <h2 className="text-lg font-extrabold font-outfit uppercase tracking-tight">
                                        Deploy Cluster Roster
                                    </h2>
                                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mt-0.5">
                                        Excel · CSV · 500 personas max · 5 MB
                                    </p>
                                </div>
                            </div>
                            <button
                                onClick={onClose}
                                className="p-2 rounded-xl hover:bg-white/[0.05] transition-colors text-slate-500 hover:text-white"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto custom-scrollbar px-8 py-6 space-y-5">

                            {/* Roster schema */}
                            <div className="border border-white/[0.07] rounded-2xl overflow-hidden">
                                <button
                                    onClick={() => setShowSchema((v) => !v)}
                                    className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-white/[0.03] transition-colors"
                                >
                                    <div className="flex items-center gap-2">
                                        <BookOpen className="w-3.5 h-3.5 text-slate-500" />
                                        <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                                            Roster Schema
                                        </span>
                                    </div>
                                    {showSchema
                                        ? <ChevronUp className="w-4 h-4 text-slate-600" />
                                        : <ChevronDown className="w-4 h-4 text-slate-600" />
                                    }
                                </button>

                                {showSchema && (
                                    <table className="w-full text-[11px] border-t border-white/[0.06]">
                                        <thead>
                                            <tr className="bg-white/[0.02]">
                                                <th className="text-left px-5 py-2.5 text-[9px] font-black uppercase tracking-widest text-slate-600">Field</th>
                                                <th className="text-center px-4 py-2.5 text-[9px] font-black uppercase tracking-widest text-slate-600">Req</th>
                                                <th className="text-left px-4 py-2.5 text-[9px] font-black uppercase tracking-widest text-slate-600">Spec</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {SCHEMA.map((col) => (
                                                <tr key={col.field} className="border-t border-white/[0.04] hover:bg-white/[0.02] transition-colors">
                                                    <td className="px-5 py-2.5">
                                                        <span className="font-mono font-bold text-slate-300">{col.field}</span>
                                                        <div className="text-[9px] text-slate-600 mt-0.5">{col.aliases}</div>
                                                    </td>
                                                    <td className="px-4 py-2.5 text-center">
                                                        {col.req
                                                            ? <span className="text-rose-400 font-black text-xs">✓</span>
                                                            : <span className="text-slate-700 text-xs">—</span>
                                                        }
                                                    </td>
                                                    <td className="px-4 py-2.5 text-slate-500 leading-relaxed">{col.spec}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}
                            </div>

                            {/* Template download */}
                            <button
                                onClick={downloadTemplate}
                                className="w-full flex items-center justify-center gap-2 h-11 rounded-xl border border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05] text-slate-400 hover:text-white text-[10px] font-black uppercase tracking-widest transition-all active:scale-95"
                            >
                                <Download className="w-4 h-4" />
                                Download Roster Template
                            </button>

                            {/* Drop zone */}
                            {!importSummary && (
                                <div
                                    onDragEnter={(e) => { e.preventDefault(); setDragActive(true); }}
                                    onDragLeave={(e) => { e.preventDefault(); setDragActive(false); }}
                                    onDragOver={(e) => e.preventDefault()}
                                    onDrop={handleDrop}
                                    className={cn(
                                        "rounded-2xl border-2 border-dashed transition-all duration-200",
                                        dragActive
                                            ? "border-secondary/50 bg-secondary/5"
                                            : "border-white/[0.08] hover:border-white/[0.18] bg-white/[0.01]"
                                    )}
                                >
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        accept=".xlsx,.xls,.csv"
                                        className="hidden"
                                        onChange={handleFileInput}
                                    />

                                    <div className="flex flex-col items-center justify-center py-14 px-6 text-center">
                                        {isImporting ? (
                                            <>
                                                <div className="w-10 h-10 border-2 border-secondary/20 border-t-secondary rounded-full animate-spin mb-5" />
                                                <p className="text-sm font-bold text-slate-400 uppercase tracking-widest">Parsing roster…</p>
                                            </>
                                        ) : (
                                            <>
                                                <div className="w-14 h-14 rounded-2xl bg-white/[0.03] border border-white/[0.06] flex items-center justify-center mb-5">
                                                    <Upload className="w-6 h-6 text-slate-500" />
                                                </div>
                                                <p className="text-sm font-bold text-slate-300 mb-1 uppercase tracking-wide">
                                                    Drop roster file here
                                                </p>
                                                <p className="text-[11px] text-slate-600 mb-6">
                                                    .xlsx · .xls · .csv · up to 5 MB
                                                </p>
                                                <button
                                                    onClick={() => fileInputRef.current?.click()}
                                                    className="px-6 py-2.5 rounded-xl bg-secondary text-black font-black text-xs uppercase tracking-widest hover:bg-fuchsia-400 transition-all active:scale-95"
                                                >
                                                    Select File
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* Deployment error */}
                            {importError && (
                                <div className="px-5 py-4 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-rose-400 text-sm font-bold">
                                    {importError}
                                </div>
                            )}

                            {/* Deployment results */}
                            {importSummary && (
                                <div className="space-y-4">

                                    {/* Summary */}
                                    <div className="flex items-center gap-5 flex-wrap px-1">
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
                                            <div className="flex items-center gap-1.5">
                                                <Plus className="w-3.5 h-3.5 text-secondary" />
                                                <span className="text-sm font-bold text-secondary">
                                                    {importSummary.teamsCreated} Cluster{importSummary.teamsCreated !== 1 ? 's' : ''} Initialised
                                                </span>
                                            </div>
                                        )}
                                    </div>

                                    {/* Cluster breakdown */}
                                    <div className="space-y-2">
                                        {clusterGroups.map(([clusterKey, rows]) => {
                                            const isUnallocated = clusterKey === '__unallocated__';
                                            const label = isUnallocated ? 'Unallocated' : clusterKey;
                                            const wasInitialised = !isUnallocated && rows[0]?.teamCreated;
                                            const isExpanded = expandedClusters.has(clusterKey);
                                            const counts = {
                                                deployed: rows.filter((r) => r.status === 'created').length,
                                                skipped:  rows.filter((r) => r.status === 'skipped').length,
                                                failed:   rows.filter((r) => r.status === 'failed').length,
                                            };

                                            return (
                                                <div key={clusterKey} className="border border-white/[0.07] rounded-2xl overflow-hidden">
                                                    <button
                                                        onClick={() => toggleCluster(clusterKey)}
                                                        className="w-full flex items-center gap-3 px-5 py-3.5 hover:bg-white/[0.03] transition-colors text-left"
                                                    >
                                                        <div className={cn(
                                                            "w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border",
                                                            isUnallocated
                                                                ? "bg-white/[0.03] border-white/[0.07]"
                                                                : "bg-secondary/10 border-secondary/20"
                                                        )}>
                                                            <Users className={cn("w-4 h-4", isUnallocated ? "text-slate-600" : "text-secondary")} />
                                                        </div>

                                                        <div className="flex-1 min-w-0">
                                                            <div className="flex items-center gap-2">
                                                                <span className="text-sm font-bold text-slate-200 truncate">{label}</span>
                                                                {wasInitialised && (
                                                                    <span className="text-[9px] font-black uppercase tracking-widest text-secondary bg-secondary/10 border border-secondary/20 px-2 py-0.5 rounded-full shrink-0">
                                                                        New
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="flex items-center gap-3 mt-0.5">
                                                                {counts.deployed > 0 && <span className="text-[10px] text-emerald-400 font-bold">{counts.deployed} deployed</span>}
                                                                {counts.skipped  > 0 && <span className="text-[10px] text-amber-400 font-bold">{counts.skipped} skipped</span>}
                                                                {counts.failed   > 0 && <span className="text-[10px] text-rose-400 font-bold">{counts.failed} failed</span>}
                                                            </div>
                                                        </div>

                                                        {isExpanded
                                                            ? <ChevronUp className="w-4 h-4 text-slate-600 shrink-0" />
                                                            : <ChevronDown className="w-4 h-4 text-slate-600 shrink-0" />
                                                        }
                                                    </button>

                                                    {isExpanded && (
                                                        <div className="border-t border-white/[0.06] divide-y divide-white/[0.04]">
                                                            {rows.map((r) => (
                                                                <div key={r.row} className="flex items-center gap-3 px-5 py-2.5">
                                                                    {r.status === 'created' && <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                                                                    {r.status === 'skipped' && <SkipForward  className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                                                                    {r.status === 'failed'  && <XCircle      className="w-3.5 h-3.5 text-rose-400 shrink-0" />}
                                                                    <span className="text-[11px] font-mono text-slate-300 truncate flex-1">{r.email}</span>
                                                                    {r.error && (
                                                                        <span
                                                                            className="text-[10px] text-rose-400/70 font-medium shrink-0 truncate max-w-[140px]"
                                                                            title={r.error}
                                                                        >
                                                                            {r.error}
                                                                        </span>
                                                                    )}
                                                                    <span className="text-[9px] text-slate-700 shrink-0">row {r.row}</span>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>

                                    <button
                                        onClick={reset}
                                        className="w-full flex items-center justify-center gap-2 h-11 rounded-xl border border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05] text-slate-400 hover:text-white text-[10px] font-black uppercase tracking-widest transition-all active:scale-95"
                                    >
                                        <Upload className="w-4 h-4" />
                                        Deploy Another Roster
                                    </button>
                                </div>
                            )}
                        </div>
                    </motion.div>
                </>
            )}
        </AnimatePresence>
    );
};

export default OrgImportPanel;
