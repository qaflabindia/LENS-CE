import React, { useCallback, useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Send, Clock, Layout, AlertTriangle, User, Info, Repeat, Plus, Trash2, List } from 'lucide-react';
import api from '../lib/api';
import { cn } from '../lib/utils';
import Calendar from './ui/Calendar';

interface TaskRequestModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
    initialSchedule?: any; // New prop for editing
    creatorRole?: string;
    creatorUserId?: string;
}

interface Agent {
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

type ScheduleMode = 'ADHOC' | 'RECURRING' | 'PROJECT';

const isHumanAssignableDoer = (user: Agent) =>
    user.role?.toUpperCase() === 'DOER' && !user.email?.toLowerCase().startsWith('agent-doer@');

const TaskRequestModal: React.FC<TaskRequestModalProps> = ({
    isOpen,
    onClose,
    onSuccess,
    initialSchedule,
    creatorRole,
    creatorUserId,
}) => {
    const isDoerSelfAssignMode = creatorRole === 'DOER' && Boolean(creatorUserId) && !initialSchedule;
    const [mode, setMode] = useState<ScheduleMode>('ADHOC');
    const [isLoading, setIsLoading] = useState(false);
    const [users, setUsers] = useState<Agent[]>([]);
    const [projects, setProjects] = useState<Project[]>([]);
    const [error, setError] = useState<string | null>(null);

    // Initial State Calculation
    const getInitialFormData = () => {
        const today = new Date();
        const fyEndYear = today.getMonth() > 2 ? today.getFullYear() + 1 : today.getFullYear();
        const fyEnd = new Date(fyEndYear, 2, 31); // March 31st (Month 2 is March)

        return {
            title: '',
            description: '',
            narration: '',
            priority: 'MEDIUM',
            projectId: '',
            standardQty: 1,
            durationHours: 1,
            durationMinutes: 30,
            scheduledDate: today.toISOString().split('T')[0],
            dueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 16),
            endDate: fyEnd.toISOString().split('T')[0],
            assignedTo: '',
            frequency: '',
            dueTime: '17:00',
        };
    };

    const [formData, setFormData] = useState(getInitialFormData());

    // Milestone State for Project Mode
    const [milestones, setMilestones] = useState<any[]>([
        { title: '', scheduledDate: '', assignedTo: '', standardQty: 1, durationHours: 1, durationMinutes: 30 }
    ]);

    const fetchInitialData = useCallback(async () => {
        try {
            const [usersRes, projectsRes] = await Promise.all([
                api.get('/users'),
                api.get('/projects')
            ]);

            const allUsers = Array.isArray(usersRes.data) ? usersRes.data : (usersRes.data.data || []);
            const doers = allUsers.filter((u: Agent) => isHumanAssignableDoer(u));
            const selfAssignableUser = creatorRole === 'ADMIN'
                ? allUsers.find((u: Agent) => u.id === creatorUserId)
                : undefined;
            const assignableUsers = selfAssignableUser
                ? [selfAssignableUser, ...doers.filter((u: Agent) => u.id !== selfAssignableUser.id)]
                : doers;
            setUsers(assignableUsers);

            const allProjects = projectsRes.data.data || [];
            setProjects(allProjects);
            // Only set default project if not already set or if resetting
            if (allProjects.length > 0) {
                setFormData(prev => ({ ...prev, projectId: prev.projectId || allProjects[0].id }));
            }
        } catch (err) {
            console.error('Failed to load initial data', err);
            setError('Failed to load system data');
        }
    }, [creatorRole, creatorUserId]);

    useEffect(() => {
        if (isOpen) {
            if (initialSchedule) {
                setMode(initialSchedule.type === 'SLA' ? 'RECURRING' : 'ADHOC');
                setFormData({
                    title: initialSchedule.title,
                    description: initialSchedule.description || '',
                    narration: initialSchedule.narration || '',
                    priority: initialSchedule.priority,
                    projectId: initialSchedule.projectId || '',
                    standardQty: initialSchedule.standardQty || 1,
                    durationHours: Math.floor((initialSchedule.standardTime || 60) / 60),
                    durationMinutes: (initialSchedule.standardTime || 60) % 60,
                    scheduledDate: initialSchedule.startDate ? new Date(initialSchedule.startDate).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
                    dueDate: initialSchedule.endDate ? new Date(initialSchedule.endDate).toISOString().slice(0, 16) : new Date().toISOString().slice(0, 16),
                    endDate: initialSchedule.endDate ? new Date(initialSchedule.endDate).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
                    assignedTo: initialSchedule.assignedTo || '',
                    frequency: initialSchedule.frequency || '',
                    dueTime: initialSchedule.dueTime || '17:00',
                });
            } else {
                // Reset form when opening for new request
                setFormData(getInitialFormData());
                setMilestones([{ title: '', scheduledDate: '', assignedTo: '', standardQty: 1, durationHours: 1, durationMinutes: 30 }]);
                setMode('ADHOC');
            }
            fetchInitialData();
        }
    }, [fetchInitialData, isOpen, initialSchedule]);

    useEffect(() => {
        if (!isOpen) return;
        if (!isDoerSelfAssignMode || !creatorUserId) return;

        setFormData((previous) => ({ ...previous, assignedTo: creatorUserId }));
        setMilestones((previous) => previous.map((milestone) => ({
            ...milestone,
            assignedTo: creatorUserId,
        })));
    }, [isOpen, isDoerSelfAssignMode, creatorUserId]);

    const handleMilestoneChange = (index: number, field: string, value: any) => {
        const newMilestones = [...milestones];
        newMilestones[index][field] = value;
        setMilestones(newMilestones);
    };

    const addMilestone = () => {
        setMilestones([...milestones, { title: '', scheduledDate: '', assignedTo: '', standardQty: 1, durationHours: 1, durationMinutes: 30 }]);
    };

    const removeMilestone = (index: number) => {
        if (milestones.length === 1) return;
        const newMilestones = milestones.filter((_, i) => i !== index);
        setMilestones(newMilestones);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        setError(null);

        try {
            if (mode === 'PROJECT') {
                // Bulk Creation
                const validMilestones = milestones.filter(m => m.title && m.scheduledDate);
                if (validMilestones.length === 0) throw new Error('At least one valid milestone is required');

                const tasks = validMilestones.map(m => ({
                    title: m.title,
                    description: formData.description,
                    narration: formData.narration,
                    type: 'PROJECT',
                    priority: formData.priority,
                    projectId: formData.projectId,
                    standardQty: m.standardQty || 1,
                    standardTime: (Number(m.durationHours || 0) * 60) + Number(m.durationMinutes || 0),
                    scheduledDate: new Date(m.scheduledDate).toISOString(),
                    assignedTo: isDoerSelfAssignMode ? creatorUserId : (m.assignedTo || null),
                    dueDate: new Date(new Date(m.scheduledDate).setHours(17, 0, 0, 0)).toISOString()
                }));

                await api.post('/tasks/batch', { tasks });
            } else {
                if (!isDoerSelfAssignMode && !formData.assignedTo) {
                    throw new Error('Intelligence of doer is mandatory for all missions.');
                }

                const assignedTo = isDoerSelfAssignMode ? creatorUserId : formData.assignedTo;
                const payload = {
                    title: formData.title,
                    description: formData.description,
                    narration: formData.narration,
                    type: mode === 'RECURRING' ? 'SLA' : 'ADHOC',
                    priority: formData.priority,
                    projectId: formData.projectId,
                    standardQty: formData.standardQty,
                    standardTime: (Number(formData.durationHours || 0) * 60) + Number(formData.durationMinutes || 0),
                    scheduledDate: new Date(formData.scheduledDate).toISOString(),
                    // For Recurring, these fields matter for the Scheduler
                    frequency: mode === 'RECURRING' ? formData.frequency : undefined,
                    startDate: mode === 'RECURRING' ? new Date(formData.scheduledDate).toISOString() : undefined,
                    endDate: mode === 'RECURRING' ? new Date(formData.endDate).toISOString() : undefined,
                    dueTime: mode === 'RECURRING' ? formData.dueTime : undefined,
                    // For Ad-hoc, combine scheduledDate and dueTime into dueDate
                    dueDate: mode === 'ADHOC'
                        ? new Date(`${formData.scheduledDate}T${formData.dueTime || '17:00'}`).toISOString()
                        : null,
                    assignedTo: assignedTo
                };

                if (initialSchedule) {
                    await api.patch(`/scheduler/${initialSchedule.id}`, payload);
                } else {
                    await api.post('/tasks', payload);
                }
            }

            onSuccess();
            onClose();
        } catch (err: any) {
            setError(err.response?.data?.message || err.message || 'Failed to submit request');
        } finally {
            setIsLoading(false);
        }
    };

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
                        className="w-full max-w-4xl bg-[#030612] border border-white/10 rounded-[2rem] shadow-2xl overflow-hidden relative flex flex-col max-h-[90vh]"
                    >
                        {/* Header */}
                        <div className="p-8 border-b border-white/5 flex justify-between items-start shrink-0">
                            <div>
                                <h2 className="text-3xl font-extrabold font-outfit tracking-tighter uppercase text-white">
                                    Misson <span className="text-luxury-gradient">{initialSchedule ? 'Amendment.' : 'Control.'}</span>
                                </h2>
                                <p className="text-slate-400 text-sm font-medium mt-1">
                                    {initialSchedule ? 'Update existing operational parameters.' : 'Configure and deploy operational directives.'}
                                </p>
                            </div>
                            <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full text-slate-400 transition-colors">
                                <X className="w-6 h-6" />
                            </button>
                        </div>

                        {/* Content */}
                        <div className="p-8 overflow-y-auto custom-scrollbar flex-1">
                            {error && (
                                <div className="mb-6 p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-center gap-3 text-rose-400 text-sm font-bold">
                                    <AlertTriangle className="w-5 h-5" />
                                    {error}
                                </div>
                            )}

                            <form onSubmit={handleSubmit} className="space-y-8">

                                {/* 1. Mode Selection */}
                                <div className="space-y-3">
                                    <label className="text-[10px] font-bold text-slate-500 ml-1 uppercase tracking-widest">Select Scheduling Mode</label>
                                    <div className="grid grid-cols-3 gap-4">
                                        {[
                                            { id: 'ADHOC', label: 'Ad-Hoc Single', icon: Clock, desc: 'One-off task with specific deadline' },
                                            { id: 'RECURRING', label: 'SLA / Recurring', icon: Repeat, desc: 'Periodic tasks (Daily, Weekly, Monthly)' },
                                            { id: 'PROJECT', label: 'Project Milestones', icon: List, desc: 'Series of tasks tracked partially' }
                                        ].map(m => (
                                            <button
                                                key={m.id}
                                                type="button"
                                                onClick={() => setMode(m.id as ScheduleMode)}
                                                className={cn(
                                                    "p-4 rounded-2xl border text-left transition-all duration-300 relative overflow-hidden group",
                                                    mode === m.id
                                                        ? "bg-primary/10 border-primary/50 text-white shadow-[0_0_30px_-10px_rgba(var(--primary-rgb),0.3)]"
                                                        : "bg-white/5 border-white/5 text-slate-400 hover:bg-white/10"
                                                )}
                                            >
                                                <m.icon className={cn("w-6 h-6 mb-3", mode === m.id ? "text-primary" : "text-slate-500")} />
                                                <div className="font-bold uppercase tracking-wide text-xs mb-1">{m.label}</div>
                                                <div className="text-[10px] opacity-60 font-medium">{m.desc}</div>
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-6">
                                    <div className="space-y-2">
                                        <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Select Project</label>
                                        <div className="relative">
                                            <Layout className="absolute left-5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                                            <select
                                                required
                                                className="glass-input pl-14 h-14 text-sm font-medium appearance-none w-full"
                                                value={formData.projectId}
                                                onChange={(e) => setFormData({ ...formData, projectId: e.target.value })}
                                            >
                                                {projects.map(p => (
                                                    <option key={p.id} value={p.id} className="bg-[#030612]">{p.name}</option>
                                                ))}
                                                {projects.length === 0 && <option value="default-project-id">General Operations</option>}
                                            </select>
                                        </div>
                                    </div>

                                    {mode !== 'PROJECT' && !isDoerSelfAssignMode && (
                                        <div className="space-y-2">
                                            <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Assign To</label>
                                            <div className="relative">
                                                <User className="absolute left-5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                                                <select
                                                    required
                                                    className="glass-input pl-14 h-14 text-sm font-medium appearance-none w-full"
                                                    value={formData.assignedTo}
                                                    onChange={(e) => setFormData({ ...formData, assignedTo: e.target.value })}
                                                >
                                                    <option value="" disabled>Select Intelligence / Doer</option>
                                                    {users.map(u => (
                                                        <option key={u.id} value={u.id} className="bg-[#030612]">
                                                            {u.firstName} {u.lastName}{u.id === creatorUserId ? ' (Myself)' : ''}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                        </div>
                                    )}
                                    {mode !== 'PROJECT' && isDoerSelfAssignMode && (
                                        <div className="space-y-2">
                                            <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Assign Doer</label>
                                            <div className="h-14 rounded-2xl border border-white/10 bg-white/5 px-5 flex items-center text-sm font-bold text-slate-200">
                                                Self assigned (Doer)
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Mode Specific Inputs */}
                                <AnimatePresence mode="wait">
                                    {mode === 'ADHOC' && (
                                        <motion.div
                                            key="adhoc"
                                            initial={{ opacity: 0, y: 10 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            exit={{ opacity: 0, y: -10 }}
                                            className="space-y-6"
                                        >
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Objective Title</label>
                                                <input
                                                    type="text"
                                                    required
                                                    className="glass-input h-14 px-6 text-sm font-medium w-full"
                                                    placeholder="What needs to be done?"
                                                    value={formData.title}
                                                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                                                />
                                            </div>

                                            <div className="grid grid-cols-2 gap-6">
                                                <Calendar
                                                    label="Scheduled Date"
                                                    value={formData.scheduledDate}
                                                    onChange={(val) => setFormData({ ...formData, scheduledDate: val })}
                                                />
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Due By Time</label>
                                                    <input
                                                        type="time"
                                                        required
                                                        className="glass-input h-14 px-6 text-sm font-medium w-full"
                                                        value={formData.dueTime}
                                                        onChange={(e) => setFormData({ ...formData, dueTime: e.target.value })}
                                                    />
                                                </div>
                                            </div>

                                            {/* Estimation Fields for ADHOC */}
                                            <div className="grid grid-cols-3 gap-6">
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Est. Duration (H)</label>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        required
                                                        className="glass-input h-14 px-6 text-sm font-medium w-full"
                                                        value={formData.durationHours}
                                                        onChange={(e) => setFormData({ ...formData, durationHours: parseInt(e.target.value) || 0 })}
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Est. Duration (M)</label>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        max="59"
                                                        required
                                                        className="glass-input h-14 px-6 text-sm font-medium w-full"
                                                        value={formData.durationMinutes}
                                                        onChange={(e) => setFormData({ ...formData, durationMinutes: parseInt(e.target.value) || 0 })}
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Est. Quantity</label>
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        required
                                                        className="glass-input h-14 px-6 text-sm font-medium w-full"
                                                        value={formData.standardQty}
                                                        onChange={(e) => setFormData({ ...formData, standardQty: parseInt(e.target.value) || 1 })}
                                                    />
                                                </div>
                                            </div>
                                        </motion.div>
                                    )}

                                    {mode === 'RECURRING' && (
                                        <motion.div
                                            key="recurring"
                                            initial={{ opacity: 0, y: 10 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            exit={{ opacity: 0, y: -10 }}
                                            className="p-6 bg-white/5 rounded-2xl border border-white/5 space-y-6"
                                        >
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Series Title</label>
                                                <input
                                                    type="text"
                                                    required
                                                    className="glass-input h-14 px-6 text-sm font-medium w-full"
                                                    placeholder="Recurring objective name..."
                                                    value={formData.title}
                                                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                                                />
                                            </div>

                                            <div className="grid grid-cols-2 gap-6">
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest flex items-center gap-2">
                                                        Notation <Info className="w-3 h-3 cursor-help" />
                                                    </label>
                                                    <input
                                                        type="text"
                                                        required
                                                        className="glass-input h-14 px-6 text-sm font-medium font-mono w-full"
                                                        placeholder="e.g. d, w1, m+1, q-1"
                                                        value={formData.frequency}
                                                        onChange={(e) => setFormData({ ...formData, frequency: e.target.value })}
                                                    />
                                                    <div className="text-[10px] text-slate-500 ml-4">Supports: d, w1-7, m±n, q±n, h±n, a±n</div>
                                                </div>
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Due Time</label>
                                                    <input
                                                        type="time"
                                                        required
                                                        className="glass-input h-14 px-6 text-sm font-medium w-full"
                                                        value={formData.dueTime}
                                                        onChange={(e) => setFormData({ ...formData, dueTime: e.target.value })}
                                                    />
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-2 gap-6">
                                                <Calendar
                                                    label="Start From"
                                                    value={formData.scheduledDate}
                                                    onChange={(val) => setFormData({ ...formData, scheduledDate: val })}
                                                />
                                                <Calendar
                                                    label="End Date"
                                                    value={formData.endDate}
                                                    onChange={(val) => setFormData({ ...formData, endDate: val })}
                                                />
                                            </div>

                                            {/* Estimation Fields for RECURRING */}
                                            <div className="grid grid-cols-3 gap-6">
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Std. Duration (H)</label>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        required
                                                        className="glass-input h-14 px-6 text-sm font-medium w-full"
                                                        value={formData.durationHours}
                                                        onChange={(e) => setFormData({ ...formData, durationHours: parseInt(e.target.value) || 0 })}
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Std. Duration (M)</label>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        max="59"
                                                        required
                                                        className="glass-input h-14 px-6 text-sm font-medium w-full"
                                                        value={formData.durationMinutes}
                                                        onChange={(e) => setFormData({ ...formData, durationMinutes: parseInt(e.target.value) || 0 })}
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Std. Quantity</label>
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        required
                                                        className="glass-input h-14 px-6 text-sm font-medium w-full"
                                                        value={formData.standardQty}
                                                        onChange={(e) => setFormData({ ...formData, standardQty: parseInt(e.target.value) || 1 })}
                                                    />
                                                </div>
                                            </div>
                                        </motion.div>
                                    )}

                                    {mode === 'PROJECT' && (
                                        <motion.div
                                            key="project"
                                            initial={{ opacity: 0, y: 10 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            exit={{ opacity: 0, y: -10 }}
                                            className="space-y-4"
                                        >
                                            <div className="flex items-center justify-between">
                                                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Project Milestones</label>
                                                <button
                                                    type="button"
                                                    onClick={addMilestone}
                                                    className="text-[10px] font-bold text-primary flex items-center gap-1 uppercase tracking-widest hover:text-white transition-colors"
                                                >
                                                    <Plus className="w-3 h-3" /> Add Milestone
                                                </button>
                                            </div>

                                            <div className="space-y-3">
                                                {milestones.map((ms, idx) => (
                                                    <div key={idx} className="space-y-3 p-4 bg-white/[0.02] border border-white/[0.05] rounded-3xl group">
                                                        <div className="grid grid-cols-12 gap-3 items-center">
                                                            <div className="col-span-5">
                                                                <input
                                                                    type="text"
                                                                    placeholder="Milestone Title"
                                                                    className="glass-input h-12 px-4 text-xs w-full bg-white/5"
                                                                    value={ms.title}
                                                                    onChange={(e) => handleMilestoneChange(idx, 'title', e.target.value)}
                                                                />
                                                            </div>
                                                            <div className="col-span-3">
                                                                <Calendar
                                                                    value={ms.scheduledDate}
                                                                    className="h-12"
                                                                    placeholder="Date"
                                                                    onChange={(val) => handleMilestoneChange(idx, 'scheduledDate', val)}
                                                                />
                                                            </div>
                                                            <div className="col-span-3">
                                                                {isDoerSelfAssignMode ? (
                                                                    <div className="glass-input h-12 px-4 text-xs w-full bg-white/5 flex items-center font-bold text-slate-200">
                                                                        Self assigned (Doer)
                                                                    </div>
                                                                ) : (
                                                                    <select
                                                                        required
                                                                        className="glass-input h-12 px-4 text-xs w-full bg-white/5 appearance-none"
                                                                        value={ms.assignedTo}
                                                                        onChange={(e) => handleMilestoneChange(idx, 'assignedTo', e.target.value)}
                                                                    >
                                                                        <option value="" disabled>Assigned Intelligence</option>
                                                                        {users.map(u => (
                                                                            <option key={u.id} value={u.id} className="bg-black">
                                                                                {u.firstName} {u.lastName}{u.id === creatorUserId ? ' (Myself)' : ''}
                                                                            </option>
                                                                        ))}
                                                                    </select>
                                                                )}
                                                            </div>
                                                            <div className="col-span-1 flex justify-end">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => removeMilestone(idx)}
                                                                    className="p-2 text-slate-600 hover:text-rose-500 transition-colors"
                                                                >
                                                                    <Trash2 className="w-4 h-4" />
                                                                </button>
                                                            </div>
                                                        </div>
                                                        {/* Milestone Estimation */}
                                                        <div className="grid grid-cols-3 gap-3">
                                                            <div className="flex items-center gap-2">
                                                                <label className="text-[9px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">Est. Qty</label>
                                                                <input
                                                                    type="number"
                                                                    min="1"
                                                                    className="glass-input h-10 px-3 text-[10px] w-full bg-white/5"
                                                                    value={ms.standardQty}
                                                                    onChange={(e) => handleMilestoneChange(idx, 'standardQty', parseInt(e.target.value) || 1)}
                                                                />
                                                            </div>
                                                            <div className="flex items-center gap-2">
                                                                <label className="text-[9px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">Est. Hours</label>
                                                                <input
                                                                    type="number"
                                                                    min="0"
                                                                    className="glass-input h-10 px-3 text-[10px] w-full bg-white/5"
                                                                    value={ms.durationHours}
                                                                    onChange={(e) => handleMilestoneChange(idx, 'durationHours', parseInt(e.target.value) || 0)}
                                                                />
                                                            </div>
                                                            <div className="flex items-center gap-2">
                                                                <label className="text-[9px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">Est. Mins</label>
                                                                <input
                                                                    type="number"
                                                                    min="0"
                                                                    max="59"
                                                                    className="glass-input h-10 px-3 text-[10px] w-full bg-white/5"
                                                                    value={ms.durationMinutes}
                                                                    onChange={(e) => handleMilestoneChange(idx, 'durationMinutes', parseInt(e.target.value) || 0)}
                                                                />
                                                            </div>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </motion.div>
                                    )}
                                </AnimatePresence>

                                {/* Narration - Common for all */}
                                <div className="space-y-2">
                                    <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">Narration / Context</label>
                                    <textarea
                                        className="glass-input pl-6 pt-4 h-24 text-sm font-medium resize-none w-full"
                                        placeholder="Provide context or instructions for these objectives..."
                                        value={formData.narration}
                                        onChange={(e) => setFormData({ ...formData, narration: e.target.value })}
                                    />
                                </div>

                                <button
                                    type="submit"
                                    disabled={isLoading}
                                    className={cn(
                                        "w-full btn-luxury h-16 text-xs tracking-[0.2em] relative overflow-hidden",
                                        isLoading && "opacity-80 cursor-wait"
                                    )}
                                >
                                    {isLoading ? (
                                        <div className="w-5 h-5 border-2 border-white/20 border-t-white rounded-full animate-spin mx-auto" />
                                    ) : (
                                        <div className="flex items-center justify-center gap-3 font-bold uppercase relative z-10">
                                            {initialSchedule ? (
                                                <>
                                                    <Repeat className="w-4 h-4" />
                                                    <span>Propagate Amendments</span>
                                                </>
                                            ) : (
                                                <>
                                                    <Send className="w-4 h-4" />
                                                    <span>Initialize Mission</span>
                                                </>
                                            )}
                                        </div>
                                    )}
                                </button>
                            </form>
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    );
};

export default TaskRequestModal;
