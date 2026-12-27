import { Request, Response, NextFunction } from 'express';
import { AgentSessionService } from '../services/agent-session.service.js';
import { governanceContextFromRequest } from '../lib/governance-context.js';
import { AppError } from '../lib/app-error.js';

export const getCommandCenterIndex = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role } = req.user!;
        const index = await AgentSessionService.getCommandCenterIndex(orgId, { userId, role }, req.query);
        res.status(200).json({ status: 'success', data: index });
    } catch (error) {
        next(error);
    }
};

export const listSessions = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const sessions = await AgentSessionService.listSessions(orgId, req.query);
        res.status(200).json({ status: 'success', data: sessions });
    } catch (error) {
        next(error);
    }
};

export const getSessionDetail = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const session = await AgentSessionService.getSessionDetail(orgId, req.params.id);
        res.status(200).json({ status: 'success', data: session });
    } catch (error) {
        next(error);
    }
};

export const getSessionEvents = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const events = await AgentSessionService.getSessionEvents(orgId, req.params.id);
        res.status(200).json({ status: 'success', data: events });
    } catch (error) {
        next(error);
    }
};

export const cancelSession = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role } = req.user!;
        const { reason, checkpointId, taskId } = req.body;
        const checkpointExpectation = checkpointId === undefined && taskId === undefined
            ? undefined
            : {
                checkpointId: requiredString(checkpointId, 'checkpointId'),
                taskId: requiredString(taskId, 'taskId'),
            };
        if (checkpointExpectation) {
            await AgentSessionService.assertCanReviewCheckpoint(orgId, req.params.id, { userId, role });
        } else {
            await AgentSessionService.assertCanOperateSession(orgId, req.params.id, { userId, role });
        }
        const result = await AgentSessionService.cancelSession(
            orgId,
            req.params.id,
            userId,
            reason,
            governanceContextFromRequest(req),
            checkpointExpectation,
        );
        res.status(200).json({ status: 'success', data: result });
    } catch (error) {
        next(error);
    }
};

export const sendOperatorMessage = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role } = req.user!;
        const { message } = req.body;
        await AgentSessionService.assertCanOperateSession(orgId, req.params.id, { userId, role });
        const result = await AgentSessionService.sendOperatorMessage(orgId, req.params.id, userId, message, governanceContextFromRequest(req));
        res.status(200).json({ status: 'success', data: result });
    } catch (error) {
        next(error);
    }
};

export const approveCheckpoint = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role } = req.user!;
        const checkpointId = requiredString(req.body.checkpointId, 'checkpointId');
        const taskId = requiredString(req.body.taskId, 'taskId');
        await AgentSessionService.assertCanReviewCheckpoint(orgId, req.params.id, { userId, role });
        const result = await AgentSessionService.approveCheckpoint(
            orgId,
            req.params.id,
            userId,
            governanceContextFromRequest(req),
            { checkpointId, taskId },
        );
        res.status(200).json({ status: 'success', data: result });
    } catch (error) {
        next(error);
    }
};

function requiredString(value: unknown, field: string): string {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new AppError(`${field} is required`, 400);
    }
    return value.trim();
}

export const retrySession = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId, role } = req.user!;
        await AgentSessionService.assertCanOperateSession(orgId, req.params.id, { userId, role });
        const result = await AgentSessionService.retrySession(orgId, req.params.id, userId);
        res.status(200).json({ status: 'success', data: result });
    } catch (error) {
        next(error);
    }
};

export const getSessionTrust = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const trust = await AgentSessionService.getSessionTrust(orgId, req.params.id);
        res.status(200).json({ status: 'success', data: trust });
    } catch (error) {
        next(error);
    }
};

export const getSessionTurns = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const turns = await AgentSessionService.getSessionTurns(orgId, req.params.id);
        res.status(200).json({ status: 'success', data: turns });
    } catch (error) {
        next(error);
    }
};
