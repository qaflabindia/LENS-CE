import React, { useState, useRef } from 'react';
import { Camera, Trash2, Loader2 } from 'lucide-react';
import api from '../../../../lib/api';
import { cn } from '../../../../lib/utils';
import type { LensProfile } from '../../types';
import { useLixAvatarUrl, avatarPalette, initials } from '../../utils';
import { Field, SaveButton, fieldCls } from './ModalShared';

export function BasicInfoTab({ lensProfile, saving, setSaving, setErr, onSaved }: {
    lensProfile: LensProfile;
    saving: boolean;
    setSaving: (v: boolean) => void;
    setErr: (v: string | null) => void;
    onSaved: () => void;
}) {
    const [form, setForm] = useState({
        displayName: lensProfile.displayName,
        headline:    lensProfile.headline,
        location:    lensProfile.location ?? '',
        about:       lensProfile.about    ?? '',
    });
    const [photoBusy, setPhotoBusy] = useState(false);
    const photoInputRef = useRef<HTMLInputElement>(null);
    const avatarUrl = useLixAvatarUrl(lensProfile.did, lensProfile.hasAvatar, lensProfile.avatarUpdatedAt);

    const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setForm((f) => ({ ...f, [key]: e.target.value }));

    const save = async () => {
        setSaving(true);
        setErr(null);
        try {
            await api.put('/lix/profile', form);
            onSaved();
        } catch {
            setErr('Could not save profile. Please try again.');
        } finally {
            setSaving(false);
        }
    };

    const uploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        setPhotoBusy(true);
        setErr(null);
        try {
            const body = new FormData();
            body.append('avatar', file);
            await api.post('/lix/profile/avatar', body, { headers: { 'Content-Type': 'multipart/form-data' } });
            onSaved();
        } catch {
            setErr('Could not upload photo. Use a JPEG, PNG, or WEBP image under 3 MB.');
        } finally {
            setPhotoBusy(false);
        }
    };

    const removePhoto = async () => {
        setPhotoBusy(true);
        setErr(null);
        try {
            await api.delete('/lix/profile/avatar');
            onSaved();
        } catch {
            setErr('Could not remove photo. Please try again.');
        } finally {
            setPhotoBusy(false);
        }
    };

    return (
        <div className="space-y-5">
            <Field label="Profile Photo">
                <div className="flex items-center gap-4">
                    <div className="relative h-16 w-16 shrink-0">
                        {avatarUrl ? (
                            <img src={avatarUrl} alt={lensProfile.displayName} className="h-16 w-16 rounded-full object-cover" />
                        ) : (
                            <div className={cn('flex h-16 w-16 items-center justify-center rounded-full text-lg font-black', avatarPalette(lensProfile.displayName).bg, avatarPalette(lensProfile.displayName).text)}>
                                {initials(lensProfile.displayName)}
                            </div>
                        )}
                        {photoBusy && (
                            <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/50">
                                <Loader2 className="h-5 w-5 animate-spin text-white" />
                            </div>
                        )}
                    </div>
                    <input
                        ref={photoInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={uploadPhoto}
                    />
                    <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        disabled={photoBusy}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-black text-primary transition-all hover:bg-primary/20 disabled:opacity-50"
                    >
                        <Camera className="h-3.5 w-3.5" />
                        {lensProfile.hasAvatar ? 'Change photo' : 'Upload photo'}
                    </button>
                    {lensProfile.hasAvatar && (
                        <button
                            type="button"
                            onClick={removePhoto}
                            disabled={photoBusy}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs font-black text-slate-400 transition-all hover:border-rose-500/30 hover:text-rose-300 disabled:opacity-50"
                        >
                            <Trash2 className="h-3.5 w-3.5" />
                            Remove
                        </button>
                    )}
                </div>
            </Field>
            <Field label="Display Name" required>
                <input
                    value={form.displayName}
                    onChange={set('displayName')}
                    placeholder="Your full name"
                    className={fieldCls}
                />
            </Field>
            <Field label="Headline" hint="Your current role and organisation">
                <input
                    value={form.headline}
                    onChange={set('headline')}
                    placeholder="e.g. Principal Engineer at Acme · AI & Systems"
                    className={fieldCls}
                />
            </Field>
            <Field label="Location">
                <input
                    value={form.location}
                    onChange={set('location')}
                    placeholder="e.g. Bengaluru, India"
                    className={fieldCls}
                />
            </Field>
            <Field label="About" hint="Describe your expertise, focus areas, and what you're working on">
                <textarea
                    value={form.about}
                    onChange={set('about')}
                    rows={6}
                    placeholder="I am a seasoned professional with..."
                    className={cn(fieldCls, 'resize-none')}
                />
            </Field>
            <div className="flex justify-end pt-2">
                <SaveButton saving={saving} onClick={save} />
            </div>
        </div>
    );
}
