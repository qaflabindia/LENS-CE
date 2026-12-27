import type { AgentRole } from '../agents/types.js';
import type { Priority, TaskType } from '@prisma/client';
import { Request, Response, NextFunction } from 'express';
import { AppError } from '../lib/app-error.js';
import { ExecutionPolicyService, type ExecutionPolicyProfileInput } from '../services/execution-policy.service.js';
import { PolicyCatalogService } from '../services/policy-catalog.service.js';
import { AuditService } from '../services/audit.service.js';

const AGENT_ROLES = new Set<AgentRole>(['RECEIVER', 'DOER', 'REVIEWER']);
const TASK_TYPES = new Set(['SLA', 'ADHOC', 'PROJECT', 'CALL', 'MEETING', 'TRAINING', 'DOWNTIME']);
const PRIORITIES = new Set(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

function executionPolicyInput(value: unknown): ExecutionPolicyProfileInput {
    const body = value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const agentRole = typeof body.agentRole === 'string' ? body.agentRole as AgentRole : 'DOER';
    const taskType = typeof body.taskType === 'string' && body.taskType ? body.taskType : null;
    const priority = typeof body.priority === 'string' && body.priority ? body.priority : null;
    if (!name) throw new AppError('Policy name is required.', 400);
    if (!AGENT_ROLES.has(agentRole)) throw new AppError('Invalid agent role.', 400);
    if (taskType && !TASK_TYPES.has(taskType)) throw new AppError('Invalid task type.', 400);
    if (priority && !PRIORITIES.has(priority)) throw new AppError('Invalid priority.', 400);
    return {
        name,
        agentRole,
        taskType: taskType as TaskType | null,
        priority: priority as Priority | null,
        isActive: typeof body.isActive === 'boolean' ? body.isActive : true,
        isDefault: typeof body.isDefault === 'boolean' ? body.isDefault : false,
        rationale: typeof body.rationale === 'string' ? body.rationale : null,
        settings: ExecutionPolicyService.normalizeSettings(body.settings),
    };
}

export async function listPolicies(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
        const profiles = await ExecutionPolicyService.list(req.user!.orgId);
        res.json({
            status: 'success',
            meta: {
                platformProtectionEnabled: true,
                platformProtectionCanBeDisabled: false,
            },
            data: profiles.map((profile) => ({
                ...profile,
                settings: ExecutionPolicyService.normalizeSettings(profile.allowedPolicyPresets),
                mandatoryInvariants: {
                    inputImmutability: true,
                    denyInputOverwrite: true,
                    restoreOnMutation: true,
                    verifyHashesAtCompletion: true,
                },
            })),
        });
    } catch (error: unknown) {
        next(error);
    }
}

export async function listPolicyCatalog(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
        res.json({ status: 'success', data: await PolicyCatalogService.listBuiltInFamilies() });
    } catch (error: unknown) {
        next(error);
    }
}

export async function getPolicyDocument(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
        res.json({ status: 'success', data: await PolicyCatalogService.getBuiltInDocument(req.params.id) });
    } catch (error: unknown) {
        next(new AppError(error instanceof Error ? error.message : 'Failed to read built-in policy document.', 404));
    }
}

export async function updatePolicyDocument(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
        const markdown = typeof req.body?.markdown === 'string' ? req.body.markdown : '';
        if (!markdown.trim()) throw new AppError('Policy Markdown is required.', 400);
        const previous = await PolicyCatalogService.getBuiltInDocument(req.params.id);
        const document = await PolicyCatalogService.updateBuiltInDocument(req.params.id, markdown);
        await AuditService.log({
            userId: req.user!.id,
            action: 'BUILT_IN_POLICY_DOCUMENT_UPDATED',
            entityType: 'POLICY_DOCUMENT',
            entityId: document.id,
            oldValue: { version: previous.version, markdown: previous.markdown },
            newValue: { version: document.version, markdown: document.markdown },
        });
        res.json({ status: 'success', data: document });
    } catch (error: unknown) {
        next(error instanceof AppError ? error : new AppError(error instanceof Error ? error.message : 'Failed to update built-in policy document.', 400));
    }
}

export async function createPolicy(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
        const input = executionPolicyInput(req.body);
        const profile = await ExecutionPolicyService.create(req.user!.orgId, req.user!.id, input);
        res.status(201).json({ status: 'success', data: profile });
    } catch (error: unknown) {
        next(error instanceof AppError ? error : new AppError(error instanceof Error ? error.message : 'Failed to create runtime policy.', 400));
    }
}

export async function updatePolicy(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
        const input = executionPolicyInput(req.body);
        const profile = await ExecutionPolicyService.update(req.user!.orgId, req.params.id, input);
        res.json({ status: 'success', data: profile });
    } catch (error: unknown) {
        next(error instanceof AppError ? error : new AppError(error instanceof Error ? error.message : 'Failed to update runtime policy.', 400));
    }
}

export async function deactivatePolicy(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
        const profile = await ExecutionPolicyService.deactivate(req.user!.orgId, req.params.id);
        res.json({ status: 'success', data: profile });
    } catch (error: unknown) {
        next(new AppError(error instanceof Error ? error.message : 'Failed to deactivate runtime policy.', 400));
    }
}
