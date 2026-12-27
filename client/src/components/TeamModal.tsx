import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Users, Layers, Shield, User, Check, Search, Zap, Bot } from 'lucide-react';
import api from '../lib/api';
import { cn } from '../lib/utils';
import ConfirmationModal from './ui/ConfirmationModal';

interface TeamModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
    editingTeam?: any;
    readOnly?: boolean;
}

const TeamModal: React.FC<TeamModalProps> = ({ isOpen, onClose, onSuccess, editingTeam, readOnly = false }) => {
    const [isLoading, setIsLoading] = useState(false);
    const [projects, setProjects] = useState<any[]>([]);
    const [users, setUsers] = useState<any[]>([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [isConfirming, setIsConfirming] = useState(false);
    const [isDecommissioning, setIsDecommissioning] = useState(false);
    const [teamDetails, setTeamDetails] = useState<any>(null);
    const [formData, setFormData] = useState({
        name: '',
        description: '',
        projectId: '',
        initialMembers: [] as { userId: string; isReviewer: boolean; allocationPct?: number }[]
    });

    useEffect(() => {
        if (isOpen) {
            if (editingTeam) {
                const fetchTeamDetails = async () => {
                    try {
                        const res = await api.get(`/teams/${editingTeam.id}`);
                        const team = res.data.data;
                        setTeamDetails(team);
                        setFormData({
                            name: team.name,
                            description: team.description || '',
                            projectId: team.projectId || '',
                            initialMembers: (team.members || []).map((m: any) => ({
                                userId: m.userId,
                                isReviewer: m.isReviewer,
                                allocationPct: m.allocationPct ?? 100,
                            }))
                        });
                    } catch (err) {
                        console.error('Failed to fetch team details');
                    }
                };
                fetchTeamDetails();
            } else {
                setTeamDetails(null);
                setFormData({
                    name: '',
                    description: '',
                    projectId: '',
                    initialMembers: [] as { userId: string; isReviewer: boolean; allocationPct?: number }[]
                });
            }
            if (!readOnly) fetchInitialData();
        }
    }, [isOpen, editingTeam, readOnly]);

    const fetchInitialData = async () => {
        try {
            const [projectsRes, usersRes] = await Promise.all([
                api.get('/projects'),
                api.get('/users')
            ]);
            setProjects(projectsRes.data.data);
            setUsers(usersRes.data.data || usersRes.data); // Handle both response formats
            if (projectsRes.data.data.length > 0) {
                setFormData(prev => ({ ...prev, projectId: projectsRes.data.data[0].id }));
            }
        } catch (err) {
            console.error('Failed to fetch initial data');
        }
    };

    const toggleMember = (userId: string) => {
        setFormData(prev => {
            const exists = prev.initialMembers.find(m => m.userId === userId);
            if (exists) {
                return { ...prev, initialMembers: prev.initialMembers.filter(m => m.userId !== userId) };
            } else {
                return { ...prev, initialMembers: [...prev.initialMembers, { userId, isReviewer: false, allocationPct: 100 }] };
            }
        });
    };

    const toggleReviewer = (userId: string) => {
        setFormData(prev => ({
            ...prev,
            initialMembers: prev.initialMembers.map(m =>
                m.userId === userId ? { ...m, isReviewer: !m.isReviewer } : m
            )
        }));
    };

    const updateAllocation = (userId: string, val: number) => {
        const pct = Math.min(100, Math.max(1, val || 100));
        setFormData(prev => ({
            ...prev,
            initialMembers: prev.initialMembers.map(m =>
                m.userId === userId ? { ...m, allocationPct: pct } : m
            )
        }));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const members = formData.initialMembers;
        const doerCount = members.filter(m => !m.isReviewer).length;
        const reviewerCount = members.filter(m => m.isReviewer).length;

        if (doerCount === 0) {
            alert('Strategic Requirement: Assign at least one Doer to the cluster');
            return;
        }
        if (reviewerCount === 0) {
            alert('Strategic Requirement: Assign at least one Reviewer to the cluster');
            return;
        }

        if (editingTeam) {
            setIsConfirming(true);
        } else {
            handleFinalConfirm();
        }
    };

    const handleDecommission = async () => {
        setIsLoading(true);
        try {
            await api.delete(`/teams/${editingTeam.id}`);
            onSuccess();
            onClose();
        } catch (error) {
            console.error('Decommission Error:', error);
        } finally {
            setIsLoading(false);
            setIsDecommissioning(false);
        }
    };

    const handleFinalConfirm = async () => {
        setIsLoading(true);
        try {
            if (editingTeam) {
                await api.patch(`/teams/${editingTeam.id}`, {
                    ...formData,
                    members: formData.initialMembers // Backend expects 'members'
                });
            } else {
                await api.post('/teams', formData);
            }
            onSuccess();
            onClose();
        } catch (error) {
            console.error('Create Team Error:', error);
        } finally {
            setIsLoading(false);
            setIsConfirming(false);
        }
    };

    const filteredUsers = users.filter(u =>
        u.firstName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        u.email?.toLowerCase().includes(searchTerm.toLowerCase())
    );

    if (!isOpen) return null;

    return (
        <AnimatePresence>
            {isOpen && (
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
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-2xl bg-[#0a0f1e] border border-white/[0.1] rounded-[2.5rem] p-10 shadow-2xl relative z-10 overflow-hidden max-h-[90vh] flex flex-col"
                    >
                        <div className="absolute top-[-10%] right-[-10%] w-64 h-64 bg-secondary/10 rounded-full blur-[80px]" />

                        <div className="flex justify-between items-center mb-8 relative shrink-0">
                            <div className="flex items-center gap-4">
                                <div className="w-14 h-14 rounded-2xl bg-secondary/10 flex items-center justify-center border border-secondary/20">
                                    <Users className="w-7 h-7 text-secondary" />
                                </div>
                                <div>
                                    <h2 className="text-3xl font-bold uppercase tracking-tighter text-white">
                                        {readOnly ? 'Cluster Overview' : editingTeam ? 'Calibrate Cluster' : 'Assemble Cluster'}
                                    </h2>
                                    <p className="text-[10px] text-slate-400 font-extrabold tracking-widest uppercase">
                                        {readOnly ? 'Strategic Resource Group — Read Only' : editingTeam ? 'Strategic Parameter Adjustment' : 'Strategic Resource Group Initialization'}
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                {editingTeam && !readOnly && (
                                    <button
                                        onClick={() => setIsDecommissioning(true)}
                                        className="p-3 hover:bg-red-500/10 rounded-2xl transition-colors text-red-500 hover:text-red-400 font-bold text-[10px] uppercase tracking-widest"
                                    >
                                        Decommission Node
                                    </button>
                                )}
                                <button onClick={onClose} className="p-3 hover:bg-white/5 rounded-2xl transition-colors">
                                    <X className="w-6 h-6 text-slate-500 hover:text-white" />
                                </button>
                            </div>
                        </div>

                        <form onSubmit={handleSubmit} className="space-y-8 relative overflow-y-auto custom-scrollbar pr-2 mb-4">
                            <div className="grid grid-cols-2 gap-6">
                                <div className="space-y-2">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Cluster Name</label>
                                    <input
                                        className="glass-input h-14 disabled:opacity-60 disabled:cursor-not-allowed"
                                        placeholder="e.g. Alpha Strike Team"
                                        value={formData.name}
                                        onChange={e => setFormData({ ...formData, name: e.target.value })}
                                        disabled={readOnly}
                                        required={!readOnly}
                                    />
                                </div>

                                <div className="space-y-2">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Parent Project</label>
                                    <div className="relative">
                                        {readOnly ? (
                                            <div className="glass-input h-14 flex items-center opacity-60 cursor-not-allowed">
                                                <span className="text-sm text-slate-300">{teamDetails?.project?.name || '—'}</span>
                                            </div>
                                        ) : (
                                            <select
                                                className="glass-input h-14 appearance-none w-full"
                                                value={formData.projectId}
                                                onChange={e => setFormData({ ...formData, projectId: e.target.value })}
                                                required
                                            >
                                                <option value="" disabled>Select Project...</option>
                                                {projects.map(p => (
                                                    <option key={p.id} value={p.id} className="bg-[#0a0f1e] text-white">{p.name}</option>
                                                ))}
                                            </select>
                                        )}
                                        <Layers className="absolute right-5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
                                    </div>
                                </div>
                            </div>

                            {/* Personnel Mapping Section */}
                            <div className="space-y-4">
                                <div className="flex items-center justify-between">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Personnel Mapping</label>
                                    {!readOnly && (
                                        <div className="relative">
                                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-500" />
                                            <input
                                                type="text"
                                                placeholder="Search personnel..."
                                                className="bg-white/5 border border-white/10 rounded-lg pl-8 pr-4 py-1 text-[10px] focus:outline-none focus:border-secondary/30 transition-all"
                                                value={searchTerm}
                                                onChange={e => setSearchTerm(e.target.value)}
                                            />
                                        </div>
                                    )}
                                </div>

                                {readOnly ? (
                                    <div className="grid grid-cols-1 gap-2 max-h-48 overflow-y-auto custom-scrollbar p-1">
                                        {(teamDetails?.members ?? []).length === 0 && (
                                            <p className="text-[10px] text-slate-500 text-center py-4">No human members assigned</p>
                                        )}
                                        {(teamDetails?.members ?? []).map((m: any) => (
                                            <div key={m.userId} className="flex items-center justify-between p-3 rounded-xl border bg-white/[0.02] border-white/5">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-8 h-8 rounded-lg bg-white/5 flex items-center justify-center">
                                                        <User className="w-4 h-4 text-slate-500" />
                                                    </div>
                                                    <div>
                                                        <div className="text-xs font-bold text-white">{m.user?.firstName} {m.user?.lastName}</div>
                                                        <div className="text-[9px] text-slate-500 uppercase tracking-tighter">{m.user?.email}</div>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <span className="text-[10px] font-mono font-bold text-slate-400 px-2 py-1 rounded bg-white/5 border border-white/5">
                                                        {m.allocationPct ?? 100}% Cap
                                                    </span>
                                                    <div className={cn(
                                                        "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest",
                                                        m.isReviewer
                                                            ? "bg-secondary/10 text-secondary border border-secondary/20"
                                                            : "bg-white/5 text-slate-400 border border-white/10"
                                                    )}>
                                                        <Shield className={cn("w-3 h-3", m.isReviewer ? "fill-secondary" : "")} />
                                                        {m.isReviewer ? 'Reviewer' : 'Doer'}
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-1 gap-2 max-h-48 overflow-y-auto custom-scrollbar p-1">
                                        {filteredUsers.map(user => {
                                            const memberConfig = formData.initialMembers.find(m => m.userId === user.id);
                                            const isSelected = !!memberConfig;

                                            return (
                                                <div
                                                    key={user.id}
                                                    className={cn(
                                                        "group flex items-center justify-between p-3 rounded-xl border transition-all",
                                                        isSelected ? "bg-white/10 border-white/20" : "bg-white/[0.02] border-white/5 hover:border-white/10"
                                                    )}
                                                >
                                                    <div className="flex items-center gap-3 cursor-pointer flex-1" onClick={() => toggleMember(user.id)}>
                                                        <div className={cn(
                                                            "w-8 h-8 rounded-lg flex items-center justify-center transition-all",
                                                            isSelected ? "bg-secondary text-black" : "bg-white/5 text-slate-500 group-hover:bg-white/10"
                                                        )}>
                                                            {isSelected ? <Check className="w-4 h-4" /> : <User className="w-4 h-4" />}
                                                        </div>
                                                        <div>
                                                            <div className="text-xs font-bold text-white">{user.firstName} {user.lastName}</div>
                                                            <div className="text-[9px] text-slate-500 uppercase tracking-tighter">{user.role} • {user.email}</div>
                                                        </div>
                                                    </div>

                                                    {isSelected && (
                                                        <div className="flex items-center gap-2">
                                                            <div className="flex items-center gap-1 bg-black/40 px-2 py-1 rounded-lg border border-white/10" title="Resource allocation percentage">
                                                                <input
                                                                    type="number"
                                                                    min="1"
                                                                    max="100"
                                                                    value={memberConfig.allocationPct ?? 100}
                                                                    onChange={(e) => updateAllocation(user.id, parseInt(e.target.value) || 100)}
                                                                    className="w-10 bg-transparent text-center text-xs font-mono font-bold text-white focus:outline-none"
                                                                />
                                                                <span className="text-[10px] text-slate-500 font-bold">%</span>
                                                            </div>
                                                            <button
                                                                type="button"
                                                                onClick={() => toggleReviewer(user.id)}
                                                                className={cn(
                                                                    "flex items-center gap-2 px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all",
                                                                    memberConfig.isReviewer
                                                                        ? "bg-secondary/20 text-secondary border border-secondary/30 shadow-[0_0_15px_rgba(255,0,225,0.1)]"
                                                                        : "bg-white/5 text-slate-500 border border-white/5 hover:border-white/20"
                                                                )}
                                                            >
                                                                <Shield className={cn("w-3 h-3", memberConfig.isReviewer ? "fill-secondary" : "")} />
                                                                {memberConfig.isReviewer ? 'Reviewer' : 'Doer'}
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {/* AI Persona Members in Cluster */}
                            {teamDetails?.personaMembers && teamDetails.personaMembers.length > 0 && (
                                <div className="space-y-3">
                                    <label className="text-[10px] font-bold text-secondary uppercase tracking-widest ml-1 flex items-center gap-1.5">
                                        <Bot className="w-3.5 h-3.5 text-secondary" />
                                        AI Persona Members ({teamDetails.personaMembers.length})
                                    </label>
                                    <div className="grid grid-cols-1 gap-2 max-h-40 overflow-y-auto custom-scrollbar p-1">
                                        {teamDetails.personaMembers.map((pm: any) => (
                                            <div key={pm.id} className="flex items-center justify-between p-3 rounded-xl border bg-secondary/[0.04] border-secondary/20">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-8 h-8 rounded-lg bg-secondary/10 border border-secondary/30 flex items-center justify-center">
                                                        <Bot className="w-4 h-4 text-secondary" />
                                                    </div>
                                                    <div>
                                                        <div className="text-xs font-bold text-white">{pm.persona?.name || 'AI Persona'}</div>
                                                        <div className="text-[9px] text-slate-400 uppercase tracking-tighter">
                                                            {pm.persona?.title || pm.persona?.role || 'Autonomous Worker'} • {pm.allocationPct ?? 100}% Capacity
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className={cn(
                                                    "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest",
                                                    pm.isReviewer
                                                        ? "bg-secondary/20 text-secondary border border-secondary/30"
                                                        : "bg-white/5 text-slate-300 border border-white/10"
                                                )}>
                                                    <Shield className={cn("w-3 h-3", pm.isReviewer ? "fill-secondary" : "")} />
                                                    {pm.isReviewer ? 'Reviewer' : 'Doer'}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div className="space-y-2">
                                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Objective Narration</label>
                                <textarea
                                    className="glass-input p-5 h-24 resize-none text-sm disabled:opacity-60 disabled:cursor-not-allowed"
                                    placeholder="Define cluster goals and operational focus..."
                                    value={formData.description}
                                    onChange={e => setFormData({ ...formData, description: e.target.value })}
                                    disabled={readOnly}
                                />
                            </div>

                            {!readOnly && (
                                <button
                                    type="submit"
                                    disabled={isLoading}
                                    className="w-full h-16 rounded-2xl bg-secondary text-black font-black text-xs uppercase tracking-[0.3em] shadow-[0_20px_40px_rgba(255,0,225,0.2)] hover:bg-fuchsia-400 transition-all active:scale-95 disabled:opacity-50 relative shrink-0"
                                >
                                    {isLoading ? (
                                        <Zap className="w-6 h-6 animate-pulse mx-auto" />
                                    ) : (
                                        editingTeam ? 'Propagate Calibration' : 'Initialize Cluster'
                                    )}
                                </button>
                            )}
                        </form>
                    </motion.div>

                    <ConfirmationModal
                        isOpen={isConfirming}
                        title="Authorize Parameters"
                        message={`You are about to re-calibrate the "${formData.name}" cluster. This will propagate resource allocation changes across the node. Continue?`}
                        confirmLabel="Propagate Changes"
                        cancelLabel="Return to Config"
                        isLoading={isLoading}
                        onConfirm={handleFinalConfirm}
                        onCancel={() => setIsConfirming(false)}
                    />

                    <ConfirmationModal
                        isOpen={isDecommissioning}
                        title="Decommission Node"
                        message={`CAUTION: You are about to decommission the "${formData.name}" cluster. This action will detach all personnel and wipe operational history. Are you absolutely sure?`}
                        confirmLabel="Decommission Now"
                        cancelLabel="Abort Decommissioning"
                        isLoading={isLoading}
                        onConfirm={handleDecommission}
                        onCancel={() => setIsDecommissioning(false)}
                        type="danger"
                    />
                </div>
            )}
        </AnimatePresence>
    );
};

export default TeamModal;
