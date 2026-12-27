import { Request, Response, NextFunction } from 'express';
import { cpus } from 'os';
import { AdminProviderService } from '../services/admin-provider.service.js';
import { ForensicReportService } from '../services/forensic-report.service.js';
import { AppError } from '../lib/app-error.js';
import { AGENT_PROVIDER_CATALOG } from '../agents/constants.js';
import { QueueService, MAX_WORKER_CONCURRENCY } from '../services/queue.service.js';
import { invalidateProviderCache } from '../agents/memory/index.js';
import {
    invalidateCompressionCache,
    SUPPORTED_COMPRESSORS,
    DEFAULT_COMPRESSION_SETTINGS,
} from '../agents/context/compression.service.js';
import { TenantSecretVaultService } from '../services/tenant-secret-vault.service.js';
import { ProviderUsageService } from '../services/provider-usage.service.js';
import prisma from '../lib/prisma.js';

// Fields treated as secrets across memory provider and compression configs.
// Stored in the vault instead of plain Organization.settings.
const SECRET_CONFIG_FIELDS = new Set(['apiKey', 'openaiApiKey', 'auxApiKey']);
const MASKED = '••••';

function memoryVaultKey(provider: string, field: string) {
    return `MEMORY_${provider.toUpperCase()}_${field}`;
}
function compressionVaultKey(compressor: string, field: string) {
    return `COMPRESSION_${compressor.toUpperCase()}_${field}`;
}

const SUPPORTED_MEMORY_PROVIDERS = ['lens', 'honcho', 'hindsight', 'mem0', 'graphiti', 'langraph', 'llamaindex', 'kuzu', 'qdrant'] as const;

const providerService = new AdminProviderService();

export const getAgentProviderMetadata = (_req: Request, res: Response): void => {
    res.status(200).json({
        status: 'success',
        data: AGENT_PROVIDER_CATALOG,
    });
};

export const getAgentProviders = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, isSovereignAdmin } = req.user!;
        const platformScope = isSovereignAdmin && req.query.scope === 'platform';
        const providers = await providerService.listProviders(orgId, platformScope);

        res.status(200).json({
            status: 'success',
            scope: platformScope ? 'platform' : 'org',
            data: providers
        });
    } catch (error) {
        next(error);
    }
};

export const upsertAgentProvider = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId } = req.user!;
        const { providerKey, model, enabled, settings, secretReference, secretValue } = req.body;

        if (!providerKey || !model) {
            throw new AppError('providerKey and model are required', 400);
        }

        const config = await providerService.upsertProvider(orgId, userId, {
            providerKey,
            model,
            enabled,
            settings,
            secretReference,
            secretValue
        });

        res.status(200).json({
            status: 'success',
            data: config
        });
    } catch (error) {
        next(error);
    }
};

export const deleteAgentProvider = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const { providerKey } = req.params;

        await providerService.deleteProvider(orgId, providerKey);

        res.status(204).send();
    } catch (error) {
        next(error);
    }
};

// ── Agent Loop Settings ───────────────────────────────────────────────────────

export const getAgentLoopSettings = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const org = await prisma.organization.findUnique({
            where: { id: req.user!.orgId },
            select: { settings: true },
        });
        const loop = ((org?.settings as any)?.agentLoop ?? {}) as Record<string, unknown>;
        const cpuCount = cpus().length;

        res.json({
            data: {
                enabled:         typeof loop.enabled         === 'boolean' ? loop.enabled         : true,
                autoDelegate:    typeof loop.autoDelegate     === 'boolean' ? loop.autoDelegate     : false,
                maxReworkCycles: typeof loop.maxReworkCycles  === 'number'  ? loop.maxReworkCycles  : 3,
                dailyBudgetUsd:  typeof loop.dailyBudgetUsd   === 'number'  ? loop.dailyBudgetUsd   : 15,
                sessionBudgetUsd: typeof loop.sessionBudgetUsd === 'number' ? loop.sessionBudgetUsd : 5,
                workerConcurrency: typeof loop.workerConcurrency === 'number'
                    ? loop.workerConcurrency
                    : QueueService.getConcurrency(),
                maxToolTurns: typeof loop.maxToolTurns === 'number' ? loop.maxToolTurns : 0,
            },
            systemInfo: { cpuCount, maxWorkers: MAX_WORKER_CONCURRENCY },
        });
    } catch (err) { next(err); }
};

export const updateAgentLoopSettings = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { enabled, autoDelegate, maxReworkCycles, workerConcurrency, dailyBudgetUsd, sessionBudgetUsd, maxToolTurns } = req.body;

        if (autoDelegate !== undefined && typeof autoDelegate !== 'boolean') {
            throw new AppError('autoDelegate must be a boolean', 400);
        }
        if (maxReworkCycles !== undefined && (typeof maxReworkCycles !== 'number' || maxReworkCycles < 1 || maxReworkCycles > 20)) {
            throw new AppError('maxReworkCycles must be a number between 1 and 20', 400);
        }
        if (workerConcurrency !== undefined && (typeof workerConcurrency !== 'number' || workerConcurrency < 1)) {
            throw new AppError('workerConcurrency must be a positive number', 400);
        }
        if (dailyBudgetUsd !== undefined && (typeof dailyBudgetUsd !== 'number' || dailyBudgetUsd <= 0 || dailyBudgetUsd > 1000)) {
            throw new AppError('dailyBudgetUsd must be a number between 0 and 1000', 400);
        }
        if (sessionBudgetUsd !== undefined && (typeof sessionBudgetUsd !== 'number' || sessionBudgetUsd <= 0 || sessionBudgetUsd > 1000)) {
            throw new AppError('sessionBudgetUsd must be a number between 0 and 1000', 400);
        }
        if (maxToolTurns !== undefined && (typeof maxToolTurns !== 'number' || !Number.isInteger(maxToolTurns) || maxToolTurns < 0 || maxToolTurns > 100)) {
            throw new AppError('maxToolTurns must be an integer between 0 and 100 (0 = use role defaults)', 400);
        }

        const clampedConcurrency = workerConcurrency !== undefined
            ? Math.max(1, Math.min(workerConcurrency, MAX_WORKER_CONCURRENCY))
            : undefined;

        const org = await prisma.organization.findUnique({
            where: { id: req.user!.orgId },
            select: { settings: true },
        });
        const existing = (org?.settings as any) ?? {};
        const existingLoop = (existing.agentLoop ?? {}) as Record<string, unknown>;

        const newLoop = {
            ...existingLoop,
            ...(enabled         !== undefined && { enabled }),
            ...(autoDelegate    !== undefined && { autoDelegate }),
            ...(maxReworkCycles !== undefined && { maxReworkCycles }),
            ...(dailyBudgetUsd  !== undefined && { dailyBudgetUsd }),
            ...(sessionBudgetUsd !== undefined && { sessionBudgetUsd }),
            ...(clampedConcurrency !== undefined && { workerConcurrency: clampedConcurrency }),
            ...(maxToolTurns      !== undefined && { maxToolTurns }),
        };

        const orgId = req.user!.orgId;
        await prisma.organization.update({
            where: { id: orgId },
            data: { settings: { ...existing, agentLoop: newLoop } },
        });

        // Invalidate all per-org caches so new settings take effect immediately
        // without a server restart. Memory and compression caches already do this
        // in their own handlers — budget/concurrency settings need it too.
        invalidateProviderCache(orgId);
        invalidateCompressionCache(orgId);

        if (clampedConcurrency !== undefined) {
            await QueueService.setConcurrency(clampedConcurrency);
        }

        res.json({
            data: newLoop,
            applied: { workerConcurrency: clampedConcurrency ?? QueueService.getConcurrency() },
        });
    } catch (err) { next(err); }
};

// ── Memory Provider Settings ──────────────────────────────────────────────────

export const getMemorySettings = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const org = await prisma.organization.findUnique({
            where: { id: req.user!.orgId },
            select: { settings: true },
        });
        const s = (org?.settings as any) ?? {};
        const provider: string = s.memoryProvider ?? 'lens';
        const plainConfig = (s.memoryProviderConfig ?? {}) as Record<string, string>;
        const secretFields = (s.memoryProviderSecretFields ?? []) as string[];

        // Mask secret fields — return placeholder so the UI knows a value is set
        const maskedConfig = { ...plainConfig };
        for (const field of secretFields) {
            maskedConfig[field] = MASKED;
        }

        res.json({
            data: { memoryProvider: provider, memoryProviderConfig: maskedConfig },
            supportedProviders: SUPPORTED_MEMORY_PROVIDERS,
        });
    } catch (err) { next(err); }
};

export const updateMemorySettings = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId } = req.user!;
        const { memoryProvider, memoryProviderConfig } = req.body;

        if (memoryProvider && !SUPPORTED_MEMORY_PROVIDERS.includes(memoryProvider)) {
            throw new AppError(`Unsupported memory provider "${memoryProvider}". Supported: ${SUPPORTED_MEMORY_PROVIDERS.join(', ')}`, 400);
        }

        const org = await prisma.organization.findUnique({
            where: { id: orgId },
            select: { settings: true },
        });
        const existing = (org?.settings as any) ?? {};
        const resolvedProvider: string = memoryProvider ?? existing.memoryProvider ?? 'lens';
        const existingSecretFields = (existing.memoryProviderSecretFields ?? []) as string[];

        let newSecretFields = [...existingSecretFields];
        let plainConfig = (existing.memoryProviderConfig ?? {}) as Record<string, string>;

        if (memoryProviderConfig !== undefined) {
            const vault = new TenantSecretVaultService();
            plainConfig = {};

            for (const [field, value] of Object.entries(memoryProviderConfig as Record<string, string>)) {
                if (SECRET_CONFIG_FIELDS.has(field)) {
                    if (value && value !== MASKED) {
                        await vault.upsertSecret(orgId, memoryVaultKey(resolvedProvider, field), value, userId);
                    }
                    if (!newSecretFields.includes(field)) newSecretFields.push(field);
                } else {
                    plainConfig[field] = value;
                }
            }
        }

        const updated = await prisma.organization.update({
            where: { id: orgId },
            data: {
                settings: {
                    ...existing,
                    ...(memoryProvider !== undefined && { memoryProvider }),
                    memoryProviderConfig: plainConfig,
                    memoryProviderSecretFields: newSecretFields,
                },
            },
            select: { settings: true },
        });

        invalidateProviderCache(orgId);

        const s = (updated.settings as any) ?? {};
        const maskedConfig = { ...(s.memoryProviderConfig ?? {}) };
        for (const field of (s.memoryProviderSecretFields ?? []) as string[]) {
            maskedConfig[field] = MASKED;
        }
        res.json({
            data: {
                memoryProvider: s.memoryProvider ?? 'lens',
                memoryProviderConfig: maskedConfig,
            },
        });
    } catch (err) { next(err); }
};

// ── Context Compression Settings ─────────────────────────────────────────────

export const getCompressionSettings = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const org = await prisma.organization.findUnique({
            where: { id: req.user!.orgId },
            select: { settings: true },
        });
        const s = (org?.settings as any)?.contextCompression ?? {};
        const plainConfig = (s.config ?? {}) as Record<string, string>;
        const secretFields = (s.secretFields ?? []) as string[];

        const maskedConfig = { ...plainConfig };
        for (const field of secretFields) {
            maskedConfig[field] = MASKED;
        }

        res.json({
            data: {
                compressor: SUPPORTED_COMPRESSORS.includes(s.compressor)
                    ? s.compressor
                    : DEFAULT_COMPRESSION_SETTINGS.compressor,
                threshold: typeof s.threshold === 'number'
                    ? s.threshold
                    : DEFAULT_COMPRESSION_SETTINGS.threshold,
                config: maskedConfig,
            },
            supportedCompressors: SUPPORTED_COMPRESSORS,
        });
    } catch (err) { next(err); }
};

export const updateCompressionSettings = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId } = req.user!;
        const { compressor, threshold, config } = req.body;

        if (compressor !== undefined && !SUPPORTED_COMPRESSORS.includes(compressor)) {
            throw new AppError(
                `Unsupported compressor "${compressor}". Supported: ${SUPPORTED_COMPRESSORS.join(', ')}`,
                400,
            );
        }
        if (threshold !== undefined && (typeof threshold !== 'number' || threshold <= 0 || threshold > 1)) {
            throw new AppError('threshold must be a number between 0 and 1', 400);
        }

        const org = await prisma.organization.findUnique({
            where: { id: orgId },
            select: { settings: true },
        });
        const existing = (org?.settings as any) ?? {};
        const existingCompression = (existing.contextCompression ?? {}) as Record<string, unknown>;
        const resolvedCompressor: string = compressor ?? existingCompression.compressor ?? 'none';
        const existingSecretFields = (existingCompression.secretFields ?? []) as string[];

        let newSecretFields = [...existingSecretFields];
        let plainConfig = (existingCompression.config ?? {}) as Record<string, string>;

        if (config !== undefined) {
            const vault = new TenantSecretVaultService();
            plainConfig = {};

            for (const [field, value] of Object.entries(config as Record<string, string>)) {
                if (SECRET_CONFIG_FIELDS.has(field)) {
                    if (value && value !== MASKED) {
                        await vault.upsertSecret(orgId, compressionVaultKey(resolvedCompressor, field), value, userId);
                    }
                    if (!newSecretFields.includes(field)) newSecretFields.push(field);
                } else {
                    plainConfig[field] = value;
                }
            }
        }

        const newCompression = {
            ...existingCompression,
            ...(compressor !== undefined && { compressor }),
            ...(threshold !== undefined && { threshold }),
            config: plainConfig,
            secretFields: newSecretFields,
        };

        const updated = await prisma.organization.update({
            where: { id: orgId },
            data: { settings: { ...existing, contextCompression: newCompression } },
            select: { settings: true },
        });

        invalidateCompressionCache(orgId);

        const s = (updated.settings as any)?.contextCompression ?? {};
        const maskedConfig = { ...(s.config ?? {}) };
        for (const field of (s.secretFields ?? []) as string[]) {
            maskedConfig[field] = MASKED;
        }
        res.json({
            data: {
                compressor: s.compressor ?? DEFAULT_COMPRESSION_SETTINGS.compressor,
                threshold: s.threshold ?? DEFAULT_COMPRESSION_SETTINGS.threshold,
                config: maskedConfig,
            },
        });
    } catch (err) { next(err); }
};

export const exportTaskCertificate = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const { taskId } = req.params;

        const certificate = await ForensicReportService.generateTaskCertificate(orgId, taskId);

        res.status(200).json({
            status: 'success',
            data: certificate
        });
    } catch (error) {
        next(error);
    }
};

export const reconstructTaskFromLedger = async (req: Request, res: Response) => {
    try {
        const { taskId } = req.params;
        const { LedgerReconstructionService } = await import('../services/ledger-reconstruction.service.js');
        await LedgerReconstructionService.reconstructTask(taskId);
        res.status(200).json({
            ok: true,
            message: `Task ${taskId} reconstructed successfully from GASTI ledger.`
        });
    } catch (err: any) {
        console.error('❌ Reconstruction Failed:', err);
        res.status(500).json({ ok: false, error: err.message });
    }
};

// ── Usage Analytics ───────────────────────────────────────────────────────────

export const getUsageAnalytics = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, isSovereignAdmin } = req.user!;
        const { from, to, days = '7' } = req.query as Record<string, string>;
        const platformScope = isSovereignAdmin && req.query.scope === 'platform';

        const fromDate = from ? new Date(from) : new Date(Date.now() - Number(days) * 24 * 60 * 60 * 1000);
        const toDate   = to ? new Date(to) : new Date();
        const orgFilter = platformScope ? {} : { orgId };

        const [totals, byModel, byDay, byOrg, pricingTable] = await Promise.all([
            // Aggregate totals
            prisma.agentRunMetrics.aggregate({
                where: { ...orgFilter, timestamp: { gte: fromDate, lte: toDate } },
                _sum:   { promptTokens: true, completionTokens: true, totalTokens: true, estimatedCost: true, latencyMs: true },
                _count: { id: true },
            }),

            // Group by model
            prisma.agentRunMetrics.groupBy({
                by: ['model', 'provider'],
                where: { ...orgFilter, timestamp: { gte: fromDate, lte: toDate } },
                _sum:   { promptTokens: true, completionTokens: true, totalTokens: true, estimatedCost: true },
                _count: { id: true },
                orderBy: { _sum: { estimatedCost: 'desc' } },
            }),

            // Group by day (raw query for SQLite/Postgres date trunc)
            platformScope
                ? prisma.$queryRaw`
                    SELECT
                        DATE(timestamp) AS day,
                        SUM("promptTokens")     AS "promptTokens",
                        SUM("completionTokens") AS "completionTokens",
                        SUM("totalTokens")      AS "totalTokens",
                        SUM("estimatedCost")    AS "estimatedCost",
                        COUNT(*)                AS runs
                    FROM agent_run_metrics
                    WHERE timestamp >= ${fromDate}
                      AND timestamp <= ${toDate}
                    GROUP BY DATE(timestamp)
                    ORDER BY day ASC
                `
                : prisma.$queryRaw`
                    SELECT
                        DATE(timestamp) AS day,
                        SUM("promptTokens")     AS "promptTokens",
                        SUM("completionTokens") AS "completionTokens",
                        SUM("totalTokens")      AS "totalTokens",
                        SUM("estimatedCost")    AS "estimatedCost",
                        COUNT(*)                AS runs
                    FROM agent_run_metrics
                    WHERE "orgId" = ${orgId}
                      AND timestamp >= ${fromDate}
                      AND timestamp <= ${toDate}
                    GROUP BY DATE(timestamp)
                    ORDER BY day ASC
                `,

            // Group by org (only meaningful in platform scope)
            platformScope
                ? prisma.agentRunMetrics.groupBy({
                    by: ['orgId'],
                    where: { timestamp: { gte: fromDate, lte: toDate } },
                    _sum:   { promptTokens: true, completionTokens: true, totalTokens: true, estimatedCost: true },
                    _count: { id: true },
                    orderBy: { _sum: { estimatedCost: 'desc' } },
                })
                : Promise.resolve([]),

            Promise.resolve(ProviderUsageService.getPricingTable()),
        ]);

        const orgNames = platformScope
            ? new Map((await prisma.organization.findMany({
                where: { id: { in: byOrg.map((r: any) => r.orgId) } },
                select: { id: true, name: true },
            })).map((o) => [o.id, o.name]))
            : new Map<string, string>();

        res.json({
            status: 'success',
            scope: platformScope ? 'platform' : 'org',
            data: {
                range: { from: fromDate, to: toDate },
                totals: {
                    runs:             totals._count.id,
                    promptTokens:     totals._sum.promptTokens    || 0,
                    completionTokens: totals._sum.completionTokens || 0,
                    totalTokens:      totals._sum.totalTokens      || 0,
                    estimatedCost:    totals._sum.estimatedCost    || 0,
                    avgLatencyMs:     totals._count.id > 0
                        ? Math.round((totals._sum.latencyMs || 0) / totals._count.id)
                        : 0,
                },
                byModel: byModel.map((r: any) => ({
                    model:            r.model,
                    provider:         r.provider,
                    runs:             r._count.id,
                    promptTokens:     r._sum.promptTokens    || 0,
                    completionTokens: r._sum.completionTokens || 0,
                    totalTokens:      r._sum.totalTokens      || 0,
                    estimatedCost:    r._sum.estimatedCost    || 0,
                })),
                byDay: (byDay as any[]).map((r) => ({
                    day:              r.day,
                    promptTokens:     Number(r.promptTokens     ?? 0),
                    completionTokens: Number(r.completionTokens ?? 0),
                    totalTokens:      Number(r.totalTokens      ?? 0),
                    estimatedCost:    Number(r.estimatedCost    ?? 0),
                    runs:             Number(r.runs             ?? 0),
                })),
                byOrg: (byOrg as any[]).map((r) => ({
                    orgId:            r.orgId,
                    orgName:          orgNames.get(r.orgId) || r.orgId,
                    runs:             r._count.id,
                    promptTokens:     r._sum.promptTokens    || 0,
                    completionTokens: r._sum.completionTokens || 0,
                    totalTokens:      r._sum.totalTokens      || 0,
                    estimatedCost:    r._sum.estimatedCost    || 0,
                })),
                pricingTable,
            },
        });
    } catch (err) {
        next(err);
    }
};

export const getSessionRunMetrics = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const { sessionKey } = req.params;

        const metrics = await prisma.agentRunMetrics.findMany({
            where: { orgId, sessionKey },
            orderBy: { timestamp: 'asc' },
        });

        const totals = metrics.reduce(
            (acc: any, m: any) => ({
                runs:             acc.runs + 1,
                promptTokens:     acc.promptTokens     + m.promptTokens,
                completionTokens: acc.completionTokens + m.completionTokens,
                totalTokens:      acc.totalTokens      + m.totalTokens,
                estimatedCost:    acc.estimatedCost    + m.estimatedCost,
                totalLatencyMs:   acc.totalLatencyMs   + m.latencyMs,
            }),
            { runs: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCost: 0, totalLatencyMs: 0 },
        );

        res.json({
            status: 'success',
            data: { sessionKey, totals, turns: metrics },
        });
    } catch (err) {
        next(err);
    }
};

// ── Evidence Records ──────────────────────────────────────────────────────────

export const getEvidenceRecords = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, isSovereignAdmin } = req.user!;
        const { taskId, from, to, limit = '50', offset = '0' } = req.query as Record<string, string>;
        const platformScope = isSovereignAdmin && req.query.scope === 'platform';

        const fromDate = from ? new Date(from) : undefined;
        const toDate   = to   ? new Date(to)   : undefined;

        // Cast eventType to any: VISUAL_EVIDENCE_SUBMITTED was added via migration
        // after the Prisma client was generated; the enum will be in sync after
        // the next `prisma generate`.
        //
        // NOTE for whoever migrates this call site to withTenantTransaction as
        // part of enabling DB-level RLS (see prisma/rls-policies.sql): this
        // joins agentEvent -> agentSession -> task, so once `tasks` has RLS
        // enabled, that join becomes subject to it too. A Sovereign Admin's
        // explicit ?scope=platform request must wrap this query in
        // tenant-context.ts's withPlatformScope, or it will be silently
        // clamped down to just their own org.
        const events = await prisma.agentEvent.findMany({
            where: {
                eventType: 'VISUAL_EVIDENCE_SUBMITTED',
                agentSession: {
                    task: {
                        ...(platformScope ? {} : { orgId }),
                        ...(taskId ? { id: taskId } : {}),
                    },
                },
                ...(fromDate || toDate ? { timestamp: {
                    ...(fromDate ? { gte: fromDate } : {}),
                    ...(toDate   ? { lte: toDate   } : {}),
                }} : {}),
            },
            include: {
                agentSession: {
                    select: {
                        sessionKey: true,
                        agentRole: true,
                        task: { select: { id: true, title: true, orgId: true } },
                    },
                },
            },
            orderBy: { timestamp: 'desc' },
            take: Math.min(Number(limit), 200),
            skip: Number(offset),
        });

        const records = events.map((e: any) => {
            const p = e.payload as Record<string, unknown> | null;
            return {
                id:           e.id,
                orgId:        e.agentSession?.task?.orgId,
                taskId:       e.agentSession?.task?.id,
                taskTitle:    e.agentSession?.task?.title,
                sessionKey:   e.agentSession?.sessionKey,
                agentRole:    e.agentSession?.agentRole,
                imageUrl:     p?.imageUrl,
                description:  p?.description,
                hash:         p?.hash,
                credential:   p?.credential,
                timestamp:    e.timestamp,
            };
        });

        res.json({
            status: 'success',
            scope: platformScope ? 'platform' : 'org',
            data: { records, total: records.length },
        });
    } catch (err) {
        next(err);
    }
};
