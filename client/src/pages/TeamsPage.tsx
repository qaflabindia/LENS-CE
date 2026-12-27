import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
    Users,
    Plus,
    Search,
    Activity,
    Layers,
    ChevronRight,
    FileSpreadsheet,
} from 'lucide-react';
import api from '../lib/api';
import { useAuthStore } from '../store/authStore';
import TeamModal from '../components/TeamModal';
import OrgImportPanel from '../components/Admin/OrgImportPanel';
import Layout from '../components/layout/Layout';

const TeamsPage: React.FC = () => {
    const { user } = useAuthStore();
    const [teams, setTeams] = useState<any[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [selectedTeam, setSelectedTeam] = useState<any>(null);
    const [isImportOpen, setIsImportOpen] = useState(false);

    const fetchTeams = async () => {
        setIsLoading(true);
        try {
            const response = await api.get('/teams');
            setTeams(response.data.data);
        } catch (err) {
            console.error('Failed to fetch teams');
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchTeams();
    }, []);

    const filteredTeams = teams.filter(t =>
        t.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (t.project?.name || '').toLowerCase().includes(searchTerm.toLowerCase())
    );

    return (
        <Layout>
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden p-4 pt-4 sm:p-6 lg:p-12">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-8 mb-12">
                    <div className="space-y-4">
                        <div className="flex items-center gap-4">
                            <div className="w-14 h-14 rounded-2xl bg-secondary/10 border border-secondary/20 flex items-center justify-center shadow-[0_0_20px_rgba(255,0,225,0.1)]">
                                <Users className="w-7 h-7 text-secondary" />
                            </div>
                            <h1 className="text-6xl font-extrabold font-outfit tracking-tighter uppercase">
                                Resource <span className="text-luxury-gradient">Clusters.</span>
                            </h1>
                        </div>
                        <p className="text-slate-400 text-lg font-medium"><span className="text-white font-bold">{teams.length}</span> clusters registered.</p>
                    </div>

                    <div className="flex items-center gap-4">
                        <div className="relative group">
                            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 group-focus-within:text-secondary transition-colors" />
                            <input
                                type="text"
                                placeholder="Find cluster..."
                                className="glass-input h-14 w-72 pl-12 text-sm font-medium border-white/5 focus:border-secondary/40"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                            />
                        </div>
                        {(user?.role === 'ADMIN' || user?.role === 'SOVEREIGN_ADMIN') && (
                            <>
                                <button
                                    onClick={() => setIsImportOpen(true)}
                                    className="h-14 px-6 rounded-2xl border border-white/[0.12] bg-white/[0.04] text-slate-300 hover:bg-white/[0.08] hover:text-white font-black text-xs uppercase tracking-widest flex items-center gap-2 transition-all active:scale-95"
                                >
                                    <FileSpreadsheet className="w-4 h-4" />
                                    <span>Deploy Cluster Roster</span>
                                </button>
                                <button
                                    onClick={() => setIsCreateModalOpen(true)}
                                    className="h-14 px-8 rounded-2xl bg-secondary text-black font-black text-xs uppercase tracking-widest flex items-center gap-2 hover:bg-fuchsia-400 transition-all shadow-[0_0_30px_rgba(255,0,225,0.3)]"
                                >
                                    <Plus className="w-4 h-4" />
                                    <span>Assemble Cluster</span>
                                </button>
                            </>
                        )}
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 pb-12 custom-scrollbar">
                    {isLoading ? (
                        Array(6).fill(0).map((_, i) => (
                            <div key={i} className="glass-card h-80 animate-pulse bg-white/[0.02] border-white/[0.05]" />
                        ))
                    ) : filteredTeams.length === 0 ? (
                        <div className="col-span-full flex flex-col items-center justify-center py-40 opacity-20">
                            <Activity className="w-20 h-20 mb-6" />
                            <p className="text-xl font-black uppercase tracking-[0.5em]">No Clusters Online</p>
                        </div>
                    ) : (
                        filteredTeams.map((team) => {
                            const totalMembers = (team._count?.members || 0) + (team._count?.personaMembers || 0);
                            return (
                            <motion.div
                                key={team.id}
                                whileHover={{ y: -10, scale: 1.02 }}
                                className="glass-card p-8 bg-white/[0.015] border-white/[0.04] group hover:bg-white/[0.03] transition-all duration-500 flex flex-col"
                            >
                                <div className="flex items-start justify-between mb-8">
                                    <div className="space-y-1">
                                        <div className="text-[10px] font-black text-secondary uppercase tracking-[0.3em]">{team.project?.name || 'Unassigned'}</div>
                                        <h3 className="text-2xl font-bold font-outfit tracking-tight group-hover:text-secondary transition-colors">{team.name}</h3>
                                    </div>
                                    <div className="w-12 h-12 rounded-xl bg-white/[0.03] border border-white/[0.05] flex items-center justify-center group-hover:border-secondary/30 transition-colors">
                                        <Layers className="w-5 h-5 text-slate-500 group-hover:text-secondary" />
                                    </div>
                                </div>

                                <p className="text-slate-400 text-sm leading-relaxed mb-8 flex-1">
                                    {team.description || 'Strategic resource group dedicated to core mission execution and rapid delivery protocols.'}
                                </p>

                                <div className="flex items-center justify-between pt-6 border-t border-white/[0.05]">
                                    <div className="flex items-center gap-2">
                                        <div className="flex -space-x-3">
                                            {Array(Math.min(totalMembers, 4)).fill(0).map((_, i) => (
                                                <div key={i} className="w-10 h-10 rounded-full border-2 border-background bg-surface flex items-center justify-center shadow-sm">
                                                    <Users className="w-4 h-4 text-primary" />
                                                </div>
                                            ))}
                                            {totalMembers > 4 && (
                                                <div className="w-10 h-10 rounded-full border-2 border-background bg-surface flex items-center justify-center text-[10px] font-black text-primary shadow-sm">
                                                    +{totalMembers - 4}
                                                </div>
                                            )}
                                        </div>
                                        {team._count?.personaMembers > 0 && (
                                            <span className="text-[10px] font-bold text-secondary px-2 py-0.5 rounded-full bg-secondary/10 border border-secondary/20">
                                                {team._count.personaMembers} AI
                                            </span>
                                        )}
                                    </div>
                                    <button
                                        onClick={() => {
                                            setSelectedTeam(team);
                                            setIsCreateModalOpen(true);
                                        }}
                                        className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-slate-500 hover:text-white transition-colors"
                                    >
                                        View Node <ChevronRight className="w-3 h-3" />
                                    </button>
                                </div>
                            </motion.div>
                        );
                        })
                    )}
                </div>

                <TeamModal
                    isOpen={isCreateModalOpen}
                    editingTeam={selectedTeam}
                    readOnly={user?.role !== 'ADMIN' && user?.role !== 'SOVEREIGN_ADMIN'}
                    onClose={() => {
                        setIsCreateModalOpen(false);
                        setSelectedTeam(null);
                    }}
                    onSuccess={fetchTeams}
                />

                <OrgImportPanel
                    isOpen={isImportOpen}
                    onClose={() => setIsImportOpen(false)}
                    onImported={fetchTeams}
                />
            </div>
        </Layout>
    );
};

export default TeamsPage;
