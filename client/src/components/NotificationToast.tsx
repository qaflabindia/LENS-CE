import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Bell, MessageSquare, X, Volume2, VolumeX } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { socketService } from '../lib/socket';
import { useAuthStore } from '../store/authStore';
import { useNotificationSound } from '../hooks/useNotificationSound';
import {
    buildNotificationKey,
    resolveNotificationMessage,
    resolveNotificationQueueTag,
    resolveNotificationSeverity,
} from '../lib/notificationIntelligence';

interface Notification {
    id: string;
    message: string;
    type: string;
    taskId?: string | null;
    marker?: string | null;
    messageClean?: string;
    dedupeCount?: number;
    intelligence?: {
        severity?: string;
        intent?: string;
        score?: number;
        actionUrl?: string | null;
    };
}

const NotificationToast: React.FC = () => {
    const navigate = useNavigate();
    const { user, token, activeOrgId } = useAuthStore();
    const userId = user?.id;
    const userOrgId = user?.orgId;
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const { isMuted, toggleMute, play } = useNotificationSound();

    useEffect(() => {
        const currentOrgId = activeOrgId || userOrgId || null;
        if (userId && currentOrgId) {
            socketService.connect(userId, currentOrgId, token);

            const handleNotification = (data: any) => {
                const newNotif: Notification = {
                    id: data.id || Date.now().toString(),
                    message: data.message,
                    type: data.type,
                    taskId: data.taskId || null,
                    marker: data.marker || null,
                    messageClean: data.messageClean || null,
                    intelligence: data.intelligence || null,
                };

                play();

                setNotifications((prev) => {
                    const incomingKey = buildNotificationKey(newNotif);
                    const existingIndex = prev.findIndex((entry) => buildNotificationKey(entry) === incomingKey);
                    if (existingIndex === -1) return [newNotif, ...prev].slice(0, 3);

                    const current = prev[existingIndex];
                    const merged = {
                        ...current,
                        ...newNotif,
                        dedupeCount: Math.max(1, Number(current?.dedupeCount || 1) + 1),
                    };
                    const next = [...prev];
                    next.splice(existingIndex, 1);
                    next.unshift(merged);
                    return next.slice(0, 3);
                });

                // Auto-remove after 5s
                const notificationKey = buildNotificationKey(newNotif);
                setTimeout(() => {
                    setNotifications((prev) => prev.filter((n) => buildNotificationKey(n) !== notificationKey));
                }, 5000);
            };
            socketService.on('notification', handleNotification);

            return () => {
                socketService.off('notification', handleNotification);
            };
        }

        return undefined;
    }, [userId, userOrgId, activeOrgId, token, play]);

    const removeNotification = (id: string) => {
        setNotifications(prev => prev.filter(n => n.id !== id));
    };

    const handleNotificationClick = (notif: Notification) => {
        if (notif.type === 'chat_mention' && notif.taskId) {
            navigate(`/tasks/${notif.taskId}?openChat=1`);
            removeNotification(notif.id);
        }
    };

    const getSeverityBarClass = (notification: Notification) => {
        const severity = resolveNotificationSeverity(notification);
        if (severity === 'critical') return 'bg-rose-400';
        if (severity === 'high') return 'bg-amber-400';
        return 'bg-primary';
    };

    return (
        <div className="fixed bottom-8 right-8 z-[200] flex flex-col items-end gap-4 w-96">
            <AnimatePresence>
                {notifications.map((notif) => {
                    const queueTag = resolveNotificationQueueTag(notif);
                    const messageText = resolveNotificationMessage(notif);
                    return (
                        <motion.div
                            key={notif.id}
                            initial={{ opacity: 0, x: 50, scale: 0.9 }}
                            animate={{ opacity: 1, x: 0, scale: 1 }}
                            exit={{ opacity: 0, x: 20, scale: 0.95 }}
                            onClick={() => handleNotificationClick(notif)}
                            className={`glass-card bg-[#030612]/80 backdrop-blur-2xl border-white/10 p-6 flex items-start gap-4 shadow-[0_20px_50px_rgba(0,0,0,0.5)] group relative overflow-hidden w-full${notif.type === 'chat_mention' && notif.taskId ? ' cursor-pointer hover:border-primary/30' : ''}`}
                        >
                            <div className={`absolute top-0 left-0 w-1 h-full ${getSeverityBarClass(notif)}`} />

                            <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                                {notif.type === 'chat_mention'
                                    ? <MessageSquare className="w-5 h-5 text-primary" />
                                    : <Bell className="w-5 h-5 text-primary" />
                                }
                            </div>

                            <div className="flex-1 min-w-0">
                                <div className="text-[10px] font-black text-primary uppercase tracking-[0.2em] mb-1">
                                    {notif.type === 'chat_mention' ? 'Mentioned You' : 'Intelligence Alert'}
                                </div>
                                {queueTag && (
                                    <div className="mb-2">
                                        <span className={`inline-flex px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-[0.18em] ${queueTag.className}`}>
                                            {queueTag.label}
                                        </span>
                                    </div>
                                )}
                                <p className="text-sm font-medium text-slate-200 line-clamp-2">{messageText}</p>
                                {Number(notif.dedupeCount || 1) > 1 && (
                                    <p className="text-[10px] font-bold text-primary/80 uppercase tracking-wide mt-1">
                                        +{Number(notif.dedupeCount) - 1} similar alerts
                                    </p>
                                )}
                            </div>

                            <button
                                onClick={() => removeNotification(notif.id)}
                                className="p-1 hover:bg-white/5 rounded-lg text-slate-500 hover:text-white transition-colors"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </motion.div>
                    );
                })}
            </AnimatePresence>

            {/* Mute toggle — only visible while toasts are showing */}
            <AnimatePresence>
                {notifications.length > 0 && (
                    <motion.button
                        key="mute-toggle"
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.8 }}
                        onClick={toggleMute}
                        title={isMuted ? 'Unmute notification sounds' : 'Mute notification sounds'}
                        whileTap={{ scale: 0.9 }}
                        className={`
                            p-2 rounded-xl border transition-all duration-200 select-none
                            ${isMuted
                                ? 'bg-white/5 border-white/10 text-slate-500 hover:text-slate-300 hover:border-white/20'
                                : 'bg-primary/10 border-primary/20 text-primary hover:bg-primary/20'
                            }
                        `}
                    >
                        {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    </motion.button>
                )}
            </AnimatePresence>
        </div>
    );
};

export default NotificationToast;
