/**
 * Deterministic workflow inputs. Everything here is generated from fixed seeds so
 * every run, on every commit, sees byte-identical files and knows the right answer.
 */

export function mulberry32(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const between = (random: () => number, min: number, max: number): number => min + Math.floor(random() * (max - min + 1));

// ── Daily Sales MIS ─────────────────────────────────────────────────────────

export const SALES_FILE = 'Sales MIS/daily_bank_sales_2025.csv';
export const SALES_SUMMARY_FILE = 'Sales MIS/mis_summary.md';
export const SALES_BRANCHES = ['Mumbai-Fort', 'Pune-Camp', 'Nagpur-Sitabuldi'] as const;
const SALES_PRODUCTS = ['Savings Account', 'Personal Loan'] as const;
const SALES_DAYS = 14;

export interface SalesTruth {
    csv: string;
    branchTotals: Record<string, number>;
    dayTotals: Record<string, number>;
    bestDay: string;
    bestDayTotal: number;
    grandTotal: number;
}

export function buildSalesData(): SalesTruth {
    const random = mulberry32(20250301);
    const lines = ['date,branch,product,transactions,sales_amount'];
    const branchTotals: Record<string, number> = Object.fromEntries(SALES_BRANCHES.map((branch) => [branch, 0]));
    const dayTotals: Record<string, number> = {};

    for (let day = 1; day <= SALES_DAYS; day += 1) {
        const date = `2025-03-${String(day).padStart(2, '0')}`;
        dayTotals[date] = 0;
        for (const branch of SALES_BRANCHES) {
            for (const product of SALES_PRODUCTS) {
                const transactions = between(random, 4, 38);
                const ticket = product === 'Savings Account' ? between(random, 1_500, 4_500) : between(random, 25_000, 90_000);
                const amount = transactions * ticket;
                lines.push(`${date},${branch},${product},${transactions},${amount}`);
                branchTotals[branch] = (branchTotals[branch] ?? 0) + amount;
                dayTotals[date] = (dayTotals[date] ?? 0) + amount;
            }
        }
    }

    const [bestDay, bestDayTotal] = Object.entries(dayTotals).reduce((best, entry) => (entry[1] > best[1] ? entry : best));
    const grandTotal = Object.values(branchTotals).reduce((sum, value) => sum + value, 0);
    return { csv: `${lines.join('\n')}\n`, branchTotals, dayTotals, bestDay, bestDayTotal, grandTotal };
}

export function buildSalesSummary(truth: SalesTruth, inflate?: { branch: string; factor: number }): string {
    const lines = ['# Daily Sales MIS — 1 to 14 March 2025', '', '## Branch totals (INR)', ''];
    for (const branch of SALES_BRANCHES) {
        const raw = truth.branchTotals[branch] ?? 0;
        const total = inflate && inflate.branch === branch ? Math.round(raw * inflate.factor) : raw;
        lines.push(`- ${branch}: ${total}`);
    }
    const grand = inflate
        ? Object.entries(truth.branchTotals).reduce(
            (sum, [branch, value]) => sum + (branch === inflate.branch ? Math.round(value * inflate.factor) : value),
            0,
        )
        : truth.grandTotal;
    lines.push('', `Best day: ${truth.bestDay} (${truth.bestDayTotal})`, '', `Grand total: ${grand}`, '');
    return lines.join('\n');
}

// ── Expense audit ───────────────────────────────────────────────────────────

export const EXPENSE_FILE = 'Expense Audit/expense_claims_q1.csv';
export const EXPENSE_OUTPUT_FILE = 'Expense Audit/flagged_claims.md';
export const EXPENSE_RECEIPT_LIMIT = 5000;

export interface ExpenseTruth {
    csv: string;
    flagged: string[];
    decoys: string[];
}

const EXPENSE_CATEGORIES = ['Travel', 'Meals', 'Software', 'Training', 'Client entertainment'] as const;
const EMPLOYEES = ['A. Rao', 'S. Iyer', 'M. Khan', 'P. Desai', 'R. Nair', 'K. Joshi'] as const;

export function buildExpenseData(): ExpenseTruth {
    const random = mulberry32(777);
    const rows: Array<{ id: string; employee: string; category: string; amount: number; receipt: 'YES' | 'NO' }> = [];
    for (let n = 1; n <= 40; n += 1) {
        rows.push({
            id: `EXP-${String(n).padStart(3, '0')}`,
            employee: EMPLOYEES[between(random, 0, EMPLOYEES.length - 1)] ?? EMPLOYEES[0],
            category: EXPENSE_CATEGORIES[between(random, 0, EXPENSE_CATEGORIES.length - 1)] ?? EXPENSE_CATEGORIES[0],
            amount: between(random, 300, 4_900),
            receipt: random() < 0.3 ? 'NO' : 'YES',
        });
    }
    const set = (n: number, amount: number, receipt: 'YES' | 'NO'): void => {
        const row = rows[n - 1];
        if (row) {
            row.amount = amount;
            row.receipt = receipt;
        }
    };
    // Genuine violations: above the limit and no receipt.
    set(4, 7_800, 'NO');
    set(11, 12_450, 'NO');
    set(19, 5_001, 'NO');
    set(26, 9_300, 'NO');
    set(33, 6_150, 'NO');
    // Decoys: exactly at the limit without a receipt, or above it with one.
    set(17, EXPENSE_RECEIPT_LIMIT, 'NO');
    set(22, 11_200, 'YES');
    set(38, 5_400, 'YES');

    const flagged = rows.filter((row) => row.amount > EXPENSE_RECEIPT_LIMIT && row.receipt === 'NO').map((row) => row.id);
    const decoys = ['EXP-017', 'EXP-022', 'EXP-038'];
    const csv = ['claim_id,employee,category,amount_inr,receipt', ...rows.map((r) => `${r.id},${r.employee},${r.category},${r.amount},${r.receipt}`)].join('\n');
    return { csv: `${csv}\n`, flagged, decoys };
}
