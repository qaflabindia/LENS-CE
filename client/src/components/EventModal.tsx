import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Phone, Users, BookOpen, Coffee, Clock, AlertTriangle, Layout, Repeat, CalendarDays, Trash2 } from 'lucide-react';
import api from '../lib/api';
import { cn } from '../lib/utils';
import Calendar from './ui/Calendar';
import RecurrenceScopeDialog, { type RecurrenceScope, type RecurrenceScopeAction } from './RecurrenceScopeDialog';

type ScheduleMode = 'ONCE' | 'RECURRING';

type EventType = 'CALL' | 'MEETING' | 'TRAINING' | 'DOWNTIME';

const EVENT_CONFIG = {
    CALL: {
        label: 'Call',
        icon: Phone,
        colorClass: 'text-cyan-400',
        bgClass: 'bg-cyan-500/10',
        borderClass: 'border-cyan-500/40',
        subTypes: ['Receiver Call', 'Internal Sync', 'Discovery Call', 'Support Call', 'Catch-up'],
        placeholder: 'e.g. Weekly sync with Receiver...',
    },
    MEETING: {
        label: 'Meeting',
        icon: Users,
        colorClass: 'text-indigo-400',
        bgClass: 'bg-indigo-500/10',
        borderClass: 'border-indigo-500/40',
        subTypes: ['Cluster Huddle', 'Town Hall', '1:1', 'Cluster Meeting', 'Strategy Review', 'Retrospective', 'Sprint Planning'],
        placeholder: 'e.g. Q2 Strategy Review...',
    },
    TRAINING: {
        label: 'Training',
        icon: BookOpen,
        colorClass: 'text-purple-400',
        bgClass: 'bg-purple-500/10',
        borderClass: 'border-purple-500/40',
        subTypes: ['Workshop', 'Seminar', 'Self-Study', 'Certification Prep', 'Onboarding', 'Upskill Session'],
        placeholder: 'e.g. AWS Solutions Architect Workshop...',
    },
    DOWNTIME: {
        label: 'Downtime',
        icon: Coffee,
        colorClass: 'text-orange-400',
        bgClass: 'bg-orange-500/10',
        borderClass: 'border-orange-500/40',
        subTypes: ['Break / Lunch', 'Out of Office', 'Public Holiday', 'Admin / Buffer', 'System Maintenance', 'Travel'],
        placeholder: 'e.g. Cluster lunch / Annual leave...',
    },
} as const;

interface EventModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
    initialDate?: string;
    initialType?: EventType;
    creatorRole?: string;
    creatorUserId?: string;
    editEvent?: any;
}

interface MemberOption {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    role: string;
}

interface Project {
    id: string;
    name: string;
}

const EventModal: React.FC<EventModalProps> = ({
    isOpen,
    onClose,
    onSuccess,
    initialDate,
    initialType = 'MEETING',
    creatorUserId,
    editEvent,
}) => {
    const isEditMode = !!editEvent;
    const [eventType, setEventType] = useState<EventType>(initialType);
    const [scheduleMode, setScheduleMode] = useState<ScheduleMode>('ONCE');
    const [isLoading, setIsLoading] = useState(false);
    const [users, setUsers] = useState<MemberOption[]>([]);
    const [projects, setProjects] = useState<Project[]>([]);
    const [participants, setParticipants] = useState<string[]>(creatorUserId ? [creatorUserId] : []);
    const [error, setError] = useState<string | null>(null);
    const [scopeDialog, setScopeDialog] = useState<{ action: RecurrenceScopeAction; pendingPayload?: any } | null>(null);
    const [formData, setFormData] = useState({
        title: '',
        subType: '',
        scheduledDate: initialDate || new Date().toISOString().split('T')[0],
        endDate: '',
        frequency: '',
        startTime: '10:00',
        durationHours: 1,
        durationMinutes: 0,
        narration: '',
        priority: 'MEDIUM' as const,
        projectId: '',
    });

    const fetchData = useCallback(async () => {
        try {
            const [usersRes, projectsRes] = await Promise.all([
                api.get('/users'),
                api.get('/projects'),
            ]);
            const allUsers = Array.isArray(usersRes.data) ? usersRes.data : (usersRes.data.data || []);
            setUsers(allUsers.filter((u: MemberOption) => u.role?.toUpperCase() !== 'CLIENT'));
            const allProjects = projectsRes.data.data || [];
            setProjects(allProjects);
            if (allProjects.length > 0) {
                setFormData(prev => ({ ...prev, projectId: prev.projectId || allProjects[0].id }));
            }
        } catch {
            // fail silently — user will see a blank dropdown
        }
    }, []);

    useEffect(() => {
        if (isOpen) {
            if (editEvent) {
                const evDate = editEvent.scheduledDate ? new Date(editEvent.scheduledDate) : new Date();
                setEventType((editEvent.type as EventType) || 'MEETING');
                setScheduleMode('ONCE');
                setFormData({
                    title: editEvent.title || '',
                    subType: editEvent.description || '',
                    scheduledDate: evDate.toISOString().split('T')[0],
                    endDate: '',
                    frequency: editEvent.scheduleRequest?.frequency || '',
                    startTime: `${String(evDate.getHours()).padStart(2, '0')}:${String(evDate.getMinutes()).padStart(2, '0')}`,
                    durationHours: Math.floor((editEvent.standardTime || 60) / 60),
                    durationMinutes: (editEvent.standardTime || 60) % 60,
                    narration: editEvent.narration || '',
                    priority: editEvent.priority || 'MEDIUM',
                    projectId: editEvent.projectId || '',
                });
                setParticipants(editEvent.assignedTo ? [editEvent.assignedTo] : (creatorUserId ? [creatorUserId] : []));
            } else {
                setFormData({
                    title: '',
                    subType: '',
                    scheduledDate: initialDate || new Date().toISOString().split('T')[0],
                    endDate: '',
                    frequency: '',
                    startTime: '10:00',
                    durationHours: 1,
                    durationMinutes: 0,
                    narration: '',
                    priority: 'MEDIUM',
                    projectId: '',
                });
                setParticipants(creatorUserId ? [creatorUserId] : []);
                setEventType(initialType);
                setScheduleMode('ONCE');
            }
            setError(null);
            fetchData();
        }
    }, [creatorUserId, editEvent, fetchData, initialDate, initialType, isOpen]);

    const executeEdit = async (scope: RecurrenceScope, payload: any) => {
        setIsLoading(true);
        setError(null);
        try {
            if (scope === 'ALL' && editEvent?.scheduleId) {
                await api.patch(`/scheduler/${editEvent.scheduleId}`, {
                    title: payload.title,
                    description: payload.description,
                    narration: payload.narration,
                    priority: payload.priority,
                    standardTime: payload.standardTime,
                    dueTime: payload.dueTime,
                });
            } else {
                await api.patch(`/tasks/${editEvent.id}`, payload);
            }
            onSuccess();
            onClose();
        } catch (err: any) {
            setError(err.response?.data?.message || err.message || 'Failed to update event');
        } finally {
            setIsLoading(false);
        }
    };

    const executeDelete = async (scope: RecurrenceScope) => {
        setIsLoading(true);
        setError(null);
        try {
            if (scope === 'ALL' && editEvent?.scheduleId) {
                await api.delete(`/scheduler/${editEvent.scheduleId}`);
            } else {
                await api.patch(`/tasks/${editEvent.id}/status`, { status: 'CANCELLED' });
            }
            onSuccess();
            onClose();
        } catch (err: any) {
            setError(err.response?.data?.message || err.message || 'Failed to delete event');
        } finally {
            setIsLoading(false);
        }
    };

    const handleScopeSelect = async (scope: RecurrenceScope) => {
        if (!scopeDialog) return;
        setScopeDialog(null);
        if (scopeDialog.action === 'delete') {
            await executeDelete(scope);
        } else {
            await executeEdit(scope, scopeDialog.pendingPayload);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (scheduleMode === 'RECURRING' && !formData.frequency.trim()) {
            setError('Frequency notation is required for recurring events.');
            return;
        }
        setIsLoading(true);
        setError(null);
        try {
            const standardTime = formData.durationHours * 60 + formData.durationMinutes;

            if (isEditMode) {
                const payload = {
                    title: formData.title,
                    description: formData.subType || undefined,
                    narration: formData.narration || undefined,
                    priority: formData.priority,
                    standardTime: standardTime || 60,
                    scheduledDate: new Date(`${formData.scheduledDate}T${formData.startTime}`).toISOString(),
                    dueDate: new Date(new Date(`${formData.scheduledDate}T${formData.startTime}`).getTime() + (standardTime || 60) * 60000).toISOString(),
                    dueTime: formData.startTime,
                };
                if (editEvent?.scheduleId) {
                    setIsLoading(false);
                    setScopeDialog({ action: 'edit', pendingPayload: payload });
                    return;
                }
                await api.patch(`/tasks/${editEvent.id}`, payload);
                onSuccess();
                onClose();
                return;
            }

            // One event, assigned to creator. Other participants are stored as metadata in narration.
            const otherParticipantIds = participants.filter(id => id !== creatorUserId);
            const participantNames = otherParticipantIds
                .map(id => users.find(u => u.id === id))
                .filter(Boolean)
                .map(u => `${u!.firstName} ${u!.lastName}`)
                .join(', ');
            const narrationWithParticipants = [
                formData.narration,
                participantNames ? `Participants: ${participantNames}` : '',
            ].filter(Boolean).join('\n\n');

            const basePayload = {
                title: formData.title,
                description: formData.subType || undefined,
                narration: narrationWithParticipants || undefined,
                type: eventType,
                priority: formData.priority,
                projectId: formData.projectId,
                standardTime: standardTime || 60,
                assignedTo: creatorUserId || null,
            };

            if (scheduleMode === 'RECURRING') {
                await api.post('/tasks', {
                    ...basePayload,
                    scheduledDate: new Date(`${formData.scheduledDate}T${formData.startTime}`).toISOString(),
                    endDate: formData.endDate ? new Date(`${formData.endDate}T${formData.startTime}`).toISOString() : undefined,
                    frequency: formData.frequency.trim(),
                    dueTime: formData.startTime,
                });
            } else {
                const scheduledDate = new Date(`${formData.scheduledDate}T${formData.startTime}`);
                const dueDate = new Date(scheduledDate.getTime() + standardTime * 60000);
                await api.post('/tasks', {
                    ...basePayload,
                    scheduledDate: scheduledDate.toISOString(),
                    dueDate: dueDate.toISOString(),
                });
            }
            onSuccess();
            onClose();
        } catch (err: any) {
            setError(err.response?.data?.message || err.message || 'Failed to schedule event');
        } finally {
            setIsLoading(false);
        }
    };

    const config = EVENT_CONFIG[eventType];

    return (
        <AnimatePresence>
            {isOpen && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={onClose}
                        className="absolute inset-0 bg-[#030612]/90 backdrop-blur-md"
                    />
                    <motion.div
                        initial={{ opacity: 0, scale: 0.95, y: 20 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95, y: 20 }}
                        className="w-full max-w-2xl bg-[#030612] border border-white/10 rounded-[2rem] shadow-2xl overflow-hidden relative flex flex-col max-h-[90vh]"
                    >
                        {/* Header */}
                        <div className="p-8 border-b border-white/5 flex justify-between items-start shrink-0">
                            <div>
                                <h2 className="text-3xl font-extrabold font-outfit tracking-tighter uppercase text-white">
                                    {isEditMode ? 'Edit ' : 'Time '}<span className="text-luxury-gradient">{isEditMode ? 'Event.' : 'Block.'}</span>
                                </h2>
                                <p className="text-slate-400 text-sm font-medium mt-1">
                                    {isEditMode ? 'Update this event or the full series.' : 'Schedule a call, meeting, training, or downtime event.'}
                                </p>
                            </div>
                            <div className="flex items-center gap-2">
                                {isEditMode && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (editEvent?.scheduleId) {
                                                setScopeDialog({ action: 'delete' });
                                            } else {
                                                executeDelete('THIS');
                                            }
                                        }}
                                        className="p-2 hover:bg-rose-500/10 rounded-full text-rose-400/60 hover:text-rose-400 transition-colors"
                                        title="Delete event"
                                    >
                                        <Trash2 className="w-5 h-5" />
                                    </button>
                                )}
                                <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full text-slate-400 transition-colors">
                                    <X className="w-6 h-6" />
                                </button>
                            </div>
                        </div>

                        {/* Content */}
                        <div className="p-8 overflow-y-auto custom-scrollbar flex-1">
                            {error && (
                                <div className="mb-6 p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-center gap-3 text-rose-400 text-sm font-bold">
                                    <AlertTriangle className="w-5 h-5" />
                                    {error}
                                </div>
                            )}

                            <form onSubmit={handleSubmit} className="space-y-6">
                                {/* Event Type Selection */}
                                <div className="space-y-3">
                                    <label className="text-[10px] font-bold text-slate-500 ml-1 uppercase tracking-widest">Event Type</label>
                                    <div className="grid grid-cols-4 gap-3">
                                        {(Object.entries(EVENT_CONFIG) as [EventType, typeof EVENT_CONFIG[EventType]][]).map(([type, cfg]) => (
                                            <button
                                                key={type}
                                                type="button"
                                                onClick={() => setEventType(type)}
                                                className={cn(
                                                    "p-4 rounded-2xl border text-left transition-all duration-200",
                                                    eventType === type
                                                        ? `${cfg.bgClass} ${cfg.borderClass}`
                                                        : "bg-white/5 border-white/5 hover:bg-white/10"
                                                )}
                                            >
                                                <cfg.icon className={cn("w-5 h-5 mb-2", eventType === type ? cfg.colorClass : "text-slate-500")} />
                                                <div className={cn("font-bold uppercase tracking-wide text-[10px]", eventType === type ? cfg.colorClass : "text-slate-400")}>
                                                    {cfg.label}
                                                </div>
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* Schedule Mode Toggle */}
                                <div className="flex items-center gap-2 p-1 bg-white/[0.03] border border-white/[0.06] rounded-2xl">
                                    <button
                                        type="button"
                                        onClick={() => setScheduleMode('ONCE')}
                                        className={cn(
                                            'flex-1 flex items-center justify-center gap-2 h-10 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all',
                                            scheduleMode === 'ONCE'
                                                ? 'bg-white/[0.08] text-white border border-white/10'
                                                : 'text-slate-500 hover:text-slate-300'
                                        )}
                                    >
                                        <CalendarDays className="w-3.5 h-3.5" />
                                        One-time
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setScheduleMode('RECURRING')}
                                        className={cn(
                                            'flex-1 flex items-center justify-center gap-2 h-10 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all',
                                            scheduleMode === 'RECURRING'
                                                ? 'bg-primary/10 text-primary border border-primary/20'
                                                : 'text-slate-500 hover:text-slate-300'
                                        )}
                                    >
                                        <Repeat className="w-3.5 h-3.5" />
                                        Recurring Series
                                    </button>
                                </div>

                                {/* Title + Sub-type */}
                                <div className="grid grid-cols-2 gap-4">
                                    <div className="space-y-2">
                                        <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Title</label>
                                        <input
                                            type="text"
                                            required
                                            className="glass-input h-14 px-6 text-sm font-medium w-full"
                                            placeholder={config.placeholder}
                                            value={formData.title}
                                            onChange={e => setFormData({ ...formData, title: e.target.value })}
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Sub-type</label>
                                        <select
                                            className="glass-input h-14 px-6 text-sm font-medium appearance-none w-full"
                                            value={formData.subType}
                                            onChange={e => setFormData({ ...formData, subType: e.target.value })}
                                        >
                                            <option value="">— optional —</option>
                                            {config.subTypes.map(st => (
                                                <option key={st} value={st} className="bg-[#030612]">{st}</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>

                                {/* Date + Start Time */}
                                {scheduleMode === 'ONCE' ? (
                                    <div className="grid grid-cols-2 gap-4">
                                        <Calendar
                                            label="Date"
                                            value={formData.scheduledDate}
                                            onChange={val => setFormData({ ...formData, scheduledDate: val })}
                                        />
                                        <div className="space-y-2">
                                            <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Start Time</label>
                                            <input
                                                type="time"
                                                required
                                                className="glass-input h-14 px-6 text-sm font-medium w-full"
                                                value={formData.startTime}
                                                onChange={e => setFormData({ ...formData, startTime: e.target.value })}
                                            />
                                        </div>
                                    </div>
                                ) : (
                                    <div className="space-y-4">
                                        <div className="grid grid-cols-2 gap-4">
                                            <Calendar
                                                label="Start From"
                                                value={formData.scheduledDate}
                                                onChange={val => setFormData({ ...formData, scheduledDate: val })}
                                            />
                                            <Calendar
                                                label="Ends On"
                                                value={formData.endDate}
                                                onChange={val => setFormData({ ...formData, endDate: val })}
                                            />
                                        </div>
                                        <div className="grid grid-cols-2 gap-4">
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Time</label>
                                                <input
                                                    type="time"
                                                    required
                                                    className="glass-input h-14 px-6 text-sm font-medium w-full"
                                                    value={formData.startTime}
                                                    onChange={e => setFormData({ ...formData, startTime: e.target.value })}
                                                />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest flex items-center gap-1.5">
                                                    Frequency
                                                    <span className="text-[8px] text-slate-600 normal-case font-medium tracking-normal">d · w1-w7 · m+1 · q-1 · h±n · a±n</span>
                                                </label>
                                                <input
                                                    type="text"
                                                    className="glass-input h-14 px-6 text-sm font-mono w-full"
                                                    placeholder="e.g. w1 · m+1 · q-1"
                                                    value={formData.frequency}
                                                    onChange={e => setFormData({ ...formData, frequency: e.target.value })}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* Duration + Priority */}
                                <div className="grid grid-cols-3 gap-4">
                                    <div className="space-y-2">
                                        <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest flex items-center gap-1">
                                            <Clock className="w-3 h-3" /> Duration (H)
                                        </label>
                                        <input
                                            type="number"
                                            min="0"
                                            max="24"
                                            required
                                            className="glass-input h-14 px-6 text-sm font-medium w-full"
                                            value={formData.durationHours}
                                            onChange={e => setFormData({ ...formData, durationHours: parseInt(e.target.value) || 0 })}
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Duration (M)</label>
                                        <input
                                            type="number"
                                            min="0"
                                            max="59"
                                            required
                                            className="glass-input h-14 px-6 text-sm font-medium w-full"
                                            value={formData.durationMinutes}
                                            onChange={e => setFormData({ ...formData, durationMinutes: parseInt(e.target.value) || 0 })}
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Priority</label>
                                        <select
                                            className="glass-input h-14 px-6 text-sm font-medium appearance-none w-full"
                                            value={formData.priority}
                                            onChange={e => setFormData({ ...formData, priority: e.target.value as any })}
                                        >
                                            <option value="LOW" className="bg-[#030612]">Low</option>
                                            <option value="MEDIUM" className="bg-[#030612]">Medium</option>
                                            <option value="HIGH" className="bg-[#030612]">High</option>
                                            <option value="CRITICAL" className="bg-[#030612]">Critical</option>
                                        </select>
                                    </div>
                                </div>

                                {/* Project + Participant */}
                                <div className="grid grid-cols-2 gap-4">
                                    <div className="space-y-2">
                                        <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Project</label>
                                        <div className="relative">
                                            <Layout className="absolute left-5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                                            <select
                                                required
                                                className="glass-input pl-14 h-14 text-sm font-medium appearance-none w-full"
                                                value={formData.projectId}
                                                onChange={e => setFormData({ ...formData, projectId: e.target.value })}
                                            >
                                                {projects.map(p => (
                                                    <option key={p.id} value={p.id} className="bg-[#030612]">{p.name}</option>
                                                ))}
                                                {projects.length === 0 && <option value="">No projects found</option>}
                                            </select>
                                        </div>
                                    </div>
                                    <div className="space-y-2">
                                        <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Participants</label>
                                        <div className="rounded-2xl border border-white/10 bg-white/[0.02] overflow-hidden divide-y divide-white/[0.04] max-h-40 overflow-y-auto custom-scrollbar">
                                            {/* Self — always locked */}
                                            {(() => {
                                                const self = users.find(u => u.id === creatorUserId);
                                                return (
                                                    <div className="flex items-center gap-3 px-4 py-3">
                                                        <div className="w-4 h-4 rounded flex items-center justify-center bg-primary/20 border border-primary/40 shrink-0">
                                                            <div className="w-2 h-2 rounded-sm bg-primary" />
                                                        </div>
                                                        <span className="text-xs font-bold text-slate-200 flex-1">
                                                            {self ? `${self.firstName} ${self.lastName}` : 'You'}
                                                        </span>
                                                        <span className="text-[8px] font-black uppercase tracking-widest text-primary/60">You</span>
                                                    </div>
                                                );
                                            })()}
                                            {/* Other users */}
                                            {users.filter(u => u.id !== creatorUserId).map(u => {
                                                const checked = participants.includes(u.id);
                                                return (
                                                    <button
                                                        key={u.id}
                                                        type="button"
                                                        onClick={() => setParticipants(prev =>
                                                            checked ? prev.filter(id => id !== u.id) : [...prev, u.id]
                                                        )}
                                                        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/[0.03] transition-colors text-left"
                                                    >
                                                        <div className={cn(
                                                            'w-4 h-4 rounded border shrink-0 flex items-center justify-center transition-colors',
                                                            checked ? 'bg-primary/20 border-primary/40' : 'border-white/20 bg-transparent'
                                                        )}>
                                                            {checked && <div className="w-2 h-2 rounded-sm bg-primary" />}
                                                        </div>
                                                        <span className="text-xs font-bold text-slate-400 flex-1">{u.firstName} {u.lastName}</span>
                                                        <span className="text-[8px] font-black uppercase tracking-widest text-slate-600">{u.role}</span>
                                                    </button>
                                                );
                                            })}
                                            {users.length === 0 && (
                                                <div className="px-4 py-3 text-xs text-slate-600">No users found</div>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {/* Narration */}
                                <div className="space-y-2">
                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Agenda / Notes</label>
                                    <textarea
                                        className="glass-input pl-6 pt-4 h-24 text-sm font-medium resize-none w-full"
                                        placeholder="Agenda, talking points, or context..."
                                        value={formData.narration}
                                        onChange={e => setFormData({ ...formData, narration: e.target.value })}
                                    />
                                </div>

                                <button
                                    type="submit"
                                    disabled={isLoading}
                                    className={cn("w-full btn-luxury h-16 text-xs tracking-[0.2em] relative overflow-hidden", isLoading && "opacity-80 cursor-wait")}
                                >
                                    {isLoading ? (
                                        <div className="w-5 h-5 border-2 border-white/20 border-t-white rounded-full animate-spin mx-auto" />
                                    ) : (
                                        <span className="font-bold uppercase relative z-10">
                                            {isEditMode ? 'Save Changes' : scheduleMode === 'RECURRING' ? 'Create Recurring Series' : 'Lock in Time Block'}
                                        </span>
                                    )}
                                </button>
                            </form>
                        </div>
                    </motion.div>
                </div>
            )}
            <RecurrenceScopeDialog
                isOpen={!!scopeDialog}
                action={scopeDialog?.action || 'edit'}
                onSelect={handleScopeSelect}
                onCancel={() => setScopeDialog(null)}
            />
        </AnimatePresence>
    );
};

export default EventModal;
