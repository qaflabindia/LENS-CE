/**
 * GlobalAgentIndicator
 *
 * Renders a floating pill at the bottom-right of the screen whenever an
 * agent session is active. Listens to AGENT_SESSION WebSocket events
 * globally — mounted once in App.tsx, outside any route.
 *
 * States:
 *   - session-started → show pill with pulsing dot + task title
 *   - session-ended   → show final status, fade out after 3s
 *   - click           → navigate to /agent-command-center
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { socketService } from '../lib/socket';
import { Activity, CheckCircle2, XCircle, Loader2 } from 'lucide-react';

interface ActiveSession {
    sessionKey: string;
    taskId: string;
    agentRole: string;
    taskTitle?: string;
    status: 'RUNNING' | 'QUEUED' | 'COMPLETED' | 'FAILED';
    /** Timestamp when the session entered a terminal state (for auto-dismiss). */
    endedAt?: number;
}

const DISMISS_DELAY_MS = 4000;

const GlobalAgentIndicator: React.FC = () => {
    const navigate = useNavigate();
    const [sessions, setSessions] = useState<Map<string, ActiveSession>>(new Map());

    const handleAgentSession = useCallback((data: any) => {
        if (!data?.sessionKey) return;

        const type: string = data.type ?? data.eventType ?? '';

        setSessions((prev) => {
            const next = new Map(prev);

            if (type === 'session-started' || type === 'session-queued') {
                next.set(data.sessionKey, {
                    sessionKey: data.sessionKey,
                    taskId: data.taskId ?? '',
                    agentRole: data.agentRole ?? 'DOER',
                    taskTitle: data.taskTitle ?? data.task?.title ?? undefined,
                    status: type === 'session-queued' ? 'QUEUED' : 'RUNNING',
                });
            } else if (type === 'session-ended') {
                const existing = next.get(data.sessionKey);
                if (existing) {
                    next.set(data.sessionKey, {
                        ...existing,
                        status: data.status === 'COMPLETED' ? 'COMPLETED' : 'FAILED',
                        endedAt: Date.now(),
                    });
                }
            }

            return next;
        });
    }, []);

    // Subscribe to WebSocket events
    useEffect(() => {
        socketService.on('AGENT_SESSION', handleAgentSession);
        return () => {
            socketService.off('AGENT_SESSION', handleAgentSession);
        };
    }, [handleAgentSession]);

    // Auto-dismiss ended sessions
    useEffect(() => {
        const interval = setInterval(() => {
            setSessions((prev) => {
                const now = Date.now();
                let changed = false;
                const next = new Map(prev);
                for (const [key, s] of next) {
                    if (s.endedAt && now - s.endedAt > DISMISS_DELAY_MS) {
                        next.delete(key);
                        changed = true;
                    }
                }
                return changed ? next : prev;
            });
        }, 1000);
        return () => clearInterval(interval);
    }, []);

    const activeSessions = Array.from(sessions.values());
    if (activeSessions.length === 0) return null;

    return (
        <div
            id="global-agent-indicator"
            style={{
                position: 'fixed',
                bottom: 24,
                right: 24,
                zIndex: 9999,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                maxHeight: '40vh',
                overflowY: 'auto',
                pointerEvents: 'auto',
            }}
        >
            {activeSessions.map((session) => (
                <button
                    key={session.sessionKey}
                    onClick={() => navigate('/agent-command-center')}
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '10px 16px',
                        borderRadius: 16,
                        border: '1px solid',
                        borderColor:
                            session.status === 'COMPLETED' ? 'rgba(52, 211, 153, 0.25)' :
                            session.status === 'FAILED' ? 'rgba(251, 113, 133, 0.25)' :
                            'rgba(129, 140, 248, 0.25)',
                        background:
                            session.status === 'COMPLETED' ? 'rgba(6, 78, 59, 0.85)' :
                            session.status === 'FAILED' ? 'rgba(76, 5, 25, 0.85)' :
                            'rgba(30, 27, 75, 0.92)',
                        color: '#e2e8f0',
                        fontSize: 12,
                        fontWeight: 700,
                        letterSpacing: '0.04em',
                        cursor: 'pointer',
                        backdropFilter: 'blur(16px)',
                        boxShadow: '0 8px 32px rgba(0, 0, 0, 0.4)',
                        transition: 'all 0.3s ease',
                        opacity: session.endedAt ? 0.7 : 1,
                        animation: !session.endedAt ? 'agentPillSlideIn 0.3s ease-out' : undefined,
                        textAlign: 'left',
                        minWidth: 220,
                        maxWidth: 360,
                    }}
                >
                    {/* Status indicator */}
                    {session.status === 'COMPLETED' ? (
                        <CheckCircle2 style={{ width: 16, height: 16, color: '#34d399', flexShrink: 0 }} />
                    ) : session.status === 'FAILED' ? (
                        <XCircle style={{ width: 16, height: 16, color: '#fb7185', flexShrink: 0 }} />
                    ) : session.status === 'QUEUED' ? (
                        <Loader2 style={{ width: 16, height: 16, color: '#818cf8', flexShrink: 0, animation: 'spin 1.5s linear infinite' }} />
                    ) : (
                        <span style={{ position: 'relative', display: 'flex', width: 16, height: 16, flexShrink: 0 }}>
                            <span
                                style={{
                                    position: 'absolute',
                                    inset: 2,
                                    borderRadius: '50%',
                                    backgroundColor: '#818cf8',
                                    animation: 'agentPulse 1.5s ease-in-out infinite',
                                }}
                            />
                            <Activity style={{ position: 'relative', width: 16, height: 16, color: '#818cf8' }} />
                        </span>
                    )}

                    {/* Label */}
                    <div style={{ flex: 1, overflow: 'hidden' }}>
                        <div style={{
                            fontSize: 9,
                            fontWeight: 900,
                            textTransform: 'uppercase',
                            letterSpacing: '0.16em',
                            color:
                                session.status === 'COMPLETED' ? '#6ee7b7' :
                                session.status === 'FAILED' ? '#fda4af' :
                                '#a5b4fc',
                            marginBottom: 2,
                        }}>
                            {session.agentRole} · {session.status}
                        </div>
                        <div style={{
                            fontSize: 11,
                            color: '#cbd5e1',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                        }}>
                            {session.taskTitle || session.taskId.slice(0, 12)}
                        </div>
                    </div>
                </button>
            ))}

            {/* Keyframe animations injected once */}
            <style>{`
                @keyframes agentPulse {
                    0%, 100% { opacity: 0.3; transform: scale(1); }
                    50% { opacity: 0.8; transform: scale(1.3); }
                }
                @keyframes agentPillSlideIn {
                    from { opacity: 0; transform: translateY(16px); }
                    to { opacity: 1; transform: translateY(0); }
                }
                @keyframes spin {
                    from { transform: rotate(0deg); }
                    to { transform: rotate(360deg); }
                }
            `}</style>
        </div>
    );
};

export default GlobalAgentIndicator;
