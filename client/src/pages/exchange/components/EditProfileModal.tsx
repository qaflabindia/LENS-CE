import React, { useState, useRef, useEffect } from 'react';
import {
    Edit2,
    X,
    User,
    Briefcase,
    GraduationCap,
    BadgeCheck,
    Award,
    Layers,
} from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { LensProfile } from '../types';
import { BasicInfoTab } from './edit-tabs/BasicInfoTab';
import { EmploymentTab } from './edit-tabs/EmploymentTab';
import { SkillsTab } from './edit-tabs/SkillsTab';
import { EducationTab } from './edit-tabs/EducationTab';
import { CertificationsTab } from './edit-tabs/CertificationsTab';
import { MoreTab } from './edit-tabs/MoreTab';

export type EditTab = 'basic' | 'employment' | 'skills' | 'education' | 'certifications' | 'more';

export function EditProfileModal({ lensProfile, onClose, onSaved }: {
    lensProfile: LensProfile;
    onClose: () => void;
    onSaved: () => void;
}) {
    const [tab, setTab]       = useState<EditTab>('basic');
    const [saving, setSaving] = useState(false);
    const [err, setErr]       = useState<string | null>(null);
    const backdropRef         = useRef<HTMLDivElement>(null);

    const handleBackdrop = (e: React.MouseEvent) => {
        if (e.target === backdropRef.current) onClose();
    };

    useEffect(() => {
        const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [onClose]);

    const tabs: { id: EditTab; label: string; icon: React.ElementType }[] = [
        { id: 'basic',          label: 'Basic',          icon: User },
        { id: 'employment',     label: 'Experience',     icon: Briefcase },
        { id: 'education',      label: 'Education',      icon: GraduationCap },
        { id: 'certifications', label: 'Certificates',   icon: BadgeCheck },
        { id: 'skills',         label: 'Skills',         icon: Award },
        { id: 'more',           label: 'More',           icon: Layers },
    ];

    return (
        <div
            ref={backdropRef}
            onClick={handleBackdrop}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm"
        >
            <div className="flex h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0a1020] shadow-2xl">
                {/* Header */}
                <div className="flex shrink-0 items-center justify-between border-b border-white/[0.06] px-6 py-4">
                    <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                            <Edit2 className="h-4 w-4" />
                        </div>
                        <h2 className="text-base font-black text-text-primary">Edit Lixedin Profile</h2>
                    </div>
                    <button
                        onClick={onClose}
                        className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-2 text-slate-400 transition-all hover:border-white/[0.16] hover:text-white"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {/* Tabs — scrollable row */}
                <div className="flex shrink-0 gap-0.5 overflow-x-auto border-b border-white/[0.06] px-4 pt-3 scrollbar-none">
                    {tabs.map(({ id, label, icon: Icon }) => (
                        <button
                            key={id}
                            onClick={() => setTab(id)}
                            className={cn(
                                'flex shrink-0 items-center gap-1.5 rounded-t-xl border-b-2 px-3 py-2.5 text-[11px] font-black transition-all',
                                tab === id
                                    ? 'border-primary text-primary'
                                    : 'border-transparent text-slate-500 hover:text-slate-300',
                            )}
                        >
                            <Icon className="h-3 w-3" />
                            {label}
                        </button>
                    ))}
                </div>

                {/* Tab body */}
                <div className="min-h-0 flex-1 overflow-y-auto p-6">
                    {err && (
                        <div className="mb-4 rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-xs font-bold text-rose-300">
                            {err}
                        </div>
                    )}
                    {tab === 'basic'          && <BasicInfoTab          lensProfile={lensProfile} saving={saving} setSaving={setSaving} setErr={setErr} onSaved={onSaved} />}
                    {tab === 'employment'     && <EmploymentTab         lensProfile={lensProfile} saving={saving} setSaving={setSaving} setErr={setErr} onSaved={onSaved} />}
                    {tab === 'education'      && <EducationTab          lensProfile={lensProfile} saving={saving} setSaving={setSaving} setErr={setErr} onSaved={onSaved} />}
                    {tab === 'certifications' && <CertificationsTab     lensProfile={lensProfile} saving={saving} setSaving={setSaving} setErr={setErr} onSaved={onSaved} />}
                    {tab === 'skills'         && <SkillsTab             lensProfile={lensProfile} saving={saving} setSaving={setSaving} setErr={setErr} onSaved={onSaved} />}
                    {tab === 'more'           && <MoreTab               lensProfile={lensProfile} saving={saving} setSaving={setSaving} setErr={setErr} onSaved={onSaved} />}
                </div>
            </div>
        </div>
    );
}
