import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Bot,
    KeyRound,
    Loader2,
    Network,
    Search,
    Users,
} from 'lucide-react';
import Layout from '../components/layout/Layout';
import api from '../lib/api';
import { cn } from '../lib/utils';
import type {
    CorporateProfile,
    ExchangeProfile,
    LensProfile,
    PersonaPassport,
    VaultCredential,
} from './exchange/types';
import { personaPassportToProfile } from './exchange/utils';
import { StatPill } from './exchange/components/ProfileCommon';
import { DirectoryCard, ProfileHero } from './exchange/components/DirectoryView';
import { HumanProfileBody } from './exchange/components/HumanProfileBody';
import { PersonaProfileBody, OwnedAssetsSection } from './exchange/components/PersonaProfileBody';
import { MyIdentityCard, NetworkPanel } from './exchange/components/SidebarPanels';
import { EditProfileModal } from './exchange/components/EditProfileModal';

const subjectTabs = [
    { label: 'All', value: 'all' as const },
    { label: 'Humans', value: 'human' as const },
    { label: 'Personas', value: 'agent' as const },
];

const ExchangePage: React.FC = () => {
    const [profiles, setProfiles] = useState<ExchangeProfile[]>([]);
    const [lensProfile, setLensProfile] = useState<LensProfile | null>(null);
    const [vaultCredentials, setVaultCreds] = useState<VaultCredential[]>([]);
    const [corporateProfile, setCorporate] = useState<CorporateProfile | null>(null);
    const [directoryCount, setDirectoryCount] = useState(0);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState<'all' | 'human' | 'agent'>('all');
    const [query, setQuery] = useState('');
    const [loading, setLoading] = useState(true);
    const [actionLoading, setActionLoading] = useState(false);
    const [publishLoading, setPublishLoading] = useState(false);
    const [justPublished, setJustPublished] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [editOpen, setEditOpen] = useState(false);

    const fetchProfiles = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const [profilesRes, lensRes, vaultRes, directoryRes, personaRes] = await Promise.all([
                api.get('/intelligence-exchange/profiles'),
                api.get('/lix/profile'),
                api.get('/lix/vault'),
                api.get('/lix/directory'),
                api.get('/lix/personas'),
            ]);
            const humanProfiles: ExchangeProfile[] = (profilesRes.data.data || []).filter((p: ExchangeProfile) => p.subjectType === 'HUMAN');
            const personaProfiles: ExchangeProfile[] = (personaRes.data.data || []).map((passport: PersonaPassport) => personaPassportToProfile(passport));
            const data: ExchangeProfile[] = [...humanProfiles, ...personaProfiles];
            const pio: LensProfile = lensRes.data.data;
            setProfiles(data);
            setLensProfile(pio);
            setVaultCreds(vaultRes.data.data || []);
            setDirectoryCount((directoryRes.data.data || []).length);
            setSelectedId((curr) => curr ?? data[0]?.id ?? null);
            const orgRes = await api.get(`/lix/org/${pio.orgId}/profile`);
            setCorporate(orgRes.data.data);
        } catch {
            setError('Failed to load Lixedin profiles');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { fetchProfiles(); }, [fetchProfiles]);

    const filteredProfiles = useMemo(() => {
        const q = query.trim().toLowerCase();
        return profiles.filter((p) => {
            const tabMatch =
                activeTab === 'all' ||
                (activeTab === 'human' && p.subjectType === 'HUMAN') ||
                (activeTab === 'agent' && p.subjectType === 'AGENT');
            const textMatch = !q || p.displayName.toLowerCase().includes(q) || p.headline.toLowerCase().includes(q);
            return tabMatch && textMatch;
        });
    }, [activeTab, profiles, query]);

    const selected = useMemo(
        () => profiles.find((p) => p.id === selectedId) ?? filteredProfiles[0] ?? null,
        [filteredProfiles, profiles, selectedId],
    );

    const humans = profiles.filter((p) => p.subjectType === 'HUMAN').length;
    const personas = profiles.filter((p) => p.subjectType === 'AGENT').length;

    const togglePublish = async () => {
        if (!lensProfile) return;
        const wasPublished = lensProfile.publishedToExchange;
        setPublishLoading(true);
        try {
            await api.post(wasPublished ? '/lix/profile/unpublish' : '/lix/profile/publish');
            await fetchProfiles();
            if (!wasPublished) setJustPublished(true);
            else setJustPublished(false);
        } catch {
            setError('Lixedin publish state could not be updated');
        } finally {
            setPublishLoading(false);
        }
    };

    const togglePersonaPublish = async (passport: PersonaPassport) => {
        setPublishLoading(true);
        try {
            await api.post(passport.publishedToLixedin
                ? `/lix/personas/${passport.personaId}/unpublish`
                : `/lix/personas/${passport.personaId}/publish`);
            await fetchProfiles();
        } catch {
            setError('Persona Passport publish state could not be updated');
        } finally {
            setPublishLoading(false);
        }
    };

    const requestConnection = async (targetProfileId: string) => {
        setActionLoading(true);
        try {
            await api.post('/intelligence-exchange/connections', { targetProfileId, trustScope: 'PROFILE_ONLY' });
            await fetchProfiles();
        } catch {
            setError('Lixedin connection request could not be sent');
        } finally {
            setActionLoading(false);
        }
    };

    return (
        <Layout>
            {editOpen && lensProfile && (
                <EditProfileModal
                    lensProfile={lensProfile}
                    onClose={() => setEditOpen(false)}
                    onSaved={() => { setEditOpen(false); fetchProfiles(); }}
                />
            )}
            <div className="flex h-full min-h-0 flex-col overflow-hidden">
                {/* ── top bar ── */}
                <div className="shrink-0 border-b border-white/[0.06] px-8 py-5">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                                <Network className="h-5 w-5" />
                            </div>
                            <div>
                                <h1 className="text-2xl font-black tracking-tight text-text-primary">Lixedin</h1>
                                <p className="text-xs font-semibold text-slate-500">
                                    Sovereign exchange for portable LENS Profiles, Personas, owned assets, and safe networking.
                                </p>
                            </div>
                        </div>
                        <div className="flex items-center gap-3">
                            <StatPill label="Visible People" value={directoryCount || humans} icon={Users} />
                            <StatPill label="Personas" value={personas} icon={Bot} />
                            <StatPill label="Vault VCs" value={vaultCredentials.length} icon={KeyRound} />
                        </div>
                    </div>
                </div>

                {/* ── three-column body ── */}
                <div className="grid min-h-0 flex-1 overflow-hidden xl:grid-cols-[300px_minmax(0,1fr)_320px]">

                    {/* left — directory */}
                    <aside className="flex min-h-0 flex-col border-r border-white/[0.06] p-4">
                        <div className="relative">
                            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                            <input
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder="Search Lixedin"
                                className="h-10 w-full rounded-xl border border-white/[0.08] bg-white/[0.03] pl-10 pr-3 text-sm outline-none transition-all focus:border-primary/40"
                            />
                        </div>
                        <div className="mt-3 grid grid-cols-3 gap-1.5">
                            {subjectTabs.map((tab) => (
                                <button
                                    key={tab.value}
                                    onClick={() => setActiveTab(tab.value)}
                                    className={cn(
                                        'rounded-xl border py-2 text-xs font-bold transition-all',
                                        activeTab === tab.value
                                            ? 'border-primary/30 bg-primary/10 text-primary'
                                            : 'border-white/[0.06] bg-white/[0.02] text-slate-500 hover:text-slate-200',
                                    )}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                        <div className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
                            {loading && (
                                <div className="flex h-40 items-center justify-center">
                                    <Loader2 className="h-5 w-5 animate-spin text-primary" />
                                </div>
                            )}
                            {!loading && filteredProfiles.map((p) => (
                                <DirectoryCard
                                    key={p.id}
                                    profile={p}
                                    lensProfile={lensProfile}
                                    selected={selected?.id === p.id}
                                    onClick={() => setSelectedId(p.id)}
                                />
                            ))}
                        </div>
                    </aside>

                    {/* centre — profile detail */}
                    <main className="min-h-0 overflow-y-auto px-6 py-6">
                        {error && (
                            <div className="mb-4 rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-xs font-bold text-rose-300">
                                {error}
                            </div>
                        )}
                        {selected ? (
                            <div className="space-y-4">
                                <ProfileHero
                                    profile={selected}
                                    lensProfile={lensProfile}
                                    actionLoading={actionLoading}
                                    onConnect={() => requestConnection(selected.id)}
                                    onEditProfile={() => setEditOpen(true)}
                                />
                                {selected.subjectType === 'HUMAN' ? (
                                    <HumanProfileBody
                                        profile={selected}
                                        lensProfile={selected.connectionStatus === 'SELF' ? lensProfile : null}
                                    />
                                ) : (
                                    <PersonaProfileBody
                                        profile={selected}
                                        lensProfile={lensProfile}
                                        publishLoading={publishLoading}
                                        onTogglePublish={togglePersonaPublish}
                                    />
                                )}
                                <OwnedAssetsSection assets={selected.ownedAssets} />
                            </div>
                        ) : (
                            <div className="flex h-full items-center justify-center text-sm font-bold text-slate-500">
                                No Lixedin profile selected.
                            </div>
                        )}
                    </main>

                    {/* right — identity + network */}
                    <aside className="min-h-0 overflow-y-auto border-l border-white/[0.06] p-4">
                        {lensProfile && (
                            <MyIdentityCard
                                lensProfile={lensProfile}
                                corporate={corporateProfile}
                                publishLoading={publishLoading}
                                onTogglePublish={togglePublish}
                                justPublished={justPublished}
                                onDismissJustPublished={() => setJustPublished(false)}
                            />
                        )}
                        {selected && (
                            <NetworkPanel
                                profile={selected}
                                vaultCredentials={vaultCredentials}
                            />
                        )}
                    </aside>
                </div>
            </div>
        </Layout>
    );
};

export default ExchangePage;
