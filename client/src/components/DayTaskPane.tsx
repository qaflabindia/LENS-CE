import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Activity, Shield, Clock, Phone, Users, BookOpen, Coffee, Zap, Repeat, Layers } from 'lucide-react';
import { cn } from '../lib/utils';
import { format } from 'date-fns';

interface DayTaskPaneProps {
    isOpen: boolean;
    date: Date | null;
    tasks: any[];
    holiday?: { name: string; isMandatory: boolean } | null;
    onClose: () => void;
    onSelectTask: (task: any) => void;
    onEditEvent?: (event: any) => void;
}

const CALENDAR_EVENT_TYPES = ['CALL', 'MEETING', 'TRAINING', 'DOWNTIME'];

const TYPE_CONFIG: Record<string, { bg: string; border: string; text: string; dot: string; label: string; icon: React.ElementType }> = {
    CALL:     { bg: 'bg-cyan-500/10',    border: 'border-cyan-500/20',    text: 'text-cyan-300',    dot: 'bg-cyan-400',    label: 'Call',     icon: Phone },
    MEETING:  { bg: 'bg-indigo-500/10',  border: 'border-indigo-500/20',  text: 'text-indigo-300',  dot: 'bg-indigo-400',  label: 'Meeting',  icon: Users },
    TRAINING: { bg: 'bg-purple-500/10',  border: 'border-purple-500/20',  text: 'text-purple-300',  dot: 'bg-purple-400',  label: 'Training', icon: BookOpen },
    DOWNTIME: { bg: 'bg-orange-500/10',  border: 'border-orange-500/20',  text: 'text-orange-300',  dot: 'bg-orange-400',  label: 'Downtime', icon: Coffee },
    ADHOC:    { bg: 'bg-emerald-500/10', border: 'border-emerald-500/20', text: 'text-emerald-300', dot: 'bg-emerald-400', label: 'Ad-Hoc',   icon: Zap },
    SLA:      { bg: 'bg-yellow-500/10',  border: 'border-yellow-500/20',  text: 'text-yellow-300',  dot: 'bg-yellow-400',  label: 'SLA',      icon: Repeat },
    PROJECT:  { bg: 'bg-pink-500/10',    border: 'border-pink-500/20',    text: 'text-pink-300',    dot: 'bg-pink-400',    label: 'Project',  icon: Layers },
};

const getStatusColor = (status: string) => {
    switch (status) {
        case 'COMPLETED':     return 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20';
        case 'IN_PROGRESS':   return 'text-primary bg-primary/10 border-primary/20';
        case 'PENDING_REVIEW': return 'text-yellow-400 bg-yellow-500/10 border-yellow-500/20';
        case 'OVERDUE':       return 'text-rose-400 bg-rose-500/10 border-rose-500/20';
        default:              return 'text-slate-400 bg-slate-500/10 border-slate-500/20';
    }
};

const DayTaskPane: React.FC<DayTaskPaneProps> = ({ isOpen, date, tasks, holiday, onClose, onSelectTask, onEditEvent }) => {
    const [activeFilters, setActiveFilters] = useState<Set<string>>(new Set(Object.keys(TYPE_CONFIG)));

    const presentTypes = useMemo(() => {
        const types = new Set(tasks.map(t => t.type as string));
        return Object.keys(TYPE_CONFIG).filter(k => types.has(k));
    }, [tasks]);

    const toggleFilter = (type: string) => {
        setActiveFilters(prev => {
            const next = new Set(prev);
            if (next.has(type)) next.delete(type);
            else next.add(type);
            return next;
        });
    };

    const filtered = useMemo(() =>
        tasks.filter(t => activeFilters.has(t.type)),
        [tasks, activeFilters]
    );

    const workTasks = filtered.filter(t => !CALENDAR_EVENT_TYPES.includes(t.type));
    const calEvents = filtered.filter(t => CALENDAR_EVENT_TYPES.includes(t.type));

    const typeCounts = useMemo(() => {
        const counts: Record<string, number> = {};
        tasks.forEach(t => { counts[t.type] = (counts[t.type] || 0) + 1; });
        return counts;
    }, [tasks]);

    if (!date) return null;

    return (
        <AnimatePresence>
            {isOpen && (
                <>
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={onClose}
                        className="fixed inset-0 z-[80] bg-[#030612]/60 backdrop-blur-sm"
                    />
                    <motion.div
                        initial={{ x: '100%' }}
                        animate={{ x: 0 }}
                        exit={{ x: '100%' }}
                        transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                        className="fixed right-0 top-0 bottom-0 w-full max-w-md z-[90] bg-[#080c1d]/95 backdrop-blur-2xl border-l border-white/[0.08] shadow-2xl flex flex-col"
                    >
                        <div className="p-8 border-b border-white/[0.05]">
                            <div className="flex items-center justify-between mb-4">
                                <div className="space-y-1">
                                    <h3 className="text-2xl font-bold font-outfit tracking-tight text-white uppercase">
                                        Day <span className="text-luxury-gradient">Log.</span>
                                    </h3>
                                    <p className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em]">
                                        {format(date, 'MMMM do, yyyy')}
                                    </p>
                                </div>
                                <button
                                    onClick={onClose}
                                    className="p-3 hover:bg-white/5 rounded-2xl text-slate-500 transition-colors"
                                >
                                    <X className="w-6 h-6" />
                                </button>
                            </div>

                            {holiday && (
                                <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs font-bold flex items-center gap-2">
                                    <span className="w-2 h-2 rounded-full bg-rose-400 shrink-0" />
                                    <span>{holiday.name} — {holiday.isMandatory ? 'Official Holiday (Workdays Bypassed)' : 'Optional Holiday'}</span>
                                </div>
                            )}

                            {/* Summary counts */}
                            <div className="flex items-center gap-3 mb-4">
                                {tasks.filter(t => !CALENDAR_EVENT_TYPES.includes(t.type)).length > 0 && (
                                    <div className="px-3 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.05] flex items-center gap-2">
                                        <Activity className="w-3 h-3 text-primary" />
                                        <span className="text-xs font-bold text-slate-300">
                                            {tasks.filter(t => !CALENDAR_EVENT_TYPES.includes(t.type)).length} Task{tasks.filter(t => !CALENDAR_EVENT_TYPES.includes(t.type)).length !== 1 ? 's' : ''}
                                        </span>
                                    </div>
                                )}
                                {tasks.filter(t => CALENDAR_EVENT_TYPES.includes(t.type)).length > 0 && (
                                    <div className="px-3 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.05] flex items-center gap-2">
                                        <Clock className="w-3 h-3 text-secondary" />
                                        <span className="text-xs font-bold text-slate-300">
                                            {tasks.filter(t => CALENDAR_EVENT_TYPES.includes(t.type)).length} Event{tasks.filter(t => CALENDAR_EVENT_TYPES.includes(t.type)).length !== 1 ? 's' : ''}
                                        </span>
                                    </div>
                                )}
                            </div>

                            {/* Filter chips — only for types present in this day */}
                            {presentTypes.length > 0 && (
                                <div className="flex flex-wrap gap-2">
                                    {presentTypes.map(type => {
                                        const cfg = TYPE_CONFIG[type];
                                        const Icon = cfg.icon;
                                        const active = activeFilters.has(type);
                                        const count = typeCounts[type] || 0;
                                        return (
                                            <button
                                                key={type}
                                                onClick={() => toggleFilter(type)}
                                                className={cn(
                                                    'flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[9px] font-bold uppercase tracking-widest transition-all duration-150',
                                                    active
                                                        ? `${cfg.bg} ${cfg.border} ${cfg.text}`
                                                        : 'bg-white/[0.02] border-white/[0.04] text-slate-600 opacity-50'
                                                )}
                                            >
                                                <Icon className="w-3 h-3" />
                                                {cfg.label}
                                                <span className={cn('font-mono text-[8px]', active ? 'opacity-70' : 'opacity-50')}>
                                                    {count}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        <div className="flex-1 overflow-y-auto p-6 custom-scrollbar space-y-6">
                            {/* Calendar events */}
                            {calEvents.length > 0 && (
                                <div className="space-y-3">
                                    <p className="text-[9px] font-black uppercase tracking-[0.25em] text-slate-600">Scheduled Events</p>
                                    {calEvents.map((event) => {
                                        const cfg = TYPE_CONFIG[event.type] || TYPE_CONFIG.MEETING;
                                        const Icon = cfg.icon;
                                        const time = event.scheduledDate
                                            ? new Date(event.scheduledDate).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                                            : null;
                                        return (
                                            <div
                                                key={event.id}
                                                onClick={() => onEditEvent?.(event)}
                                                className={cn('p-4 rounded-2xl border flex items-start gap-3 transition-all', cfg.bg, cfg.border, onEditEvent && 'cursor-pointer hover:brightness-125 active:scale-[0.98]')}
                                            >
                                                <div className={cn('mt-0.5 p-1.5 rounded-lg', cfg.bg, cfg.border)}>
                                                    <Icon className={cn('w-3.5 h-3.5', cfg.text)} />
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-sm font-bold text-white truncate">{event.title}</p>
                                                    <div className="flex items-center gap-2 mt-1">
                                                        <span className={cn('text-[9px] font-black uppercase tracking-widest', cfg.text)}>{cfg.label}</span>
                                                        {time && <span className="text-[9px] font-mono text-slate-500">{time}</span>}
                                                        {event.standardTime && <span className="text-[9px] font-mono text-slate-500">{event.standardTime}m</span>}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            {/* Work tasks */}
                            {workTasks.length > 0 && (
                                <div className="space-y-3">
                                    {calEvents.length > 0 && (
                                        <p className="text-[9px] font-black uppercase tracking-[0.25em] text-slate-600">Missions</p>
                                    )}
                                    {workTasks.map((task) => {
                                        const cfg = TYPE_CONFIG[task.type];
                                        return (
                                            <button
                                                key={task.id}
                                                onClick={() => onSelectTask(task)}
                                                className={cn(
                                                    'w-full text-left p-6 rounded-3xl border transition-all group relative overflow-hidden active:scale-[0.98]',
                                                    cfg
                                                        ? `${cfg.bg} ${cfg.border} hover:brightness-110`
                                                        : 'bg-white/[0.02] border-white/[0.05] hover:bg-white/[0.04] hover:border-primary/30'
                                                )}
                                            >
                                                <div className="relative z-10">
                                                    <div className="flex items-center justify-between mb-3">
                                                        <span className={cn(
                                                            "px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-widest border",
                                                            getStatusColor(task.status)
                                                        )}>
                                                            {task.status}
                                                        </span>
                                                        <div className="flex items-center gap-2 text-[8px] font-black text-slate-500 uppercase tracking-widest">
                                                            <Clock className="w-3 h-3 text-secondary" />
                                                            {task.standardTime} Mins
                                                        </div>
                                                    </div>
                                                    <h4 className="text-sm font-bold text-slate-200 group-hover:text-white transition-colors uppercase tracking-tight mb-2">
                                                        {task.title}
                                                    </h4>
                                                    <div className="flex items-center gap-3">
                                                        <div className="flex items-center gap-1.5 text-[9px] font-bold text-slate-500">
                                                            <Shield className="w-3 h-3 text-primary" />
                                                            P{task.priority}
                                                        </div>
                                                        {cfg ? (
                                                            <span className={cn('text-[9px] font-black uppercase tracking-widest flex items-center gap-1', cfg.text)}>
                                                                <cfg.icon className="w-2.5 h-2.5" />
                                                                {cfg.label}
                                                            </span>
                                                        ) : (
                                                            <span className="text-[9px] font-bold text-slate-500 uppercase tracking-tighter">{task.type}</span>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="absolute top-0 right-0 w-32 h-32 bg-primary/5 rounded-full blur-[40px] translate-x-16 -translate-y-16 group-hover:bg-primary/10 transition-colors" />
                                            </button>
                                        );
                                    })}
                                </div>
                            )}

                            {filtered.length === 0 && tasks.length > 0 && (
                                <div className="h-full flex flex-col items-center justify-center p-12 text-center">
                                    <Activity className="w-10 h-10 text-slate-800 mb-3" />
                                    <p className="text-xs font-black uppercase tracking-[0.2em] text-slate-600">No items match the active filters.</p>
                                </div>
                            )}

                            {tasks.length === 0 && (
                                <div className="h-full flex flex-col items-center justify-center p-12 text-center">
                                    <Activity className="w-12 h-12 text-slate-800 mb-4" />
                                    <p className="text-xs font-black uppercase tracking-[0.2em] text-slate-600">
                                        {holiday ? 'No missions scheduled on this holiday.' : 'Nothing scheduled for this day.'}
                                    </p>
                                </div>
                            )}
                        </div>
                    </motion.div>
                </>
            )}
        </AnimatePresence>
    );
};

export default DayTaskPane;
