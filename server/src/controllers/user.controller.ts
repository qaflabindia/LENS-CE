import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { UserService } from '../services/user.service.js';
import { TaskService } from '../services/task.service.js';
import { ImportService } from '../services/import.service.js';
import { VerificationService } from '../services/verification.service.js';
import { AppError } from '../lib/app-error.js';
import prisma from '../lib/prisma.js';
import { getHubEntitlement } from '../services/hub-entitlement.service.js';

const userUpdateSchema = z.object({
    firstName: z.string().trim().min(1).optional(),
    lastName: z.string().trim().min(1).optional(),
    email: z.string().trim().email().transform(value => value.toLowerCase()).optional(),
    role: z.enum(['CLIENT', 'DOER', 'REVIEWER', 'ADMIN']).optional(),
    phone: z.string().trim().transform(value => value || null).nullable().optional(),
    password: z.string().min(1).optional(),
    emailVerified: z.boolean().optional(),
    phoneVerified: z.boolean().optional(),
    verificationRequired: z.boolean().optional(),
    isActive: z.boolean().optional(),
    teamMappings: z.array(z.object({
        teamId: z.string().trim().min(1),
        isReviewer: z.boolean(),
    }).strict()).optional(),
    projectIds: z.array(z.string().trim().min(1)).optional(),
    holidaySetId: z.string().trim().nullable().optional(),
}).strict().superRefine((value, context) => {
    if (Object.keys(value).length === 0) {
        context.addIssue({ code: 'custom', message: 'At least one user field is required' });
    }
    const teamIds = value.teamMappings?.map(mapping => mapping.teamId) ?? [];
    if (new Set(teamIds).size !== teamIds.length) {
        context.addIssue({ code: 'custom', message: 'Cluster mappings must be unique', path: ['teamMappings'] });
    }
    if (value.projectIds && new Set(value.projectIds).size !== value.projectIds.length) {
        context.addIssue({ code: 'custom', message: 'Project mappings must be unique', path: ['projectIds'] });
    }
});

/** Strip passwordHash from user response objects */
function sanitize(user: any) {
    if (!user) return user;
    const safe = { ...user };
    delete safe.passwordHash;
    return safe;
}

export const getMe = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const user = await UserService.getUserById(req.user!.id);
        if (!user) {
            return next(new AppError('User not found', 404));
        }
        res.status(200).json({ status: 'success', data: sanitize(user) });
    } catch (error) {
        next(error);
    }
};

export const heartbeat = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        await prisma.user.update({
            where: { id: req.user!.id },
            data: { lastSeenAt: new Date() },
        });
        res.status(200).json({ status: 'success' });
    } catch (error) {
        next(error);
    }
};

export const getAllUsers = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const requester = req.user!;
        const users = await UserService.getAllUsers(requester.orgId);

        res.status(200).json({
            status: 'success',
            results: users.length,
            data: users.map(sanitize)
        });
    } catch (error) {
        next(error);
    }
};

export const getUser = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const requester = req.user!;
        const user = await UserService.getUserById(req.params.id);

        if (!user) {
            return next(new AppError('No user found with that ID', 404));
        }

        if (user.orgId !== requester.orgId) {
            return next(new AppError('You do not have permission to view this user', 403));
        }

        res.status(200).json({ status: 'success', data: sanitize(user) });
    } catch (error) {
        next(error);
    }
};

export const createUser = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const requester = req.user!;
        const { email, password, firstName, lastName, role, phone, teamMappings, projectIds, emailVerified, phoneVerified, verificationRequired, holidaySetId } = req.body;

        if (!email || !password || !firstName || !lastName || !role) {
            return next(new AppError('email, password, firstName, lastName, and role are required', 400));
        }

        const orgId = requester.orgId;
        const isAgentEmail = String(email).startsWith('agent-');
        if (!isAgentEmail) {
            const [entitlement, count] = await Promise.all([
                getHubEntitlement(orgId),
                prisma.user.count({
                    where: { orgId, isActive: true, email: { not: { startsWith: 'agent-' } } },
                }),
            ]);
            if (count >= entitlement.seatLimit) {
                const err = new AppError(
                    `This Hub has reached its member limit (${entitlement.seatLimit}). Purchase additional seats to add more members.`,
                    402,
                );
                (err as any).requiresUpgrade = true;
                (err as any).currentCount = count;
                (err as any).limit = entitlement.seatLimit;
                return next(err);
            }
        }

        const user = await UserService.createUser(requester.orgId, {
            email, password, firstName, lastName, role, phone, teamMappings, projectIds, emailVerified, phoneVerified, verificationRequired, holidaySetId
        });

        // Fire-and-forget: email failure must not fail user creation
        if (user && !user.emailVerified) {
            VerificationService.initiateEmailVerification(user.id, email).catch(() => {});
        }

        res.status(201).json({ status: 'success', data: sanitize(user) });
    } catch (error) {
        next(error);
    }
};

export const updateUser = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const requester = req.user!;
        const targetUser = await UserService.getUserById(req.params.id);

        if (!targetUser) {
            next(new AppError('No user found with that ID', 404));
            return;
        }

        if (targetUser.orgId !== requester.orgId) {
            next(new AppError('You do not have permission to update this user', 403));
            return;
        }

        const parsed = userUpdateSchema.safeParse(req.body);
        if (!parsed.success) {
            next(new AppError(parsed.error.issues[0]?.message ?? 'Invalid user update', 400));
            return;
        }

        const updatedUser = await UserService.updateUser(req.params.id, requester.orgId, parsed.data);
        res.status(200).json({ status: 'success', data: sanitize(updatedUser) });
    } catch (error) {
        next(error);
    }
};

export const deleteUser = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const requester = req.user!;
        const targetUser = await UserService.getUserById(req.params.id);

        if (!targetUser) {
            return next(new AppError('No user found with that ID', 404));
        }

        if (targetUser.orgId !== requester.orgId) {
            return next(new AppError('You do not have permission to delete this user', 403));
        }

        const result = await UserService.deleteUser(req.params.id);

        // Mark-stale-on-offboard: optionally stale the deactivated user's open
        // Missions in one action (admin only), reusing the full markTaskStale logic.
        const staleOnExit = req.query.staleMissions === 'true' || req.body?.staleMissions === true;
        let staled = 0;
        if (staleOnExit && requester.role === 'ADMIN') {
            const reason = typeof req.body?.staleReason === 'string' ? req.body.staleReason : 'User deactivated';
            for (const m of result.openMissions) {
                try {
                    await TaskService.markTaskStale(requester.orgId, requester.id, requester.role, m.id, reason);
                    staled++;
                } catch { /* already stale / gone — skip */ }
            }
        }

        res.status(200).json({ status: 'success', data: { deactivated: true, openMissions: result.openMissions, staled } });
    } catch (error) {
        next(error);
    }
};

export const batchCreateUsers = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const { users } = req.body as {
            users: Array<{
                email: string;
                password: string;
                firstName: string;
                lastName: string;
                role: string;
                teamMappings?: { teamId: string; isReviewer: boolean }[];
                projectIds?: string[];
            }>;
        };

        if (!Array.isArray(users) || users.length === 0) {
            return next(new AppError('users array is required and must not be empty', 400));
        }
        if (users.length > 100) {
            return next(new AppError('Batch size may not exceed 100 users', 400));
        }

        const results: { email: string; status: 'created' | 'failed'; error?: string }[] = [];

        for (const u of users) {
            if (!u.email || !u.password || !u.firstName || !u.lastName || !u.role) {
                results.push({ email: u.email ?? '(missing)', status: 'failed', error: 'Missing required fields' });
                continue;
            }
            try {
                await UserService.createUser(orgId, {
                    email: u.email,
                    password: u.password,
                    firstName: u.firstName,
                    lastName: u.lastName,
                    role: u.role as any,
                    teamMappings: u.teamMappings,
                    projectIds: u.projectIds,
                });
                results.push({ email: u.email, status: 'created' });
            } catch (err: any) {
                results.push({ email: u.email, status: 'failed', error: err.message ?? 'Unknown error' });
            }
        }

        const created = results.filter(r => r.status === 'created').length;
        const failed  = results.filter(r => r.status === 'failed').length;
        res.status(207).json({ status: 'success', data: { created, failed, results } });
    } catch (error) {
        next(error);
    }
};

export const importUsers = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        if (!req.file) {
            return next(new AppError('No file uploaded', 400));
        }
        const summary = await ImportService.importUsersFromBuffer(orgId, req.file.buffer);
        res.status(200).json({ status: 'success', data: summary });
    } catch (error) {
        next(error);
    }
};
