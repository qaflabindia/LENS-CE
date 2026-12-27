import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
    ChevronLeft,
    ChevronRight,
    Plus,
    Phone,
    Users,
    BookOpen,
    Coffee,
    EyeOff,
    ClipboardPlus,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { cn } from '../lib/utils';
import api from '../lib/api';
import TaskModal from '../components/TaskModal';
import DayTaskPane from '../components/DayTaskPane';
import EventModal from '../components/EventModal';
import TaskRequestModal from '../components/TaskRequestModal';

import Layout from '../components/layout/Layout';
import { useAuthStore } from '../store/authStore';
import Skeleton from '../components/ui/Skeleton';
import { useTaskSocket } from '../hooks/useTaskSocket';
import { Landmark } from 'lucide-react';

function EngagementRoomCard() {
    const navigate = useNavigate();
    const [count, setCount] = useState<number | null>(null);

    useEffect(() => {
        let live = true;
        api.get('/grc/auditor/engagements')
            .then((res) => { if (live) setCount(res.data?.length ?? 0); })
            .catch(() => { if (live) setCount(0); });
        return () => { live = false; };
    }, []);

    if (count === 0) return null;

    return (
        <button
            onClick={() => navigate('/engagement-room')}
            className="glass-card flex items-center gap-4 p-6 text-left transition hover:border-primary/30"
        >
            <Landmark className="h-8 w-8 shrink-0 text-primary" />
            <div className="flex-1">
                <div className="font-outfit text-lg font-black">Engagement Room</div>
                <div className="text-sm text-text-secondary">
                    {count === null ? 'Checking your bound engagements…' : `${count} engagement${count === 1 ? '' : 's'} awaiting your review`}
                </div>
            </div>
        </button>
    );
}

const CALENDAR_EVENT_TYPES = ['CALL', 'MEETING', 'TRAINING', 'DOWNTIME'] as const;
const EVENT_CONFIG: Record<string, { dot: string; text: string; label: string; icon: React.ElementType }> = {
    CALL:     { dot: 'bg-cyan-400',    text: 'text-cyan-300',    label: 'Call',     icon: Phone },
    MEETING:  { dot: 'bg-indigo-400',  text: 'text-indigo-300',  label: 'Meeting',  icon: Users },
    TRAINING: { dot: 'bg-purple-400',  text: 'text-purple-300',  label: 'Training', icon: BookOpen },
    DOWNTIME: { dot: 'bg-orange-400',  text: 'text-orange-300',  label: 'Downtime', icon: Coffee },
};

const HomePage: React.FC = () => {
    const { user } = useAuthStore();
    const role = String(user?.role || '').toUpperCase();
    const navigate = useNavigate();
    const [currentDate, setCurrentDate] = useState(new Date());
    const [tasks, setTasks] = useState<any[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [selectedTask, setSelectedTask] = useState<any>(null);
    const [isEventModalOpen, setIsEventModalOpen] = useState(false);
    const [eventModalDate, setEventModalDate] = useState<string | undefined>();
    const [editingEvent, setEditingEvent] = useState<any>(null);
    const [isTaskRequestOpen, setIsTaskRequestOpen] = useState(false);
    const [includeStale, setIncludeStale] = useState(false);
    const [tenantWide, setTenantWide] = useState(true);
    const [holidays, setHolidays] = useState<Array<{ id: string; name: string; date: string; isMandatory: boolean }>>([]);

    useEffect(() => {
        let live = true;
        api.get('/holiday-sets')
            .then(async (res) => {
                const sets = res.data.data || [];
                const targetSet = user?.holidaySetId
                    ? sets.find((s: any) => s.id === user.holidaySetId)
                    : sets.find((s: any) => s.isDefault) || sets[0];
                if (targetSet && live) {
                    const detailRes = await api.get(`/holiday-sets/${targetSet.id}`);
                    if (live) {
                        setHolidays(detailRes.data.data.holidays || []);
                    }
                }
            })
            .catch(() => {});
        return () => { live = false; };
    }, [user?.holidaySetId]);

    const fetchTasks = useCallback(async (stale = false, silent = false) => {
        if (!silent) setIsLoading(true);
        try {
            const params: Record<string, string> = {};
            if (stale) params.includeStale = 'true';
            if (role === 'ADMIN' && !tenantWide) params.scope = 'mine';
            const response = await api.get('/tasks', { params });
            const nextTasks = Array.isArray(response.data.data) ? response.data.data : [];
            setTasks(nextTasks);
            setSelectedTask((current: any) => {
                if (!current?.id) return current;
                return nextTasks.find((entry: any) => entry.id === current.id) || null;
            });
        } catch (err) {
            console.error('Failed to fetch tasks');
        } finally {
            if (!silent) setIsLoading(false);
        }
    }, [role, tenantWide]);

    useEffect(() => {
        fetchTasks(includeStale);
    }, [fetchTasks, includeStale]);

    useTaskSocket(
        // Silent so socket-triggered refetches don't flash the skeleton.
        useCallback(() => fetchTasks(includeStale, true), [fetchTasks, includeStale]),
        {
            // Full silent refetch on TASK_CREATED so the calendar gets the
            // complete task object (with relations) that the API returns,
            // rather than the flat socket payload.
            onTaskCreated: useCallback(() => {
                fetchTasks(includeStale, true);
            }, [fetchTasks, includeStale]),
            // Remove suppressed task directly — no HTTP call.
            onTaskSuppressed: useCallback(({ taskId }: { taskId: string }) => {
                setTasks((prev) => prev.filter((t) => t.id !== taskId));
            }, []),
        },
    );

    const headerInfo = useMemo(() => {
        const currentRole = role || 'DOER';
        switch (currentRole) {
            case 'ADMIN': return tenantWide
                ? { title: 'Sovereign View', subtitle: 'Global infrastructure and multi-tenant task orchestration.' }
                : { title: 'My Mission', subtitle: 'Your self-assigned tasks, schedule, and execution status.' };
            case 'REVIEWER': return { title: 'Missions', subtitle: 'Track scheduled missions and quality checkpoints.' };
            case 'CLIENT': return { title: 'Receiver Portal', subtitle: 'Track project milestones and shared portfolio progress.' };
            default: return { title: 'My Mission', subtitle: 'Active tasks, upcoming schedule, and execution status.' };
        }
    }, [role, tenantWide]);


    const daysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();
    const firstDayOfMonth = (year: number, month: number) => new Date(year, month, 1).getDay();

    const [selectedDate, setSelectedDate] = useState<Date | null>(null);
    const calendarTitle = useMemo(() => (
        currentDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    ), [currentDate]);

    const calendarDays = useMemo(() => {
        const totalDays = daysInMonth(currentDate.getFullYear(), currentDate.getMonth());
        const firstDay = firstDayOfMonth(currentDate.getFullYear(), currentDate.getMonth());
        const days = [];

        for (let i = 0; i < firstDay; i++) {
            days.push(<div key={`empty-${i}`} className="h-32 border-r border-b border-white/[0.03]"></div>);
        }

        for (let day = 1; day <= totalDays; day++) {
            const date = new Date(currentDate.getFullYear(), currentDate.getMonth(), day);
            const isToday = day === new Date().getDate() &&
                currentDate.getMonth() === new Date().getMonth() &&
                currentDate.getFullYear() === new Date().getFullYear();
            const dateKeyStr = date.toDateString();
            // Use local date components so UTC+offset timezones don't shift the date string one day back
            const localDateStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
            // Guard against null scheduledDate — new Date(null) = epoch 1970 which matches nothing
            const dayTasks = tasks.filter(t => t.scheduledDate && new Date(t.scheduledDate).toDateString() === dateKeyStr);
            const workTasks = dayTasks.filter(t => !CALENDAR_EVENT_TYPES.includes(t.type as any) && !t.staleAt);
            const staleTasks = dayTasks.filter(t => !CALENDAR_EVENT_TYPES.includes(t.type as any) && t.staleAt);
            const calEvents = dayTasks.filter(t => CALENDAR_EVENT_TYPES.includes(t.type as any));
            const eventsByType = (CALENDAR_EVENT_TYPES as readonly string[]).reduce<Record<string, number>>((acc, type) => {
                const count = calEvents.filter(e => e.type === type).length;
                if (count > 0) acc[type] = count;
                return acc;
            }, {});
            const holiday = holidays.find(h => {
                const hDateStr = typeof h.date === 'string' ? h.date.slice(0, 10) : '';
                return hDateStr === localDateStr;
            });
            const hasAnything = dayTasks.length > 0 || Boolean(holiday);

            days.push(
                <div
                    key={day}
                    className={cn("h-32 p-3 border-r border-b border-white/[0.03] transition-colors relative group/day", isToday && "bg-primary/5", hasAnything && "cursor-pointer")}
                    onClick={hasAnything ? () => setSelectedDate(date) : undefined}
                >
                    <div className="flex justify-between items-start mb-2 relative z-10">
                        <span className={cn("text-[10px] font-black w-7 h-7 flex items-center justify-center rounded-lg",
                            isToday ? "bg-primary text-black shadow-[0_0_15px_rgba(0,225,255,0.4)]" : "text-slate-600 group-hover/day:text-slate-300 transition-colors")}>
                            {day}
                        </span>
                        <button
                            onClick={(e) => { e.stopPropagation(); setEventModalDate(localDateStr); setIsEventModalOpen(true); }}
                            className="opacity-0 group-hover/day:opacity-100 transition-opacity p-1 rounded-lg hover:bg-white/10 text-slate-600 hover:text-slate-300"
                        >
                            <Plus className="w-3 h-3" />
                        </button>
                    </div>
                    <div className="space-y-1 overflow-hidden">
                        {holiday && (
                            <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-rose-500/10 border border-rose-500/20">
                                <div className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />
                                <span className="text-[7px] font-black uppercase tracking-widest text-rose-300 truncate">
                                    {holiday.name}
                                </span>
                            </div>
                        )}
                        {workTasks.length > 0 && (
                            <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/[0.03] border border-white/[0.05]">
                                <span className="text-xs font-black text-white">{workTasks.length}</span>
                                <span className="text-[7px] font-black uppercase tracking-widest text-slate-500">missions</span>
                            </div>
                        )}
                        {staleTasks.length > 0 && (
                            <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-amber-500/10 border border-amber-500/20">
                                <EyeOff className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                                <span className="text-[7px] font-black uppercase tracking-widest text-amber-400">{staleTasks.length} stale</span>
                            </div>
                        )}
                        {Object.entries(eventsByType).map(([type, count]) => {
                            const cfg = EVENT_CONFIG[type];
                            if (!cfg) return null;
                            return (
                                <div key={type} className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/[0.02] border border-white/[0.04]">
                                    <div className={cn('w-1.5 h-1.5 rounded-full shrink-0', cfg.dot)} />
                                    <span className={cn('text-[7px] font-black uppercase tracking-widest truncate', cfg.text)}>
                                        {count > 1 ? `${count}×` : ''}{cfg.label}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                </div>
            );
        }
        return days;
    }, [tasks, currentDate]);

    const selectedDateTasks = useMemo(() => {
        if (!selectedDate) return [];
        const dateKeyStr = selectedDate.toDateString();
        return tasks.filter(t => t.scheduledDate && new Date(t.scheduledDate).toDateString() === dateKeyStr);
    }, [selectedDate, tasks]);

    const selectedDateHoliday = useMemo(() => {
        if (!selectedDate) return null;
        const localDateStr = `${selectedDate.getFullYear()}-${String(selectedDate.getMonth() + 1).padStart(2, '0')}-${String(selectedDate.getDate()).padStart(2, '0')}`;
        return holidays.find(h => {
            const hDateStr = typeof h.date === 'string' ? h.date.slice(0, 10) : '';
            return hDateStr === localDateStr;
        }) || null;
    }, [selectedDate, holidays]);

    const resolveNavigationTaskId = (task: any) => {
        return task?.id || '';
    };

    return (
        <Layout>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 pt-4 sm:p-6 lg:p-12 flex flex-col gap-10">
                <div className="flex items-end justify-between">
                    <div className="space-y-4">
                        <h1 className="text-5xl font-extrabold font-outfit tracking-tighter uppercase">
                            {isLoading ? <Skeleton className="w-[400px] h-14" /> : `${headerInfo.title.split(' ')[0]} ${headerInfo.title.split(' ')[1] || 'Hub'}.`}
                        </h1>
                        <p className="text-slate-400 text-lg font-medium">{isLoading ? <Skeleton className="w-[300px] h-6" /> : headerInfo.subtitle}</p>
                    </div>

                    <div className="flex items-center gap-4">
                        {role === 'ADMIN' && (
                            <label
                                className="h-10 px-4 rounded-xl border border-white/[0.08] bg-white/[0.03] text-[10px] font-black uppercase tracking-[0.18em] flex items-center gap-2 text-slate-300 cursor-pointer select-none hover:border-white/[0.16]"
                                title="Tick to view the whole tenant; untick to see only your own portfolio"
                            >
                                <input
                                    type="checkbox"
                                    checked={tenantWide}
                                    onChange={(e) => setTenantWide(e.target.checked)}
                                    className="h-3.5 w-3.5 rounded accent-primary"
                                />
                                All
                            </label>
                        )}
                        {role === 'ADMIN' && (
                            <button
                                onClick={() => setIncludeStale(v => !v)}
                                className={cn(
                                    'h-10 px-4 rounded-xl border text-[10px] font-black uppercase tracking-[0.18em] flex items-center gap-2 transition-colors',
                                    includeStale
                                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                                        : 'border-white/[0.08] bg-white/[0.03] text-slate-500 hover:text-slate-300',
                                )}
                            >
                                <EyeOff className="w-3.5 h-3.5" />
                                {includeStale ? 'Stale Visible' : 'Show Stale'}
                            </button>
                        )}
                        {role === 'ADMIN' && (
                            <button
                                onClick={() => setIsTaskRequestOpen(true)}
                                className="h-10 px-5 rounded-xl border border-white/[0.08] bg-white/[0.03] text-[10px] font-black uppercase tracking-[0.18em] flex items-center gap-2 text-slate-300 hover:border-primary/30 hover:text-primary transition-colors"
                            >
                                <ClipboardPlus className="w-4 h-4" />
                                New Task
                            </button>
                        )}
                        <button
                            onClick={() => { setEventModalDate(undefined); setIsEventModalOpen(true); }}
                            className="btn-luxury h-10 px-5 text-[10px] tracking-widest flex items-center gap-2"
                        >
                            <Plus className="w-4 h-4" />
                            Schedule Event
                        </button>
                        <div className="flex items-center gap-4 bg-white/[0.03] p-3 rounded-2xl border border-white/[0.06] backdrop-blur-xl">
                            <button onClick={() => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1))} className="p-2 hover:bg-white/5 rounded-lg text-slate-400 transition-colors">
                                <ChevronLeft className="w-5 h-5" />
                            </button>
                            <button onClick={() => setCurrentDate(new Date())} className="px-4 text-[10px] font-black uppercase tracking-[0.2em] text-primary">Today</button>
                            <button onClick={() => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1))} className="p-2 hover:bg-white/5 rounded-lg text-slate-400 transition-colors">
                                <ChevronRight className="w-5 h-5" />
                            </button>
                        </div>
                    </div>
                </div>

                {role === 'CLIENT' && <EngagementRoomCard />}

                <motion.div initial={{ opacity: 0, scale: 0.99 }} animate={{ opacity: 1, scale: 1 }} className="flex-1 min-h-0 glass-card bg-white/[0.01] border-white/[0.05] overflow-hidden flex flex-col">
                    <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.05] bg-white/[0.015]">
                        <h2 className="text-xl font-extrabold font-outfit uppercase tracking-[0.12em] text-primary">
                            {calendarTitle}
                        </h2>
                    </div>
                    <div className="grid grid-cols-7 border-b border-white/[0.05] bg-white/[0.01]">
                        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => (
                            <div key={d} className="py-4 text-center text-[10px] font-black uppercase tracking-[0.3em] text-slate-600 border-r border-white/[0.03] last:border-0">{d}</div>
                        ))}
                    </div>
                    <div className="flex-1 overflow-y-auto grid grid-cols-7 custom-scrollbar">
                        {isLoading ? (
                            Array(35).fill(0).map((_, i) => (
                                <div key={i} className="h-32 p-3 border-r border-b border-white/[0.03]">
                                    <Skeleton className="w-6 h-6 rounded-md mb-2" />
                                    <div className="space-y-2">
                                        <Skeleton className="w-full h-4" />
                                        <Skeleton className="w-[80%] h-4" />
                                    </div>
                                </div>
                            ))
                        ) : calendarDays}
                    </div>
                </motion.div>
            </div>

            <DayTaskPane
                isOpen={!!selectedDate}
                date={selectedDate}
                tasks={selectedDateTasks}
                holiday={selectedDateHoliday}
                onClose={() => setSelectedDate(null)}
                onSelectTask={(task) => {
                    setSelectedDate(null);
                    setSelectedTask(null);
                    const targetTaskId = resolveNavigationTaskId(task);
                    if (!targetTaskId) return;
                    navigate(`/tasks/${targetTaskId}`);
                }}
                onEditEvent={(event) => {
                    setSelectedDate(null);
                    setEditingEvent(event);
                    setIsEventModalOpen(true);
                }}
            />

            <EventModal
                isOpen={isEventModalOpen}
                onClose={() => { setIsEventModalOpen(false); setEditingEvent(null); }}
                onSuccess={() => { setIsEventModalOpen(false); setEditingEvent(null); fetchTasks(); }}
                initialDate={eventModalDate}
                creatorRole={role}
                creatorUserId={user?.id}
                editEvent={editingEvent}
            />

            <TaskModal
                isOpen={!!selectedTask}
                task={selectedTask}
                onClose={() => setSelectedTask(null)}
                onUpdate={fetchTasks}
            />

            <TaskRequestModal
                isOpen={isTaskRequestOpen}
                onClose={() => setIsTaskRequestOpen(false)}
                onSuccess={() => { setIsTaskRequestOpen(false); fetchTasks(includeStale); }}
                creatorRole={role}
                creatorUserId={user?.id}
            />
        </Layout>
    );
};

export default HomePage;
