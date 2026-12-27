/**
 * AgentCronService
 *
 * Manages org-level cron jobs that trigger AI agent runs on a schedule.
 * Each enabled cron job is registered with BullMQ as a repeating job
 * (JobScheduler). When the job fires, a new ADHOC Task is created and the
 * agent is dispatched through the standard orchestrator pipeline.
 *
 * Persistence: job definitions live in `agent_cron_jobs` (Postgres).
 * Scheduling:  repeat patterns live in Redis via BullMQ JobScheduler.
 * Recovery:    `loadFromDatabase()` re-registers all enabled jobs on startup.
 */

import { randomUUID } from 'node:crypto';
import type { Queue } from 'bullmq';
import prisma from '../lib/prisma.js';
import type { AgentRole } from '@prisma/client';

// cron-parser is a transitive dep of bullmq — available without explicit install
import parseCron from 'cron-parser';

const CRON_JOB_NAME = 'agent-cron';
const SCHEDULER_KEY_PREFIX = 'cron:';

// Thin interface — only what AgentCronService needs from the orchestrator
interface CronOrchestrator {
    dispatch(
        task: { id: string; orgId: string; title: string; description?: string | null; type: string; priority: string; assignedTo?: string | null },
        agentUserId: string,
        agentRole: AgentRole,
        context?: { prompt?: string | null },
    ): Promise<unknown>;
}

export class AgentCronService {
    private static queue: Queue;
    private static orchestrator: CronOrchestrator;

    static initialize(queue: Queue, orchestrator: CronOrchestrator) {
        this.queue = queue;
        this.orchestrator = orchestrator;
    }

    // ── Bootstrap ─────────────────────────────────────────────────────────────

    static async loadFromDatabase(): Promise<number> {
        const jobs = await prisma.agentCronJob.findMany({ where: { enabled: true } });
        let registered = 0;
        for (const job of jobs) {
            try {
                await this.registerInQueue(job.id, job.cronExpr, job.timezone ?? undefined);
                registered++;
            } catch (err) {
                console.error(`[AgentCron] Failed to register job "${job.name}" (${job.id}):`, err);
            }
        }
        console.log(`[AgentCron] Registered ${registered}/${jobs.length} cron jobs from DB.`);
        return registered;
    }

    // ── CRUD ──────────────────────────────────────────────────────────────────

    static async create(orgId: string, createdById: string, data: {
        projectId: string;
        agentUserId: string;
        name: string;
        description?: string;
        cronExpr: string;
        timezone?: string;
        agentRole?: AgentRole;
        prompt: string;
        providerKey?: string;
        model?: string;
    }) {
        validateCronExpr(data.cronExpr);

        const job = await prisma.agentCronJob.create({
            data: {
                orgId,
                projectId: data.projectId,
                agentUserId: data.agentUserId,
                name: data.name,
                description: data.description,
                cronExpr: data.cronExpr,
                timezone: data.timezone,
                enabled: true,
                agentRole: data.agentRole ?? 'DOER',
                prompt: data.prompt,
                providerKey: data.providerKey,
                model: data.model,
                nextRunAt: computeNextRun(data.cronExpr, data.timezone),
                createdById,
            },
        });

        await this.registerInQueue(job.id, job.cronExpr, job.timezone ?? undefined);
        return job;
    }

    static async list(orgId: string) {
        return prisma.agentCronJob.findMany({
            where: { orgId },
            orderBy: { createdAt: 'desc' },
        });
    }

    static async get(id: string, orgId: string) {
        return prisma.agentCronJob.findFirst({ where: { id, orgId } });
    }

    static async update(id: string, orgId: string, data: {
        name?: string;
        description?: string;
        cronExpr?: string;
        timezone?: string;
        enabled?: boolean;
        agentRole?: AgentRole;
        prompt?: string;
        providerKey?: string;
        model?: string;
    }) {
        if (data.cronExpr) validateCronExpr(data.cronExpr);

        const existing = await prisma.agentCronJob.findFirstOrThrow({ where: { id, orgId } });

        const updated = await prisma.agentCronJob.update({
            where: { id },
            data: {
                ...data,
                nextRunAt: data.cronExpr
                    ? computeNextRun(data.cronExpr, data.timezone ?? existing.timezone ?? undefined)
                    : undefined,
                updatedAt: new Date(),
            },
        });

        // Re-sync BullMQ scheduler
        if (updated.enabled) {
            await this.registerInQueue(id, updated.cronExpr, updated.timezone ?? undefined);
        } else {
            await this.removeFromQueue(id);
        }

        return updated;
    }

    static async delete(id: string, orgId: string) {
        await prisma.agentCronJob.findFirstOrThrow({ where: { id, orgId } });
        await this.removeFromQueue(id);
        await prisma.agentCronJob.delete({ where: { id } });
    }

    // ── Manual trigger ────────────────────────────────────────────────────────

    static async trigger(id: string, orgId: string) {
        const job = await prisma.agentCronJob.findFirstOrThrow({ where: { id, orgId } });
        // Add a one-off (non-repeating) job immediately
        await this.queue.add(CRON_JOB_NAME, { cronJobId: job.id }, { jobId: `trigger:${id}:${Date.now()}` });
        return job;
    }

    // ── Execution (called by BullMQ worker) ───────────────────────────────────

    static async executeRun(cronJobId: string): Promise<void> {
        const cronJob = await prisma.agentCronJob.findUnique({ where: { id: cronJobId } });
        if (!cronJob) {
            console.warn(`[AgentCron] Job ${cronJobId} not found — skipping.`);
            return;
        }
        if (!cronJob.enabled) {
            console.log(`[AgentCron] Job "${cronJob.name}" is disabled — skipping.`);
            return;
        }

        const taskId = randomUUID();
        const now = new Date();

        // Create an ADHOC task to anchor the agent session
        const task = await prisma.task.create({
            data: {
                id: taskId,
                orgId: cronJob.orgId,
                projectId: cronJob.projectId,
                assignedTo: cronJob.agentUserId,
                title: `[Cron] ${cronJob.name}`,
                description: cronJob.description ?? null,
                type: 'ADHOC',
                status: 'PENDING',
                priority: 'MEDIUM',
                scheduledDate: now,
            },
        });

        // Update run metadata before dispatch so it's visible even if dispatch fails
        await prisma.agentCronJob.update({
            where: { id: cronJobId },
            data: {
                lastRunAt: now,
                runCount: { increment: 1 },
                nextRunAt: computeNextRun(cronJob.cronExpr, cronJob.timezone ?? undefined),
                lastStatus: 'RUNNING',
                lastError: null,
            },
        });

        try {
            await this.orchestrator.dispatch(
                task,
                cronJob.agentUserId,
                cronJob.agentRole,
                { prompt: cronJob.prompt },
            );

            await prisma.agentCronJob.update({
                where: { id: cronJobId },
                data: { lastStatus: 'DISPATCHED' },
            });
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            console.error(`[AgentCron] Dispatch failed for job "${cronJob.name}":`, err);
            await prisma.agentCronJob.update({
                where: { id: cronJobId },
                data: { lastStatus: 'FAILED', lastError: message },
            });
        }
    }

    // ── BullMQ helpers ────────────────────────────────────────────────────────

    private static async registerInQueue(id: string, cronExpr: string, tz?: string) {
        await this.queue.upsertJobScheduler(
            `${SCHEDULER_KEY_PREFIX}${id}`,
            { pattern: cronExpr, ...(tz ? { tz } : {}) },
            { name: CRON_JOB_NAME, data: { cronJobId: id } },
        );
    }

    private static async removeFromQueue(id: string) {
        await this.queue.removeJobScheduler(`${SCHEDULER_KEY_PREFIX}${id}`).catch(() => {});
    }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function validateCronExpr(expr: string) {
    try {
        parseCron.parseExpression(expr);
    } catch {
        throw new Error(`Invalid cron expression: "${expr}"`);
    }
}

function computeNextRun(cronExpr: string, tz?: string): Date | null {
    try {
        const interval = parseCron.parseExpression(cronExpr, { tz });
        return interval.next().toDate();
    } catch {
        return null;
    }
}
