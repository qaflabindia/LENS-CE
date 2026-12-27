import { Request, Response, NextFunction } from 'express';
import { TaskService } from '../services/task.service.js';
import { AppError } from '../lib/app-error.js';
import prisma from '../lib/prisma.js';

export const getMyTasks = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, role, id: userId } = req.user!;
        const tasks = await TaskService.getTasks(orgId, role, userId, req.query);
        res.status(200).json({ status: 'success', data: tasks });
    } catch (error) {
        next(error);
    }
};

export const getTaskDetail = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, role, id: userId } = req.user!;
        const task = await TaskService.getTaskDetail(orgId, { userId, role }, req.params.id);
        res.status(200).json({ status: 'success', data: task });
    } catch (error) {
        next(error);
    }
};

export const createRequest = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, role, id: userId } = req.user!;
        if (role !== 'CLIENT' && role !== 'ADMIN' && role !== 'DOER' && role !== 'REVIEWER') {
            throw new AppError('Only Clients, Doers, Reviewers, or Admins can raise requests', 403);
        }

        const payload = { ...(req.body || {}) };
        if (role === 'DOER' || role === 'REVIEWER') {
            if (!payload.assignedTo) {
                payload.assignedTo = userId;
            }
        }

        if ((role === 'CLIENT' || role === 'ADMIN') && !payload.assignedTo) {
            throw new AppError('Assignment is mandatory', 400);
        }

        const task = await TaskService.createRequest(orgId, userId, payload);
        res.status(201).json({ status: 'success', data: task });
    } catch (error) {
        next(error);
    }
};

export const createBatchRequests = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, role, id: userId } = req.user!;
        if (role !== 'CLIENT' && role !== 'ADMIN') {
            throw new AppError('Only Clients can raise requests', 403);
        }

        const { tasks } = req.body;
        if (!Array.isArray(tasks) || tasks.length === 0) {
            throw new AppError('Tasks array is required', 400);
        }

        const createdTasks = await TaskService.createBulkRequests(orgId, userId, tasks);
        res.status(201).json({ status: 'success', data: createdTasks, count: createdTasks.length });
    } catch (error) {
        next(error);
    }
};

export const updateTaskStatus = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, role, id: userId, firstName } = req.user!;
        const { id } = req.params;
        const task = await TaskService.updateStatus(orgId, role, userId, firstName, id, req.body);
        res.status(200).json({ status: 'success', data: task });
    } catch (error: any) {
        if (error.message === 'Task not found') return next(new AppError(error.message, 404));
        next(error);
    }
};

export const batchUpdateTaskStatus = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, role, id: userId } = req.user!;
        const { ids, status } = req.body;

        if (role !== 'REVIEWER' && role !== 'ADMIN') {
            throw new AppError('Only Reviewers or Admins can batch update tasks', 403);
        }

        if (!Array.isArray(ids) || ids.length === 0) {
            throw new AppError('A non-empty array of task IDs is required', 400);
        }

        const result = await TaskService.batchUpdateStatus(orgId, userId, ids, status);
        res.status(200).json({ status: 'success', count: result.length });
    } catch (error) {
        next(error);
    }
};

export const getTeamTasks = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, role, id: userId } = req.user!;
        const tasks = await TaskService.getTeamMissions(orgId, req.params.teamId, { userId, role });
        res.status(200).json({ status: 'success', data: tasks });
    } catch (error) {
        next(error);
    }
};

export const getTeamInsights = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, role, id: userId } = req.user!;
        const raw = String(req.query.level);
        const level = (['own', 'members', 'team'].includes(raw) ? raw : 'team') as 'own' | 'members' | 'team';
        const days = Number(req.query.days) || 30;
        const data = await TaskService.getTeamInsights(orgId, { userId, role }, req.params.teamId, level, days);
        res.status(200).json({ status: 'success', data });
    } catch (error) {
        next(error);
    }
};

export const getMetrics = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, role, id: userId } = req.user!;
        const days = Number(req.query.days) || 7;
        const metrics = await TaskService.getTaskMetrics(orgId, { role, userId }, days);
        res.status(200).json({ status: 'success', data: metrics });
    } catch (error) {
        next(error);
    }
};

export const markTaskStale = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, role, id: userId } = req.user!;
        const task = await TaskService.markTaskStale(orgId, userId, role, req.params.id, req.body.reason);
        res.status(200).json({ status: 'success', data: task });
    } catch (error) {
        next(error);
    }
};

export const listAgentDelegations = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const data = await TaskService.listAgentDelegations(orgId, req.params.id);
        res.status(200).json({ status: 'success', data });
    } catch (error) {
        next(error);
    }
};

export const getTaskSequence = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role } = req.user!;
        const data = await TaskService.getTaskSequence(orgId, { userId, role }, req.params.id);
        res.status(200).json({ status: 'success', data });
    } catch (error) {
        next(error);
    }
};

export const saveTaskSequence = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role } = req.user!;
        const data = await TaskService.saveTaskSequence(orgId, { userId, role }, req.params.id, req.body);
        res.status(200).json({ status: 'success', data });
    } catch (error) {
        next(error);
    }
};

export const confirmTaskSequence = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role } = req.user!;
        const data = await TaskService.confirmTaskSequence(orgId, { userId, role }, req.params.id);
        res.status(200).json({ status: 'success', data });
    } catch (error) {
        next(error);
    }
};

export const getTaskAgentOptions = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role, firstName, lastName } = req.user!;
        const data = await TaskService.getTaskAgentOptions(
            orgId,
            { userId, role, name: [firstName, lastName].filter(Boolean).join(' ').trim() || firstName || 'Operator' },
            req.params.id,
        );
        res.status(200).json({ status: 'success', data });
    } catch (error) {
        next(error);
    }
};

export const delegateTaskToAgent = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role } = req.user!;
        const data = await TaskService.delegateTaskToAgent(
            orgId,
            { userId, role },
            req.params.id,
            req.body,
        );
        res.status(201).json({
            status: 'success',
            data: {
                delegation: data,
                agentSessionId: (data as any).metadata?.dispatch?.agentSessionId || null,
                sessionKey: (data as any).metadata?.dispatch?.sessionKey || null,
            }
        });
    } catch (error) {
        next(error);
    }
};

export const getAgentDelegationState = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const data = await TaskService.getAgentDelegationState(orgId, req.params.id, req.params.delegationId);
        res.status(200).json({ status: 'success', data });
    } catch (error) {
        next(error);
    }
};

export const controlAgentDelegation = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role } = req.user!;
        const data = await TaskService.controlAgentDelegation(
            orgId,
            { userId, role },
            req.params.id,
            req.params.delegationId,
            req.body.action,
        );
        res.status(200).json({ status: 'success', data });
    } catch (error) {
        next(error);
    }
};

export const resumeSessionFromCheckpoint = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role } = req.user!;
        const data = await TaskService.resumeSessionFromCheckpoint(
            orgId,
            { userId, role },
            req.params.id,
            req.params.delegationId,
        );
        res.status(201).json({ status: 'success', data });
    } catch (error) {
        next(error);
    }
};

export const listTaskFeedback = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role } = req.user!;
        const data = await TaskService.listTaskFeedback(orgId, { userId, role }, req.params.id);
        res.status(200).json({ status: 'success', data });
    } catch (error) {
        next(error);
    }
};

export const addTaskFeedback = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role, firstName, lastName } = req.user!;
        const data = await TaskService.addTaskFeedback(
            orgId,
            { userId, role, name: [firstName, lastName].filter(Boolean).join(' ').trim() || firstName || 'Operator' },
            req.params.id,
            req.body.message,
        );
        res.status(201).json({ status: 'success', data });
    } catch (error) {
        next(error);
    }
};

export const completeTaskStep = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role, firstName, lastName } = req.user!;
        const data = await TaskService.completeTaskStep(
            orgId,
            { userId, role, name: [firstName, lastName].filter(Boolean).join(' ').trim() || firstName || 'Operator' },
            req.params.id,
            req.params.stepExecutionId,
            req.body,
        );
        res.status(200).json({ status: 'success', data });
    } catch (error) {
        next(error);
    }
};

export const reassignTask = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role, firstName, lastName } = req.user!;
        const data = await TaskService.reassignTask(
            orgId,
            { userId, role, name: [firstName, lastName].filter(Boolean).join(' ').trim() || firstName || 'Operator' },
            req.params.id,
            req.body,
        );
        res.status(200).json({ status: 'success', data });
    } catch (error) {
        next(error);
    }
};

export const reassignReviewer = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role, firstName, lastName } = req.user!;
        const data = await TaskService.reassignReviewer(
            orgId,
            { userId, role, name: [firstName, lastName].filter(Boolean).join(' ').trim() || firstName || 'Operator' },
            req.params.id,
            req.body,
        );
        res.status(200).json({ status: 'success', data });
    } catch (error) {
        next(error);
    }
};

export const rateTask = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role } = req.user!;
        const { rating, feedback } = req.body;
        const data = await TaskService.rateTask(orgId, userId, role, req.params.id, Number(rating), feedback);
        res.status(200).json({ status: 'success', data });
    } catch (error) {
        next(error);
    }
};

export const reopenTask = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role, firstName, lastName } = req.user!;
        const data = await TaskService.reopenTask(
            orgId,
            { userId, role, name: [firstName, lastName].filter(Boolean).join(' ').trim() || firstName || 'Operator' },
            req.params.id,
            req.body,
        );
        res.status(200).json({ status: 'success', data });
    } catch (error) {
        next(error);
    }
};

export const updateTask = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { orgId, id: userId, role } = req.user!;
        const { id } = req.params;
        const { title, description, narration, scheduledDate, dueDate, standardTime, priority, type } = req.body;

        const task = await prisma.task.findFirst({ where: { id, orgId } });
        if (!task) {
            next(new AppError('Task not found', 404));
            return;
        }
        if (role !== 'ADMIN' && task.createdById !== userId) {
            next(new AppError('Only the task creator or Admin can edit Mission details', 403));
            return;
        }

        const updated = await prisma.task.update({
            where: { id },
            data: {
                ...(title !== undefined && { title }),
                ...(description !== undefined && { description }),
                ...(narration !== undefined && { narration }),
                ...(scheduledDate !== undefined && { scheduledDate: new Date(scheduledDate) }),
                ...(dueDate !== undefined && { dueDate: new Date(dueDate) }),
                ...(standardTime !== undefined && { standardTime }),
                ...(priority !== undefined && { priority }),
                ...(type !== undefined && { type }),
            },
        });
        res.status(200).json({ status: 'success', data: updated });
    } catch (error) {
        next(error);
    }
};

export const redactTask = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role } = req.user!;
        await TaskService.redactTask(orgId, userId, role, req.params.id);
        res.status(200).json({ status: 'success' });
    } catch (error) {
        next(error);
    }
};

export const setAgentAuthorityMode = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role } = req.user!;
        const { id } = req.params;
        const { mode } = req.body as { mode: string };

        if (!['SUPERVISED', 'DEFAULT', 'AUTONOMOUS'].includes(mode)) {
            return next(new AppError('Invalid authority mode. Must be SUPERVISED, DEFAULT, or AUTONOMOUS.', 400));
        }

        const task = await prisma.task.findFirst({ where: { id, orgId } });
        if (!task) return next(new AppError('Task not found', 404));

        if (role !== 'ADMIN' && task.assignedTo !== userId) {
            return next(new AppError('Only the assigned Doer or Sovereign Admin can set execution trust.', 403));
        }

        const updated = await prisma.task.update({
            where: { id },
            data: { agentAuthorityMode: mode },
            select: { id: true, agentAuthorityMode: true },
        });

        res.status(200).json({ status: 'success', data: updated });
    } catch (error) {
        next(error);
    }
};

export const setAutonomousWindow = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { orgId, id: userId, role } = req.user!;
        const { id } = req.params;
        const body = req.body as {
            offsetHours?: number | null;   // hours before dueDate to open the window
            intervalHours?: number | null; // hours between retry attempts
            maxRetries?: number | null;    // max watchdog dispatches within the window
        };

        const task = await prisma.task.findFirst({ where: { id, orgId } });
        if (!task) return next(new AppError('Task not found', 404));

        if (role !== 'ADMIN' && task.assignedTo !== userId) {
            return next(new AppError('Only the assigned Doer or Admin can configure the autonomous run window.', 403));
        }

        if (body.offsetHours !== undefined && body.offsetHours !== null) {
            if (typeof body.offsetHours !== 'number' || body.offsetHours < 1) {
                return next(new AppError('offsetHours must be a positive number.', 400));
            }
        }

        if (body.intervalHours !== undefined && body.intervalHours !== null) {
            if (typeof body.intervalHours !== 'number' || body.intervalHours < 1) {
                return next(new AppError('intervalHours must be a positive number.', 400));
            }
        }

        if (body.maxRetries !== undefined && body.maxRetries !== null) {
            if (typeof body.maxRetries !== 'number' || body.maxRetries < 1) {
                return next(new AppError('maxRetries must be a positive integer.', 400));
            }
        }

        if (body.offsetHours && body.intervalHours && body.intervalHours > body.offsetHours) {
            return next(new AppError('intervalHours cannot exceed the total run window (offsetHours).', 400));
        }

        const updated = await prisma.task.update({
            where: { id },
            data: {
                autonomousWindowOffsetHours: body.offsetHours ?? null,
                autonomousIntervalHours:     body.intervalHours ?? null,
                autonomousMaxRetries:        body.maxRetries ?? null,
            },
            select: {
                id: true,
                autonomousWindowOffsetHours: true,
                autonomousIntervalHours:     true,
                autonomousMaxRetries:        true,
            },
        });

        res.status(200).json({ status: 'success', data: updated });
    } catch (error) {
        next(error);
    }
};
