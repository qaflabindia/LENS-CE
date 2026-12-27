import prisma from '../lib/prisma.js';

export interface UsageMetrics {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    latencyMs: number;
    model: string;
    provider: string;
    /** Tokens written to the Anthropic prompt cache (billed at 1.25× input rate). */
    cacheCreationTokens?: number;
    /** Tokens served from the Anthropic prompt cache (billed at 0.1× input rate). */
    cacheReadTokens?: number;
}

export interface BudgetSnapshot {
    orgId: string;
    sessionKey?: string | null;
    dailyBudgetUsd: number;
    sessionBudgetUsd: number;
    dailySpendUsd: number;
    sessionSpendUsd: number;
    dailyRemainingUsd: number;
    sessionRemainingUsd: number;
    exceeded: boolean;
    nearLimit: boolean;
    reason?: string;
}

type JsonRecord = Record<string, unknown>;

/**
 * Per-model pricing in USD per token.
 * Rates source: Anthropic / OpenAI published pricing as of 2026-08.
 * Keys are normalised lowercase model IDs; partial-match fallback used for
 * versioned model names (e.g. "claude-sonnet-4-6-20250514" → "claude-sonnet-4").
 *
 * Format: [inputRatePerToken, outputRatePerToken]
 */
const MODEL_PRICING: Record<string, [number, number]> = {
    // ── Claude 5.x ───────────────────────────────────────────────────────────
    'claude-opus-5':        [ 5.0  / 1_000_000, 25.0  / 1_000_000],
    'claude-sonnet-5':      [ 2.0  / 1_000_000, 10.0  / 1_000_000],
    'claude-fable-5':       [10.0  / 1_000_000, 50.0  / 1_000_000],

    // ── Claude 4.x ───────────────────────────────────────────────────────────
    'claude-opus-4-8':      [ 5.0  / 1_000_000, 25.0  / 1_000_000],
    'claude-opus-4-7':      [ 5.0  / 1_000_000, 25.0  / 1_000_000],
    'claude-opus-4-6':      [ 5.0  / 1_000_000, 25.0  / 1_000_000],
    'claude-opus-4-5':      [ 5.0  / 1_000_000, 25.0  / 1_000_000],
    'claude-opus-4-1':      [15.0  / 1_000_000, 75.0  / 1_000_000],
    'claude-sonnet-4-6':    [ 3.0  / 1_000_000, 15.0  / 1_000_000],
    'claude-sonnet-4-5':    [ 3.0  / 1_000_000, 15.0  / 1_000_000],
    'claude-haiku-4-5':     [ 1.0  / 1_000_000,  5.0  / 1_000_000],
    'claude-opus-4':        [15.0  / 1_000_000, 75.0  / 1_000_000],
    'claude-sonnet-4':      [ 3.0  / 1_000_000, 15.0  / 1_000_000],
    'claude-haiku-4':       [ 0.80 / 1_000_000,  4.0  / 1_000_000],

    // ── Claude 3.x ───────────────────────────────────────────────────────────
    'claude-opus-3':        [15.0  / 1_000_000, 75.0  / 1_000_000],
    'claude-sonnet-3-5':    [ 3.0  / 1_000_000, 15.0  / 1_000_000],
    'claude-sonnet-3':      [ 3.0  / 1_000_000, 15.0  / 1_000_000],
    'claude-haiku-3-5':     [ 0.80 / 1_000_000,  4.0  / 1_000_000],
    'claude-haiku-3':       [ 0.25 / 1_000_000,  1.25 / 1_000_000],

    // ── OpenAI ───────────────────────────────────────────────────────────────
    'gpt-4o':               [ 2.50 / 1_000_000, 10.0  / 1_000_000],
    'gpt-4o-mini':          [ 0.15 / 1_000_000,  0.60 / 1_000_000],
    'gpt-4-turbo':          [10.0  / 1_000_000, 30.0  / 1_000_000],
    'gpt-4':                [30.0  / 1_000_000, 60.0  / 1_000_000],
    'gpt-3.5-turbo':        [ 0.50 / 1_000_000,  1.50 / 1_000_000],
    'o1':                   [15.0  / 1_000_000, 60.0  / 1_000_000],
    'o1-mini':              [ 3.0  / 1_000_000, 12.0  / 1_000_000],

    // ── Open-source / hosted ─────────────────────────────────────────────────
    'llama-3':              [ 0.50 / 1_000_000,  0.80 / 1_000_000],
    'mixtral':              [ 0.24 / 1_000_000,  0.24 / 1_000_000],
    'gemini-1.5-pro':       [ 1.25 / 1_000_000,  5.0  / 1_000_000],
    'gemini-1.5-flash':     [ 0.075 / 1_000_000, 0.30 / 1_000_000],
};

/** Conservative fallback when the model isn't in the table. */
const FALLBACK_PRICING: [number, number] = [1.0 / 1_000_000, 3.0 / 1_000_000];
const DEFAULT_DAILY_BUDGET_USD = 15;
const DEFAULT_SESSION_BUDGET_USD = 5;
const BUDGET_WARNING_RATIO = 0.8;

function positiveNumber(value: unknown, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function positiveEnvNumber(key: string, fallback: number): number {
    const raw = process.env[key];
    if (!raw) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function asRecord(value: unknown): JsonRecord {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as JsonRecord
        : {};
}

function resolveModelRates(model: string): [number, number] {
    const key = model.toLowerCase();
    // Exact match first
    if (MODEL_PRICING[key]) return MODEL_PRICING[key];
    // Partial prefix match — longest match wins
    let best: [number, number] | null = null;
    let bestLen = 0;
    for (const [prefix, rates] of Object.entries(MODEL_PRICING)) {
        if (key.startsWith(prefix) && prefix.length > bestLen) {
            best = rates;
            bestLen = prefix.length;
        }
    }
    return best ?? FALLBACK_PRICING;
}

export class ProviderUsageService {
    static async getBudgetSnapshot(orgId: string, sessionKey?: string | null): Promise<BudgetSnapshot> {
        const org = await prisma.organization.findUnique({
            where: { id: orgId },
            select: { settings: true },
        });
        const settings = asRecord(org?.settings);
        const loop = asRecord(settings.agentLoop);
        const dailyBudgetUsd = positiveNumber(
            loop.dailyBudgetUsd,
            positiveEnvNumber('AGENT_DAILY_BUDGET_USD', DEFAULT_DAILY_BUDGET_USD),
        );
        const sessionBudgetUsd = positiveNumber(
            loop.sessionBudgetUsd,
            positiveEnvNumber('AGENT_SESSION_BUDGET_USD', DEFAULT_SESSION_BUDGET_USD),
        );

        const [daily, session] = await Promise.all([
            prisma.agentRunMetrics.aggregate({
                where: {
                    orgId,
                    timestamp: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
                },
                _sum: { estimatedCost: true },
            }),
            sessionKey
                ? prisma.agentRunMetrics.aggregate({
                    where: { orgId, sessionKey },
                    _sum: { estimatedCost: true },
                })
                : Promise.resolve({ _sum: { estimatedCost: 0 } }),
        ]);

        const dailySpendUsd = daily._sum.estimatedCost || 0;
        const sessionSpendUsd = session._sum.estimatedCost || 0;
        const dailyRemainingUsd = Math.max(0, dailyBudgetUsd - dailySpendUsd);
        const sessionRemainingUsd = Math.max(0, sessionBudgetUsd - sessionSpendUsd);
        const exceeded = dailySpendUsd >= dailyBudgetUsd || sessionSpendUsd >= sessionBudgetUsd;
        const nearLimit =
            dailySpendUsd >= dailyBudgetUsd * BUDGET_WARNING_RATIO
            || sessionSpendUsd >= sessionBudgetUsd * BUDGET_WARNING_RATIO;

        return {
            orgId,
            sessionKey,
            dailyBudgetUsd,
            sessionBudgetUsd,
            dailySpendUsd,
            sessionSpendUsd,
            dailyRemainingUsd,
            sessionRemainingUsd,
            exceeded,
            nearLimit,
            ...(exceeded ? {
                reason: dailySpendUsd >= dailyBudgetUsd
                    ? `Daily agent budget exceeded: $${dailySpendUsd.toFixed(4)} / $${dailyBudgetUsd.toFixed(4)}.`
                    : `Session agent budget exceeded: $${sessionSpendUsd.toFixed(4)} / $${sessionBudgetUsd.toFixed(4)}.`,
            } : {}),
        };
    }

    static async recordUsage(
        orgId: string,
        sessionKey: string,
        metrics: UsageMetrics,
    ) {
        const cost = this.calculateEstimatedCost(metrics);
        const session = await prisma.agentSession.findUnique({
            where: { sessionKey },
            select: { personaId: true, heartbeatRunId: true },
        }).catch(() => null);

        await prisma.agentRunMetrics.create({
            data: {
                orgId,
                personaId: session?.personaId || null,
                sessionKey,
                provider: metrics.provider,
                model: metrics.model,
                promptTokens: metrics.promptTokens,
                completionTokens: metrics.completionTokens,
                totalTokens: metrics.totalTokens,
                latencyMs: metrics.latencyMs,
                estimatedCost: cost,
                cacheCreationTokens: metrics.cacheCreationTokens ?? 0,
                cacheReadTokens: metrics.cacheReadTokens ?? 0,
                timestamp: new Date(),
            },
        });

        if (session?.personaId) {
            await prisma.agentPersona.updateMany({
                where: { id: session.personaId, orgId },
                data: { spendToDate: { increment: cost } },
            });
        }

        if (session?.heartbeatRunId) {
            await prisma.agentHeartbeatRun.updateMany({
                where: { id: session.heartbeatRunId },
                data: {
                    usage: {
                        provider: metrics.provider,
                        model: metrics.model,
                        promptTokens: metrics.promptTokens,
                        completionTokens: metrics.completionTokens,
                        totalTokens: metrics.totalTokens,
                        latencyMs: metrics.latencyMs,
                    },
                    cost,
                },
            });
        }

        await this.checkBudget(orgId);
    }

    static async assertPersonaBudgetAvailable(orgId: string, personaId?: string | null) {
        if (!personaId) return;

        const persona = await prisma.agentPersona.findFirst({
            where: { id: personaId, orgId },
            select: { id: true, budgetLimit: true, spendToDate: true, status: true },
        });
        if (!persona?.budgetLimit) return;

        const result = await prisma.agentRunMetrics.aggregate({
            where: { orgId, personaId },
            _sum: { estimatedCost: true },
        });
        const spent = Math.max(result._sum.estimatedCost || 0, persona.spendToDate || 0);

        if (spent >= persona.budgetLimit) {
            await prisma.agentPersona.updateMany({
                where: { id: personaId, orgId },
                data: {
                    status: 'PAUSED',
                    pauseReason: 'BUDGET_EXCEEDED',
                    pausedAt: new Date(),
                    spendToDate: spent,
                },
            });
            throw new Error(`Persona budget exceeded: $${spent.toFixed(4)} / $${persona.budgetLimit.toFixed(4)}`);
        }
    }

    static calculateEstimatedCost(metrics: UsageMetrics): number {
        const [inputRate, outputRate] = resolveModelRates(metrics.model);
        // Standard input + output at full rate
        let cost = (metrics.promptTokens * inputRate) + (metrics.completionTokens * outputRate);
        // Cache creation costs 25% more than standard input
        if (metrics.cacheCreationTokens) {
            cost += metrics.cacheCreationTokens * inputRate * 1.25;
        }
        // Cache reads cost 10% of standard input rate (90% discount)
        if (metrics.cacheReadTokens) {
            cost += metrics.cacheReadTokens * inputRate * 0.10;
        }
        return cost;
    }

    /** Expose pricing table so the admin UI can render it. */
    static getPricingTable(): Array<{ prefix: string; inputPerMTok: number; outputPerMTok: number }> {
        return Object.entries(MODEL_PRICING).map(([prefix, [i, o]]) => ({
            prefix,
            inputPerMTok: +(i * 1_000_000).toFixed(4),
            outputPerMTok: +(o * 1_000_000).toFixed(4),
        }));
    }

    private static async checkBudget(orgId: string) {
        const snapshot = await this.getBudgetSnapshot(orgId);

        if (snapshot.exceeded) {
            console.warn(`[Budget] Org ${orgId}: ${snapshot.reason}`);
            await prisma.auditLog.create({
                data: {
                    action: 'GOVERNANCE_INTERVENTION',
                    entityType: 'ORGANIZATION',
                    entityId: orgId,
                    newValue: {
                        reason: 'DAILY_BUDGET_EXCEEDED',
                        totalCost: snapshot.dailySpendUsd,
                        limit: snapshot.dailyBudgetUsd,
                    },
                    timestamp: new Date(),
                },
            });
        }
    }
}
