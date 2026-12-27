import React, { useState, useMemo } from 'react';
import {
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
    ArrowUpDown,
    ArrowUp,
    ArrowDown,
    Search as SearchIcon
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../../lib/utils';

export interface Column<T> {
    header: string;
    accessorKey: keyof T | string;
    cell?: (item: T) => React.ReactNode;
    sortable?: boolean;
    className?: string;
}

interface DataTableProps<T> {
    data: T[];
    columns: Column<T>[];
    pageSize?: number;
    searchPlaceholder?: string;
    isLoading?: boolean;
    onRowClick?: (item: T) => void;
    emptyMessage?: string;
    className?: string;
    rowClassName?: string | ((item: T) => string);
}

const DataTable = <T extends { id: string | number } & Record<string, any>>({
    data,
    columns,
    pageSize = 10,
    searchPlaceholder = "Search records...",
    isLoading = false,
    onRowClick,
    emptyMessage = "No records found in the matrix.",
    className,
    rowClassName
}: DataTableProps<T>) => {
    const [searchTerm, setSearchTerm] = useState('');
    const [currentPage, setCurrentPage] = useState(1);
    const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' | null }>({
        key: '',
        direction: null
    });

    // 1. Filter Logic
    const filteredData = useMemo(() => {
        if (!searchTerm) return data;
        const lowerSearch = searchTerm.toLowerCase();
        return data.filter(item => {
            return Object.values(item).some(val =>
                val && String(val).toLowerCase().includes(lowerSearch)
            );
        });
    }, [data, searchTerm]);

    // 2. Sort Logic
    const sortedData = useMemo(() => {
        if (!sortConfig.key || !sortConfig.direction) return filteredData;

        return [...filteredData].sort((a, b) => {
            const aValue = a[sortConfig.key];
            const bValue = b[sortConfig.key];

            if (aValue === bValue) return 0;
            if (aValue === null || aValue === undefined) return 1;
            if (bValue === null || bValue === undefined) return -1;

            const comparison = aValue < bValue ? -1 : 1;
            return sortConfig.direction === 'asc' ? comparison : -comparison;
        });
    }, [filteredData, sortConfig]);

    // 3. Pagination Logic
    const totalPages = Math.ceil(sortedData.length / pageSize);
    const paginatedData = useMemo(() => {
        const start = (currentPage - 1) * pageSize;
        return sortedData.slice(start, start + pageSize);
    }, [sortedData, currentPage, pageSize]);

    const handleSort = (key: string) => {
        setSortConfig(prev => ({
            key,
            direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
        }));
    };

    const jumpToPage = (page: number) => {
        setCurrentPage(Math.max(1, Math.min(page, totalPages)));
    };

    return (
        <div className={cn("space-y-6", className)}>
            {/* Toolbar */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="relative group flex-1 max-w-md">
                    <SearchIcon className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 group-focus-within:text-primary transition-colors" />
                    <input
                        type="text"
                        placeholder={searchPlaceholder}
                        className="glass-input h-12 pl-12 pr-6 bg-white/[0.02] border-white/[0.08]"
                        value={searchTerm}
                        onChange={(e) => {
                            setSearchTerm(e.target.value);
                            setCurrentPage(1);
                        }}
                    />
                </div>
                <div className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] px-4">
                    Showing {paginatedData.length} of {sortedData.length} Entities
                </div>
            </div>

            {/* Table Container */}
            <div className="glass-card overflow-hidden bg-white/[0.015] border-white/[0.05] relative">
                <div className="scroll-container-luxury overflow-auto max-h-[calc(100dvh-400px)] min-h-[300px]">
                    <table className="w-full text-left border-collapse min-w-[800px]">
                        <thead className="sticky top-0 z-10 bg-[#030612]/80 backdrop-blur-md">
                            <tr className="border-b border-white/[0.05]">
                                {columns.map((col, idx) => (
                                    <th
                                        key={idx}
                                        className={cn(
                                            "p-6 h-16 text-[10px] font-black text-slate-500 uppercase tracking-[0.3em] select-none",
                                            col.sortable && "cursor-pointer hover:text-primary transition-colors",
                                            col.className
                                        )}
                                        onClick={() => col.sortable && handleSort(col.accessorKey as string)}
                                    >
                                        <div className="flex items-center gap-2">
                                            {col.header}
                                            {col.sortable && (
                                                <div className="w-3 h-3 flex items-center justify-center">
                                                    {sortConfig.key === col.accessorKey ? (
                                                        sortConfig.direction === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />
                                                    ) : (
                                                        <ArrowUpDown className="w-3 h-3 opacity-20" />
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                            <AnimatePresence mode='popLayout'>
                                {isLoading ? (
                                    <tr>
                                        <td colSpan={columns.length} className="p-32 text-center">
                                            <div className="flex flex-col items-center gap-4">
                                                <div className="w-12 h-12 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
                                                <span className="text-xs font-black uppercase tracking-[0.3em] text-slate-500">Processing Matrix...</span>
                                            </div>
                                        </td>
                                    </tr>
                                ) : paginatedData.length === 0 ? (
                                    <tr>
                                        <td colSpan={columns.length} className="p-32 text-center">
                                            <span className="text-xs font-black uppercase tracking-[0.3em] text-slate-500">{emptyMessage}</span>
                                        </td>
                                    </tr>
                                ) : (
                                    paginatedData.map((item, rowIndex) => (
                                        <motion.tr
                                            layout
                                            initial={{ opacity: 0, y: 10 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            exit={{ opacity: 0, scale: 0.98 }}
                                            transition={{ duration: 0.2, delay: rowIndex * 0.03 }}
                                            key={item.id}
                                            onClick={() => onRowClick?.(item)}
                                            className={cn(
                                                "group transition-colors hover:bg-white/[0.02]",
                                                onRowClick && "cursor-pointer",
                                                typeof rowClassName === 'function' ? rowClassName(item) : rowClassName,
                                            )}
                                        >
                                            {columns.map((col, colIndex) => (
                                                <td key={colIndex} className={cn("p-8 py-6", col.className)}>
                                                    {col.cell ? col.cell(item) : (
                                                        <span className="font-bold text-slate-200">
                                                            {item[col.accessorKey as string] || '-'}
                                                        </span>
                                                    )}
                                                </td>
                                            ))}
                                        </motion.tr>
                                    ))
                                )}
                            </AnimatePresence>
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Pagination UI */}
            {totalPages > 1 && (
                <div className="flex items-center justify-between px-2">
                    <div className="flex items-center gap-2">
                        <button
                            disabled={currentPage === 1}
                            onClick={() => jumpToPage(1)}
                            className="p-2 rounded-xl bg-white/[0.03] border border-white/[0.08] text-slate-500 disabled:opacity-20 hover:bg-white/[0.06] transition-all"
                        >
                            <ChevronsLeft className="w-4 h-4" />
                        </button>
                        <button
                            disabled={currentPage === 1}
                            onClick={() => jumpToPage(currentPage - 1)}
                            className="p-2 rounded-xl bg-white/[0.03] border border-white/[0.08] text-slate-500 disabled:opacity-20 hover:bg-white/[0.06] transition-all"
                        >
                            <ChevronLeft className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="flex items-center gap-3">
                        {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                            let pageNum = currentPage;
                            if (currentPage <= 3) pageNum = i + 1;
                            else if (currentPage >= totalPages - 2) pageNum = totalPages - 4 + i;
                            else pageNum = currentPage - 2 + i;

                            if (pageNum < 1 || pageNum > totalPages) return null;

                            return (
                                <button
                                    key={pageNum}
                                    onClick={() => jumpToPage(pageNum)}
                                    className={cn(
                                        "w-10 h-10 rounded-xl font-black text-[10px] transition-all border",
                                        currentPage === pageNum
                                            ? "bg-primary text-black border-primary shadow-[0_0_20px_rgba(0,225,255,0.2)]"
                                            : "bg-white/[0.03] text-slate-500 border-white/[0.08] hover:bg-white/[0.06]"
                                    )}
                                >
                                    {pageNum}
                                </button>
                            );
                        })}
                    </div>

                    <div className="flex items-center gap-2">
                        <button
                            disabled={currentPage === totalPages}
                            onClick={() => jumpToPage(currentPage + 1)}
                            className="p-2 rounded-xl bg-white/[0.03] border border-white/[0.08] text-slate-500 disabled:opacity-20 hover:bg-white/[0.06] transition-all"
                        >
                            <ChevronRight className="w-4 h-4" />
                        </button>
                        <button
                            disabled={currentPage === totalPages}
                            onClick={() => jumpToPage(totalPages)}
                            className="p-2 rounded-xl bg-white/[0.03] border border-white/[0.08] text-slate-500 disabled:opacity-20 hover:bg-white/[0.06] transition-all"
                        >
                            <ChevronsRight className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default DataTable;
