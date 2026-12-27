import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Calendar, X } from 'lucide-react';
import { DEFAULT_TIMEZONE, FIELD_LABEL, type HolidaySetInput } from './holiday-types';

interface CreateCalendarFormProps {
    onCreate: (input: HolidaySetInput & { isDefault: boolean }) => Promise<boolean>;
    onClose: () => void;
}

export const CreateCalendarForm: React.FC<CreateCalendarFormProps> = ({ onCreate, onClose }) => {
    const [name, setName] = useState('');
    const [code, setCode] = useState('');
    const [description, setDescription] = useState('');
    const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);
    const [isDefault, setIsDefault] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const created = await onCreate({ name, code, description, timezone, isDefault });
        if (created) {
            setName('');
            setCode('');
            setDescription('');
            setIsDefault(false);
            onClose();
        }
    };

    return (
        <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            onSubmit={handleSubmit}
            className="glass-card p-6 bg-white/[0.02] border-primary/20 space-y-4 rounded-2xl"
        >
            <div className="flex items-center justify-between">
                <h4 className="text-xs font-black uppercase tracking-widest text-primary flex items-center gap-2">
                    <Calendar className="w-4 h-4" /> Define New Holiday Calendar
                </h4>
                <button type="button" onClick={onClose} className="text-slate-500 hover:text-white">
                    <X className="w-4 h-4" />
                </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                    <label className={FIELD_LABEL}>Calendar Name</label>
                    <input
                        type="text"
                        required
                        placeholder="e.g. India - Maharashtra, US - Federal"
                        className="glass-input h-11 bg-black/40 text-sm"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                    />
                </div>
                <div>
                    <label className={FIELD_LABEL}>Code (Optional, Auto-generated)</label>
                    <input
                        type="text"
                        placeholder="e.g. INDIA_MH, US_FED"
                        className="glass-input h-11 bg-black/40 text-sm font-mono"
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                    />
                </div>
                <div>
                    <label className={FIELD_LABEL}>Timezone</label>
                    <input
                        type="text"
                        className="glass-input h-11 bg-black/40 text-sm font-mono"
                        value={timezone}
                        onChange={(e) => setTimezone(e.target.value)}
                    />
                </div>
                <div>
                    <label className={FIELD_LABEL}>Description</label>
                    <input
                        type="text"
                        placeholder="e.g. Mumbai regional and banking holidays"
                        className="glass-input h-11 bg-black/40 text-sm"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                    />
                </div>
            </div>

            <div className="flex items-center gap-3 pt-2">
                <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300 font-medium">
                    <input
                        type="checkbox"
                        checked={isDefault}
                        onChange={(e) => setIsDefault(e.target.checked)}
                        className="rounded border-white/20 bg-black/40 text-primary"
                    />
                    Set as Hub Default Calendar
                </label>
            </div>

            <div className="flex justify-end gap-3 pt-2">
                <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-bold text-slate-400 hover:text-white rounded-xl"
                >
                    CANCEL
                </button>
                <button type="submit" className="btn-luxury px-6 py-2 text-xs font-black tracking-widest rounded-xl">
                    CREATE CALENDAR
                </button>
            </div>
        </motion.form>
    );
};
