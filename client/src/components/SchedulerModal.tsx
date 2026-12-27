import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Repeat, Zap, Info } from 'lucide-react';
import api from '../lib/api';

interface SchedulerModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: (count: number) => void;
}

interface ProjectOption {
    id: string;
    name: string;
}

const SchedulerModal: React.FC<SchedulerModalProps> = ({ isOpen, onClose, onSuccess }) => {
    const [isLoading, setIsLoading] = useState(false);
    const [projects, setProjects] = useState<ProjectOption[]>([]);
    const [formData, setFormData] = useState({
        title: '',
        description: '',
        narration: '',
        type: 'SLA' as const,
        priority: 'MEDIUM' as const,
        standardQty: 1,
        standardTime: 60,
        frequency: 'm+1',
        startDate: new Date().toISOString().split('T')[0],
        endDate: new Date(new Date().getFullYear() + 2, 2, 31).toISOString().split('T')[0], // 2 years out (March end)
        projectId: ''
    });

    useEffect(() => {
        if (isOpen) {
            api.get('/projects')
                .then(res => {
                    const list: ProjectOption[] = res.data?.data || res.data || [];
                    setProjects(list);
                    if (list.length > 0) {
                        setFormData(prev => ({
                            ...prev,
                            projectId: prev.projectId && list.some(p => p.id === prev.projectId)
                                ? prev.projectId
                                : list[0].id
                        }));
                    }
                })
                .catch(err => console.error('Failed to load projects:', err));
        }
    }, [isOpen]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!formData.projectId) {
            alert('Please select a project before propagating tasks.');
            return;
        }
        setIsLoading(true);
        try {
            const payload = {
                ...formData,
                startDate: new Date(formData.startDate).toISOString(),
                endDate: new Date(formData.endDate).toISOString(),
            };
            const response = await api.post('/scheduler', payload);
            onSuccess(response.data.data.taskCount);
            onClose();
        } catch (error: any) {
            console.error('Propagation Error:', error);
            const msg = error?.response?.data?.message || error?.message || 'Failed to propagate tasks.';
            alert(`Propagation Error: ${msg}`);
        } finally {
            setIsLoading(false);
        }
    };

    if (!isOpen) return null;

    return (
        <AnimatePresence>
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={onClose}
                    className="absolute inset-0 bg-black/80 backdrop-blur-md"
                />

                <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: 20 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: 20 }}
                    className="w-full max-w-2xl bg-[#0a0f1e] border border-white/[0.1] rounded-[2rem] p-8 shadow-2xl relative z-10 overflow-hidden"
                >
                    {/* Decorative Background */}
                    <div className="absolute top-[-10%] right-[-10%] w-64 h-64 bg-primary/10 rounded-full blur-[80px]" />

                    <div className="flex justify-between items-center mb-8 relative">
                        <div className="flex items-center gap-3">
                            <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center border border-primary/20">
                                <Repeat className="w-6 h-6 text-primary" />
                            </div>
                            <div>
                                <h2 className="text-2xl font-bold uppercase tracking-tighter">Fair Scheduler</h2>
                                <p className="text-xs text-slate-400 font-medium">SOVEREIGN BULK PROVISIONING ENGINE</p>
                            </div>
                        </div>
                        <button onClick={onClose} className="p-2 hover:bg-white/5 rounded-full transition-colors">
                            <X className="w-6 h-6 text-slate-400" />
                        </button>
                    </div>

                    <form onSubmit={handleSubmit} className="space-y-6 relative">
                        <div className="grid grid-cols-2 gap-6">
                            <div className="space-y-2">
                                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Project</label>
                                <select
                                    className="glass-input h-12 appearance-none"
                                    value={formData.projectId}
                                    onChange={e => setFormData({ ...formData, projectId: e.target.value })}
                                    required
                                >
                                    {projects.length === 0 ? (
                                        <option value="">Loading projects...</option>
                                    ) : (
                                        projects.map(p => (
                                            <option key={p.id} value={p.id} className="bg-slate-900 text-slate-100">{p.name}</option>
                                        ))
                                    )}
                                </select>
                            </div>
                            <div className="space-y-2">
                                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Mission Type</label>
                                <select
                                    className="glass-input h-12 appearance-none"
                                    value={formData.type}
                                    onChange={e => setFormData({ ...formData, type: e.target.value as any })}
                                >
                                    <option value="SLA" className="bg-slate-900 text-slate-100">Regular (SLA)</option>
                                    <option value="ADHOC" className="bg-slate-900 text-slate-100">Adhoc</option>
                                    <option value="PROJECT" className="bg-slate-900 text-slate-100">Project</option>
                                    <option value="CALL" className="bg-slate-900 text-slate-100">Call</option>
                                    <option value="MEETING" className="bg-slate-900 text-slate-100">Meeting</option>
                                    <option value="TRAINING" className="bg-slate-900 text-slate-100">Training</option>
                                    <option value="DOWNTIME" className="bg-slate-900 text-slate-100">Downtime</option>
                                </select>
                            </div>
                        </div>

                        <div className="space-y-2">
                            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Mission Definition</label>
                            <input
                                className="glass-input h-12"
                                placeholder="Mission Title (e.g. Monthly Audit)"
                                value={formData.title}
                                onChange={e => setFormData({ ...formData, title: e.target.value })}
                                required
                            />
                        </div>

                        <div className="space-y-2">
                            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Propagation Logic (Notation)</label>
                            <div className="relative">
                                <Zap className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-primary" />
                                <input
                                    className="glass-input h-12 pl-12 font-mono"
                                    placeholder="m+1, m-5, w2, q+1, y+1"
                                    value={formData.frequency}
                                    onChange={e => setFormData({ ...formData, frequency: e.target.value })}
                                    required
                                />
                                <div className="absolute right-4 top-1/2 -translate-y-1/2 group cursor-help">
                                    <Info className="w-4 h-4 text-slate-500" />
                                    <div className="absolute bottom-full right-0 mb-2 w-64 p-3 bg-black border border-white/10 rounded-xl text-[10px] opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                                        m+n: nth workday of month<br />
                                        w[1-7]: Specific weekday (Sun-Sat)<br />
                                        a+n: nth workday of Financial Year (FY)
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-4 gap-4">
                            <div className="space-y-2">
                                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Qty</label>
                                <input
                                    type="number"
                                    className="glass-input h-12 text-center"
                                    value={formData.standardQty}
                                    onChange={e => setFormData({ ...formData, standardQty: parseInt(e.target.value) })}
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Time (Min)</label>
                                <input
                                    type="number"
                                    className="glass-input h-12 text-center"
                                    value={formData.standardTime}
                                    onChange={e => setFormData({ ...formData, standardTime: parseInt(e.target.value) })}
                                />
                            </div>
                            <div className="space-y-2 col-span-2">
                                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Recurrence Window</label>
                                <div className="flex gap-2">
                                    <input
                                        type="date"
                                        className="glass-input h-12 text-[10px]"
                                        value={formData.startDate}
                                        onChange={e => setFormData({ ...formData, startDate: e.target.value })}
                                    />
                                    <input
                                        type="date"
                                        className="glass-input h-12 text-[10px]"
                                        value={formData.endDate}
                                        onChange={e => setFormData({ ...formData, endDate: e.target.value })}
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="space-y-2">
                            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Standard Narration (Auto-link)</label>
                            <textarea
                                className="glass-input p-4 h-24 resize-none"
                                placeholder="Instructions for the Doer..."
                                value={formData.narration}
                                onChange={e => setFormData({ ...formData, narration: e.target.value })}
                            />
                        </div>

                        <button
                            type="submit"
                            disabled={isLoading}
                            className="w-full btn-luxury h-16 text-lg tracking-[0.2em] shadow-[0_20px_40px_rgba(0,0,0,0.4)]"
                        >
                            {isLoading ? 'ORCHESTRATING...' : 'IGNITE PROPAGATION'}
                        </button>
                    </form>
                </motion.div>
            </div>
        </AnimatePresence>
    );
};

export default SchedulerModal;
