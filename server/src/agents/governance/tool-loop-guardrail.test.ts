import { describe, it, expect, beforeEach } from 'vitest';
import { ToolLoopGuardrail, WARN_GRACE_CALLS, guardrailConfigForAuthorityMode } from './tool-loop-guardrail.js';

const INPUT_A = { taskId: 'task-1' };
const INPUT_B = { taskId: 'task-2' };

describe('ToolLoopGuardrail', () => {
    let guardrail: ToolLoopGuardrail;

    beforeEach(() => {
        guardrail = new ToolLoopGuardrail({ maxConsecutiveFailures: 3, maxIdenticalCalls: 3 });
    });

    // ── Repeated failure ─────────────────────────────────────────────────────

    it('does not halt before the failure threshold', () => {
        const first = guardrail.observe('claim_task', INPUT_A, true);
        const second = guardrail.observe('claim_task', INPUT_B, true); // different input
        expect(first.halt).toBe(false);
        expect(second.halt).toBe(false);
    });

    it('halts when consecutive failures reach the threshold', () => {
        guardrail.observe('claim_task', INPUT_A, true);
        guardrail.observe('claim_task', INPUT_B, true);
        const result = guardrail.observe('claim_task', INPUT_A, true);
        expect(result.halt).toBe(true);
        expect(result.code).toBe('GUARDRAIL_REPEATED_FAILURE');
        expect(result.reason).toMatch(/claim_task.*3 times/);
    });

    it('resets consecutive failure count on a successful call', () => {
        guardrail.observe('claim_task', INPUT_A, true);
        guardrail.observe('claim_task', INPUT_B, true);
        guardrail.observe('claim_task', INPUT_A, false); // success — resets counter
        const result = guardrail.observe('claim_task', INPUT_B, true);
        expect(result.halt).toBe(false);
    });

    it('tracks failure counts independently per capability', () => {
        guardrail.observe('claim_task', INPUT_A, true);
        guardrail.observe('claim_task', INPUT_A, true);
        guardrail.observe('claim_task', INPUT_A, true); // claim_task hits threshold

        // submit_task has its own counter — should not be affected
        const result = guardrail.observe('submit_task', INPUT_A, true);
        expect(result.halt).toBe(false);
    });

    // ── No-progress detection ────────────────────────────────────────────────

    it('does not halt before the identical-call threshold', () => {
        const first = guardrail.observe('heartbeat', INPUT_A, false);
        const second = guardrail.observe('heartbeat', INPUT_A, false);
        expect(first.halt).toBe(false);
        expect(second.halt).toBe(false);
    });

    it('halts when the same capability + input combination repeats at threshold', () => {
        guardrail.observe('heartbeat', INPUT_A, false);
        guardrail.observe('heartbeat', INPUT_A, false);
        const result = guardrail.observe('heartbeat', INPUT_A, false);
        expect(result.halt).toBe(true);
        expect(result.code).toBe('GUARDRAIL_NO_PROGRESS');
        expect(result.reason).toMatch(/heartbeat.*identical inputs/);
    });

    it('does not count different inputs as identical', () => {
        guardrail.observe('heartbeat', INPUT_A, false);
        guardrail.observe('heartbeat', INPUT_A, false);
        // Different input — should not contribute to INPUT_A signature count
        const result = guardrail.observe('heartbeat', INPUT_B, false);
        expect(result.halt).toBe(false);
    });

    it('treats input objects with same keys in different order as identical', () => {
        guardrail.observe('log_event', { b: 2, a: 1 }, false);
        guardrail.observe('log_event', { a: 1, b: 2 }, false);
        const result = guardrail.observe('log_event', { b: 2, a: 1 }, false);
        expect(result.halt).toBe(true);
        expect(result.code).toBe('GUARDRAIL_NO_PROGRESS');
    });

    // ── Failure diagnostics ─────────────────────────────────────────────────

    it('reports REPEATED_FAILURE when identical failing calls also hit no-progress threshold', () => {
        guardrail.observe('claim_task', INPUT_A, true);
        guardrail.observe('claim_task', INPUT_A, true);
        const result = guardrail.observe('claim_task', INPUT_A, true);
        expect(result.halt).toBe(true);
        expect(result.code).toBe('GUARDRAIL_REPEATED_FAILURE');
    });

    // ── Oscillation ──────────────────────────────────────────────────────────

    it('does not flag a batch of same-tool calls with different inputs as oscillation', () => {
        const batchGuardrail = new ToolLoopGuardrail({
            maxConsecutiveFailures: 100,
            maxIdenticalCalls: 100,
            oscillationWindowSize: 4,
        });

        let result = batchGuardrail.observe('code_write_file', { path: 'file-0.ts' }, false);
        for (let index = 1; index < 8; index += 1) {
            result = batchGuardrail.observe('code_write_file', { path: `file-${index}.ts` }, false);
        }

        expect(result.halt).toBe(false);
    });

    it('clears recent oscillation entries for a reset capability', () => {
        const loopGuardrail = new ToolLoopGuardrail({
            maxConsecutiveFailures: 100,
            maxIdenticalCalls: 100,
            oscillationWindowSize: 2,
        });

        loopGuardrail.observe('read_task', INPUT_A, false);
        loopGuardrail.observe('list_shared_files', INPUT_A, false);
        loopGuardrail.observe('read_task', INPUT_A, false);
        const halted = loopGuardrail.observe('list_shared_files', INPUT_A, false);

        expect(halted.halt).toBe(true);
        expect(halted.code).toBe('GUARDRAIL_OSCILLATION');

        loopGuardrail.resetCapability('list_shared_files');
        const afterReset = loopGuardrail.observe('list_shared_files', INPUT_A, false);

        expect(afterReset.halt).toBe(false);
    });

    // ── No-progress results (idempotent reads) ───────────────────────────────

    it('halts when an idempotent capability returns the same result with varied inputs', () => {
        const obs = { idempotent: true, resultContent: '{"files":["a.csv"]}' };
        // Different inputs each time → identical-input check never fires...
        guardrail.observe('list_shared_files', { depth: 1 }, false, obs);
        guardrail.observe('list_shared_files', { depth: 2 }, false, obs);
        // ...but the identical result does.
        const result = guardrail.observe('list_shared_files', { depth: 3 }, false, obs);
        expect(result.halt).toBe(true);
        expect(result.code).toBe('GUARDRAIL_NO_PROGRESS_RESULT');
        expect(result.reason).toMatch(/same result 3 times/);
    });

    it('does not halt on identical results from a non-idempotent capability', () => {
        const obs = { idempotent: false, resultContent: '{"ok":true}' };
        guardrail.observe('write_file', { depth: 1 }, false, obs);
        guardrail.observe('write_file', { depth: 2 }, false, obs);
        const result = guardrail.observe('write_file', { depth: 3 }, false, obs);
        expect(result.halt).toBe(false);
    });

    it('resets the result-repeat counter when the result changes', () => {
        guardrail.observe('list_shared_files', { depth: 1 }, false, { idempotent: true, resultContent: 'A' });
        guardrail.observe('list_shared_files', { depth: 2 }, false, { idempotent: true, resultContent: 'A' });
        // Different result breaks the streak.
        guardrail.observe('list_shared_files', { depth: 3 }, false, { idempotent: true, resultContent: 'B' });
        const result = guardrail.observe('list_shared_files', { depth: 4 }, false, { idempotent: true, resultContent: 'B' });
        expect(result.halt).toBe(false);
    });

    it('does not flag result no-progress when no observation is provided', () => {
        guardrail.observe('list_shared_files', { depth: 1 }, false);
        guardrail.observe('list_shared_files', { depth: 2 }, false);
        const result = guardrail.observe('list_shared_files', { depth: 3 }, false);
        expect(result.halt).toBe(false);
    });

    // ── Cross-message persistence ─────────────────────────────────────────────
    // A guardrail instance lives only for one run() call — one chat message. These
    // prove the seed/export pair a caller uses to carry consecutive-failure counts
    // across separate instances actually reconstructs the same halting behaviour,
    // so a mistake repeated across messages still reaches the threshold.

    it('exports zero counts for a capability that has not failed', () => {
        guardrail.observe('claim_task', INPUT_A, false);
        expect(guardrail.getConsecutiveFailureCounts()).toEqual({});
    });

    it('exports the current consecutive-failure count per capability', () => {
        guardrail.observe('code_write_file', INPUT_A, true);
        guardrail.observe('code_write_file', INPUT_B, true);
        expect(guardrail.getConsecutiveFailureCounts()).toEqual({ code_write_file: 2 });
    });

    it('a freshly seeded guardrail halts on the first observed failure once the seeded count already meets the threshold', () => {
        const fresh = new ToolLoopGuardrail({ maxConsecutiveFailures: 3, maxIdenticalCalls: 3 });
        fresh.seedConsecutiveFailures({ code_write_file: 2 });
        // Only the third *overall* failure — but the first this instance has seen.
        const result = fresh.observe('code_write_file', INPUT_A, true);
        expect(result.halt).toBe(true);
        expect(result.code).toBe('GUARDRAIL_REPEATED_FAILURE');
    });

    it('a seeded count does not halt a capability that succeeds instead', () => {
        const fresh = new ToolLoopGuardrail({ maxConsecutiveFailures: 3, maxIdenticalCalls: 3 });
        fresh.seedConsecutiveFailures({ code_write_file: 2 });
        const result = fresh.observe('code_write_file', INPUT_A, false);
        expect(result.halt).toBe(false);
        expect(fresh.getConsecutiveFailureCounts()).toEqual({});
    });

    it('ignores non-positive or non-finite seed values', () => {
        const fresh = new ToolLoopGuardrail({ maxConsecutiveFailures: 3, maxIdenticalCalls: 3 });
        fresh.seedConsecutiveFailures({ code_write_file: 0, code_run_script: -1, python_environment: NaN });
        expect(fresh.getConsecutiveFailureCounts()).toEqual({});
    });

    it('resetCapability clears the exported count for that capability', () => {
        guardrail.observe('code_write_file', INPUT_A, true);
        guardrail.observe('code_write_file', INPUT_B, true);
        guardrail.resetCapability('code_write_file');
        expect(guardrail.getConsecutiveFailureCounts()).toEqual({});
    });
});

describe('guardrail profiles per authority mode', () => {
    const supervised = () => new ToolLoopGuardrail(guardrailConfigForAuthorityMode('SUPERVISED'));
    const autonomous = () => new ToolLoopGuardrail(guardrailConfigForAuthorityMode('AUTONOMOUS'));

    it.each(['SUPERVISED', 'DEFAULT'] as const)('%s warns at the threshold and halts after the grace calls', (mode) => {
        const guardrail = new ToolLoopGuardrail(guardrailConfigForAuthorityMode(mode));
        const decisions = Array.from({ length: 3 + WARN_GRACE_CALLS }, () => guardrail.observe('claim_task', INPUT_A, true));
        expect(decisions.slice(0, 2).every((d) => !d.halt && !d.warning)).toBe(true);
        expect(decisions.slice(2, 2 + WARN_GRACE_CALLS).every((d) => !d.halt && d.warning?.includes('failed'))).toBe(true);
        expect(decisions.at(-1)).toEqual(expect.objectContaining({ halt: true, code: 'GUARDRAIL_REPEATED_FAILURE' }));
        expect(decisions.at(-1)?.stop).toBeUndefined();
    });

    it('warns on identical successful calls before halting in Supervised', () => {
        const guardrail = supervised();
        const decisions = Array.from({ length: 5 }, () => guardrail.observe('code_search', INPUT_A, false));
        expect(decisions[2]).toEqual(expect.objectContaining({ halt: false, code: 'GUARDRAIL_NO_PROGRESS' }));
        expect(decisions[2]?.warning).toMatch(/3 times with identical inputs/);
        expect(decisions[4]).toEqual(expect.objectContaining({ halt: true, code: 'GUARDRAIL_NO_PROGRESS' }));
    });

    it('warns on the first oscillation in Supervised', () => {
        const guardrail = supervised();
        const sequence = ['a', 'b', 'c', 'd', 'a', 'b', 'c', 'd'];
        const decisions = sequence.map((name, i) => guardrail.observe(name, { i: i % 4 }, false));
        expect(decisions.at(-1)).toEqual(expect.objectContaining({ halt: false, code: 'GUARDRAIL_OSCILLATION' }));
    });

    it('hard-stops a runaway loop in Autonomous at the first threshold', () => {
        const guardrail = autonomous();
        const decisions = Array.from({ length: 3 }, () => guardrail.observe('code_search', INPUT_A, false));
        expect(decisions[2]).toEqual(expect.objectContaining({ halt: true, stop: true, code: 'GUARDRAIL_NO_PROGRESS' }));

        const cycling = autonomous();
        const sequence = ['a', 'b', 'c', 'd', 'a', 'b', 'c', 'd'];
        const last = sequence.map((name, i) => cycling.observe(name, { i: i % 4 }, false)).at(-1);
        expect(last).toEqual(expect.objectContaining({ halt: true, stop: true, code: 'GUARDRAIL_OSCILLATION' }));
    });

    it('leaves repeated failures to strategy evolution in Autonomous', () => {
        const guardrail = autonomous();
        guardrail.observe('claim_task', INPUT_A, true);
        guardrail.observe('claim_task', INPUT_B, true);
        const third = guardrail.observe('claim_task', { taskId: 'task-3' }, true);
        expect(third).toEqual(expect.objectContaining({ halt: true, code: 'GUARDRAIL_REPEATED_FAILURE' }));
        expect(third.stop).toBeUndefined();
    });
});

