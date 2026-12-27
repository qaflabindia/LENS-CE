import { Server } from 'socket.io';
import { Server as HttpServer } from 'http';
import prisma from './prisma.js';
import { verifyAccessToken } from './jwt.js';
import { isSovereignAdminIdentity, resolveEffectiveTenantContext } from './tenant-access.js';
import { NotificationService } from '../services/notification.service.js';

let io: Server;

export const initSocket = (server: HttpServer) => {
    const configuredClientOrigin = process.env.CLIENT_URL || 'http://localhost:5173';
    const allowedSocketOrigins = new Set([
        configuredClientOrigin,
        configuredClientOrigin.replace('localhost', '127.0.0.1'),
        configuredClientOrigin.replace('127.0.0.1', 'localhost'),
        'http://localhost:5174',
        'http://127.0.0.1:5174',
    ]);

    io = new Server(server, {
        cors: {
            origin: (origin, callback) => {
                if (!origin || allowedSocketOrigins.has(origin)) {
                    callback(null, true);
                } else {
                    callback(new Error('Socket CORS origin not allowed'));
                }
            },
            methods: ['GET', 'POST'],
            credentials: true
        }
    });

    io.on('connection', async (socket) => {
        console.log('⚡ Socket connected:', socket.id);

        try {
            const token = typeof socket.handshake.auth?.token === 'string'
                ? socket.handshake.auth.token
                : '';
            const requestedOrgId = typeof socket.handshake.auth?.activeOrgId === 'string'
                ? socket.handshake.auth.activeOrgId.trim()
                : null;

            if (!token) {
                throw new Error('Socket token missing');
            }

            const decoded = verifyAccessToken(token);
            const user = await prisma.user.findUnique({
                where: { id: decoded.userId },
                select: {
                    id: true,
                    orgId: true,
                    email: true,
                    role: true,
                    isActive: true,
                    emailVerified: true,
                    phoneVerified: true,
                    verificationRequired: true,
                },
            });

            if (!user || user.isActive === false) {
                throw new Error('Socket user unavailable');
            }
            if (user.verificationRequired && !user.emailVerified && !user.phoneVerified) {
                throw new Error('Socket identity verification required');
            }

            const isSovereignAdmin = isSovereignAdminIdentity(user.role, user.email);
            const tenantContext = await resolveEffectiveTenantContext({
                homeOrgId: user.orgId,
                requestedOrgId,
                isSovereignAdmin,
            });

            socket.data.userId = user.id;
            socket.data.homeOrgId = user.orgId;
            socket.data.activeOrgId = tenantContext.activeOrgId;
            socket.data.isSovereignAdmin = isSovereignAdmin;
            socket.join(`user:${user.id}`);
            socket.join(`org:${tenantContext.activeOrgId}`);
            console.log(`👤 User ${user.id} joined their private room`);
            console.log(`🏢 Socket ${socket.id} joined active tenant room: ${tenantContext.activeOrgId}`);

            // Flush any unread notifications accumulated while this user was offline.
            // Emitted directly to this socket (not the room) so other sessions aren't re-flooded.
            try {
                const pending = await NotificationService.getMyNotifications(user.id, 50);
                if (pending.length > 0) {
                    socket.emit('notification_sync', pending);
                }
            } catch {
                // Non-fatal — client will fall back to its own HTTP fetch.
            }
        } catch {
            socket.emit('auth_error', { message: 'Socket authentication failed' });
            socket.disconnect(true);
            return;
        }

        // Individual user room
        socket.on('join', (userId: string) => {
            if (userId !== socket.data.userId) {
                return;
            }
            socket.join(`user:${userId}`);
            console.log(`👤 User ${userId} joined their private room`);
        });

        // Organization-wide room for multi-tenant broadcasts
        socket.on('joinOrganization', (orgId: string) => {
            if (orgId !== socket.data.activeOrgId) {
                return;
            }
            socket.join(`org:${orgId}`);
            console.log(`🏢 Socket ${socket.id} joined organization room: ${orgId}`);
        });

        socket.on('disconnect', () => {
            console.log('❌ Socket disconnected:', socket.id);
        });
    });

    return io;
};

export const getIO = () => {
    if (!io) {
        throw new Error('Socket.io not initialized');
    }
    return io;
};

/**
 * Emit to a specific user
 */
export const emitToUser = (userId: string, event: string, data: any) => {
    if (io) {
        io.to(`user:${userId}`).emit(event, data);
    }
};

/**
 * Emit to all users in an organization
 */
export const emitToOrganization = (orgId: string, event: string, data: any) => {
    if (io) {
        io.to(`org:${orgId}`).emit(event, data);
    }
};
