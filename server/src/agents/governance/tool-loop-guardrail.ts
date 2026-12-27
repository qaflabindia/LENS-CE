/**
 * ToolLoopGuardrail
 *
 * Stateful per-run guard that detects three failure patterns and halts
 * the loop before they cause runaway execution:
 *
 *   1. Repeated failures  — the same capability fails N times in a row.
 *      Reset counter on any success for that capability.
 *
 *   2. No-progress calls  — the same capability is called with identical
 *      inputs M times within one run, regardless of success/failure.
 *      Indicates the agent is stuck in an idempotent loop.
 *
 *   3. Oscillation        — the last 2×W tool calls form a repeating
 *      W-length sequence (e.g. A→B→A→B with W=2). Catches cross-capability
 *      loops that neither check 1 nor 2 would detect.
 *
 *   4. No-progress results — an idempotent (read-only) capability returns the
 *      same result R times in a row, even when the inputs differ. Catches a
 *      model "fishing" with varied params that all yield the identical answer,
 *      which check 2 (identical inputs) misses.
 *
 * The loop creates one instance per run and calls observe() after every
 * tool execution.
 *
 * Per mode (guardrailConfigForAuthorityMode): where a person directs the work,
 * a threshold first warns, as guidance added to the tool result, and halts
 * WARN_GRACE_CALLS later. Where nobody is watching (Autonomous, auto-pilot), a
 * runaway loop stops tool use at once instead of trying new strategies.
 */

import { createHash } from 'node:crypto';
import type { AuthorityMode } from './authority-mode.js';

export interface GuardrailDecision {
    halt: boolean;
    reason?: string;
    code?: string;
    /** Guidance for the model when a threshold is reached but the profile warns first. */
    warning?: string;
    /** End tool use now rather than trying another strategy. */
    stop?: boolean;
}

/** Further hits allowed after a warning before a warn-first profile halts. */
export const WARN_GRACE_CALLS = 2;

const RUNAWAY_LOOP_CODES = new Set(['GUARDRAIL_OSCILLATION', 'GUARDRAIL_NO_PROGRESS', 'GUARDRAIL_NO_PROGRESS_RESULT']);

export interface ToolLoopGuardrailConfig {
    /** Max consecutive failures for a single capability before halting. Default 3. */
    maxConsecutiveFailures?: number;
    /** Max identical (same name + same input) calls in a run before halting. Default 3. */
    maxIdenticalCalls?: number;
    /**
     * Window size for oscillation detection. Halts when the last 2×W calls
     * form a repeating W-length sequence. Default 4.
     */
    oscillationWindowSize?: number;
    /**
     * Max consecutive identical results from an idempotent capability before
     * halting, regardless of whether the inputs varied. Default 3.
     */
    maxIdenticalResults?: number;
    /** Warn at each threshold and halt WARN_GRACE_CALLS later. Default false. */
    warnFirst?: boolean;
    /** A runaway loop (oscillation or no progress) stops tool use instead of evolving strategy. Default false. */
    hardStopRunawayLoops?: boolean;
}

export function guardrailConfigForAuthorityMode(mode: AuthorityMode): ToolLoopGuardrailConfig {
    return mode === 'AUTONOMOUS' ? { hardStopRunawayLoops: true } : { warnFirst: true };
}

/** Optional metadata about a single tool execution, used for richer detection. */
export interface ToolObservation {
    /** Serialized result content; enables the no-progress-results check. */
    resultContent?: string;
    /** True when the capability is read-only (idempotent and non-mutating). */
    idempotent?: boolean;
}

interface CapabilityRecord {
    consecutiveFailures: number;
    signatureCounts: Map<string, number>;
    lastResultHash: string | null;
    resultRepeatCount: number;
}

interface RecentCall {
    trackingName: string;
    signature: string;
}

export class ToolLoopGuardrail {
    private readonly maxConsecutiveFailures: number;
    private readonly maxIdenticalCalls: number;
    private readonly oscillationWindowSize: number;
    private readonly maxIdenticalResults: number;
    private readonly warnFirst: boolean;
    private readonly hardStopRunawayLoops: boolean;
    private oscillationDetections = 0;
    private readonly state: Map<string, CapabilityRecord> = new Map();
    private readonly recentCalls: RecentCall[] = [];

    constructor(config: ToolLoopGuardrailConfig = {}) {
        this.maxConsecutiveFailures = config.maxConsecutiveFailures ?? 3;
        this.maxIdenticalCalls = config.maxIdenticalCalls ?? 3;
        this.oscillationWindowSize = config.oscillationWindowSize ?? 4;
        this.maxIdenticalResults = config.maxIdenticalResults ?? 3;
        this.warnFirst = config.warnFirst ?? false;
        this.hardStopRunawayLoops = config.hardStopRunawayLoops ?? false;
    }

    /**
     * Record one tool execution and return a halt decision.
     *
     * @param toolName    The capability name that was called.
     * @param input       The raw input passed to the capability.
     * @param failed      Whether the capability returned an error result.
     * @param observation Optional result metadata for the no-progress-results check.
     */
    observe(
        toolName: string,
        input: Record<string, unknown>,
        failed: boolean,
        observation?: ToolObservation,
    ): GuardrailDecision {
        let trackingName = toolName;
        if (toolName === 'call_mcp_tool' && typeof input.tool === 'string') {
            trackingName = `call_mcp_tool:${input.tool}`;
        }

        const record = this.getOrCreate(trackingName);
        const sig = signature(input);
        const findings: GuardrailDecision[] = [];

        // ── Oscillation check (cross-capability) ─────────────────────────────
        this.recentCalls.push({ trackingName, signature: sig });
        const W = this.oscillationWindowSize;
        if (this.recentCalls.length >= W * 2) {
            const window = this.recentCalls.slice(-W * 2);
            const firstHalf = window.slice(0, W);
            const secondHalf = window.slice(W);
            if (firstHalf.map(callKey).join(',') === secondHalf.map(callKey).join(',')) {
                this.oscillationDetections++;
                findings.push(this.escalate(this.oscillationDetections, 1, {
                    reason: `Oscillation detected: tool sequence [${firstHalf.map((call) => call.trackingName).join(',')}] repeated twice with the same inputs — agent is cycling without progress.`,
                    code: 'GUARDRAIL_OSCILLATION',
                }));
            }
        }

        // ── No-progress check ────────────────────────────────────────────────
        const sigCount = (record.signatureCounts.get(sig) ?? 0) + 1;
        record.signatureCounts.set(sig, sigCount);
        const identicalCalls = () => this.escalate(sigCount, this.maxIdenticalCalls, {
            reason: `Capability "${trackingName}" called ${sigCount} times with identical inputs — agent is not making progress.`,
            code: 'GUARDRAIL_NO_PROGRESS',
        });

        // ── Repeated failure check ───────────────────────────────────────────
        if (failed) {
            record.consecutiveFailures++;
            record.lastResultHash = null;
            record.resultRepeatCount = 0;
            findings.push(this.escalate(record.consecutiveFailures, this.maxConsecutiveFailures, {
                reason: `Capability "${trackingName}" failed ${record.consecutiveFailures} times in a row.`,
                code: 'GUARDRAIL_REPEATED_FAILURE',
            }));
            findings.push(identicalCalls());
            return strongest(findings);
        }

        record.consecutiveFailures = 0;
        findings.push(identicalCalls());

        // ── No-progress results check (idempotent reads only) ────────────────
        // A read-only capability returning the identical result repeatedly means
        // the model is re-fetching without using what it already has — even when
        // it tweaks the inputs each time (which evades the identical-input check).
        if (observation?.idempotent && observation.resultContent !== undefined) {
            const resultHash = hashResult(observation.resultContent);
            if (record.lastResultHash === resultHash) {
                record.resultRepeatCount++;
            } else {
                record.lastResultHash = resultHash;
                record.resultRepeatCount = 1;
            }
            findings.push(this.escalate(record.resultRepeatCount, this.maxIdenticalResults, {
                reason: `Capability "${trackingName}" returned the same result ${record.resultRepeatCount} times — re-reading without progress. Use the result already obtained or change approach.`,
                code: 'GUARDRAIL_NO_PROGRESS_RESULT',
            }));
        } else {
            record.lastResultHash = null;
            record.resultRepeatCount = 0;
        }

        return strongest(findings);
    }

    private escalate(count: number, threshold: number, finding: { reason: string; code: string }): GuardrailDecision {
        if (count < threshold) return { halt: false };
        if (this.warnFirst && count < threshold + WARN_GRACE_CALLS) {
            return { halt: false, warning: finding.reason, code: finding.code };
        }
        return {
            halt: true,
            ...finding,
            ...(this.hardStopRunawayLoops && RUNAWAY_LOOP_CODES.has(finding.code) ? { stop: true } : {}),
        };
    }

    /**
     * Reset tracking state for a specific capability after a recovery
     * prompt has been injected. This gives the agent a clean slate to
     * try an alternative approach without immediately re-triggering
     * the same guardrail.
     */
    resetCapability(toolName: string, input?: Record<string, unknown>): void {
        let trackingName = toolName;
        if (toolName === 'call_mcp_tool' && input && typeof input.tool === 'string') {
            trackingName = `call_mcp_tool:${input.tool}`;
        }
        this.state.delete(trackingName);
        this.oscillationDetections = 0;
        const retainedCalls = this.recentCalls.filter((call) => call.trackingName !== trackingName);
        this.recentCalls.splice(0, this.recentCalls.length, ...retainedCalls);
    }

    private getOrCreate(toolName: string): CapabilityRecord {
        let record = this.state.get(toolName);
        if (!record) {
            record = {
                consecutiveFailures: 0,
                signatureCounts: new Map(),
                lastResultHash: null,
                resultRepeatCount: 0,
            };
            this.state.set(toolName, record);
        }
        return record;
    }

    /**
     * Seed consecutive-failure counts from a prior run. This guardrail instance
     * lives only for one ToolCallLoopRunner.run() call — one HTTP request in chat
     * mode — so a capability that fails on message N and again on message N+2
     * (a different run() entirely) would otherwise reset to 0 strikes each time
     * and never reach maxConsecutiveFailures, no matter how many times the same
     * mistake repeats across a task's lifetime. Only the repeated-failure counter
     * carries over; oscillation and no-progress-result tracking stay scoped to a
     * single turn, since they detect in-the-moment cycling, not a mistake
     * recurring hours apart.
     */
    seedConsecutiveFailures(counts: Record<string, number>): void {
        for (const [trackingName, count] of Object.entries(counts)) {
            if (!Number.isFinite(count) || count <= 0) continue;
            this.getOrCreate(trackingName).consecutiveFailures = count;
        }
    }

    /** Export current consecutive-failure counts for persistence into durable state. */
    getConsecutiveFailureCounts(): Record<string, number> {
        const counts: Record<string, number> = {};
        for (const [trackingName, record] of this.state.entries()) {
            if (record.consecutiveFailures > 0) counts[trackingName] = record.consecutiveFailures;
        }
        return counts;
    }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function strongest(findings: GuardrailDecision[]): GuardrailDecision {
    return findings.find((finding) => finding.halt)
        ?? findings.find((finding) => finding.warning)
        ?? { halt: false };
}

function signature(input: Record<string, unknown>): string {
    const sorted = Object.keys(input)
        .sort()
        .reduce<Record<string, unknown>>((acc, k) => {
            acc[k] = input[k];
            return acc;
        }, {});
    return JSON.stringify(sorted);
}

function callKey(call: RecentCall): string {
    return `${call.trackingName}:${call.signature}`;
}

function hashResult(result: string): string {
    return createHash('sha1').update(result).digest('hex');
}
