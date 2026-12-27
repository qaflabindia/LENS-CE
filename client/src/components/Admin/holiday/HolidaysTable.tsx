import React from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { holidayDateOnly, type Holiday } from './holiday-types';

interface HolidaysTableProps {
    holidays: Holiday[];
    editingHolidayId: string | null;
    isFiltered: boolean;
    onEdit: (h: Holiday) => void;
    onDelete: (h: Holiday) => void;
}

export const HolidaysTable: React.FC<HolidaysTableProps> = ({ holidays, editingHolidayId, isFiltered, onEdit, onDelete }) => (
    <div className="border border-white/5 rounded-xl overflow-hidden bg-black/20 max-h-[360px] overflow-y-auto">
        <table className="w-full text-left border-collapse text-xs">
            <thead>
                <tr className="border-b border-white/5 bg-white/[0.02] text-[10px] font-black uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Holiday Name</th>
                    <th className="py-2.5 px-4">Rule</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
                {holidays.length > 0 ? (
                    holidays.map((h) => (
                        <tr
                            key={h.id}
                            className={cn('hover:bg-white/[0.02] transition-colors', editingHolidayId === h.id && 'bg-primary/5')}
                        >
                            <td className="py-2.5 px-4 font-mono font-bold text-slate-200">{holidayDateOnly(h)}</td>
                            <td className="py-2.5 px-4 text-slate-300 font-medium">{h.name}</td>
                            <td className="py-2.5 px-4">
                                {h.isMandatory ? (
                                    <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">
                                        Workday Skipped
                                    </span>
                                ) : (
                                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                                        Optional
                                    </span>
                                )}
                            </td>
                            <td className="py-2.5 px-4 text-right">
                                <div className="flex items-center justify-end gap-1">
                                    <button
                                        type="button"
                                        onClick={() => onEdit(h)}
                                        className="p-1 rounded-lg text-slate-400 hover:text-primary transition-colors"
                                        title="Edit holiday"
                                    >
                                        <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => onDelete(h)}
                                        className="p-1 rounded-lg text-slate-500 hover:text-rose-400 transition-colors"
                                        title="Remove holiday"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            </td>
                        </tr>
                    ))
                ) : (
                    <tr>
                        <td colSpan={4} className="py-8 text-center text-slate-500 text-xs">
                            {isFiltered ? 'No holidays match your filter.' : 'No holidays added to this calendar yet.'}
                        </td>
                    </tr>
                )}
            </tbody>
        </table>
    </div>
);
