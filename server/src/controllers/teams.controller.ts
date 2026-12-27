import { Request, Response, NextFunction } from 'express';
import { TeamService } from '../services/team.service.js';
import { TaskService } from '../services/task.service.js';
import { AppError } from '../lib/app-error.js';

export const getTeams = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const teams = await TeamService.getTeams(orgId);
        res.status(200).json({ status: 'success', data: teams });
    } catch (error) {
        next(error);
    }
};

export const getMyTeams = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId } = req.user!;
        const teams = await TeamService.getUserTeams(orgId, userId);
        res.status(200).json({ status: 'success', data: teams });
    } catch (error) {
        next(error);
    }
};

export const createTeam = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, role } = req.user!;
        if (role !== 'ADMIN' && role !== 'SOVEREIGN_ADMIN') {
            throw new AppError('Only Admins can create clusters', 403);
        }
        const team = await TeamService.createTeam(orgId, req.user!.id, req.body);
        res.status(201).json({ status: 'success', data: team });
    } catch (error) {
        next(error);
    }
};

export const getTeamDetails = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const { id } = req.params;
        const team = await TeamService.getTeamDetails(id, orgId);
        if (!team) throw new AppError('Cluster not found', 404);
        res.status(200).json({ status: 'success', data: team });
    } catch (error) {
        next(error);
    }
};

export const addMember = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { role, orgId } = req.user!;
        if (role !== 'ADMIN' && role !== 'SOVEREIGN_ADMIN') throw new AppError('Only Admins can manage Cluster members', 403);
        const { teamId, userId, isReviewer, allocationPct } = req.body;
        const member = await TeamService.addMember(orgId, teamId, userId, req.user!.id, isReviewer, allocationPct);
        res.status(200).json({ status: 'success', data: member });
    } catch (error) {
        next(error);
    }
};

export const removeMember = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { role, id: performerId, orgId } = req.user!;
        if (role !== 'ADMIN' && role !== 'SOVEREIGN_ADMIN') throw new AppError('Only Admins can manage Cluster members', 403);
        const { teamId, userId: memberId } = req.params;
        const result = await TeamService.removeMember(orgId, teamId, memberId, performerId);

        // Mark-stale-on-exit: when requested (admin only), stale the exiting member's
        // open Missions in one action — reusing the full markTaskStale logic.
        const staleOnExit = req.query.staleMissions === 'true' || req.body?.staleMissions === true;
        let staled = 0;
        if (staleOnExit && (role === 'ADMIN' || role === 'SOVEREIGN_ADMIN')) {
            const reason = typeof req.body?.staleReason === 'string' ? req.body.staleReason : 'Member exited the cluster';
            for (const m of result.openMissions) {
                try {
                    await TaskService.markTaskStale(orgId, performerId, role, m.id, reason);
                    staled++;
                } catch { /* already stale / gone — skip */ }
            }
        }

        res.status(200).json({ status: 'success', data: { ...result, staled } });
    } catch (error) {
        next(error);
    }
};

export const updateTeam = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, role } = req.user!;
        const { id } = req.params;

        if (role !== 'ADMIN' && role !== 'SOVEREIGN_ADMIN') {
            throw new AppError('Only Admins can update clusters', 403);
        }

        const team = await TeamService.updateTeam(id, orgId, req.user!.id, req.body);
        res.status(200).json({ status: 'success', data: team });
    } catch (error) {
        next(error);
    }
};

export const deleteTeam = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, role } = req.user!;
        const { id } = req.params;

        if (role !== 'ADMIN' && role !== 'SOVEREIGN_ADMIN') {
            throw new AppError('Only Admins can decommission clusters', 403);
        }

        await TeamService.deleteTeam(id, orgId, req.user!.id);
        res.status(204).json({ status: 'success', data: null });
    } catch (error) {
        next(error);
    }
};
