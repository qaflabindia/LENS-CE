import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertTriangle,
    CheckSquare,
    ChevronDown,
    ChevronUp,
    Download,
    File,
    Folder,
    FolderPlus,
    FolderTree,
    Grid2X2,
    HardDrive,
    LayoutList,
    Loader2,
    MoveRight,
    Pencil,
    RefreshCw,
    Square,
    Trash2,
    Upload,
} from 'lucide-react';
import Layout from '../components/layout/Layout';
import api from '../lib/api';
import { cn } from '../lib/utils';

type EntryType = 'file' | 'directory' | 'symlink' | 'other';
type WorkspaceScope = 'tenant' | 'system';
type ViewMode = 'list' | 'grid';
type SortKey = 'name' | 'type' | 'size' | 'modified';
type SortDir = 'asc' | 'desc';

interface WorkspaceRoot {
    id: string;
    label: string;
    path: string;
    scope: WorkspaceScope;
}

interface WorkspaceEntry {
    name: string;
    path: string;
    type: EntryType;
    sizeBytes: number | null;
    modifiedAt: string | null;
    canOpen: boolean;
}

interface WorkspaceListResult {
    root: WorkspaceRoot;
    path: string;
    parentPath: string | null;
    entries: WorkspaceEntry[];
    truncated: boolean;
}

const formatSize = (size: number | null) => {
    if (size === null) return '-';
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    if (size < 1024 * 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`;
    return `${(size / 1024 / 1024 / 1024).toFixed(1)} GB`;
};

const formatDate = (value: string | null) => {
    if (!value) return '-';
    return new Date(value).toLocaleString('en-IN', {
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
    });
};

const apiErrorMessage = (error: unknown, fallback: string) => {
    const maybe = error as { response?: { data?: { message?: string } } };
    return maybe.response?.data?.message || fallback;
};

const normalizePathInput = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return '/';
    return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
};

function sortEntries(entries: WorkspaceEntry[], key: SortKey, dir: SortDir): WorkspaceEntry[] {
    return [...entries].sort((a, b) => {
        if (a.type === 'directory' && b.type !== 'directory') return -1;
        if (a.type !== 'directory' && b.type === 'directory') return 1;
        let cmp = 0;
        switch (key) {
            case 'name':     cmp = a.name.localeCompare(b.name); break;
            case 'type':     cmp = a.type.localeCompare(b.type); break;
            case 'size':     cmp = (a.sizeBytes ?? 0) - (b.sizeBytes ?? 0); break;
            case 'modified': cmp = (a.modifiedAt ?? '').localeCompare(b.modifiedAt ?? ''); break;
        }
        return dir === 'asc' ? cmp : -cmp;
    });
}

// Inline checkbox — avoids a native input so click propagation is fully controlled
const EntryCheckbox = ({
    checked,
    indeterminate,
    onChange,
}: {
    checked: boolean;
    indeterminate?: boolean;
    onChange: () => void;
}) => (
    <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onChange(); }}
        className={cn(
            'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
            checked || indeterminate
                ? 'border-primary bg-primary/20 text-primary'
                : 'border-white/20 bg-transparent text-text-muted hover:border-primary/50',
        )}
        aria-checked={indeterminate ? 'mixed' : checked}
    >
        {indeterminate ? (
            <span className="block h-0.5 w-2 bg-primary rounded" />
        ) : checked ? (
            <svg viewBox="0 0 10 8" className="h-2.5 w-2.5 fill-none stroke-current" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M1 4l3 3L9 1" />
            </svg>
        ) : null}
    </button>
);

const WorkspacePage: React.FC = () => {
    const [roots, setRoots] = useState<WorkspaceRoot[]>([]);
    const [rootId, setRootId] = useState('');
    const [currentRoot, setCurrentRoot] = useState<WorkspaceRoot | null>(null);
    const [currentPath, setCurrentPath] = useState('/');
    const [pathInput, setPathInput] = useState('/');
    const [parentPath, setParentPath] = useState<string | null>(null);
    const [entries, setEntries] = useState<WorkspaceEntry[]>([]);
    const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
    const [truncated, setTruncated] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [isUploading, setIsUploading] = useState(false);
    const [isDownloading, setIsDownloading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [viewMode, setViewMode] = useState<ViewMode>('list');
    const [sortKey, setSortKey] = useState<SortKey>('name');
    const [sortDir, setSortDir] = useState<SortDir>('asc');

    // deleteTarget is an array — single-item and bulk delete share the same modal
    const [deleteTarget, setDeleteTarget] = useState<WorkspaceEntry[]>([]);
    const [isDeleting, setIsDeleting] = useState(false);

    const [renameTarget, setRenameTarget] = useState<WorkspaceEntry | null>(null);
    const [renameValue, setRenameValue] = useState('');
    const [isRenaming, setIsRenaming] = useState(false);
    const renameInputRef = useRef<HTMLInputElement>(null);

    const [folderModalOpen, setFolderModalOpen] = useState(false);
    const [folderName, setFolderName] = useState('');
    const [isCreatingFolder, setIsCreatingFolder] = useState(false);
    const folderInputRef = useRef<HTMLInputElement>(null);

    const [moveTarget, setMoveTarget] = useState<WorkspaceEntry[]>([]);
    const [moveDestination, setMoveDestination] = useState('/');
    const [isMoving, setIsMoving] = useState(false);
    const moveInputRef = useRef<HTMLInputElement>(null);

    const selectedRoot = useMemo(
        () => roots.find((r) => r.id === rootId) || null,
        [roots, rootId],
    );

    const visibleEntries = useMemo(
        () => sortEntries(entries, sortKey, sortDir),
        [entries, sortKey, sortDir],
    );

    const selectedEntries = useMemo(
        () => visibleEntries.filter((e) => selectedPaths.has(e.path)),
        [visibleEntries, selectedPaths],
    );

    const allVisibleSelected = visibleEntries.length > 0 && visibleEntries.every((e) => selectedPaths.has(e.path));
    const someVisibleSelected = selectedPaths.size > 0 && !allVisibleSelected;

    const toggleEntry = (entryPath: string) => {
        setSelectedPaths((prev) => {
            const next = new Set(prev);
            if (next.has(entryPath)) next.delete(entryPath);
            else next.add(entryPath);
            return next;
        });
    };

    const selectOnly = (entryPath: string) => setSelectedPaths(new Set([entryPath]));

    const toggleSelectAll = () =>
        setSelectedPaths(allVisibleSelected ? new Set() : new Set(visibleEntries.map((e) => e.path)));

    const loadRoots = useCallback(async () => {
        setError(null);
        try {
            const response = await api.get('/workspace/roots');
            const nextRoots: WorkspaceRoot[] = response.data.data || [];
            setRoots(nextRoots);
            setRootId((current) => current || nextRoots[0]?.id || '');
        } catch (err: unknown) {
            setError(apiErrorMessage(err, 'Failed to load workspace roots'));
        }
    }, []);

    const loadDirectory = useCallback(async (nextPath: string, nextRootId = rootId) => {
        if (!nextRootId) return;
        setIsLoading(true);
        setError(null);
        try {
            const response = await api.post('/workspace/list', {
                rootId: nextRootId,
                path: normalizePathInput(nextPath),
            });
            const data: WorkspaceListResult = response.data.data;
            setCurrentRoot(data.root);
            setEntries(data.entries);
            setCurrentPath(data.path);
            setPathInput(data.path);
            setParentPath(data.parentPath);
            setSelectedPaths(new Set());
            setTruncated(data.truncated);
        } catch (err: unknown) {
            setError(apiErrorMessage(err, 'Failed to list workspace path'));
        } finally {
            setIsLoading(false);
        }
    }, [rootId]);

    const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.target.files ?? []);
        if (files.length === 0 || !rootId) return;
        if (fileInputRef.current) fileInputRef.current.value = '';
        setIsUploading(true);
        setError(null);
        try {
            for (const file of files) {
                const formData = new FormData();
                formData.append('rootId', rootId);
                formData.append('path', currentPath);
                formData.append('file', file);
                await api.post('/workspace/upload', formData, {
                    headers: { 'Content-Type': 'multipart/form-data' },
                });
            }
            await loadDirectory(currentPath);
        } catch (err: unknown) {
            setError(apiErrorMessage(err, 'Upload failed'));
        } finally {
            setIsUploading(false);
        }
    };

    const handleDownload = async (targets: WorkspaceEntry[]) => {
        const files = targets.filter((e) => e.type === 'file');
        if (!files.length || !rootId) return;
        setIsDownloading(true);
        setError(null);
        try {
            for (let i = 0; i < files.length; i++) {
                const file = files[i];
                const response = await api.get('/workspace/download', {
                    params: { rootId, path: file.path },
                    responseType: 'blob',
                });
                const url = URL.createObjectURL(response.data as Blob);
                const anchor = document.createElement('a');
                anchor.href = url;
                anchor.download = file.name;
                document.body.appendChild(anchor);
                anchor.click();
                document.body.removeChild(anchor);
                URL.revokeObjectURL(url);
                // Space downloads out so browsers don't block the burst
                if (i < files.length - 1) {
                    await new Promise<void>((resolve) => setTimeout(resolve, 300));
                }
            }
        } catch {
            setError('Download failed');
        } finally {
            setIsDownloading(false);
        }
    };

    const confirmDelete = async () => {
        if (!deleteTarget.length || !rootId) return;
        setIsDeleting(true);
        setError(null);
        try {
            for (const entry of deleteTarget) {
                await api.post('/workspace/delete', { rootId, path: entry.path });
            }
            setSelectedPaths((prev) => {
                const next = new Set(prev);
                for (const entry of deleteTarget) next.delete(entry.path);
                return next;
            });
            setDeleteTarget([]);
            await loadDirectory(currentPath);
        } catch (err: unknown) {
            setError(apiErrorMessage(err, 'Delete failed'));
            setDeleteTarget([]);
        } finally {
            setIsDeleting(false);
        }
    };

    const startRename = (entry: WorkspaceEntry) => {
        setRenameTarget(entry);
        setRenameValue(entry.name);
        setTimeout(() => {
            renameInputRef.current?.focus();
            renameInputRef.current?.select();
        }, 50);
    };

    const commitRename = async () => {
        if (!renameTarget || !rootId || !renameValue.trim() || renameValue.trim() === renameTarget.name) {
            setRenameTarget(null);
            return;
        }
        setIsRenaming(true);
        setError(null);
        try {
            const response = await api.post('/workspace/rename', {
                rootId,
                fromPath: renameTarget.path,
                newName: renameValue.trim(),
            });
            const result: { path: string; name: string } = response.data.data;
            setSelectedPaths((prev) => {
                if (!prev.has(renameTarget.path)) return prev;
                const next = new Set(prev);
                next.delete(renameTarget.path);
                next.add(result.path);
                return next;
            });
            setRenameTarget(null);
            await loadDirectory(currentPath);
        } catch (err: unknown) {
            setError(apiErrorMessage(err, 'Rename failed'));
            setRenameTarget(null);
        } finally {
            setIsRenaming(false);
        }
    };

    const openFolderModal = () => {
        setFolderName('');
        setFolderModalOpen(true);
        setTimeout(() => folderInputRef.current?.focus(), 50);
    };

    const createFolder = async () => {
        if (!rootId || !folderName.trim()) return;
        setIsCreatingFolder(true);
        setError(null);
        try {
            await api.post('/workspace/folder', {
                rootId,
                path: currentPath,
                name: folderName.trim(),
            });
            setFolderName('');
            setFolderModalOpen(false);
            await loadDirectory(currentPath);
        } catch (err: unknown) {
            setError(apiErrorMessage(err, 'Folder create failed'));
        } finally {
            setIsCreatingFolder(false);
        }
    };

    const openMoveModal = (targets: WorkspaceEntry[]) => {
        setMoveTarget(targets);
        setMoveDestination(currentPath);
        setTimeout(() => {
            moveInputRef.current?.focus();
            moveInputRef.current?.select();
        }, 50);
    };

    const confirmMove = async () => {
        if (!rootId || moveTarget.length === 0) return;
        setIsMoving(true);
        setError(null);
        try {
            const toPath = normalizePathInput(moveDestination);
            for (const entry of moveTarget) {
                await api.post('/workspace/move', {
                    rootId,
                    fromPath: entry.path,
                    toPath,
                });
            }
            setMoveTarget([]);
            setSelectedPaths(new Set());
            await loadDirectory(currentPath);
        } catch (err: unknown) {
            setError(apiErrorMessage(err, 'Move failed'));
        } finally {
            setIsMoving(false);
        }
    };

    const toggleSort = (key: SortKey) => {
        if (sortKey === key) {
            setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortKey(key);
            setSortDir('asc');
        }
    };

    useEffect(() => { void loadRoots(); }, [loadRoots]);

    useEffect(() => {
        if (!rootId) return;
        setCurrentPath('/');
        setPathInput('/');
        setParentPath(null);
        setEntries([]);
        setSelectedPaths(new Set());
        void loadDirectory('/', rootId);
    }, [rootId, loadDirectory]);

    const scopeLabel = currentRoot?.scope === 'system' ? 'System' : 'Hub';

    const SortIcon = ({ col }: { col: SortKey }) =>
        sortKey === col
            ? sortDir === 'asc'
                ? <ChevronUp className="inline h-3 w-3 ml-1 text-primary" />
                : <ChevronDown className="inline h-3 w-3 ml-1 text-primary" />
            : null;

    return (
        <Layout>
            <div className="flex h-full flex-col overflow-hidden">

                {/* ── Header ── */}
                <div className="border-b border-white/[0.06] bg-background px-8 py-5">
                    <div className="flex items-center justify-between gap-4">
                        <div className="flex min-w-0 items-center gap-3">
                            <div className="rounded-xl border border-primary/30 bg-primary/10 p-2 text-primary">
                                <FolderTree className="h-5 w-5" />
                            </div>
                            <div className="min-w-0">
                                <h1 className="text-2xl font-black uppercase tracking-[0.12em] text-text-primary">Workspace</h1>
                                <div className="mt-1 truncate text-[10px] font-black uppercase tracking-[0.2em] text-text-muted">
                                    {scopeLabel} / <span className="text-primary">{currentRoot?.path || selectedRoot?.path || 'loading'}</span>
                                </div>
                            </div>
                        </div>

                        <div className="flex items-center gap-2">
                            {/* View toggle */}
                            <div className="flex h-10 rounded-xl border border-white/[0.08] bg-white/[0.02] overflow-hidden">
                                <button
                                    type="button"
                                    onClick={() => setViewMode('list')}
                                    className={cn(
                                        'flex w-10 items-center justify-center transition-colors',
                                        viewMode === 'list' ? 'bg-primary/10 text-primary' : 'text-text-muted hover:text-text-secondary',
                                    )}
                                    title="List view"
                                >
                                    <LayoutList className="h-4 w-4" />
                                </button>
                                <div className="w-px bg-white/[0.06]" />
                                <button
                                    type="button"
                                    onClick={() => setViewMode('grid')}
                                    className={cn(
                                        'flex w-10 items-center justify-center transition-colors',
                                        viewMode === 'grid' ? 'bg-primary/10 text-primary' : 'text-text-muted hover:text-text-secondary',
                                    )}
                                    title="Grid view"
                                >
                                    <Grid2X2 className="h-4 w-4" />
                                </button>
                            </div>

                            {/* Sort */}
                            <select
                                value={`${sortKey}-${sortDir}`}
                                onChange={(e) => {
                                    const [k, d] = e.target.value.split('-') as [SortKey, SortDir];
                                    setSortKey(k);
                                    setSortDir(d);
                                }}
                                className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.02] px-3 text-[10px] font-black uppercase tracking-[0.16em] text-text-secondary outline-none hover:border-primary/30 focus:border-primary/40 transition-colors"
                            >
                                <option value="name-asc">Name A–Z</option>
                                <option value="name-desc">Name Z–A</option>
                                <option value="type-asc">Type A–Z</option>
                                <option value="size-asc">Size ↑</option>
                                <option value="size-desc">Size ↓</option>
                                <option value="modified-desc">Modified ↓</option>
                                <option value="modified-asc">Modified ↑</option>
                            </select>

                            <input ref={fileInputRef} type="file" multiple className="hidden" onChange={(e) => void handleUpload(e)} />
                            <button
                                type="button"
                                onClick={openFolderModal}
                                disabled={isCreatingFolder || !rootId}
                                className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 text-[10px] font-black uppercase tracking-[0.2em] text-text-secondary hover:border-primary/30 hover:text-primary disabled:opacity-50"
                            >
                                {isCreatingFolder ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderPlus className="h-4 w-4" />}
                                New Folder
                            </button>
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                disabled={isUploading || !rootId}
                                className="flex h-10 items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-4 text-[10px] font-black uppercase tracking-[0.2em] text-primary hover:bg-primary/20 disabled:opacity-50"
                            >
                                {isUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                                Upload
                            </button>
                            <button
                                type="button"
                                onClick={() => void loadDirectory(currentPath)}
                                disabled={isLoading || !rootId}
                                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.02] text-text-secondary hover:border-primary/30 hover:text-primary disabled:opacity-50"
                                title="Refresh"
                            >
                                <RefreshCw className={cn('h-4 w-4', isLoading && 'animate-spin')} />
                            </button>
                        </div>
                    </div>
                </div>

                <div className="flex min-h-0 flex-1 overflow-hidden">

                    {/* ── Sidebar ── */}
                    <aside className="flex w-[280px] shrink-0 flex-col overflow-y-auto border-r border-white/[0.06] bg-background p-5">
                        <div className="text-[10px] font-black uppercase tracking-[0.18em] text-primary">Root</div>
                        <div className="mt-3 space-y-2">
                            {roots.map((root) => {
                                const active = root.id === rootId;
                                return (
                                    <button
                                        key={root.id}
                                        type="button"
                                        onClick={() => setRootId(root.id)}
                                        className={cn(
                                            'flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition-colors',
                                            active
                                                ? 'border-primary/30 bg-primary/10 text-primary'
                                                : 'border-white/[0.08] bg-white/[0.02] text-text-secondary hover:border-white/[0.14] hover:text-text-primary',
                                        )}
                                    >
                                        <HardDrive className="h-4 w-4 shrink-0" />
                                        <span className="min-w-0">
                                            <span className="block truncate text-sm font-black">{root.label}</span>
                                            <span className="block truncate text-[10px] font-bold uppercase tracking-[0.16em] text-text-muted">{root.path}</span>
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </aside>

                    {/* ── Main panel ── */}
                    <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-background">

                        {/* Path bar */}
                        <div className="flex items-center gap-3 border-b border-white/[0.06] p-4">
                            <button
                                type="button"
                                onClick={() => parentPath && void loadDirectory(parentPath)}
                                disabled={!parentPath || isLoading}
                                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.02] text-text-secondary hover:border-primary/30 hover:text-primary disabled:opacity-40"
                                title="Up"
                            >
                                <ChevronUp className="h-4 w-4" />
                            </button>
                            <input
                                className="glass-input h-10 min-w-0 flex-1 px-3 font-mono text-sm"
                                value={pathInput}
                                onChange={(e) => setPathInput(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter') void loadDirectory(pathInput); }}
                            />
                            <button
                                type="button"
                                onClick={() => void loadDirectory(pathInput)}
                                disabled={isLoading || !rootId}
                                className="h-10 rounded-xl border border-primary/30 bg-primary/10 px-4 text-[10px] font-black uppercase tracking-[0.2em] text-primary disabled:opacity-50"
                            >
                                Open
                            </button>
                        </div>

                        {error && (
                            <div className="m-4 flex items-center gap-3 rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm font-bold text-rose-400">
                                <AlertTriangle className="h-4 w-4 shrink-0" />
                                {error}
                            </div>
                        )}
                        {truncated && (
                            <div className="mx-4 mt-4 rounded-xl border border-warning/20 bg-warning/10 px-4 py-3 text-xs font-bold text-warning">
                                Showing the first 500 entries.
                            </div>
                        )}

                        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_280px] overflow-hidden">

                            {/* ── File browser ── */}
                            <div className="min-w-0 overflow-auto">
                                {isLoading && entries.length === 0 ? (
                                    <div className="flex h-40 items-center justify-center">
                                        <Loader2 className="h-6 w-6 animate-spin text-primary" />
                                    </div>
                                ) : entries.length === 0 ? (
                                    <div className="flex h-40 items-center justify-center text-xs font-black uppercase tracking-[0.2em] text-text-muted">
                                        Empty
                                    </div>
                                ) : viewMode === 'list' ? (
                                    // ── List view ──────────────────────────────────────────────
                                    <table className="w-full table-fixed border-collapse text-sm">
                                        <thead className="sticky top-0 z-10 theme-table-head text-[10px] font-black uppercase tracking-[0.2em]">
                                            <tr>
                                                <th className="w-10 px-3 py-3 text-left">
                                                    <EntryCheckbox
                                                        checked={allVisibleSelected}
                                                        indeterminate={someVisibleSelected}
                                                        onChange={toggleSelectAll}
                                                    />
                                                </th>
                                                <th className="w-[44%] cursor-pointer px-3 py-3 text-left hover:text-primary select-none transition-colors" onClick={() => toggleSort('name')}>
                                                    Name<SortIcon col="name" />
                                                </th>
                                                <th className="w-[14%] cursor-pointer px-3 py-3 text-left hover:text-primary select-none transition-colors" onClick={() => toggleSort('type')}>
                                                    Type<SortIcon col="type" />
                                                </th>
                                                <th className="w-[14%] cursor-pointer px-3 py-3 text-right hover:text-primary select-none transition-colors" onClick={() => toggleSort('size')}>
                                                    Size<SortIcon col="size" />
                                                </th>
                                                <th className="w-[24%] cursor-pointer px-3 py-3 text-left hover:text-primary select-none transition-colors" onClick={() => toggleSort('modified')}>
                                                    Modified<SortIcon col="modified" />
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {visibleEntries.map((entry) => {
                                                const isSelected = selectedPaths.has(entry.path);
                                                const isDir = entry.type === 'directory' && entry.canOpen;
                                                const isBeingRenamed = renameTarget?.path === entry.path;
                                                return (
                                                    <tr
                                                        key={entry.path}
                                                        onClick={() => selectOnly(entry.path)}
                                                        onDoubleClick={() => isDir && void loadDirectory(entry.path)}
                                                        className={cn(
                                                            'group cursor-default border-b border-white/[0.04] text-text-secondary transition-colors hover:bg-primary/5',
                                                            isSelected && 'bg-primary/10 text-text-primary',
                                                        )}
                                                    >
                                                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                                                            <EntryCheckbox
                                                                checked={isSelected}
                                                                onChange={() => toggleEntry(entry.path)}
                                                            />
                                                        </td>
                                                        <td className="px-3 py-2.5">
                                                            <div className="flex min-w-0 items-center gap-3">
                                                                {isDir
                                                                    ? <Folder className="h-4 w-4 shrink-0 text-primary" />
                                                                    : <File className="h-4 w-4 shrink-0 text-text-muted" />}
                                                                {isBeingRenamed ? (
                                                                    <input
                                                                        ref={renameInputRef}
                                                                        value={renameValue}
                                                                        onChange={(e) => setRenameValue(e.target.value)}
                                                                        onBlur={() => void commitRename()}
                                                                        onKeyDown={(e) => {
                                                                            if (e.key === 'Enter') void commitRename();
                                                                            if (e.key === 'Escape') setRenameTarget(null);
                                                                            e.stopPropagation();
                                                                        }}
                                                                        onClick={(e) => e.stopPropagation()}
                                                                        className="min-w-0 flex-1 rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-sm font-bold text-text-primary outline-none"
                                                                    />
                                                                ) : (
                                                                    <button
                                                                        type="button"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            if (isDir) {
                                                                                void loadDirectory(entry.path);
                                                                            } else {
                                                                                selectOnly(entry.path);
                                                                            }
                                                                        }}
                                                                        className="min-w-0 flex-1 truncate text-left font-bold hover:text-primary"
                                                                    >
                                                                        {entry.name}
                                                                    </button>
                                                                )}
                                                                {!isBeingRenamed && (
                                                                    <div className="ml-auto flex shrink-0 items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                                                        <button
                                                                            type="button"
                                                                            title="Rename"
                                                                            onClick={(e) => { e.stopPropagation(); startRename(entry); }}
                                                                            className="rounded-lg p-1 text-text-muted hover:bg-white/[0.06] hover:text-primary"
                                                                        >
                                                                            <Pencil className="h-3.5 w-3.5" />
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            title="Move"
                                                                            onClick={(e) => { e.stopPropagation(); openMoveModal([entry]); }}
                                                                            className="rounded-lg p-1 text-text-muted hover:bg-white/[0.06] hover:text-primary"
                                                                        >
                                                                            <MoveRight className="h-3.5 w-3.5" />
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            title="Delete"
                                                                            onClick={(e) => { e.stopPropagation(); setDeleteTarget([entry]); }}
                                                                            className="rounded-lg p-1 text-text-muted hover:bg-rose-500/10 hover:text-rose-400"
                                                                        >
                                                                            <Trash2 className="h-3.5 w-3.5" />
                                                                        </button>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className="px-3 py-2.5 text-xs uppercase tracking-[0.12em] text-text-muted">{entry.type}</td>
                                                        <td className="px-3 py-2.5 text-right font-mono text-xs text-text-secondary">{formatSize(entry.sizeBytes)}</td>
                                                        <td className="truncate px-3 py-2.5 text-xs text-text-muted">{formatDate(entry.modifiedAt)}</td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                ) : (
                                    // ── Grid view ──────────────────────────────────────────────
                                    <div className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-3 p-5">
                                        {visibleEntries.map((entry) => {
                                            const isSelected = selectedPaths.has(entry.path);
                                            const isDir = entry.type === 'directory' && entry.canOpen;
                                            const isBeingRenamed = renameTarget?.path === entry.path;
                                            return (
                                                <div
                                                    key={entry.path}
                                                    onClick={() => selectOnly(entry.path)}
                                                    onDoubleClick={() => isDir && void loadDirectory(entry.path)}
                                                    className={cn(
                                                        'group relative flex flex-col items-center gap-2 rounded-2xl border p-4 cursor-default transition-colors',
                                                        isSelected
                                                            ? 'border-primary/40 bg-primary/10'
                                                            : 'border-white/[0.06] bg-white/[0.02] hover:border-primary/20 hover:bg-primary/5',
                                                    )}
                                                >
                                                    {/* Checkbox — top-left corner */}
                                                    <div className="absolute top-2 left-2" onClick={(e) => e.stopPropagation()}>
                                                        <EntryCheckbox
                                                            checked={isSelected}
                                                            onChange={() => toggleEntry(entry.path)}
                                                        />
                                                    </div>

                                                    <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                                        <button
                                                            type="button"
                                                            title="Rename"
                                                            onClick={(e) => { e.stopPropagation(); startRename(entry); }}
                                                            className="rounded-lg p-1 bg-white/[0.06] text-text-muted hover:text-primary"
                                                        >
                                                            <Pencil className="h-3 w-3" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            title="Move"
                                                            onClick={(e) => { e.stopPropagation(); openMoveModal([entry]); }}
                                                            className="rounded-lg p-1 bg-white/[0.06] text-text-muted hover:text-primary"
                                                        >
                                                            <MoveRight className="h-3 w-3" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            title="Delete"
                                                            onClick={(e) => { e.stopPropagation(); setDeleteTarget([entry]); }}
                                                            className="rounded-lg p-1 bg-white/[0.06] text-text-muted hover:text-rose-400"
                                                        >
                                                            <Trash2 className="h-3 w-3" />
                                                        </button>
                                                    </div>

                                                    {isDir
                                                        ? <Folder className="h-10 w-10 text-primary" />
                                                        : <File className="h-10 w-10 text-text-muted" />}

                                                    {isBeingRenamed ? (
                                                        <input
                                                            ref={renameInputRef}
                                                            value={renameValue}
                                                            disabled={isRenaming}
                                                            onChange={(e) => setRenameValue(e.target.value)}
                                                            onBlur={() => void commitRename()}
                                                            onKeyDown={(e) => {
                                                                if (e.key === 'Enter') void commitRename();
                                                                if (e.key === 'Escape') setRenameTarget(null);
                                                                e.stopPropagation();
                                                            }}
                                                            onClick={(e) => e.stopPropagation()}
                                                            className="w-full rounded border border-primary/40 bg-primary/10 px-1 py-0.5 text-center text-xs font-bold text-text-primary outline-none"
                                                        />
                                                    ) : (
                                                        <span className="w-full truncate text-center text-xs font-bold text-text-secondary">
                                                            {entry.name}
                                                        </span>
                                                    )}
                                                    <span className="text-[9px] font-black uppercase tracking-[0.16em] text-text-muted">
                                                        {entry.type === 'file' ? formatSize(entry.sizeBytes) : 'folder'}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {/* ── Inspector ── */}
                            <aside className="theme-panel-subtle border-l border-white/[0.06] p-5 overflow-y-auto">
                                <div className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">Inspector</div>

                                {selectedEntries.length === 0 && (
                                    <div className="mt-10 text-xs font-bold text-text-muted">Select a file or folder.</div>
                                )}

                                {selectedEntries.length === 1 && (() => {
                                    const entry = selectedEntries[0];
                                    return (
                                        <div className="mt-5 space-y-4">
                                            <div className="flex items-start gap-3">
                                                {entry.type === 'directory'
                                                    ? <Folder className="h-6 w-6 shrink-0 text-primary mt-0.5" />
                                                    : <File className="h-6 w-6 shrink-0 text-text-muted mt-0.5" />}
                                                <div className="min-w-0">
                                                    <div className="break-all text-sm font-black text-text-primary">{entry.name}</div>
                                                    <div className="text-[10px] font-black uppercase tracking-[0.16em] text-text-muted">{entry.type}</div>
                                                </div>
                                            </div>
                                            <div className="space-y-3 text-xs">
                                                <div>
                                                    <div className="font-black uppercase tracking-[0.16em] text-text-muted">Path</div>
                                                    <div className="mt-1 break-all font-mono text-text-secondary">{entry.path}</div>
                                                </div>
                                                <div>
                                                    <div className="font-black uppercase tracking-[0.16em] text-text-muted">Size</div>
                                                    <div className="mt-1 font-mono text-text-secondary">{formatSize(entry.sizeBytes)}</div>
                                                </div>
                                                <div>
                                                    <div className="font-black uppercase tracking-[0.16em] text-text-muted">Modified</div>
                                                    <div className="mt-1 text-text-secondary">{formatDate(entry.modifiedAt)}</div>
                                                </div>
                                            </div>
                                            <div className="space-y-2 pt-1">
                                                <button
                                                    type="button"
                                                    onClick={() => startRename(entry)}
                                                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] py-2.5 text-[10px] font-black uppercase tracking-[0.2em] text-text-secondary hover:border-primary/30 hover:text-primary transition-colors"
                                                >
                                                    <Pencil className="h-3.5 w-3.5" />
                                                    Rename
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => openMoveModal([entry])}
                                                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] py-2.5 text-[10px] font-black uppercase tracking-[0.2em] text-text-secondary hover:border-primary/30 hover:text-primary transition-colors"
                                                >
                                                    <MoveRight className="h-3.5 w-3.5" />
                                                    Move
                                                </button>
                                                {entry.type === 'file' && (
                                                    <button
                                                        type="button"
                                                        onClick={() => void handleDownload([entry])}
                                                        disabled={isDownloading}
                                                        className="flex w-full items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 py-2.5 text-[10px] font-black uppercase tracking-[0.2em] text-primary hover:bg-primary/20 disabled:opacity-50 transition-colors"
                                                    >
                                                        {isDownloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                                                        Download
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => setDeleteTarget([entry])}
                                                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/[0.08] py-2.5 text-[10px] font-black uppercase tracking-[0.2em] text-rose-400 hover:bg-rose-500/[0.14] transition-colors"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                    Delete
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })()}

                                {selectedEntries.length > 1 && (() => {
                                    const fileCount = selectedEntries.filter((e) => e.type === 'file').length;
                                    const folderCount = selectedEntries.filter((e) => e.type === 'directory').length;
                                    const otherCount = selectedEntries.length - fileCount - folderCount;
                                    return (
                                        <div className="mt-5 space-y-4">
                                            <div className="flex items-start gap-3">
                                                <div className="rounded-xl border border-primary/30 bg-primary/10 p-2 text-primary shrink-0 mt-0.5">
                                                    <CheckSquare className="h-4 w-4" />
                                                </div>
                                                <div className="min-w-0">
                                                    <div className="text-sm font-black text-text-primary">{selectedEntries.length} items selected</div>
                                                    <div className="text-[10px] font-bold text-text-muted mt-0.5">
                                                        {[
                                                            fileCount > 0 && `${fileCount} file${fileCount !== 1 ? 's' : ''}`,
                                                            folderCount > 0 && `${folderCount} folder${folderCount !== 1 ? 's' : ''}`,
                                                            otherCount > 0 && `${otherCount} other`,
                                                        ].filter(Boolean).join(' · ')}
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="space-y-2 pt-1">
                                                {fileCount > 0 && (
                                                    <button
                                                        type="button"
                                                        onClick={() => void handleDownload(selectedEntries)}
                                                        disabled={isDownloading}
                                                        className="flex w-full items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 py-2.5 text-[10px] font-black uppercase tracking-[0.2em] text-primary hover:bg-primary/20 disabled:opacity-50 transition-colors"
                                                    >
                                                        {isDownloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                                                        Download {fileCount} {fileCount === 1 ? 'File' : 'Files'}
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => openMoveModal(selectedEntries)}
                                                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] py-2.5 text-[10px] font-black uppercase tracking-[0.2em] text-text-secondary hover:border-primary/30 hover:text-primary transition-colors"
                                                >
                                                    <MoveRight className="h-3.5 w-3.5" />
                                                    Move {selectedEntries.length} Items
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setDeleteTarget(selectedEntries)}
                                                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/[0.08] py-2.5 text-[10px] font-black uppercase tracking-[0.2em] text-rose-400 hover:bg-rose-500/[0.14] transition-colors"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                    Delete {selectedEntries.length} Items
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedPaths(new Set())}
                                                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] py-2.5 text-[10px] font-black uppercase tracking-[0.2em] text-text-secondary hover:border-white/[0.14] hover:text-text-primary transition-colors"
                                                >
                                                    <Square className="h-3.5 w-3.5" />
                                                    Deselect All
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })()}
                            </aside>
                        </div>
                    </main>
                </div>
            </div>

            {folderModalOpen && (
                <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/60 backdrop-blur-sm">
                    <form
                        onSubmit={(e) => { e.preventDefault(); void createFolder(); }}
                        className="glass-card w-[400px] p-6"
                    >
                        <div className="mb-5 flex items-center gap-3">
                            <div className="rounded-xl border border-primary/30 bg-primary/10 p-2.5">
                                <FolderPlus className="h-4 w-4 text-primary" />
                            </div>
                            <div>
                                <div className="text-sm font-black uppercase tracking-[0.1em] text-text-primary">New Folder</div>
                                <div className="mt-0.5 text-[10px] font-bold uppercase tracking-[0.16em] text-text-muted">{currentPath}</div>
                            </div>
                        </div>

                        <input
                            ref={folderInputRef}
                            value={folderName}
                            onChange={(e) => setFolderName(e.target.value)}
                            disabled={isCreatingFolder}
                            className="glass-input mb-6 h-11 w-full px-3 text-sm font-bold"
                            placeholder="Folder name"
                        />

                        <div className="flex gap-3">
                            <button
                                type="button"
                                onClick={() => setFolderModalOpen(false)}
                                disabled={isCreatingFolder}
                                className="h-10 flex-1 rounded-xl border border-white/[0.08] bg-white/[0.03] text-[10px] font-black uppercase tracking-[0.2em] text-text-secondary transition-colors hover:border-white/[0.14] hover:text-text-primary disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={isCreatingFolder || !folderName.trim()}
                                className="flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 text-[10px] font-black uppercase tracking-[0.2em] text-primary transition-colors hover:bg-primary/20 disabled:opacity-50"
                            >
                                {isCreatingFolder ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderPlus className="h-3.5 w-3.5" />}
                                Create
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {moveTarget.length > 0 && (
                <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/60 backdrop-blur-sm">
                    <form
                        onSubmit={(e) => { e.preventDefault(); void confirmMove(); }}
                        className="glass-card w-[440px] p-6"
                    >
                        <div className="mb-5 flex items-center gap-3">
                            <div className="rounded-xl border border-primary/30 bg-primary/10 p-2.5">
                                <MoveRight className="h-4 w-4 text-primary" />
                            </div>
                            <div>
                                <div className="text-sm font-black uppercase tracking-[0.1em] text-text-primary">
                                    {moveTarget.length === 1 ? 'Move Item' : `Move ${moveTarget.length} Items`}
                                </div>
                                <div className="mt-0.5 text-[10px] font-bold uppercase tracking-[0.16em] text-text-muted">{currentRoot?.label || selectedRoot?.label || 'Workspace'}</div>
                            </div>
                        </div>

                        <div className="theme-panel mb-4 max-h-40 space-y-2 overflow-y-auto rounded-xl px-4 py-3">
                            {moveTarget.map((entry) => (
                                <div key={entry.path} className="flex items-center gap-2.5">
                                    {entry.type === 'directory'
                                        ? <Folder className="h-4 w-4 shrink-0 text-primary" />
                                        : <File className="h-4 w-4 shrink-0 text-text-muted" />}
                                    <span className="truncate text-sm font-bold text-text-primary">{entry.name}</span>
                                </div>
                            ))}
                        </div>

                        <label className="mb-2 block text-[10px] font-black uppercase tracking-[0.16em] text-text-muted">
                            Destination Path
                        </label>
                        <input
                            ref={moveInputRef}
                            value={moveDestination}
                            onChange={(e) => setMoveDestination(e.target.value)}
                            disabled={isMoving}
                            className="glass-input mb-6 h-11 w-full px-3 font-mono text-sm"
                            placeholder="/"
                        />

                        <div className="flex gap-3">
                            <button
                                type="button"
                                onClick={() => setMoveTarget([])}
                                disabled={isMoving}
                                className="h-10 flex-1 rounded-xl border border-white/[0.08] bg-white/[0.03] text-[10px] font-black uppercase tracking-[0.2em] text-text-secondary transition-colors hover:border-white/[0.14] hover:text-text-primary disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={isMoving}
                                className="flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 text-[10px] font-black uppercase tracking-[0.2em] text-primary transition-colors hover:bg-primary/20 disabled:opacity-50"
                            >
                                {isMoving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MoveRight className="h-3.5 w-3.5" />}
                                Move
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* ── Delete confirmation modal ── */}
            {deleteTarget.length > 0 && (
                <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/60 backdrop-blur-sm">
                    <div className="glass-card w-[400px] p-6">
                        <div className="flex items-center gap-3 mb-5">
                            <div className="rounded-xl border border-rose-500/20 bg-rose-500/[0.08] p-2.5">
                                <Trash2 className="h-4 w-4 text-rose-400" />
                            </div>
                            <div>
                                <div className="text-sm font-black uppercase tracking-[0.1em] text-text-primary">
                                    {deleteTarget.length === 1
                                        ? `Delete ${deleteTarget[0].type === 'directory' ? 'Folder' : 'File'}`
                                        : `Delete ${deleteTarget.length} Items`}
                                </div>
                                <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-text-muted mt-0.5">
                                    This cannot be undone
                                </div>
                            </div>
                        </div>

                        <div className="theme-panel rounded-xl px-4 py-3 mb-6 max-h-40 overflow-y-auto space-y-2">
                            {deleteTarget.map((entry) => (
                                <div key={entry.path} className="flex items-center gap-2.5">
                                    {entry.type === 'directory'
                                        ? <Folder className="h-4 w-4 text-primary shrink-0" />
                                        : <File className="h-4 w-4 text-text-muted shrink-0" />}
                                    <span className="truncate text-sm font-bold text-text-primary">{entry.name}</span>
                                </div>
                            ))}
                        </div>

                        <div className="flex gap-3">
                            <button
                                type="button"
                                onClick={() => setDeleteTarget([])}
                                disabled={isDeleting}
                                className="flex-1 h-10 rounded-xl border border-white/[0.08] bg-white/[0.03] text-[10px] font-black uppercase tracking-[0.2em] text-text-secondary hover:border-white/[0.14] hover:text-text-primary disabled:opacity-50 transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => void confirmDelete()}
                                disabled={isDeleting}
                                className="flex-1 h-10 flex items-center justify-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/[0.08] text-[10px] font-black uppercase tracking-[0.2em] text-rose-400 hover:border-rose-500/30 hover:bg-rose-500/[0.14] disabled:opacity-50 transition-colors"
                            >
                                {isDeleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                                Delete
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </Layout>
    );
};

export default WorkspacePage;
