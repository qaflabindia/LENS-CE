import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Inbox, X, Bell, Check, ChevronRight, Activity, Shield, Clock } from 'lucide-react';
import { socketService } from '../lib/socket';
import { useAuthStore } from '../store/authStore';
import api from '../lib/api';
import { cn } from '../lib/utils';
import { formatDistanceToNow } from 'date-fns';
import {
    buildNotificationKey,
    resolveNotificationMessage,
    resolveNotificationSeverity,
} from '../lib/notificationIntelligence';

const InboxFloater: React.FC = () => {
    const { user } = useAuthStore();
    const [notifications, setNotifications] = useState<any[]>([]);
    const [isMinimized, setIsMinimized] = useState(false);
    const [isLoading, setIsLoading] = useState(true);

    const fetchNotifications = async () => {
        try {
            const response = await api.get('/notifications?limit=10');
            setNotifications(Array.isArray(response.data.data) ? response.data.data : []);
        } catch (err) {
            console.error('Failed to fetch notifications');
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        if (!user) return;

        fetchNotifications();

        const handleNotification = (notif: any) => {
            setNotifications((prev) => {
                const incomingKey = buildNotificationKey(notif);
                const existingIndex = prev.findIndex((entry) => buildNotificationKey(entry) === incomingKey);
                if (existingIndex === -1) {
                    return [notif, ...prev].slice(0, 10);
                }

                const current = prev[existingIndex];
                const merged = {
                    ...current,
                    ...notif,
                    isRead: false,
                    dedupeCount: Math.max(1, Number(current?.dedupeCount || 1) + 1),
                };
                const next = [...prev];
                next.splice(existingIndex, 1);
                next.unshift(merged);
                return next.slice(0, 10);
            });
        };
        const handleSuppression = (payload?: any) => {
            if (payload?.taskId) {
                setNotifications((prev) => prev.filter((n) => n.taskId !== payload.taskId));
            }
            fetchNotifications();
        };

        socketService.on('notification', handleNotification);
        socketService.on('TASK_SUPPRESSED', handleSuppression);

        return () => {
            socketService.off('notification', handleNotification);
            socketService.off('TASK_SUPPRESSED', handleSuppression);
        };
    }, [user]);

    const markAsRead = async (id: string) => {
        try {
            await api.patch(`/notifications/${id}/read`);
            setNotifications(prev => prev.map(n => n.id === id ? { ...n, isRead: true } : n));
        } catch (err) {
            console.error('Failed to mark as read');
        }
    };

    const getTypeStyles = (type: string) => {
        switch (type) {
            case 'TASK_ASSIGNED': return { icon: Activity, color: 'text-primary', bg: 'bg-primary/10' };
            case 'TASK_COMPLETED': return { icon: Check, color: 'text-emerald-400', bg: 'bg-emerald-400/10' };
            case 'SLA_BREACH': return { icon: Shield, color: 'text-rose-400', bg: 'bg-rose-400/10' };
            default: return { icon: Bell, color: 'text-amber-400', bg: 'bg-amber-400/10' };
        }
    };

    const getSeverityTone = (notification: any) => {
        const severity = resolveNotificationSeverity(notification);
        if (severity === 'critical') return 'border-rose-500/25';
        if (severity === 'high') return 'border-amber-500/25';
        return '';
    };

    if (!user) return null;

    return (
        <div className="absolute right-0 top-0 z-40">
            <motion.div
                initial={{ opacity: 0, x: 20 }}
                animate={{
                    opacity: 1,
                    x: 0,
                    width: isMinimized ? '56px' : '320px',
                    height: isMinimized ? '56px' : '450px'
                }}
                className={cn(
                    "glass-card bg-[#030612]/60 backdrop-blur-2xl border-white/10 flex flex-col shadow-[0_30px_60px_rgba(0,0,0,0.5)] transition-all duration-500 overflow-hidden",
                    isMinimized ? "rounded-2xl" : "rounded-[2rem]"
                )}
            >
                {/* Header */}
                <div className={cn("flex items-center justify-between p-4", !isMinimized && "border-b border-white/5 px-6 py-5")}>
                    <div className="flex items-center gap-3">
                        <div className={cn(
                            "w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center transition-all",
                            isMinimized ? "bg-transparent border-0" : ""
                        )}>
                            <Inbox className={cn("w-5 h-5", isMinimized ? "text-slate-400" : "text-primary")} />
                        </div>
                        {!isMinimized && (
                            <div>
                                <h3 className="text-xs font-black uppercase tracking-widest text-white leading-none">Intelligence</h3>
                                <div className="text-[8px] font-bold text-slate-500 uppercase tracking-widest mt-1">Live Command Feed</div>
                            </div>
                        )}
                    </div>
                    <button
                        onClick={() => setIsMinimized(!isMinimized)}
                        className="p-2 hover:bg-white/5 rounded-lg text-slate-500 transition-colors"
                    >
                        {isMinimized ? <ChevronRight className="w-4 h-4 rotate-180" /> : <X className="w-4 h-4" />}
                    </button>
                </div>

                {/* Content */}
                {!isMinimized && (
                    <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3">
                        {isLoading ? (
                            Array(3).fill(0).map((_, i) => (
                                <div key={i} className="h-20 bg-white/[0.02] rounded-2xl animate-pulse" />
                            ))
                        ) : notifications.length === 0 ? (
                            <div className="h-full flex flex-col items-center justify-center text-slate-600 space-y-3 py-10 opacity-40">
                                <Activity className="w-8 h-8" />
                                <p className="text-[10px] font-black uppercase tracking-widest">No active traffic</p>
                            </div>
                        ) : (
                            notifications.map((notif) => {
                                const styles = getTypeStyles(notif.type);
                                return (
                                    <motion.div
                                        key={notif.id}
                                        initial={{ opacity: 0, y: 10 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        className={cn(
                                            "p-4 rounded-2xl border transition-all cursor-pointer group hover:bg-white/[0.04]",
                                            notif.isRead ? "bg-transparent border-white/[0.03]" : "bg-white/[0.03] border-primary/20",
                                            getSeverityTone(notif)
                                        )}
                                        onClick={() => !notif.isRead && markAsRead(notif.id)}
                                    >
                                        <div className="flex gap-4">
                                            <div className={cn("w-8 h-8 rounded-lg shrink-0 flex items-center justify-center", styles.bg)}>
                                                <styles.icon className={cn("w-4 h-4", styles.color)} />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <p className={cn(
                                                    "text-[11px] leading-relaxed transition-colors",
                                                    notif.isRead ? "text-slate-400" : "text-slate-100 font-medium"
                                                )}>
                                                    {resolveNotificationMessage(notif)}
                                                </p>
                                                {Number(notif.dedupeCount || 1) > 1 && (
                                                    <p className="text-[9px] font-bold text-primary/80 uppercase tracking-wide mt-1">
                                                        +{Number(notif.dedupeCount) - 1} similar updates
                                                    </p>
                                                )}
                                                <div className="flex items-center gap-2 mt-2">
                                                    <Clock className="w-3 h-3 text-slate-600" />
                                                    <span className="text-[8px] font-bold text-slate-600 uppercase tracking-widest">
                                                        {notif.createdAt ? formatDistanceToNow(new Date(notif.createdAt)) : 'just now'} ago
                                                    </span>
                                                    {!notif.isRead && (
                                                        <div className="w-1 h-1 rounded-full bg-primary shadow-[0_0_5px_#00e1ff]" />
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </motion.div>
                                );
                            })
                        )}
                    </div>
                )}

                {/* Footer */}
                {!isMinimized && (
                    <div className="p-4 border-t border-white/5 bg-white/[0.01]">
                        <button className="w-full h-10 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] text-[9px] font-black uppercase tracking-widest text-slate-500 hover:text-white transition-all">
                            Historical Archive
                        </button>
                    </div>
                )}
            </motion.div>
        </div>
    );
};

export default InboxFloater;
