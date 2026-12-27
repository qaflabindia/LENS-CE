import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, User as UserIcon, Layers, Users, Check, ChevronRight, Calendar } from 'lucide-react';
import api from '../../lib/api';
import { cn } from '../../lib/utils';

interface UserModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
    user?: any; // If editing
}

const UserModal: React.FC<UserModalProps> = ({ isOpen, onClose, onSuccess, user }) => {
    const [activeTab, setActiveTab] = useState<'IDENTITY' | 'MAPPING'>('IDENTITY');
    const [isLoading, setIsLoading] = useState(false);
    const [projects, setProjects] = useState<any[]>([]);
    const [teams, setTeams] = useState<any[]>([]);
    const [holidaySets, setHolidaySets] = useState<any[]>([]);

    const [formData, setFormData] = useState({
        firstName: '',
        lastName: '',
        email: '',
        phone: '',
        role: 'DOER',
        password: '',
        emailVerified: false,
        phoneVerified: false,
        verificationRequired: true,
        holidaySetId: '',
        projectIds: [] as string[],
        teamMappings: [] as { teamId: string; isReviewer: boolean }[]
    });

    useEffect(() => {
        if (isOpen) {
            fetchData();
            if (user) {
                setFormData({
                    firstName: user.firstName || '',
                    lastName: user.lastName || '',
                    email: user.email || '',
                    phone: user.phone || '',
                    role: user.role || 'DOER',
                    password: '',
                    emailVerified: user.emailVerified ?? false,
                    phoneVerified: user.phoneVerified ?? false,
                    verificationRequired: user.verificationRequired ?? true,
                    holidaySetId: user.holidaySetId || user.holidaySet?.id || '',
                    projectIds: user.projects?.map((p: any) => p.id) || [],
                    teamMappings: user.teamMemberships?.map((m: any) => ({
                        teamId: m.teamId,
                        isReviewer: m.isReviewer
                    })) || []
                });
            } else {
                setFormData({
                    firstName: '',
                    lastName: '',
                    email: '',
                    phone: '',
                    role: 'DOER',
                    password: '',
                    emailVerified: false,
                    phoneVerified: false,
                    verificationRequired: true,
                    holidaySetId: '',
                    projectIds: [],
                    teamMappings: []
                });
            }
        }
    }, [isOpen, user]);

    const fetchData = async () => {
        try {
            const [projRes, teamRes, holidayRes] = await Promise.all([
                api.get('/projects'),
                api.get('/teams'),
                api.get('/holiday-sets').catch(() => ({ data: { data: [] } })),
            ]);
            setProjects(projRes.data.data);
            setTeams(teamRes.data.data);
            setHolidaySets(holidayRes.data.data || []);
        } catch (err) {
            console.error('Failed to fetch mapping data');
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        try {
            const payload: any = { ...formData };
            payload.holidaySetId = payload.holidaySetId ? payload.holidaySetId : null;
            if (user && !payload.password) {
                delete payload.password;
            }
            if (user) {
                await api.patch(`/users/${user.id}`, payload);
            } else {
                await api.post('/users', payload);
            }
            onSuccess();
            onClose();
        } catch (error) {
            console.error('User Operation Error:', error);
        } finally {
            setIsLoading(false);
        }
    };

    const toggleProject = (projectId: string) => {
        setFormData(prev => ({
            ...prev,
            projectIds: prev.projectIds.includes(projectId)
                ? prev.projectIds.filter(id => id !== projectId)
                : [...prev.projectIds, projectId]
        }));
    };

    const toggleTeam = (teamId: string) => {
        setFormData(prev => {
            const exists = prev.teamMappings.find(m => m.teamId === teamId);
            if (exists) {
                return { ...prev, teamMappings: prev.teamMappings.filter(m => m.teamId !== teamId) };
            } else {
                return { ...prev, teamMappings: [...prev.teamMappings, { teamId, isReviewer: false }] };
            }
        });
    };

    const toggleReviewerRole = (teamId: string) => {
        setFormData(prev => ({
            ...prev,
            teamMappings: prev.teamMappings.map(m =>
                m.teamId === teamId ? { ...m, isReviewer: !m.isReviewer } : m
            )
        }));
    };

    if (!isOpen) return null;

    return (
        <AnimatePresence>
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-6 bg-black/80 backdrop-blur-md">
                <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: 20 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: 20 }}
                    className="w-full max-w-2xl bg-[#0a0f1e] border border-white/[0.1] rounded-[2rem] shadow-2xl relative overflow-hidden"
                >
                    <div className="flex justify-between items-center p-8 border-b border-white/[0.05]">
                        <div className="flex items-center gap-4">
                            <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center border border-primary/20">
                                <UserIcon className="w-6 h-6 text-primary" />
                            </div>
                            <div>
                                <h1 className="text-2xl font-bold uppercase tracking-tighter">Persona <span className="text-luxury-gradient">Config.</span></h1>
                                <p className="text-[10px] text-slate-500 font-black uppercase tracking-widest">Access Control & Virtual Grouping</p>
                            </div>
                        </div>
                        <button onClick={onClose} className="p-2 hover:bg-white/5 rounded-full transition-colors">
                            <X className="w-6 h-6 text-slate-400" />
                        </button>
                    </div>

                    <div className="flex border-b border-white/[0.05]">
                        <button
                            onClick={() => setActiveTab('IDENTITY')}
                            className={cn(
                                "flex-1 px-8 py-4 text-[10px] font-black uppercase tracking-[0.2em] transition-all",
                                activeTab === 'IDENTITY' ? "text-primary border-b-2 border-primary bg-primary/5" : "text-slate-500 hover:text-slate-300"
                            )}
                        >
                            01. Identity
                        </button>
                        <button
                            onClick={() => setActiveTab('MAPPING')}
                            className={cn(
                                "flex-1 px-8 py-4 text-[10px] font-black uppercase tracking-[0.2em] transition-all",
                                activeTab === 'MAPPING' ? "text-primary border-b-2 border-primary bg-primary/5" : "text-slate-500 hover:text-slate-300"
                            )}
                        >
                            02. Personnel Mapping
                        </button>
                    </div>

                    <form onSubmit={handleSubmit} className="p-8 space-y-8 max-h-[60vh] overflow-y-auto custom-scrollbar">
                        {activeTab === 'IDENTITY' ? (
                            <div className="grid grid-cols-2 gap-6">
                                <div className="space-y-2">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">First Name</label>
                                    <input
                                        className="glass-input h-14"
                                        value={formData.firstName}
                                        onChange={e => setFormData({ ...formData, firstName: e.target.value })}
                                        required
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Last Name</label>
                                    <input
                                        className="glass-input h-14"
                                        value={formData.lastName}
                                        onChange={e => setFormData({ ...formData, lastName: e.target.value })}
                                        required
                                    />
                                </div>
                                <div className="col-span-2 space-y-2">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Email Terminal</label>
                                    <input
                                        type="email"
                                        className="glass-input h-14 font-mono text-primary"
                                        value={formData.email}
                                        onChange={e => setFormData({ ...formData, email: e.target.value })}
                                        required
                                    />
                                </div>
                                <div className="col-span-2 space-y-2">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Mobile Number</label>
                                    <input
                                        type="tel"
                                        placeholder="+91 98765 43210"
                                        className="glass-input h-14 font-mono"
                                        value={formData.phone}
                                        onChange={e => setFormData({ ...formData, phone: e.target.value })}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Core Role</label>
                                    <select
                                        className="glass-input h-14 appearance-none"
                                        value={formData.role}
                                        onChange={e => setFormData({ ...formData, role: e.target.value })}
                                    >
                                        <option value="DOER">DOER (Execution)</option>
                                        <option value="REVIEWER">REVIEWER (Validation)</option>
                                        <option value="CLIENT">CLIENT (Mission Control)</option>
                                        <option value="ADMIN">ADMIN (Ecosystem Arch)</option>
                                    </select>
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">
                                        {user ? 'Reset Password (optional)' : 'Access Token (Password)'}
                                    </label>
                                    <input
                                        type="password"
                                        placeholder={user ? 'Leave blank to keep current' : 'Enter password'}
                                        className="glass-input h-14"
                                        value={formData.password}
                                        onChange={e => setFormData({ ...formData, password: e.target.value })}
                                        required={!user}
                                    />
                                </div>
                                <div className="col-span-2 space-y-2">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1 flex items-center gap-1.5">
                                        <Calendar className="w-3 h-3 text-primary" />
                                        Workday Holiday Calendar (Fair Scheduler)
                                    </label>
                                    <select
                                        className="glass-input h-14 appearance-none"
                                        value={formData.holidaySetId}
                                        onChange={e => setFormData({ ...formData, holidaySetId: e.target.value })}
                                    >
                                        <option value="">Hub Default Calendar</option>
                                        {holidaySets.map((hs: any) => (
                                            <option key={hs.id} value={hs.id}>
                                                {hs.name} ({hs.code}) {hs.isDefault ? '— Hub Default' : ''}
                                            </option>
                                        ))}
                                    </select>
                                    <p className="text-[10px] text-slate-500 ml-1">
                                        Fair Scheduler skips this assignee's specific regional/religious holidays when computing workday tasks.
                                    </p>
                                </div>
                                <div className="col-span-2 border-t border-white/[0.05] pt-6 mt-2 space-y-4">
                                    <h3 className="text-xs font-black uppercase tracking-[0.2em] text-slate-400">Security & Authentication Gates</h3>
                                    <div className="grid grid-cols-3 gap-4">
                                        <div className="space-y-2">
                                            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Verification Gates</label>
                                            <select
                                                className="glass-input h-14 appearance-none"
                                                value={formData.verificationRequired ? 'true' : 'false'}
                                                onChange={e => setFormData({ ...formData, verificationRequired: e.target.value === 'true' })}
                                            >
                                                <option value="true">Enforced (2FA Gate)</option>
                                                <option value="false">Bypassed (No Gate)</option>
                                            </select>
                                        </div>
                                        <div className="space-y-2">
                                            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Email Verification</label>
                                            <select
                                                className="glass-input h-14 appearance-none"
                                                value={formData.emailVerified ? 'true' : 'false'}
                                                onChange={e => setFormData({ ...formData, emailVerified: e.target.value === 'true' })}
                                            >
                                                <option value="true">Verified (Yes)</option>
                                                <option value="false">Not Verified (No)</option>
                                            </select>
                                        </div>
                                        <div className="space-y-2">
                                            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Mobile OTP Verification</label>
                                            <select
                                                className="glass-input h-14 appearance-none"
                                                value={formData.phoneVerified ? 'true' : 'false'}
                                                onChange={e => setFormData({ ...formData, phoneVerified: e.target.value === 'true' })}
                                            >
                                                <option value="true">Verified (Yes)</option>
                                                <option value="false">Not Verified (No)</option>
                                            </select>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-8">
                                <div className="space-y-4">
                                    <div className="flex items-center gap-2">
                                        <Layers className="w-4 h-4 text-primary" />
                                        <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-200">Project Nodes</span>
                                    </div>
                                    <div className="grid grid-cols-2 gap-3">
                                        {projects.map(project => (
                                            <button
                                                key={project.id}
                                                type="button"
                                                onClick={() => toggleProject(project.id)}
                                                className={cn(
                                                    "flex items-center justify-between p-4 rounded-xl border transition-all text-left",
                                                    formData.projectIds.includes(project.id)
                                                        ? "bg-primary/10 border-primary/30 text-primary"
                                                        : "bg-white/[0.02] border-white/[0.05] text-slate-400 hover:bg-white/[0.05]"
                                                )}
                                            >
                                                <span className="text-xs font-bold">{project.name}</span>
                                                {formData.projectIds.includes(project.id) && <Check className="w-3 h-3" />}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="space-y-4">
                                    <div className="flex items-center gap-2">
                                        <Users className="w-4 h-4 text-primary" />
                                        <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-200">Virtual Group Membership</span>
                                    </div>
                                    <div className="space-y-3">
                                        {teams.map(team => {
                                            const mapping = formData.teamMappings.find(m => m.teamId === team.id);
                                            return (
                                                <div
                                                    key={team.id}
                                                    className={cn(
                                                        "flex items-center justify-between p-4 rounded-xl border transition-all",
                                                        mapping ? "bg-primary/10 border-primary/30" : "bg-white/[0.02] border-white/[0.05]"
                                                    )}
                                                >
                                                    <div className="flex items-center gap-4">
                                                        <button
                                                            type="button"
                                                            onClick={() => toggleTeam(team.id)}
                                                            className={cn(
                                                                "w-5 h-5 rounded border flex items-center justify-center transition-all",
                                                                mapping ? "bg-primary border-primary" : "border-white/20"
                                                            )}
                                                        >
                                                            {mapping && <Check className="w-3 h-3 text-black" />}
                                                        </button>
                                                        <div>
                                                            <div className="text-xs font-bold text-slate-200">{team.name}</div>
                                                            <div className="text-[10px] text-slate-500 uppercase tracking-tighter">Project: {team.project?.name || 'Cross-Platform'}</div>
                                                        </div>
                                                    </div>

                                                    {mapping && (
                                                        <button
                                                            type="button"
                                                            onClick={() => toggleReviewerRole(team.id)}
                                                            className={cn(
                                                                "px-3 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all border",
                                                                mapping.isReviewer
                                                                    ? "bg-fuchsia-500/10 text-fuchsia-400 border-fuchsia-500/30"
                                                                    : "bg-slate-500/10 text-slate-400 border-white/5"
                                                            )}
                                                        >
                                                            {mapping.isReviewer ? 'Reviewer Enabled' : 'Enable Reviewer'}
                                                        </button>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>
                        )}
                    </form>

                    <div className="p-8 bg-white/[0.02] border-t border-white/[0.05] flex justify-between items-center">
                        <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                            {activeTab === 'IDENTITY' ? 'Step 01 of 02' : 'Step 02 of 02'}
                        </div>
                        <div className="flex gap-4">
                            {activeTab === 'IDENTITY' ? (
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('MAPPING')}
                                    className="flex items-center gap-2 px-6 py-3 rounded-xl bg-white/[0.05] border border-white/[0.1] text-xs font-black uppercase tracking-widest hover:bg-white/[0.1] transition-all"
                                >
                                    Personnel Mapping <ChevronRight className="w-4 h-4" />
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('IDENTITY')}
                                    className="px-6 py-3 rounded-xl bg-white/[0.05] border border-white/[0.1] text-xs font-black uppercase tracking-widest hover:bg-white/[0.1] transition-all"
                                >
                                    Back
                                </button>
                            )}
                            <button
                                onClick={handleSubmit}
                                disabled={isLoading}
                                className="px-8 py-3 rounded-xl bg-primary text-black font-black text-xs uppercase tracking-[0.2em] shadow-[0_10px_20px_rgba(0,120,255,0.2)] hover:bg-blue-400 transition-all active:scale-95 disabled:opacity-50"
                            >
                                {isLoading ? 'COMMITTING...' : user ? 'UPDATE PERSONA' : 'INITIALIZE PERSONA'}
                            </button>
                        </div>
                    </div>
                </motion.div>
            </div>
        </AnimatePresence>
    );
};

export default UserModal;
