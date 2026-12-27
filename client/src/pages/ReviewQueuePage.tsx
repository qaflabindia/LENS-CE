import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
    Shield,
    CheckSquare,
    Square,
    CheckCircle,
    XCircle,
    Search,
    Clock,
    User,
    AlertTriangle,
    ArrowRight
} from 'lucide-react';
import api from '../lib/api';
import { cn } from '../lib/utils';
import Layout from '../components/layout/Layout';

const ReviewQueuePage: React.FC = () => {
    const [tasks, setTasks] = useState<any[]>([]);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');

    const fetchQueue = async () => {
        setIsLoading(true);
        try {
            const response = await api.get('/tasks', {
                params: { status: 'PENDING_REVIEW' }
            });
            setTasks(response.data.data);
        } catch (err) {
            console.error('Failed to fetch review queue');
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchQueue();
    }, []);

    const filteredTasks = useMemo(() => {
        return tasks.filter(t =>
            t.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
            (t.assignee?.firstName || '').toLowerCase().includes(searchTerm.toLowerCase())
        );
    }, [tasks, searchTerm]);

    const toggleSelect = (id: string) => {
        setSelectedIds(prev =>
            prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
        );
    };

    const toggleSelectAll = () => {
        if (selectedIds.length === filteredTasks.length && filteredTasks.length > 0) {
            setSelectedIds([]);
        } else {
            setSelectedIds(filteredTasks.map(t => t.id));
        }
    };

    const handleBatchAction = async (status: 'COMPLETED' | 'IN_PROGRESS') => {
        if (selectedIds.length === 0) return;

        setIsSubmitting(true);
        try {
            await api.post('/tasks/batch-status', {
                ids: selectedIds,
                status
            });
            setSelectedIds([]);
            await fetchQueue();
        } catch (err) {
            console.error('Batch action failed');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <Layout>
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden p-4 pt-4 sm:p-6 lg:p-12">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-8 mb-12">
                    <div className="space-y-4">
                        <div className="flex items-center gap-4">
                            <div className="w-14 h-14 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center shadow-[0_0_20px_rgba(0,225,255,0.1)]">
                                <Shield className="w-7 h-7 text-primary" />
                            </div>
                            <h1 className="text-6xl font-extrabold font-outfit tracking-tighter uppercase">
                                Audit <span className="text-luxury-gradient">Queue.</span>
                            </h1>
                        </div>
                        <p className="text-slate-400 text-lg font-medium">Verify accuracy and authorize release for <span className="text-white font-bold">{tasks.length}</span> pending missions.</p>
                    </div>

                    <div className="flex items-center gap-4">
                        <div className="relative group">
                            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 group-focus-within:text-primary transition-colors" />
                            <input
                                type="text"
                                placeholder="Find mission..."
                                className="glass-input h-14 w-72 pl-12 text-sm font-medium"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                            />
                        </div>
                    </div>
                </div>

                {/* BATCH ACTIONS BAR */}
                <AnimatePresence>
                    {selectedIds.length > 0 && (
                        <motion.div
                            initial={{ y: 50, opacity: 0 }}
                            animate={{ y: 0, opacity: 1 }}
                            exit={{ y: 50, opacity: 0 }}
                            className="fixed bottom-12 left-[calc(50%+140px)] -translate-x-1/2 z-50 glass-card bg-[#030612]/80 backdrop-blur-3xl border-primary/30 p-5 pl-10 flex items-center gap-10 shadow-[0_50px_100px_-20px_rgba(0,0,0,1)]"
                        >
                            <div className="flex items-center gap-4">
                                <div className="w-2 h-2 rounded-full bg-primary animate-pulse" />
                                <span className="text-sm font-black text-primary uppercase tracking-[0.3em]">{selectedIds.length} Missions Selected</span>
                            </div>
                            <div className="h-6 w-px bg-white/10" />
                            <div className="flex gap-4">
                                <button
                                    onClick={() => handleBatchAction('COMPLETED')}
                                    disabled={isSubmitting}
                                    className="h-14 px-10 rounded-2xl bg-primary text-black font-black text-[10px] uppercase tracking-[0.2em] flex items-center gap-3 hover:bg-cyan-400 transition-all shadow-[0_0_30px_rgba(0,225,255,0.3)] hover:scale-105 active:scale-95"
                                >
                                    {isSubmitting ? <div className="w-4 h-4 border-2 border-black/20 border-t-black rounded-full animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                                    <span>Authorize Release</span>
                                </button>
                                <button
                                    onClick={() => handleBatchAction('IN_PROGRESS')}
                                    disabled={isSubmitting}
                                    className="h-14 px-8 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 font-black text-[10px] uppercase tracking-[0.2em] flex items-center gap-3 hover:bg-rose-500/20 transition-all hover:scale-105 active:scale-95"
                                >
                                    <XCircle className="w-4 h-4" />
                                    <span>Return for Rework</span>
                                </button>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* QUEUE TABLE */}
                <div className="flex-1 min-h-0 glass-card bg-white/[0.01] border-white/[0.05] overflow-x-auto overflow-y-hidden custom-scrollbar flex flex-col shadow-[0_30px_60px_-15px_rgba(0,0,0,0.5)]">
                    <div className="min-w-[1120px] grid grid-cols-[80px_1fr_150px_200px_180px_100px] border-b border-white/[0.05] bg-white/[0.02] backdrop-blur-md">
                        <div className="p-6 flex items-center justify-center">
                            <button onClick={toggleSelectAll} className="text-slate-600 hover:text-primary transition-colors">
                                {selectedIds.length === filteredTasks.length && filteredTasks.length > 0 ? <CheckSquare className="w-6 h-6 text-primary shadow-[0_0_15px_rgba(0,225,255,0.3)]" /> : <Square className="w-6 h-6" />}
                            </button>
                        </div>
                        <div className="p-6 text-[11px] font-black uppercase tracking-[0.3em] text-slate-600">Mission Identity</div>
                        <div className="p-6 text-[11px] font-black uppercase tracking-[0.3em] text-slate-600 text-center">Variance Analysis</div>
                        <div className="p-6 text-[11px] font-black uppercase tracking-[0.3em] text-slate-600">Executioner</div>
                        <div className="p-6 text-[11px] font-black uppercase tracking-[0.3em] text-slate-600 text-center">Protocol Log</div>
                        <div className="p-6 text-[11px] font-black uppercase tracking-[0.3em] text-slate-600 text-right pr-10">Access</div>
                    </div>

                    <div className="min-w-[1120px] flex-1 min-h-0 overflow-y-auto custom-scrollbar">
                        {isLoading ? (
                            <div className="flex flex-col items-center justify-center h-full gap-6">
                                <div className="w-12 h-12 border-4 border-primary/20 border-t-primary rounded-full animate-spin shadow-[0_0_40px_rgba(0,225,255,0.2)]" />
                                <p className="text-[10px] font-black uppercase tracking-[0.5em] text-primary animate-pulse">Scanning Neural Link</p>
                            </div>
                        ) : filteredTasks.length === 0 ? (
                            <div className="flex flex-col items-center justify-center h-full gap-6 opacity-30">
                                <Shield className="w-20 h-20 text-emerald-500/20" />
                                <p className="text-sm font-black uppercase tracking-[0.3em]">Sector is Secure / All Missions Released</p>
                            </div>
                        ) : (
                            filteredTasks.map((task) => (
                                <div
                                    key={task.id}
                                    className={cn(
                                        "min-w-[1120px] grid grid-cols-[80px_1fr_150px_200px_180px_100px] border-b border-white/[0.02] last:border-0 hover:bg-white/[0.03] transition-all group relative",
                                        selectedIds.includes(task.id) && "bg-primary/5 border-primary/20"
                                    )}
                                >
                                    <div className="p-6 flex items-center justify-center relative z-10">
                                        <button onClick={() => toggleSelect(task.id)} className="transition-all transform active:scale-75">
                                            {selectedIds.includes(task.id) ? <CheckSquare className="w-6 h-6 text-primary" /> : <Square className="w-6 h-6 text-slate-800 group-hover:text-slate-600" />}
                                        </button>
                                    </div>
                                    <div className="p-6 flex flex-col justify-center gap-1.5 min-w-0">
                                        <h4 className="text-base font-bold text-slate-200 group-hover:text-white transition-colors truncate">{task.title}</h4>
                                        <div className="flex items-center gap-2">
                                            <span className="text-[10px] px-2 py-0.5 rounded-md bg-white/[0.05] border border-white/[0.08] text-slate-500 font-extrabold uppercase tracking-widest">{task.type}</span>
                                            <div className={cn("w-1 h-1 rounded-full", task.priority === 'HIGH' ? 'bg-rose-500' : 'bg-slate-700')} />
                                            <span className="text-[10px] text-slate-600 font-bold uppercase tracking-widest">{task.priority} Priority</span>
                                        </div>
                                    </div>
                                    <div className="p-6 flex items-center justify-center">
                                        {task.actualQty !== task.standardQty ? (
                                            <div className="px-4 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 flex flex-col items-center gap-0.5 group-hover:scale-110 transition-transform cursor-help" title={`${task.errorType}: Submitted ${task.actualQty} vs Target ${task.standardQty}`}>
                                                <div className="flex items-center gap-2">
                                                    <AlertTriangle className="w-3 h-3 text-rose-500" />
                                                    <span className="text-xs font-black text-rose-400 font-outfit">
                                                        {task.actualQty - task.standardQty > 0 ? '+' : ''}{task.actualQty - task.standardQty}
                                                    </span>
                                                </div>
                                                <span className="text-[8px] font-black text-rose-500/50 uppercase tracking-tighter">Variance</span>
                                            </div>
                                        ) : (
                                            <div className="w-10 h-10 rounded-full border border-emerald-500/20 flex items-center justify-center">
                                                <CheckCircle className="w-5 h-5 text-emerald-500/40" />
                                            </div>
                                        )}
                                    </div>
                                    <div className="p-6 flex items-center gap-4">
                                        <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center group-hover:shadow-[0_0_15px_rgba(255,255,255,0.05)] transition-all">
                                            <User className="w-5 h-5 text-slate-500 group-hover:text-slate-300" />
                                        </div>
                                        <div className="flex flex-col">
                                            <span className="text-sm font-bold text-slate-300 group-hover:text-white">{task.assignee?.firstName || 'System'}</span>
                                            <span className="text-[9px] text-primary/60 uppercase font-black tracking-widest">Execution Agent</span>
                                        </div>
                                    </div>
                                    <div className="p-6 flex flex-col items-center justify-center gap-1.5 text-slate-500">
                                        <div className="flex items-center gap-2 text-xs font-bold text-slate-400">
                                            <Clock className="w-3.5 h-3.5" />
                                            <span>{new Date(task.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full" />
                                            <span className="text-[9px] font-black uppercase tracking-widest opacity-60">Uplink Stable</span>
                                        </div>
                                    </div>
                                    <div className="p-6 flex items-center justify-end pr-10">
                                        <button className="w-12 h-12 flex items-center justify-center rounded-2xl bg-white/[0.03] border border-white/[0.08] text-slate-500 hover:text-white hover:bg-white/[0.08] hover:border-primary/40 transition-all group-hover:translate-x-2">
                                            <ArrowRight className="w-5 h-5" />
                                        </button>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>
        </Layout>
    );
};

export default ReviewQueuePage;
