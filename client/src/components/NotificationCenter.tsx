import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Bell, BellOff, Check, Clock, AlertCircle, SkipForward, Volume2, VolumeX } from 'lucide-react';
import api from '../lib/api';
import { formatDistanceToNow } from 'date-fns';
import { cn } from '../lib/utils';
import { socketService } from '../lib/socket';
import { useNotificationSound } from '../hooks/useNotificationSound';
import { useNavigate } from 'react-router-dom';
import {
    buildNotificationKey,
    resolveNotificationMessage,
    resolveNotificationQueueTag,
    resolveNotificationSeverityTag,
} from '../lib/notificationIntelligence';

type NotificationItem = {
    id: string;
    type?: string | null;
    taskId?: string | null;
    isRead?: boolean;
    createdAt?: string | null;
    dedupeCount?: number | string | null;
    [key: string]: unknown;
};

const NotificationCenter: React.FC = () => {
    const navigate = useNavigate();
    const { isMuted, toggleMute } = useNotificationSound();
    const [isOpen, setIsOpen] = useState(false);
    const [notifications, setNotifications] = useState<NotificationItem[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);

    const fetchNotifications = async () => {
        try {
            const response = await api.get('/notifications');
            const list = Array.isArray(response.data.data) ? response.data.data as NotificationItem[] : [];
            setNotifications(list);
            setUnreadCount(list.filter((n) => !n.isRead).length);
        } catch (err: unknown) {
            console.error('Failed to fetch notifications', err);
        }
    };

    useEffect(() => {
        fetchNotifications();

        // Listen for real-time notifications to update the list
        const handleNotification = (notif: NotificationItem) => {
            setNotifications((prev) => {
                const incomingKey = buildNotificationKey(notif);
                const existingIndex = prev.findIndex((entry) => buildNotificationKey(entry) === incomingKey);
                if (existingIndex === -1) {
                    const next = [notif, ...prev];
                    setUnreadCount(next.filter((n) => !n.isRead).length);
                    return next;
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
                setUnreadCount(next.filter((n) => !n.isRead).length);
                return next;
            });
        };
        const handleSuppression = (payload?: { taskId?: string | null }) => {
            if (payload?.taskId) {
                setNotifications((prev) => {
                    const filtered = prev.filter((n) => n.taskId !== payload.taskId);
                    setUnreadCount(filtered.filter((n) => !n.isRead).length);
                    return filtered;
                });
            }
            fetchNotifications();
        };

        // Full sync pushed by the server on (re)connect — replaces the local list
        // so any notifications missed while the socket was down are immediately visible.
        const handleSync = (notifications: NotificationItem[]) => {
            const list = Array.isArray(notifications) ? notifications : [];
            setNotifications(list as NotificationItem[]);
            setUnreadCount(list.filter((n) => !n.isRead).length);
        };

        socketService.on('notification', handleNotification);
        socketService.on('notification_sync', handleSync);
        socketService.on('TASK_SUPPRESSED', handleSuppression);

        return () => {
            socketService.off('notification', handleNotification);
            socketService.off('notification_sync', handleSync);
            socketService.off('TASK_SUPPRESSED', handleSuppression);
        };
    }, []);

    const markAsRead = async (id: string) => {
        try {
            await api.patch(`/notifications/${id}/read`);
            setNotifications(prev => prev.map(n => n.id === id ? { ...n, isRead: true } : n));
            setUnreadCount(count => Math.max(0, count - 1));
        } catch (err: unknown) {
            console.error('Failed to mark as read', err);
        }
    };

    const handleHeartbeatReminderAction = async (
        event: React.MouseEvent<HTMLButtonElement>,
        notif: NotificationItem,
        action: 'snooze' | 'stop',
    ) => {
        event.stopPropagation();
        if (!notif?.taskId) return;
        try {
            await api.post(`/notifications/tasks/${notif.taskId}/heartbeat/${action}`);
            await fetchNotifications();
        } catch (err: unknown) {
            console.error('Failed to update reminder preference', err);
        }
    };

    const getTypeIcon = (type?: string | null) => {
        switch (type) {
            case 'TASK_OVERDUE': return <AlertCircle className="w-4 h-4 text-rose-500" />;
            case 'TASK_DUE': return <Clock className="w-4 h-4 text-amber-500" />;
            case 'TASK_HEARTBEAT': return <Clock className="w-4 h-4 text-primary" />;
            case 'TASK_COMPLETED': return <Check className="w-4 h-4 text-emerald-500" />;
            default: return <Bell className="w-4 h-4 text-primary" />;
        }
    };

    return (
        <div className="relative">
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="relative w-12 h-12 rounded-xl bg-white/[0.03] border border-white/[0.06] flex items-center justify-center group hover:bg-white/[0.06] transition-all"
            >
                <Bell className={cn("w-5 h-5 transition-colors", unreadCount > 0 ? "text-primary" : "text-slate-400")} />
                {unreadCount > 0 && (
                    <div className="absolute top-3 right-3 w-2 h-2 bg-primary rounded-full shadow-[0_0_8px_#00e1ff] animate-pulse" />
                )}
            </button>

            <AnimatePresence>
                {isOpen && (
                    <>
                        <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
                        <motion.div
                            initial={{ opacity: 0, y: 10, scale: 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 10, scale: 0.95 }}
                            className="absolute right-0 mt-4 w-[400px] z-50 glass-card bg-[#0a0f1e]/95 backdrop-blur-xl border-white/10 shadow-[0_30px_60px_rgba(0,0,0,0.6)] overflow-hidden"
                        >
                            <div className="p-6 border-b border-white/5 flex items-center justify-between">
                                <h3 className="text-sm font-black uppercase tracking-widest text-white">Notifications</h3>
                                <div className="flex items-center gap-2">
                                    <button
                                        onClick={toggleMute}
                                        title={isMuted ? 'Unmute notification sounds' : 'Mute notification sounds'}
                                        className={cn(
                                            'p-1.5 rounded-lg border transition-all duration-200',
                                            isMuted
                                                ? 'border-white/10 text-slate-500 hover:text-slate-300 hover:border-white/20'
                                                : 'border-primary/20 text-primary hover:bg-primary/10'
                                        )}
                                    >
                                        {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                                    </button>
                                    <span className="text-[10px] font-bold bg-primary/20 text-primary px-2 py-0.5 rounded-full">{unreadCount} New</span>
                                </div>
                            </div>

                            <div className="max-h-[400px] overflow-y-auto custom-scrollbar">
                                {notifications.length === 0 ? (
                                    <div className="p-12 text-center">
                                        <Bell className="w-10 h-10 text-slate-700 mx-auto mb-4 opacity-20" />
                                        <p className="text-xs text-slate-500 font-bold uppercase tracking-widest">No Intelligence Feed</p>
                                    </div>
                                ) : (
                                    notifications.map((notif) => {
                                        const queueTag = resolveNotificationQueueTag(notif);
                                        const severityTag = resolveNotificationSeverityTag(notif);
                                        const messageText = resolveNotificationMessage(notif);
                                        const isHeartbeatReminder = notif.type === 'TASK_HEARTBEAT' && notif.taskId;
                                        return (
                                        <div
                                            key={notif.id}
                                            onClick={() => {
                                                if (notif.taskId) {
                                                    setIsOpen(false);
                                                    navigate(`/tasks/${notif.taskId}`);
                                                }
                                            }}
                                            className={cn(
                                                "w-full p-6 border-b border-white/[0.03] transition-colors relative group text-left",
                                                !notif.isRead ? "bg-primary/[0.02]" : "opacity-60"
                                            )}
                                        >
                                            <div className="flex gap-4">
                                                <div className="mt-1">{getTypeIcon(notif.type)}</div>
                                                <div className="flex-1 space-y-1">
                                                    {queueTag && (
                                                        <div className="mb-1">
                                                            <span className={cn('inline-flex px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-[0.18em]', queueTag.className)}>
                                                                {queueTag.label}
                                                            </span>
                                                        </div>
                                                    )}
                                                    {severityTag && (
                                                        <div className="mb-1">
                                                            <span className={cn('inline-flex px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-[0.18em]', severityTag.className)}>
                                                                {severityTag.label}
                                                            </span>
                                                        </div>
                                                    )}
                                                    <p className="text-xs font-medium text-slate-200 leading-relaxed">
                                                        {messageText}
                                                    </p>
                                                    {Number(notif.dedupeCount || 1) > 1 && (
                                                        <p className="text-[10px] font-bold text-primary/80 uppercase tracking-wide">
                                                            +{Number(notif.dedupeCount) - 1} similar updates collapsed
                                                        </p>
                                                    )}
                                                    <div className="flex items-center gap-3 text-[10px] font-bold text-slate-500">
                                                        <span>{notif.createdAt ? formatDistanceToNow(new Date(notif.createdAt)) : 'just now'} ago</span>
                                                        {isHeartbeatReminder && (
                                                            <>
                                                                <button
                                                                    onClick={(event) => handleHeartbeatReminderAction(event, notif, 'snooze')}
                                                                    className="inline-flex items-center gap-1 text-primary hover:underline"
                                                                >
                                                                    <SkipForward className="w-3 h-3" />
                                                                    Skip for now
                                                                </button>
                                                                <button
                                                                    onClick={(event) => handleHeartbeatReminderAction(event, notif, 'stop')}
                                                                    className="inline-flex items-center gap-1 text-slate-400 hover:text-rose-300 hover:underline"
                                                                >
                                                                    <BellOff className="w-3 h-3" />
                                                                    Stop
                                                                </button>
                                                            </>
                                                        )}
                                                        {!notif.isRead && (
                                                            <button
                                                                onClick={(event) => {
                                                                    event.stopPropagation();
                                                                    markAsRead(notif.id);
                                                                }}
                                                                className="text-primary hover:underline"
                                                            >
                                                                Mark as read
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                        );
                                    })
                                )}
                            </div>

                            <div className="p-4 bg-white/[0.02] text-center border-t border-white/5">
                                <button className="text-[10px] font-black uppercase tracking-widest text-slate-500 hover:text-white transition-colors">
                                    View Command Log
                                </button>
                            </div>
                        </motion.div>
                    </>
                )}
            </AnimatePresence>
        </div>
    );
};

export default NotificationCenter;
