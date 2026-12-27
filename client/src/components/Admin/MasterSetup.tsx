import React, { useState, useEffect } from 'react';
import { Settings, Calendar, Save, Check, Shield, ShieldAlert, Users, Plus, X, Globe, Lock, ToggleLeft, ToggleRight } from 'lucide-react';
import { motion } from 'framer-motion';
import api from '../../lib/api';
import { cn } from '../../lib/utils';
import { DeviceGovernancePanel } from './DeviceGovernancePanel';
import { HolidayGovernancePanel } from './HolidayGovernancePanel';
import { resetRiskModuleProbeCache } from '../../hooks/useRiskModule';

interface Org {
    id: string;
    name: string;
    domain?: string;
    fiscalYear?: string;
    fiscalYearStart?: string;
    fiscalYearEnd?: string;
}

interface MasterSetupProps {
    org: Org;
    onUpdate: () => void;
}

interface RegistrationPolicy {
    allowSelfSignup: boolean;
    allowedEmailDomains: string[];
    requireDomainMatch: boolean;
}

const COMMON_DOMAINS = ['*.gmail.com', '*.outlook.com', '*.icloud.com', '*.yahoo.com', '*.hotmail.com'];

const MasterSetup: React.FC<MasterSetupProps> = ({ org, onUpdate }) => {
    const [isLoading, setIsLoading] = useState(false);
    const [success, setSuccess] = useState(false);

    const [formData, setFormData] = useState({
        fiscalYear: org.fiscalYear || '2026',
        fiscalYearStart: org.fiscalYearStart ? new Date(org.fiscalYearStart).toISOString().split('T')[0] : '2026-04-01',
        fiscalYearEnd: org.fiscalYearEnd ? new Date(org.fiscalYearEnd).toISOString().split('T')[0] : '2027-03-31',
    });

    const [policy, setPolicy] = useState<RegistrationPolicy>({
        allowSelfSignup: false,
        allowedEmailDomains: [],
        requireDomainMatch: false,
    });
    const [policyLoading, setPolicyLoading] = useState(true);
    const [policySuccess, setPolicySuccess] = useState(false);
    const [domainInput, setDomainInput] = useState('');

    const [riskEnabled, setRiskEnabled] = useState(false);
    const [riskLoading, setRiskLoading] = useState(true);
    const [riskSaving, setRiskSaving] = useState(false);
    const [riskSuccess, setRiskSuccess] = useState(false);

    useEffect(() => {
        api.get(`/organizations/${org.id}/registration-policy`)
            .then(r => setPolicy(r.data.data))
            .catch(() => {})
            .finally(() => setPolicyLoading(false));
    }, [org.id]);

    useEffect(() => {
        api.get(`/organizations/${org.id}/risk-policy`)
            .then(r => setRiskEnabled(Boolean(r.data.data.enabled)))
            .catch(() => {})
            .finally(() => setRiskLoading(false));
    }, [org.id]);

    const handleToggleRisk = async () => {
        const next = !riskEnabled;
        setRiskSaving(true);
        try {
            const res = await api.patch(`/organizations/${org.id}/risk-policy`, { enabled: next });
            setRiskEnabled(Boolean(res.data.data.enabled));
            resetRiskModuleProbeCache();
            setRiskSuccess(true);
            setTimeout(() => setRiskSuccess(false), 3000);
        } catch (error) {
            console.error('Risk policy save failed:', error);
            alert('Failed to update risk module setting.');
        } finally {
            setRiskSaving(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        try {
            await api.patch(`/organizations/${org.id}`, formData);
            setSuccess(true);
            setTimeout(() => setSuccess(false), 3000);
            onUpdate();
        } catch (error) {
            console.error('Master setup failed:', error);
            alert('Failed to update fiscal infrastructure.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleSavePolicy = async () => {
        setPolicyLoading(true);
        try {
            const res = await api.patch(`/organizations/${org.id}/registration-policy`, policy);
            setPolicy(res.data.data);
            setPolicySuccess(true);
            setTimeout(() => setPolicySuccess(false), 3000);
        } catch (error) {
            console.error('Policy save failed:', error);
            alert('Failed to update registration policy.');
        } finally {
            setPolicyLoading(false);
        }
    };

    const addDomain = (domain: string) => {
        const trimmed = domain.trim().toLowerCase();
        if (!trimmed || policy.allowedEmailDomains.includes(trimmed)) return;
        setPolicy(p => ({ ...p, allowedEmailDomains: [...p.allowedEmailDomains, trimmed] }));
        setDomainInput('');
    };

    const removeDomain = (domain: string) => {
        setPolicy(p => ({ ...p, allowedEmailDomains: p.allowedEmailDomains.filter(d => d !== domain) }));
    };

    return (
        <div className="space-y-12">
            <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-3xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                    <Shield className="w-8 h-8 text-primary" />
                </div>
                <div>
                    <h2 className="text-4xl font-extrabold uppercase tracking-tighter">Sovereign <span className="text-luxury-gradient">Infrastructure.</span></h2>
                    <p className="text-slate-400 font-medium">Global financial year and data retention protocols for {org.name}</p>
                </div>
            </div>

            {/* ── Fiscal Year ── */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                <div className="lg:col-span-2">
                    <form onSubmit={handleSubmit} className="glass-card p-10 space-y-8 bg-white/[0.02]">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                            <div className="space-y-3">
                                <label className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] ml-2 flex items-center gap-2">
                                    <Settings className="w-3 h-3 text-primary" />
                                    Active Fiscal Year
                                </label>
                                <input
                                    type="text"
                                    className="glass-input h-14 bg-black/40"
                                    value={formData.fiscalYear}
                                    onChange={e => setFormData({ ...formData, fiscalYear: e.target.value })}
                                    placeholder="e.g. 2026-27"
                                />
                            </div>
                            <div className="space-y-3 opacity-50 cursor-not-allowed">
                                <label className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] ml-2 flex items-center gap-2">
                                    <Shield className="w-3 h-3" />
                                    Retention Policy
                                </label>
                                <div className="glass-input h-14 bg-black/20 flex items-center px-5 text-sm font-bold text-slate-400">
                                    7 YEARS (SOVEREIGN STANDARD)
                                </div>
                            </div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 pt-4">
                            <div className="space-y-3">
                                <label className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] ml-2 flex items-center gap-2">
                                    <Calendar className="w-3 h-3 text-primary" />
                                    FY Start Date
                                </label>
                                <input
                                    type="date"
                                    className="glass-input h-14 bg-black/40"
                                    value={formData.fiscalYearStart}
                                    onChange={e => setFormData({ ...formData, fiscalYearStart: e.target.value })}
                                />
                            </div>
                            <div className="space-y-3">
                                <label className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] ml-2 flex items-center gap-2">
                                    <Calendar className="w-3 h-3 text-primary" />
                                    FY End Date
                                </label>
                                <input
                                    type="date"
                                    className="glass-input h-14 bg-black/40"
                                    value={formData.fiscalYearEnd}
                                    onChange={e => setFormData({ ...formData, fiscalYearEnd: e.target.value })}
                                />
                            </div>
                        </div>
                        <div className="pt-6 border-t border-white/5">
                            <button
                                type="submit"
                                disabled={isLoading}
                                className="btn-luxury w-full h-16 text-xs tracking-[0.3em] font-black shadow-2xl flex items-center justify-center gap-3"
                            >
                                {isLoading ? (
                                    <div className="w-6 h-6 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                                ) : success ? (
                                    <><Check className="w-5 h-5" /> SYNCHRONIZED</>
                                ) : (
                                    <><Save className="w-5 h-5" /> RECALIBRATE INFRASTRUCTURE</>
                                )}
                            </button>
                        </div>
                    </form>
                </div>

                <div className="space-y-6">
                    <div className="glass-card p-8 border-primary/20 bg-primary/5">
                        <h3 className="text-xs font-black uppercase tracking-widest text-primary mb-4">Governance Hint</h3>
                        <p className="text-sm text-slate-300 leading-relaxed font-medium">
                            Financial year definitions affect all <span className="text-primary">Fair Scheduler</span> notations.
                            Notations like <code className="text-primary font-bold">annual+1</code> will automatically target the First Workday
                            of your defined Fiscal Year.
                        </p>
                    </div>
                </div>
            </div>

            {/* ── Registration Policy ── */}
            <div className="space-y-6">
                <div className="flex items-center gap-3">
                    <Users className="w-5 h-5 text-primary" />
                    <h3 className="text-xl font-extrabold uppercase tracking-tighter text-white">
                        Registration <span className="text-luxury-gradient">Policy</span>
                    </h3>
                </div>

                <div className="glass-card p-10 bg-white/[0.02] space-y-8">
                    {policyLoading ? (
                        <div className="flex justify-center py-8">
                            <div className="w-6 h-6 border-2 border-primary/20 border-t-primary rounded-full animate-spin" />
                        </div>
                    ) : (
                        <>
                            {/* Allow self-signup toggle */}
                            <div className="flex items-center justify-between p-5 rounded-2xl bg-white/[0.02] border border-white/[0.05]">
                                <div>
                                    <p className="text-sm font-bold text-slate-200">Allow Public Self-Registration</p>
                                    <p className="text-xs text-slate-500 mt-0.5">Org appears in public hub list; anyone matching the domain policy can register.</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setPolicy(p => ({ ...p, allowSelfSignup: !p.allowSelfSignup }))}
                                    className="flex-shrink-0 ml-4"
                                >
                                    {policy.allowSelfSignup
                                        ? <ToggleRight className="w-10 h-10 text-primary" />
                                        : <ToggleLeft className="w-10 h-10 text-slate-600" />}
                                </button>
                            </div>

                            {/* Require domain match toggle */}
                            <div className="flex items-center justify-between p-5 rounded-2xl bg-white/[0.02] border border-white/[0.05]">
                                <div>
                                    <p className="text-sm font-bold text-slate-200">Enforce Org Domain Match</p>
                                    <p className="text-xs text-slate-500 mt-0.5">When enabled, only emails matching the org domain ({org.domain || 'not set'}) are accepted. Overrides the allowed list below.</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setPolicy(p => ({ ...p, requireDomainMatch: !p.requireDomainMatch }))}
                                    className="flex-shrink-0 ml-4"
                                >
                                    {policy.requireDomainMatch
                                        ? <ToggleRight className="w-10 h-10 text-amber-400" />
                                        : <ToggleLeft className="w-10 h-10 text-slate-600" />}
                                </button>
                            </div>

                            {/* Allowed email domains */}
                            <div className="space-y-4">
                                <div className="flex items-center gap-2">
                                    <Globe className="w-4 h-4 text-primary" />
                                    <label className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em]">
                                        Allowed Email Domains
                                    </label>
                                    {policy.allowedEmailDomains.length === 0 && (
                                        <span className="text-[9px] text-emerald-400 font-bold uppercase tracking-widest ml-2">Open (any domain)</span>
                                    )}
                                </div>

                                {/* Common domain quick-add */}
                                <div className="flex flex-wrap gap-2">
                                    {COMMON_DOMAINS.map(d => (
                                        <button
                                            key={d}
                                            type="button"
                                            onClick={() => addDomain(d)}
                                            disabled={policy.allowedEmailDomains.includes(d)}
                                            className={cn(
                                                "px-3 py-1.5 rounded-xl text-[10px] font-bold uppercase tracking-wider border transition-all",
                                                policy.allowedEmailDomains.includes(d)
                                                    ? "border-primary/30 bg-primary/10 text-primary cursor-default"
                                                    : "border-white/10 bg-white/[0.03] text-slate-400 hover:border-primary/30 hover:text-primary"
                                            )}
                                        >
                                            {policy.allowedEmailDomains.includes(d) ? <Check className="w-3 h-3 inline mr-1" /> : <Plus className="w-3 h-3 inline mr-1" />}
                                            {d}
                                        </button>
                                    ))}
                                </div>

                                {/* Custom domain input */}
                                <div className="flex gap-3">
                                    <input
                                        type="text"
                                        className="glass-input h-12 flex-1 text-sm"
                                        placeholder="*.company.com or company.com"
                                        value={domainInput}
                                        onChange={e => setDomainInput(e.target.value)}
                                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addDomain(domainInput); } }}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => addDomain(domainInput)}
                                        className="h-12 px-5 rounded-xl bg-primary/10 border border-primary/30 text-primary text-xs font-black uppercase tracking-widest hover:bg-primary/20 transition-all"
                                    >
                                        Add
                                    </button>
                                </div>

                                {/* Domain list */}
                                {policy.allowedEmailDomains.length > 0 && (
                                    <motion.div
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        className="flex flex-wrap gap-2 p-4 rounded-2xl bg-white/[0.02] border border-white/[0.05]"
                                    >
                                        {policy.allowedEmailDomains.map(d => (
                                            <div key={d} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary/10 border border-primary/20 text-xs font-bold text-primary">
                                                <Lock className="w-3 h-3 opacity-60" />
                                                {d}
                                                <button
                                                    type="button"
                                                    onClick={() => removeDomain(d)}
                                                    className="ml-1 hover:text-rose-400 transition-colors"
                                                >
                                                    <X className="w-3 h-3" />
                                                </button>
                                            </div>
                                        ))}
                                    </motion.div>
                                )}

                                <p className="text-[9px] text-slate-600 italic px-1">
                                    Use <code>*.gmail.com</code> for wildcard subdomains. Leave the list empty to accept any email domain.
                                </p>
                            </div>

                            <div className="pt-4 border-t border-white/5">
                                <button
                                    type="button"
                                    onClick={handleSavePolicy}
                                    disabled={policyLoading}
                                    className="btn-luxury w-full h-14 text-xs tracking-[0.3em] font-black shadow-2xl flex items-center justify-center gap-3"
                                >
                                    {policyLoading ? (
                                        <div className="w-5 h-5 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                                    ) : policySuccess ? (
                                        <><Check className="w-4 h-4" /> POLICY SAVED</>
                                    ) : (
                                        <><Save className="w-4 h-4" /> SAVE REGISTRATION POLICY</>
                                    )}
                                </button>
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* ── Risk Module ── */}
            <div className="space-y-6">
                <div className="flex items-center gap-3">
                    <ShieldAlert className="w-5 h-5 text-primary" />
                    <h3 className="text-xl font-extrabold uppercase tracking-tighter text-white">
                        Risk <span className="text-luxury-gradient">Module</span>
                    </h3>
                </div>

                <div className="glass-card p-10 bg-white/[0.02]">
                    {riskLoading ? (
                        <div className="flex justify-center py-8">
                            <div className="w-6 h-6 border-2 border-primary/20 border-t-primary rounded-full animate-spin" />
                        </div>
                    ) : (
                        <div className="flex items-center justify-between p-5 rounded-2xl bg-white/[0.02] border border-white/[0.05]">
                            <div>
                                <p className="text-sm font-bold text-slate-200">Enable Risk &amp; Compliance (GRC)</p>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Surfaces the Risk workspace (register, controls, findings, evidence, frameworks) in the navbar for Admin, Reviewer, and Sovereign Admin roles.
                                    {riskSuccess && <span className="text-emerald-400 font-bold ml-2">Saved.</span>}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={handleToggleRisk}
                                disabled={riskSaving}
                                className="flex-shrink-0 ml-4 disabled:opacity-50"
                            >
                                {riskEnabled
                                    ? <ToggleRight className="w-10 h-10 text-primary" />
                                    : <ToggleLeft className="w-10 h-10 text-slate-600" />}
                            </button>
                        </div>
                    )}
                </div>
            </div>

            {/* ── Holiday Calendars ── */}
            <HolidayGovernancePanel />

            <DeviceGovernancePanel />
        </div>
    );
};

export default MasterSetup;
