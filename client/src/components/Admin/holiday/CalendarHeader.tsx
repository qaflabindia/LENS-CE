import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Clock, Pencil, Star, Trash2, X } from 'lucide-react';
import { DEFAULT_TIMEZONE, FIELD_LABEL, type HolidaySet, type HolidaySetInput } from './holiday-types';

interface CalendarHeaderProps {
    set: HolidaySet;
    isEditing: boolean;
    onStartEdit: () => void;
    onCancelEdit: () => void;
    onSave: (input: HolidaySetInput) => Promise<boolean>;
    onMakeDefault: () => void;
    onDelete: () => void;
}

const EditCalendarForm: React.FC<{
    set: HolidaySet;
    onCancel: () => void;
    onSave: (input: HolidaySetInput) => Promise<boolean>;
}> = ({ set, onCancel, onSave }) => {
    const [name, setName] = useState(set.name);
    const [code, setCode] = useState(set.code);
    const [description, setDescription] = useState(set.description || '');
    const [timezone, setTimezone] = useState(set.timezone || DEFAULT_TIMEZONE);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (await onSave({ name, code, description, timezone })) onCancel();
    };

    const fields: Array<{ label: string; value: string; set: (v: string) => void; mono?: boolean; required?: boolean }> = [
        { label: 'Name', value: name, set: setName, required: true },
        { label: 'Code', value: code, set: setCode, mono: true },
        { label: 'Timezone', value: timezone, set: setTimezone, mono: true },
        { label: 'Description', value: description, set: setDescription },
    ];

    return (
        <motion.form
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            onSubmit={handleSubmit}
            className="p-4 rounded-xl bg-black/40 border border-primary/30 space-y-3"
        >
            <div className="flex items-center justify-between pb-2 border-b border-white/5">
                <h4 className="text-xs font-black uppercase tracking-widest text-primary flex items-center gap-2">
                    <Pencil className="w-3.5 h-3.5" /> Edit Calendar Details
                </h4>
                <button type="button" onClick={onCancel} className="text-slate-500 hover:text-white">
                    <X className="w-4 h-4" />
                </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {fields.map((field) => (
                    <div key={field.label}>
                        <label className={FIELD_LABEL}>{field.label}</label>
                        <input
                            type="text"
                            required={field.required}
                            className={`glass-input h-10 text-xs bg-black/40${field.mono ? ' font-mono' : ''}`}
                            value={field.value}
                            onChange={(e) => field.set(e.target.value)}
                        />
                    </div>
                ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
                <button
                    type="button"
                    onClick={onCancel}
                    className="px-3 py-1.5 text-xs text-slate-400 hover:text-white rounded-xl"
                >
                    CANCEL
                </button>
                <button type="submit" className="btn-luxury px-4 py-1.5 text-xs font-black tracking-widest rounded-xl">
                    SAVE CHANGES
                </button>
            </div>
        </motion.form>
    );
};

export const CalendarHeader: React.FC<CalendarHeaderProps> = ({
    set,
    isEditing,
    onStartEdit,
    onCancelEdit,
    onSave,
    onMakeDefault,
    onDelete,
}) => {
    if (isEditing) {
        return <EditCalendarForm set={set} onCancel={onCancelEdit} onSave={onSave} />;
    }

    return (
        <div className="flex items-start justify-between border-b border-white/5 pb-4">
            <div>
                <div className="flex items-center gap-2">
                    <h3 className="text-lg font-extrabold text-white">{set.name}</h3>
                    <span className="text-xs font-mono px-2 py-0.5 rounded bg-white/5 text-slate-300">{set.code}</span>
                    {set.isDefault && (
                        <span className="px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider bg-primary/20 text-primary border border-primary/30 flex items-center gap-1">
                            <Star className="w-2.5 h-2.5 fill-primary text-primary" />
                            HUB DEFAULT
                        </span>
                    )}
                </div>
                <p className="text-xs text-slate-400 mt-1">{set.description || 'No description provided'}</p>
                <div className="flex items-center gap-2 mt-2 text-[10px] font-mono text-slate-500">
                    <Clock className="w-3 h-3" />
                    <span>Timezone: {set.timezone}</span>
                </div>
            </div>
            <div className="flex items-center gap-2">
                <button
                    type="button"
                    onClick={onStartEdit}
                    className="px-3 py-1.5 rounded-xl border border-white/10 bg-white/[0.04] text-slate-300 text-[10px] font-black uppercase tracking-wider hover:bg-white/[0.08] transition-all flex items-center gap-1.5"
                    title="Edit calendar metadata"
                >
                    <Pencil className="w-3 h-3" />
                    EDIT
                </button>
                {!set.isDefault && (
                    <button
                        type="button"
                        onClick={onMakeDefault}
                        className="px-3 py-1.5 rounded-xl border border-primary/30 bg-primary/10 text-primary text-[10px] font-black uppercase tracking-wider hover:bg-primary/20 transition-all flex items-center gap-1.5"
                    >
                        <Star className="w-3 h-3" />
                        MAKE DEFAULT
                    </button>
                )}
                <button
                    type="button"
                    onClick={onDelete}
                    className="p-2 rounded-xl border border-rose-500/20 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 transition-all"
                    title="Delete calendar"
                >
                    <Trash2 className="w-4 h-4" />
                </button>
            </div>
        </div>
    );
};
