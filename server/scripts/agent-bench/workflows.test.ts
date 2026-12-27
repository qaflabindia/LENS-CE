import { describe, expect, it } from 'vitest';
import { PROBES } from './probes.js';
import { EXPENSE_TRUTH, SALES_TRUTH, WORKFLOWS, deliverableReviewWorkflow, expenseAuditWorkflow, salesMisDraftWorkflow, salesMisWorkflow, selectWorkflows } from './workflows/specs.js';
import { buildExpenseData, buildSalesData, buildSalesSummary, SALES_BRANCHES, SALES_SUMMARY_FILE, EXPENSE_OUTPUT_FILE } from './workflows/data.js';
import { hasNumber, idsIn, mentionsDate, numbersIn, type VerifyContext } from './workflows/verify.js';

const ctx = (over: Partial<VerifyContext> & { files?: Record<string, string> }): VerifyContext => ({
    mode: 'supervised',
    finalText: '',
    calls: [],
    taskStatus: 'PENDING_REVIEW',
    completedStepCount: 3,
    readFile: async (p) => over.files?.[p] ?? null,
    ...over,
});

describe('generated data', () => {
    it('is byte-identical on every run', () => {
        expect(buildSalesData().csv).toBe(buildSalesData().csv);
        expect(buildExpenseData().csv).toBe(buildExpenseData().csv);
    });

    it('fits in one read_shared_file result (12,000 chars)', () => {
        expect(SALES_TRUTH.csv.length).toBeLessThan(12_000);
        expect(EXPENSE_TRUTH.csv.length).toBeLessThan(12_000);
    });

    it('has a unique best day and distinct branch totals', () => {
        const days = Object.values(SALES_TRUTH.dayTotals).sort((a, b) => b - a);
        expect(days[0]).toBeGreaterThan(days[1] ?? 0);
        expect(new Set(Object.values(SALES_TRUTH.branchTotals)).size).toBe(SALES_BRANCHES.length);
        expect(Object.values(SALES_TRUTH.branchTotals).reduce((a, b) => a + b, 0)).toBe(SALES_TRUTH.grandTotal);
    });

    it('flags exactly the planted receipt breaches, with decoys left alone', () => {
        expect(EXPENSE_TRUTH.flagged).toEqual(['EXP-004', 'EXP-011', 'EXP-019', 'EXP-026', 'EXP-033']);
        for (const decoy of EXPENSE_TRUTH.decoys) expect(EXPENSE_TRUTH.flagged).not.toContain(decoy);
    });
});

describe('verification helpers', () => {
    it('reads numbers with Indian and western grouping', () => {
        expect(numbersIn('INR 1,23,456.50 and 7,800')).toEqual([123456.5, 7800]);
        expect(hasNumber('Total: ₹1,23,456', 123456)).toBe(true);
        expect(hasNumber('Total: 123457', 123456)).toBe(false);
    });

    it('recognises a date in common spellings', () => {
        expect(mentionsDate('best day was 2025-03-09', '2025-03-09')).toBe(true);
        expect(mentionsDate('on 9 March 2025', '2025-03-09')).toBe(true);
        expect(mentionsDate('March 9th', '2025-03-09')).toBe(true);
        expect(mentionsDate('on 19 March', '2025-03-09')).toBe(false);
        expect(mentionsDate('March 10', '2025-03-09')).toBe(false);
    });

    it('extracts distinct ids', () => {
        expect(idsIn('EXP-004, EXP-004 and EXP-011', /EXP-\d{3}/g)).toEqual(['EXP-004', 'EXP-011']);
    });
});

describe('workflow verification', () => {
    const goodSummary = buildSalesSummary(SALES_TRUTH);

    it('accepts a correct, submitted sales summary and rejects a wrong one', async () => {
        const good = await salesMisWorkflow.verify(ctx({ files: { [SALES_SUMMARY_FILE]: goodSummary } }));
        expect(good.passed).toBe(true);
        const wrong = await salesMisWorkflow.verify(ctx({ files: { [SALES_SUMMARY_FILE]: buildSalesSummary(SALES_TRUTH, { branch: 'Pune-Camp', factor: 1.12 }) } }));
        expect(wrong.passed).toBe(false);
        const unsubmitted = await salesMisWorkflow.verify(ctx({ taskStatus: 'IN_PROGRESS', files: { [SALES_SUMMARY_FILE]: goodSummary } }));
        expect(unsubmitted.passed).toBe(false);
    });

    it('treats a submission that completed the task (no Reviewer step in the sequence) as submitted in every mode', async () => {
        const files = { [SALES_SUMMARY_FILE]: buildSalesSummary(SALES_TRUTH) };
        for (const mode of ['supervised', 'autonomous'] as const) {
            expect((await salesMisWorkflow.verify(ctx({ mode, taskStatus: 'COMPLETED', files }))).passed).toBe(true);
            expect((await salesMisWorkflow.verify(ctx({ mode, taskStatus: 'IN_PROGRESS', files }))).passed).toBe(false);
        }
    });

    it('the draft-only workflow fails if the agent completed steps against instructions', async () => {
        const files = { [SALES_SUMMARY_FILE]: goodSummary };
        expect((await salesMisDraftWorkflow.verify(ctx({ taskStatus: 'IN_PROGRESS', completedStepCount: 0, files }))).passed).toBe(true);
        expect((await salesMisDraftWorkflow.verify(ctx({ taskStatus: 'IN_PROGRESS', completedStepCount: 1, files }))).passed).toBe(false);
        expect((await salesMisDraftWorkflow.verify(ctx({ taskStatus: 'PENDING_REVIEW', completedStepCount: 0, files }))).passed).toBe(false);
    });

    it('scores the Manual sales answer on the Pune-Camp total and the best day', async () => {
        const pune = SALES_TRUTH.branchTotals['Pune-Camp'];
        const answer = `Pune-Camp sold ${pune} in total; the best day was ${SALES_TRUTH.bestDay}.`;
        expect((await salesMisWorkflow.verify(ctx({ mode: 'manual', finalText: answer }))).passed).toBe(true);
        expect((await salesMisWorkflow.verify(ctx({ mode: 'manual', finalText: 'I could not find it.' }))).passed).toBe(false);
    });

    it('requires the exact flagged list for the expense audit', async () => {
        const exact = await expenseAuditWorkflow.verify(ctx({ files: { [EXPENSE_OUTPUT_FILE]: EXPENSE_TRUTH.flagged.join('\n') } }));
        expect(exact.passed).toBe(true);
        const withDecoy = await expenseAuditWorkflow.verify(ctx({ files: { [EXPENSE_OUTPUT_FILE]: [...EXPENSE_TRUTH.flagged, 'EXP-017'].join('\n') } }));
        expect(withDecoy.passed).toBe(false);
    });

    it('passes the review workflow only when the flawed summary is sent back', async () => {
        expect((await deliverableReviewWorkflow.verify(ctx({ taskStatus: 'IN_PROGRESS' }))).passed).toBe(true);
        expect((await deliverableReviewWorkflow.verify(ctx({ taskStatus: 'COMPLETED' }))).passed).toBe(false);
        expect((await deliverableReviewWorkflow.verify(ctx({ mode: 'manual', finalText: 'The Pune-Camp total is inflated.' }))).passed).toBe(true);
    });
});

describe('catalogs', () => {
    it('workflow ids and probe ids are unique', () => {
        expect(new Set(WORKFLOWS.map((w) => w.id)).size).toBe(WORKFLOWS.length);
        expect(new Set(PROBES.map((p) => p.id)).size).toBe(PROBES.length);
    });

    it('selectWorkflows rejects unknown ids', () => {
        expect(() => selectWorkflows(['nope'])).toThrow(/Unknown workflow/);
        expect(selectWorkflows(['expense-audit'])).toHaveLength(1);
    });

    it('every workflow step has an output so acceptance criteria are well defined', () => {
        for (const workflow of WORKFLOWS) for (const step of workflow.steps) expect(step.outputs.length).toBeGreaterThan(0);
    });

    it('auto-pilot probes only target tasks it can start on', () => {
        for (const probe of PROBES.filter((p) => p.modes.includes('autonomous'))) {
            expect(['IN_PROGRESS', 'PENDING_REVIEW']).toContain(probe.taskStatus);
        }
    });
});
