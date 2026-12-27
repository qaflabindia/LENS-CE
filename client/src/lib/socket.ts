import { io, Socket } from 'socket.io-client';

const SOCKET_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

type SocketCallback = (data: any) => void;

class SocketService {
    private socket: Socket | null = null;
    private contextKey: string | null = null;
    private registry: Map<string, Set<SocketCallback>> = new Map();

    connect(userId: string, activeOrgId: string, token?: string | null) {
        const nextContextKey = `${userId}:${activeOrgId}:${token ? token.slice(-12) : 'anonymous'}`;
        if (this.socket && this.contextKey !== nextContextKey) {
            this.disconnect();
        }

        if (!this.socket) {
            this.socket = io(SOCKET_URL, {
                withCredentials: true,
                transports: ['websocket'],
                auth: {
                    token,
                    activeOrgId,
                },
            });
            this.contextKey = nextContextKey;

            // Re-bind all registered listeners to the new socket
            for (const [event, callbacks] of this.registry.entries()) {
                for (const callback of callbacks) {
                    this.socket.on(event, callback);
                }
            }

            this.socket.on('connect', () => {
                console.log('⚡ Connected to Realtime Server');
                this.socket?.emit('join', userId);
                this.socket?.emit('joinOrganization', activeOrgId);
            });

            this.socket.on('disconnect', () => {
                console.log('❌ Disconnected from Realtime Server');
            });
        }
    }


    disconnect() {
        if (this.socket) {
            this.socket.disconnect();
            this.socket = null;
            this.contextKey = null;
        }
    }

    on(event: string, callback: SocketCallback) {
        if (!this.registry.has(event)) {
            this.registry.set(event, new Set());
        }
        this.registry.get(event)!.add(callback);

        if (this.socket) {
            this.socket.on(event, callback);
        }
    }

    off(event: string, callback?: SocketCallback) {
        if (callback) {
            const callbacks = this.registry.get(event);
            if (callbacks) {
                callbacks.delete(callback);
                if (callbacks.size === 0) {
                    this.registry.delete(event);
                }
            }
            if (this.socket) {
                this.socket.off(event, callback);
            }
        } else {
            this.registry.delete(event);
            if (this.socket) {
                this.socket.off(event);
            }
        }
    }
}

export const socketService = new SocketService();
