import React from 'react';
import { Calendar, ChevronDown, ChevronRight, Star, Users } from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { HolidaySet } from './holiday-types';

interface CalendarListProps {
    holidaySets: HolidaySet[];
    selectedSetId: string | null;
    isLoading: boolean;
    onSelect: (id: string) => void;
}

export const CalendarList: React.FC<CalendarListProps> = ({ holidaySets, selectedSetId, isLoading, onSelect }) => (
    <div className="lg:col-span-5 space-y-3">
        <div className="flex items-center justify-between px-2">
            <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                Registered Calendars ({holidaySets.length})
            </span>
        </div>

        {isLoading ? (
            <div className="glass-card p-8 flex justify-center bg-white/[0.02] rounded-2xl">
                <div className="w-5 h-5 border-2 border-primary/20 border-t-primary rounded-full animate-spin" />
            </div>
        ) : holidaySets.length === 0 ? (
            <div className="glass-card p-8 text-center text-slate-500 text-xs bg-white/[0.02] rounded-2xl">
                No holiday calendars configured yet. Create one to enable regional Fair Scheduler workday calculations.
            </div>
        ) : (
            holidaySets.map((set) => {
                const isSelected = selectedSetId === set.id;
                return (
                    <div
                        key={set.id}
                        onClick={() => onSelect(set.id)}
                        className={cn(
                            'glass-card p-4 cursor-pointer transition-all rounded-2xl border',
                            isSelected
                                ? 'border-primary/40 bg-primary/10 shadow-lg shadow-primary/5'
                                : 'border-white/5 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]',
                        )}
                    >
                        <div className="flex items-start justify-between">
                            <div>
                                <div className="flex items-center gap-2">
                                    <h4 className="text-sm font-bold text-slate-200">{set.name}</h4>
                                    {set.isDefault && (
                                        <span className="px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider bg-primary/20 text-primary border border-primary/30 flex items-center gap-1">
                                            <Star className="w-2.5 h-2.5 fill-primary text-primary" />
                                            DEFAULT
                                        </span>
                                    )}
                                </div>
                                <p className="text-[10px] font-mono text-slate-400 mt-0.5">{set.code}</p>
                            </div>
                            <div className="flex items-center gap-2">
                                {isSelected ? (
                                    <ChevronDown className="w-4 h-4 text-primary" />
                                ) : (
                                    <ChevronRight className="w-4 h-4 text-slate-500" />
                                )}
                            </div>
                        </div>

                        <div className="flex items-center gap-4 mt-3 pt-3 border-t border-white/5 text-[11px] text-slate-400">
                            <div className="flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-primary" />
                                <span>{set._count.holidays} holidays</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                                <Users className="w-3.5 h-3.5 text-slate-400" />
                                <span>{set._count.users} assignee(s)</span>
                            </div>
                        </div>
                    </div>
                );
            })
        )}
    </div>
);
