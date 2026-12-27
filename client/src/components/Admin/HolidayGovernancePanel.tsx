import React, { useState, useEffect, useMemo } from 'react';
import { AnimatePresence } from 'framer-motion';
import { AlertCircle, CalendarDays, Check, Plus, Search, X } from 'lucide-react';
import type { Holiday } from './holiday/holiday-types';
import { useHolidayCalendars } from './holiday/useHolidayCalendars';
import { CreateCalendarForm } from './holiday/CreateCalendarForm';
import { CalendarList } from './holiday/CalendarList';
import { CalendarHeader } from './holiday/CalendarHeader';
import { AddHolidayForm, EditHolidayForm } from './holiday/HolidayForms';
import { HolidaysTable } from './holiday/HolidaysTable';

export const HolidayGovernancePanel: React.FC = () => {
    const calendars = useHolidayCalendars();
    const { holidaySets, selectedSetId, selectedSetDetails, error, successMessage } = calendars;

    const [holidaySearchQuery, setHolidaySearchQuery] = useState('');
    const [isCreatingSet, setIsCreatingSet] = useState(false);
    const [isEditingSet, setIsEditingSet] = useState(false);
    const [isAddingHoliday, setIsAddingHoliday] = useState(false);
    const [editingHoliday, setEditingHoliday] = useState<Holiday | null>(null);

    useEffect(() => {
        setIsEditingSet(false);
        setEditingHoliday(null);
        setIsAddingHoliday(false);
    }, [selectedSetId]);

    const filteredHolidays = useMemo(() => {
        if (!selectedSetDetails?.holidays) return [];
        if (!holidaySearchQuery.trim()) return selectedSetDetails.holidays;
        const q = holidaySearchQuery.toLowerCase().trim();
        return selectedSetDetails.holidays.filter((h) => h.name.toLowerCase().includes(q) || h.date.includes(q));
    }, [selectedSetDetails?.holidays, holidaySearchQuery]);

    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                        <CalendarDays className="w-5 h-5 text-primary" />
                    </div>
                    <div>
                        <h3 className="text-xl font-extrabold uppercase tracking-tighter text-white">
                            Holiday <span className="text-luxury-gradient">Calendars</span>
                        </h3>
                        <p className="text-xs text-slate-400 font-medium">
                            Regional &amp; religious holiday sets for Fair Scheduler workday calculation
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => {
                        setIsCreatingSet(!isCreatingSet);
                        setIsEditingSet(false);
                    }}
                    className="btn-luxury px-4 py-2 text-xs font-black tracking-widest flex items-center gap-2 rounded-xl"
                >
                    <Plus className="w-4 h-4" />
                    NEW CALENDAR
                </button>
            </div>

            {error && (
                <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 flex-shrink-0" />
                        <span>{error}</span>
                    </div>
                    <button type="button" onClick={() => calendars.setError(null)} className="text-rose-400 hover:text-white">
                        <X className="w-4 h-4" />
                    </button>
                </div>
            )}

            {successMessage && (
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs flex items-center gap-2">
                    <Check className="w-4 h-4 flex-shrink-0" />
                    <span>{successMessage}</span>
                </div>
            )}

            <AnimatePresence>
                {isCreatingSet && (
                    <CreateCalendarForm onCreate={calendars.createSet} onClose={() => setIsCreatingSet(false)} />
                )}
            </AnimatePresence>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <CalendarList
                    holidaySets={holidaySets}
                    selectedSetId={selectedSetId}
                    isLoading={calendars.isLoading}
                    onSelect={calendars.setSelectedSetId}
                />

                <div className="lg:col-span-7">
                    {selectedSetDetails ? (
                        <div className="glass-card p-6 bg-white/[0.02] border-white/10 rounded-2xl space-y-6">
                            <CalendarHeader
                                set={selectedSetDetails}
                                isEditing={isEditingSet}
                                onStartEdit={() => setIsEditingSet(true)}
                                onCancelEdit={() => setIsEditingSet(false)}
                                onSave={(input) => calendars.updateSet(selectedSetDetails.id, input)}
                                onMakeDefault={() => calendars.makeDefault(selectedSetDetails)}
                                onDelete={() => calendars.deleteSet(selectedSetDetails.id, selectedSetDetails.name)}
                            />

                            <div className="space-y-4">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div className="flex items-center gap-3">
                                        <h4 className="text-xs font-black uppercase tracking-widest text-slate-400">
                                            Holidays ({selectedSetDetails.holidays?.length || 0})
                                        </h4>
                                        <div className="relative">
                                            <Search className="w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
                                            <input
                                                type="text"
                                                placeholder="Filter holidays..."
                                                className="glass-input h-7 pl-7 pr-3 text-[11px] w-36 sm:w-44 bg-black/40"
                                                value={holidaySearchQuery}
                                                onChange={(e) => setHolidaySearchQuery(e.target.value)}
                                            />
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setIsAddingHoliday(!isAddingHoliday);
                                            setEditingHoliday(null);
                                        }}
                                        className="px-3 py-1.5 rounded-xl bg-primary/10 border border-primary/30 text-primary text-xs font-black uppercase tracking-wider hover:bg-primary/20 transition-all flex items-center gap-1.5 self-start sm:self-auto"
                                    >
                                        <Plus className="w-3.5 h-3.5" />
                                        ADD HOLIDAY
                                    </button>
                                </div>

                                <AnimatePresence>
                                    {isAddingHoliday && (
                                        <AddHolidayForm
                                            onAdd={calendars.addHolidays}
                                            onInvalid={calendars.setError}
                                            onClose={() => setIsAddingHoliday(false)}
                                        />
                                    )}
                                </AnimatePresence>

                                <AnimatePresence>
                                    {editingHoliday && (
                                        <EditHolidayForm
                                            key={editingHoliday.id}
                                            holiday={editingHoliday}
                                            onSave={calendars.updateHoliday}
                                            onClose={() => setEditingHoliday(null)}
                                        />
                                    )}
                                </AnimatePresence>

                                <HolidaysTable
                                    holidays={filteredHolidays}
                                    editingHolidayId={editingHoliday?.id ?? null}
                                    isFiltered={Boolean(holidaySearchQuery)}
                                    onEdit={setEditingHoliday}
                                    onDelete={(h) => calendars.deleteHoliday(h.id, h.name)}
                                />
                            </div>
                        </div>
                    ) : (
                        <div className="glass-card p-12 text-center text-slate-500 text-xs bg-white/[0.02] rounded-2xl border border-white/5">
                            Select a holiday calendar from the left to view and configure its dates.
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
