import React, { useState } from 'react';
import {
    format,
    addMonths,
    subMonths,
    startOfMonth,
    endOfMonth,
    startOfWeek,
    endOfWeek,
    isSameMonth,
    isSameDay,
    eachDayOfInterval
} from 'date-fns';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon } from 'lucide-react';
import { cn } from '../../lib/utils';

interface CalendarProps {
    value?: string | Date;
    onChange: (date: string) => void;
    label?: string;
    placeholder?: string;
    className?: string;
    showTime?: boolean;
}

const Calendar: React.FC<CalendarProps> = ({
    value,
    onChange,
    label,
    placeholder = "Select date...",
    className,
    showTime = false
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const [currentMonth, setCurrentMonth] = useState(new Date());

    const selectedDate = value ? new Date(value) : null;

    const nextMonth = () => setCurrentMonth(addMonths(currentMonth, 1));
    const prevMonth = () => setCurrentMonth(subMonths(currentMonth, 1));

    const onDateClick = (day: Date) => {
        const dateStr = showTime
            ? day.toISOString().slice(0, 16) // YYYY-MM-DDTHH:mm
            : format(day, 'yyyy-MM-dd');
        onChange(dateStr);
        setIsOpen(false);
    };

    const renderHeader = () => {
        return (
            <div className="flex items-center justify-between px-4 py-2 border-b border-white/5">
                <span className="text-sm font-bold uppercase tracking-widest text-white">
                    {format(currentMonth, 'MMMM yyyy')}
                </span>
                <div className="flex gap-2">
                    <button
                        type="button"
                        onClick={prevMonth}
                        className="p-1.5 hover:bg-white/10 rounded-lg text-slate-400 transition-colors"
                    >
                        <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                        type="button"
                        onClick={nextMonth}
                        className="p-1.5 hover:bg-white/10 rounded-lg text-slate-400 transition-colors"
                    >
                        <ChevronRight className="w-4 h-4" />
                    </button>
                </div>
            </div>
        );
    };

    const renderDays = () => {
        const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        return (
            <div className="grid grid-cols-7 mb-2 px-2">
                {days.map(day => (
                    <div key={day} className="text-[10px] font-bold text-slate-500 text-center uppercase py-2">
                        {day}
                    </div>
                ))}
            </div>
        );
    };

    const renderCells = () => {
        const monthStart = startOfMonth(currentMonth);
        const monthEnd = endOfMonth(monthStart);
        const startDate = startOfWeek(monthStart);
        const endDate = endOfWeek(monthEnd);

        const calendarDays = eachDayOfInterval({ start: startDate, end: endDate });

        return (
            <div className="grid grid-cols-7 gap-1 px-2 pb-4">
                {calendarDays.map((day, idx) => (
                    <button
                        key={idx}
                        type="button"
                        onClick={() => onDateClick(day)}
                        className={cn(
                            "h-9 w-9 rounded-xl flex items-center justify-center text-xs font-semibold transition-all duration-300",
                            !isSameMonth(day, monthStart) ? "text-slate-600 pointer-events-none opacity-20" : "text-slate-300 hover:bg-primary/20 hover:text-white",
                            selectedDate && isSameDay(day, selectedDate) ? "bg-primary/20 border border-primary/40 text-white shadow-[0_0_15px_-5px_rgba(var(--primary-rgb),0.5)]" : ""
                        )}
                    >
                        {format(day, 'd')}
                    </button>
                ))}
            </div>
        );
    };

    return (
        <div className={cn("relative space-y-2", className)}>
            {label && (
                <label className="text-[10px] font-bold text-slate-500 ml-4 uppercase tracking-widest">
                    {label}
                </label>
            )}

            <div
                onClick={() => setIsOpen(!isOpen)}
                className="glass-input h-14 px-6 flex items-center justify-between cursor-pointer group"
            >
                <div className="flex items-center gap-3">
                    <CalendarIcon className="w-4 h-4 text-slate-500 group-hover:text-primary transition-colors" />
                    <span className={cn("text-sm font-medium", !value ? "text-slate-500" : "text-white")}>
                        {value ? format(new Date(value), showTime ? 'PPp' : 'PPP') : placeholder}
                    </span>
                </div>
            </div>

            <AnimatePresence>
                {isOpen && (
                    <>
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={() => setIsOpen(false)}
                            className="fixed inset-0 z-[110]"
                        />
                        <motion.div
                            initial={{ opacity: 0, y: 10, scale: 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 10, scale: 0.95 }}
                            className="absolute left-0 top-[calc(100%+8px)] z-[120] w-[320px] bg-[#030612]/95 backdrop-blur-2xl border border-white/10 rounded-3xl shadow-2xl overflow-hidden"
                        >
                            <div className="bg-white/5 h-full">
                                {renderHeader()}
                                {renderDays()}
                                {renderCells()}
                            </div>
                        </motion.div>
                    </>
                )}
            </AnimatePresence>
        </div>
    );
};

export default Calendar;
