import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { FileText, Pencil, X } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { holidayDateOnly, parseBulkHolidays, type Holiday, type HolidayInput } from './holiday-types';

const SLIDE = {
    initial: { opacity: 0, height: 0 },
    animate: { opacity: 1, height: 'auto' },
    exit: { opacity: 0, height: 0 },
};

const HolidayFields: React.FC<{
    labelClass: string;
    name: string;
    date: string;
    onName: (v: string) => void;
    onDate: (v: string) => void;
    namePlaceholder?: string;
}> = ({ labelClass, name, date, onName, onDate, namePlaceholder }) => (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
            <label className={labelClass}>Holiday Name</label>
            <input
                type="text"
                required
                placeholder={namePlaceholder}
                className="glass-input h-10 text-xs bg-black/40"
                value={name}
                onChange={(e) => onName(e.target.value)}
            />
        </div>
        <div>
            <label className={labelClass}>Date</label>
            <input
                type="date"
                required
                className="glass-input h-10 text-xs bg-black/40"
                value={date}
                onChange={(e) => onDate(e.target.value)}
            />
        </div>
    </div>
);

const FormActions: React.FC<{ onCancel: () => void; submitLabel: string; disabled?: boolean }> = ({
    onCancel,
    submitLabel,
    disabled,
}) => (
    <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="px-3 py-1 text-xs text-slate-400 hover:text-white rounded-xl">
            CANCEL
        </button>
        <button
            type="submit"
            disabled={disabled}
            className="btn-luxury px-4 py-1 text-xs font-black tracking-widest rounded-xl disabled:opacity-50"
        >
            {submitLabel}
        </button>
    </div>
);

interface AddHolidayFormProps {
    onAdd: (holidays: HolidayInput[], successText: string, failureText: string) => Promise<boolean>;
    onInvalid: (message: string) => void;
    onClose: () => void;
}

export const AddHolidayForm: React.FC<AddHolidayFormProps> = ({ onAdd, onInvalid, onClose }) => {
    const [mode, setMode] = useState<'single' | 'bulk'>('single');
    const [name, setName] = useState('');
    const [date, setDate] = useState('');
    const [isMandatory, setIsMandatory] = useState(true);
    const [bulkText, setBulkText] = useState('');

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (mode === 'bulk') {
            const parsed = parseBulkHolidays(bulkText);
            if (parsed.length === 0) {
                onInvalid('No valid entries parsed. Format: YYYY-MM-DD, Holiday Name');
                return;
            }
            if (await onAdd(parsed, `Added ${parsed.length} holiday(s) to calendar`, 'Failed to import holidays')) {
                setBulkText('');
                onClose();
            }
            return;
        }
        if (await onAdd([{ name, date, isMandatory }], `Added "${name}"`, 'Failed to add holiday')) {
            setName('');
            setDate('');
            onClose();
        }
    };

    const tabClass = (active: boolean) =>
        cn(
            'px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all',
            active ? 'bg-primary text-black' : 'text-slate-400 hover:text-white',
        );
    const label = 'text-[10px] font-black text-slate-500 uppercase tracking-widest block mb-1';

    return (
        <motion.form {...SLIDE} onSubmit={handleSubmit} className="p-4 rounded-xl bg-black/40 border border-primary/20 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-white/5">
                <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setMode('single')} className={tabClass(mode === 'single')}>
                        Single Date
                    </button>
                    <button
                        type="button"
                        onClick={() => setMode('bulk')}
                        className={cn(tabClass(mode === 'bulk'), 'flex items-center gap-1')}
                    >
                        <FileText className="w-3 h-3" />
                        Bulk CSV / Paste
                    </button>
                </div>
                <button type="button" onClick={onClose} className="text-slate-500 hover:text-white">
                    <X className="w-4 h-4" />
                </button>
            </div>

            {mode === 'single' ? (
                <>
                    <HolidayFields
                        labelClass={label}
                        name={name}
                        date={date}
                        onName={setName}
                        onDate={setDate}
                        namePlaceholder="e.g. Diwali, Christmas, Memorial Day"
                    />
                    <div className="flex items-center justify-between pt-1">
                        <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300">
                            <input
                                type="checkbox"
                                checked={isMandatory}
                                onChange={(e) => setIsMandatory(e.target.checked)}
                                className="rounded border-white/20 bg-black/40 text-primary"
                            />
                            Mandatory (Skip in Fair Schedule)
                        </label>
                        <FormActions onCancel={onClose} submitLabel="SAVE" />
                    </div>
                </>
            ) : (
                <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block">
                        Paste Dates and Names (one per line, comma or tab separated)
                    </label>
                    <textarea
                        rows={5}
                        placeholder={`2026-01-26, Republic Day\n2026-08-15, Independence Day\n2026-10-02, Gandhi Jayanti\n2026-11-08, Diwali`}
                        className="glass-input w-full p-2.5 text-xs font-mono bg-black/40"
                        value={bulkText}
                        onChange={(e) => setBulkText(e.target.value)}
                    />
                    <div className="flex items-center justify-between pt-1">
                        <span className="text-[10px] text-slate-500">
                            Lines will be marked as Mandatory Fair Scheduler holidays.
                        </span>
                        <FormActions onCancel={onClose} submitLabel="IMPORT HOLIDAYS" disabled={!bulkText.trim()} />
                    </div>
                </div>
            )}
        </motion.form>
    );
};

interface EditHolidayFormProps {
    holiday: Holiday;
    onSave: (holidayId: string, input: HolidayInput) => Promise<boolean>;
    onClose: () => void;
}

export const EditHolidayForm: React.FC<EditHolidayFormProps> = ({ holiday, onSave, onClose }) => {
    const [name, setName] = useState(holiday.name);
    const [date, setDate] = useState(holidayDateOnly(holiday));
    const [isMandatory, setIsMandatory] = useState(holiday.isMandatory);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (await onSave(holiday.id, { name, date, isMandatory })) onClose();
    };

    return (
        <motion.form {...SLIDE} onSubmit={handleSubmit} className="p-4 rounded-xl bg-primary/10 border border-primary/40 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-primary/20">
                <h5 className="text-xs font-black uppercase tracking-widest text-primary flex items-center gap-1.5">
                    <Pencil className="w-3.5 h-3.5" /> Edit Holiday
                </h5>
                <button type="button" onClick={onClose} className="text-slate-400 hover:text-white">
                    <X className="w-4 h-4" />
                </button>
            </div>
            <HolidayFields
                labelClass="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-1"
                name={name}
                date={date}
                onName={setName}
                onDate={setDate}
            />
            <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-200">
                    <input
                        type="checkbox"
                        checked={isMandatory}
                        onChange={(e) => setIsMandatory(e.target.checked)}
                        className="rounded border-white/20 bg-black/40 text-primary"
                    />
                    Mandatory (Skip in Fair Schedule)
                </label>
                <FormActions onCancel={onClose} submitLabel="UPDATE HOLIDAY" />
            </div>
        </motion.form>
    );
};
