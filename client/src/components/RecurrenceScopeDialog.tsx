import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Repeat, CalendarDays, X } from 'lucide-react';
import { cn } from '../lib/utils';

export type RecurrenceScope = 'THIS' | 'ALL';
export type RecurrenceScopeAction = 'edit' | 'delete';

interface RecurrenceScopeDialogProps {
    isOpen: boolean;
    action: RecurrenceScopeAction;
    onSelect: (scope: RecurrenceScope) => void;
    onCancel: () => void;
}

const RecurrenceScopeDialog: React.FC<RecurrenceScopeDialogProps> = ({ isOpen, action, onSelect, onCancel }) => {
    const isDelete = action === 'delete';

    return (
        <AnimatePresence>
            {isOpen && (
                <div className="fixed inset-0 z-[120] flex items-center justify-center p-6">
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={onCancel}
                        className="absolute inset-0 bg-[#030612]/80 backdrop-blur-sm"
                    />
                    <motion.div
                        initial={{ opacity: 0, scale: 0.95, y: 16 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95, y: 16 }}
                        transition={{ type: 'spring', damping: 25, stiffness: 300 }}
                        className="relative w-full max-w-sm bg-[#080c1d] border border-white/10 rounded-[1.5rem] shadow-2xl p-8 z-10"
                    >
                        <button onClick={onCancel} className="absolute top-5 right-5 p-1.5 hover:bg-white/10 rounded-xl text-slate-500 transition-colors">
                            <X className="w-4 h-4" />
                        </button>

                        <div className={cn(
                            'w-10 h-10 rounded-2xl flex items-center justify-center mb-5',
                            isDelete ? 'bg-rose-500/10' : 'bg-primary/10'
                        )}>
                            <Repeat className={cn('w-5 h-5', isDelete ? 'text-rose-400' : 'text-primary')} />
                        </div>

                        <h3 className="text-lg font-extrabold text-white tracking-tight uppercase mb-1">
                            Recurring Event
                        </h3>
                        <p className="text-xs text-slate-500 mb-6">
                            {isDelete ? 'Which events do you want to delete?' : 'Which events do you want to change?'}
                        </p>

                        <div className="space-y-3">
                            <button
                                onClick={() => onSelect('THIS')}
                                className="w-full flex items-center gap-4 p-4 rounded-2xl bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] hover:border-white/20 transition-all text-left"
                            >
                                <CalendarDays className="w-4 h-4 text-slate-400 shrink-0" />
                                <div>
                                    <p className="text-sm font-bold text-slate-200">This event</p>
                                    <p className="text-[10px] text-slate-500 mt-0.5">Only this occurrence will be {isDelete ? 'removed' : 'changed'}</p>
                                </div>
                            </button>

                            <button
                                onClick={() => onSelect('ALL')}
                                className={cn(
                                    'w-full flex items-center gap-4 p-4 rounded-2xl border transition-all text-left',
                                    isDelete
                                        ? 'bg-rose-500/5 border-rose-500/20 hover:bg-rose-500/10 hover:border-rose-500/30'
                                        : 'bg-primary/5 border-primary/20 hover:bg-primary/10 hover:border-primary/30'
                                )}
                            >
                                <Repeat className={cn('w-4 h-4 shrink-0', isDelete ? 'text-rose-400' : 'text-primary')} />
                                <div>
                                    <p className={cn('text-sm font-bold', isDelete ? 'text-rose-300' : 'text-primary')}>
                                        All events in this series
                                    </p>
                                    <p className="text-[10px] text-slate-500 mt-0.5">
                                        {isDelete ? 'All future occurrences will be removed' : 'All future occurrences will be updated'}
                                    </p>
                                </div>
                            </button>
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    );
};

export default RecurrenceScopeDialog;
