import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Shield, AlertTriangle, Zap, Info } from 'lucide-react';
import { cn } from '../../lib/utils';

interface ConfirmationModalProps {
    isOpen: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    type?: 'danger' | 'warning' | 'info' | 'success';
    isLoading?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}

const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
    isOpen,
    title,
    message,
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    type = 'warning',
    isLoading = false,
    onConfirm,
    onCancel
}) => {
    const getTypeConfig = () => {
        switch (type) {
            case 'danger':
                return {
                    icon: AlertTriangle,
                    colorClass: 'text-rose-500',
                    bgClass: 'bg-rose-500/10',
                    borderClass: 'border-rose-500/20',
                    btnClass: 'bg-rose-500 hover:bg-rose-600',
                    shadowClass: 'shadow-[0_20px_40px_rgba(244,63,94,0.2)]'
                };
            case 'success':
                return {
                    icon: Zap,
                    colorClass: 'text-emerald-500',
                    bgClass: 'bg-emerald-500/10',
                    borderClass: 'border-emerald-500/20',
                    btnClass: 'bg-emerald-500 hover:bg-emerald-600',
                    shadowClass: 'shadow-[0_20px_40px_rgba(16,185,129,0.2)]'
                };
            case 'info':
                return {
                    icon: Info,
                    colorClass: 'text-primary',
                    bgClass: 'bg-primary/10',
                    borderClass: 'border-primary/20',
                    btnClass: 'bg-primary hover:bg-blue-400',
                    shadowClass: 'shadow-[0_20px_40px_rgba(0,120,255,0.2)]'
                };
            default: // warning/secondary
                return {
                    icon: Shield,
                    colorClass: 'text-secondary',
                    bgClass: 'bg-secondary/10',
                    borderClass: 'border-secondary/20',
                    btnClass: 'bg-secondary hover:bg-fuchsia-400',
                    shadowClass: 'shadow-[0_20px_40px_rgba(255,0,225,0.2)]'
                };
        }
    };

    const config = getTypeConfig();
    const Icon = config.icon;

    return (
        <AnimatePresence>
            {isOpen && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center p-6">
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={(e) => {
                            e.stopPropagation();
                            onCancel();
                        }}
                        className="absolute inset-0 bg-black/60 backdrop-blur-xl cursor-default"
                    />

                    <motion.div
                        initial={{ opacity: 0, scale: 0.95, y: 20 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95, y: 20 }}
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-md bg-[#0a0f1e] border border-white/[0.1] rounded-[2.5rem] p-10 shadow-2xl relative z-10 overflow-hidden text-center"
                    >
                        <div className="absolute top-[-10%] right-[-10%] w-32 h-32 bg-secondary/5 rounded-full blur-[40px]" />

                        <div className="space-y-8 relative">
                            <div className={cn(
                                "w-20 h-20 rounded-3xl flex items-center justify-center border mx-auto transition-all duration-500",
                                config.bgClass,
                                config.borderClass
                            )}>
                                <Icon className={cn("w-10 h-10", config.colorClass)} />
                            </div>

                            <div className="space-y-2">
                                <h3 className="text-2xl font-black uppercase tracking-tighter text-white">{title}</h3>
                                <p className="text-xs text-slate-400 font-medium leading-relaxed px-4">
                                    {message}
                                </p>
                            </div>

                            <div className="flex flex-col gap-3 pt-4">
                                <button
                                    onClick={onConfirm}
                                    disabled={isLoading}
                                    className={cn(
                                        "w-full h-14 rounded-xl text-black font-black text-[10px] uppercase tracking-[0.2em] transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2",
                                        config.btnClass,
                                        config.shadowClass
                                    )}
                                >
                                    {isLoading ? (
                                        <div className="w-4 h-4 border-2 border-black/20 border-t-black rounded-full animate-spin" />
                                    ) : (
                                        confirmLabel
                                    )}
                                </button>
                                <button
                                    onClick={onCancel}
                                    disabled={isLoading}
                                    className="w-full h-14 rounded-xl bg-white/5 text-slate-400 font-black text-[10px] uppercase tracking-[0.2em] hover:bg-white/10 hover:text-white transition-all disabled:opacity-30"
                                >
                                    {cancelLabel}
                                </button>
                            </div>
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    );
};

export default ConfirmationModal;
