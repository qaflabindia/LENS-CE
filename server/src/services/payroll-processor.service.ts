import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHARED_PAYROLL_PATH = path.resolve(
    __dirname,
    '../../../shared/exports/may-2026-payroll-register.csv',
);

// ── Public types ───────────────────────────────────────────────────────────────

export interface ValidationCheck {
    id: string;
    category: 'schema' | 'data_type' | 'null_check' | 'workday_ceiling' | 'days_worked' | 'pay_calculation' | 'totals';
    label: string;
    passed: boolean;
    details?: string;
    severity: 'error' | 'warning';
}

export interface EarningsEmployee {
    employeeId: string;
    name: string;
    email: string;
    role: string;
    department: string;
    basic: number;
    hra: number;
    da: number;
    transport: number;
    medical: number;
    gross: number;
    daysPayable: number;
    lopDays: number;
    lopDeduction: number;
    netGross: number;
}

export interface DeductionsEmployee {
    employeeId: string;
    name: string;
    pf: number;
    professionalTax: number;
    tds: number;
    totalDeductions: number;
}

export interface NetPayEmployee {
    employeeId: string;
    name: string;
    netGross: number;
    totalDeductions: number;
    netPay: number;
    bankName: string;
    accountNumber: string;
    ifscCode: string;
}

export interface PayrollMetadata {
    organisation: string;
    domain: string;
    payPeriod: string;
    totalWorkingDays: number;
    payDate: string;
    preparedBy: string;
    approvedBy: string;
}

export interface ParsedPayroll {
    metadata: PayrollMetadata;
    earnings: EarningsEmployee[];
    deductions: DeductionsEmployee[];
    netPay: NetPayEmployee[];
    summary: {
        totalGrossPayroll: number;
        totalLopDeductions: number;
        totalNetGross: number;
        totalPfEmployee: number;
        totalProfessionalTax: number;
        totalTds: number;
        totalDeductions: number;
        totalNetPayDisbursed: number;
        headcount: number;
    };
}

export interface PayrollValidationResult {
    passed: boolean;
    errorCount: number;
    warningCount: number;
    checks: ValidationCheck[];
    data?: ParsedPayroll;
    summaryText: string;
}

// ── CSV parsing helpers ────────────────────────────────────────────────────────

function parseCsvLine(line: string): string[] {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') { inQuotes = !inQuotes; continue; }
        if (ch === ',' && !inQuotes) { result.push(current.trim()); current = ''; continue; }
        current += ch;
    }
    result.push(current.trim());
    return result;
}

function toNum(val: string): number | null {
    const n = parseFloat(val.replace(/,/g, ''));
    return isNaN(n) ? null : n;
}

// ── Parser ─────────────────────────────────────────────────────────────────────

function parsePayrollCsv(csvText: string): ParsedPayroll {
    const rawLines = csvText.split(/\r?\n/);

    // Find section start indices
    const earningsIdx  = rawLines.findIndex((l) => l.trim() === 'EARNINGS');
    const dedIdx       = rawLines.findIndex((l) => l.trim() === 'DEDUCTIONS');
    const netPayIdx    = rawLines.findIndex((l) => l.trim() === 'NET PAY');
    const summaryIdx   = rawLines.findIndex((l) => l.trim() === 'PAYROLL SUMMARY');

    if (earningsIdx < 0 || dedIdx < 0 || netPayIdx < 0 || summaryIdx < 0) {
        throw new Error('CSV missing one or more required sections: EARNINGS, DEDUCTIONS, NET PAY, PAYROLL SUMMARY');
    }

    // ── Metadata (lines before EARNINGS section) ──────────────────────────────
    const metaLines = rawLines.slice(0, earningsIdx).filter((l) => l.trim() && !l.startsWith('Payroll Register'));
    const meta: Record<string, string> = {};
    for (const line of metaLines) {
        const parts = parseCsvLine(line);
        if (parts.length >= 2 && parts[0]) meta[parts[0]] = parts[1];
    }
    const totalWorkingDays = parseInt(meta['Total Working Days'] ?? '22', 10);

    const metadata: PayrollMetadata = {
        organisation: meta['Organisation'] ?? '',
        domain: meta['Domain'] ?? '',
        payPeriod: meta['Pay Period'] ?? '',
        totalWorkingDays: isNaN(totalWorkingDays) ? 22 : totalWorkingDays,
        payDate: meta['Pay Date'] ?? '',
        preparedBy: meta['Prepared By'] ?? '',
        approvedBy: meta['Approved By'] ?? '',
    };

    // ── EARNINGS section ──────────────────────────────────────────────────────
    const earningsRows = rawLines.slice(earningsIdx + 2, dedIdx).filter((l) => l.trim() && !l.startsWith('TOTAL'));
    const earnings: EarningsEmployee[] = earningsRows.map((line) => {
        const c = parseCsvLine(line);
        return {
            employeeId:   c[0]  ?? '',
            name:         c[1]  ?? '',
            email:        c[2]  ?? '',
            role:         c[3]  ?? '',
            department:   c[4]  ?? '',
            basic:        toNum(c[5])  ?? 0,
            hra:          toNum(c[6])  ?? 0,
            da:           toNum(c[7])  ?? 0,
            transport:    toNum(c[8])  ?? 0,
            medical:      toNum(c[9])  ?? 0,
            gross:        toNum(c[10]) ?? 0,
            daysPayable:  toNum(c[11]) ?? 0,
            lopDays:      toNum(c[12]) ?? 0,
            lopDeduction: toNum(c[13]) ?? 0,
            netGross:     toNum(c[14]) ?? 0,
        };
    });

    // ── DEDUCTIONS section ────────────────────────────────────────────────────
    const dedRows = rawLines.slice(dedIdx + 2, netPayIdx).filter((l) => l.trim() && !l.startsWith('TOTAL'));
    const deductions: DeductionsEmployee[] = dedRows.map((line) => {
        const c = parseCsvLine(line);
        return {
            employeeId:     c[0] ?? '',
            name:           c[1] ?? '',
            pf:             toNum(c[2]) ?? 0,
            professionalTax: toNum(c[3]) ?? 0,
            tds:            toNum(c[4]) ?? 0,
            totalDeductions: toNum(c[5]) ?? 0,
        };
    });

    // ── NET PAY section ───────────────────────────────────────────────────────
    const netPayRows = rawLines.slice(netPayIdx + 2, summaryIdx).filter((l) => l.trim() && !l.startsWith('TOTAL'));
    const netPay: NetPayEmployee[] = netPayRows.map((line) => {
        const c = parseCsvLine(line);
        return {
            employeeId:      c[0] ?? '',
            name:            c[1] ?? '',
            netGross:        toNum(c[2]) ?? 0,
            totalDeductions: toNum(c[3]) ?? 0,
            netPay:          toNum(c[4]) ?? 0,
            bankName:        c[5] ?? '',
            accountNumber:   c[6] ?? '',
            ifscCode:        c[7] ?? '',
        };
    });

    // ── PAYROLL SUMMARY section ───────────────────────────────────────────────
    const summaryLines = rawLines.slice(summaryIdx + 1).filter((l) => l.trim());
    const sumMap: Record<string, number> = {};
    for (const line of summaryLines) {
        const parts = parseCsvLine(line);
        if (parts.length >= 2 && parts[0]) {
            sumMap[parts[0]] = toNum(parts[1]) ?? 0;
        }
    }

    return {
        metadata,
        earnings,
        deductions,
        netPay,
        summary: {
            totalGrossPayroll:     sumMap['Total Gross Payroll (INR)']     ?? 0,
            totalLopDeductions:    sumMap['Total LOP Deductions (INR)']    ?? 0,
            totalNetGross:         sumMap['Total Net Gross (INR)']         ?? 0,
            totalPfEmployee:       sumMap['Total PF — Employee (INR)']     ?? 0,
            totalProfessionalTax:  sumMap['Total Professional Tax (INR)']  ?? 0,
            totalTds:              sumMap['Total TDS (INR)']               ?? 0,
            totalDeductions:       sumMap['Total Deductions (INR)']        ?? 0,
            totalNetPayDisbursed:  sumMap['Total Net Pay Disbursed (INR)'] ?? 0,
            headcount:             sumMap['Headcount']                     ?? 0,
        },
    };
}

// ── Validation checks ─────────────────────────────────────────────────────────

function runValidations(data: ParsedPayroll): ValidationCheck[] {
    const checks: ValidationCheck[] = [];
    const twd = data.metadata.totalWorkingDays;

    const pass = (id: string, cat: ValidationCheck['category'], label: string, details?: string): ValidationCheck =>
        ({ id, category: cat, label, passed: true, details, severity: 'error' });
    const fail = (id: string, cat: ValidationCheck['category'], label: string, details: string, severity: 'error' | 'warning' = 'error'): ValidationCheck =>
        ({ id, category: cat, label, passed: false, details, severity });

    // ── Schema checks ─────────────────────────────────────────────────────────
    const earningsCols = ['employeeId','name','email','role','department','basic','hra','da','transport','medical','gross','daysPayable','lopDays','lopDeduction','netGross'];
    const dedCols = ['employeeId','name','pf','professionalTax','tds','totalDeductions'];
    const netPayCols = ['employeeId','name','netGross','totalDeductions','netPay','bankName','accountNumber','ifscCode'];

    const earningsComplete = data.earnings.length > 0 && earningsCols.every((c) => data.earnings[0].hasOwnProperty(c));
    checks.push(earningsComplete
        ? pass('SCH-001', 'schema', 'EARNINGS section has all required columns')
        : fail('SCH-001', 'schema', 'EARNINGS section columns', `Missing required columns in EARNINGS section`));

    const dedComplete = data.deductions.length > 0 && dedCols.every((c) => data.deductions[0].hasOwnProperty(c));
    checks.push(dedComplete
        ? pass('SCH-002', 'schema', 'DEDUCTIONS section has all required columns')
        : fail('SCH-002', 'schema', 'DEDUCTIONS section columns', `Missing required columns in DEDUCTIONS section`));

    const netPayComplete = data.netPay.length > 0 && netPayCols.every((c) => data.netPay[0].hasOwnProperty(c));
    checks.push(netPayComplete
        ? pass('SCH-003', 'schema', 'NET PAY section has all required columns')
        : fail('SCH-003', 'schema', 'NET PAY section columns', `Missing required columns in NET PAY section`));

    checks.push(data.earnings.length > 0
        ? pass('SCH-004', 'schema', `Employee rows present (${data.earnings.length} found)`)
        : fail('SCH-004', 'schema', 'Employee rows present', 'No employee rows found in EARNINGS section'));

    // ── Data type checks ──────────────────────────────────────────────────────
    const dtErrors: string[] = [];
    for (const e of data.earnings) {
        const numFields: (keyof EarningsEmployee)[] = ['basic','hra','da','transport','medical','gross','daysPayable','lopDays','lopDeduction','netGross'];
        for (const f of numFields) {
            if (typeof e[f] !== 'number' || isNaN(e[f] as number)) {
                dtErrors.push(`${e.employeeId} ${f} is not a valid number`);
            }
        }
    }
    checks.push(dtErrors.length === 0
        ? pass('DT-001', 'data_type', 'All EARNINGS numeric fields are valid numbers')
        : fail('DT-001', 'data_type', 'EARNINGS numeric field types', dtErrors.join('; ')));

    const dtDedErrors: string[] = [];
    for (const d of data.deductions) {
        for (const f of ['pf','professionalTax','tds','totalDeductions'] as (keyof DeductionsEmployee)[]) {
            if (typeof d[f] !== 'number' || isNaN(d[f] as number)) {
                dtDedErrors.push(`${d.employeeId} ${f} is not a valid number`);
            }
        }
    }
    checks.push(dtDedErrors.length === 0
        ? pass('DT-002', 'data_type', 'All DEDUCTIONS numeric fields are valid numbers')
        : fail('DT-002', 'data_type', 'DEDUCTIONS numeric field types', dtDedErrors.join('; ')));

    // ── Null checks ───────────────────────────────────────────────────────────
    const nullErrors: string[] = [];
    for (const e of data.earnings) {
        if (!e.employeeId) nullErrors.push(`EARNINGS row missing employeeId`);
        if (!e.name)       nullErrors.push(`${e.employeeId} missing name`);
        if (!e.email)      nullErrors.push(`${e.employeeId} missing email`);
        if (!e.role)       nullErrors.push(`${e.employeeId} missing role`);
    }
    for (const n of data.netPay) {
        if (!n.bankName)       nullErrors.push(`${n.employeeId} missing bank name`);
        if (!n.accountNumber)  nullErrors.push(`${n.employeeId} missing account number`);
        if (!n.ifscCode)       nullErrors.push(`${n.employeeId} missing IFSC code`);
    }
    checks.push(nullErrors.length === 0
        ? pass('NULL-001', 'null_check', 'No null or missing required fields')
        : fail('NULL-001', 'null_check', 'Required field null check', nullErrors.join('; ')));

    // ── Workday ceiling ───────────────────────────────────────────────────────
    const ceilErrors: string[] = [];
    for (const e of data.earnings) {
        if (e.daysPayable > twd) {
            ceilErrors.push(`${e.employeeId}: daysPayable=${e.daysPayable} exceeds totalWorkingDays=${twd}`);
        }
        if (e.daysPayable < 0) {
            ceilErrors.push(`${e.employeeId}: daysPayable=${e.daysPayable} is negative`);
        }
        if (e.lopDays < 0) {
            ceilErrors.push(`${e.employeeId}: lopDays=${e.lopDays} is negative`);
        }
    }
    checks.push(ceilErrors.length === 0
        ? pass('WD-001', 'workday_ceiling', `Days payable ≤ ${twd} working days for all employees`)
        : fail('WD-001', 'workday_ceiling', 'Days payable ceiling', ceilErrors.join('; ')));

    // ── Days worked consistency ────────────────────────────────────────────────
    const dwErrors: string[] = [];
    for (const e of data.earnings) {
        const expected = twd - e.lopDays;
        if (e.daysPayable !== expected) {
            dwErrors.push(`${e.employeeId}: daysPayable=${e.daysPayable}, expected ${twd}-${e.lopDays}=${expected}`);
        }
    }
    checks.push(dwErrors.length === 0
        ? pass('DW-001', 'days_worked', 'daysPayable = totalWorkingDays − lopDays for all employees')
        : fail('DW-001', 'days_worked', 'Days worked consistency', dwErrors.join('; ')));

    // ── Pay calculation checks ────────────────────────────────────────────────
    const calcErrors: string[] = [];
    const TRANSPORT = 1600;
    const MEDICAL   = 1250;
    const HRA_RATE  = 0.40;
    const DA_RATE   = 0.10;
    const PF_RATE   = 0.12;
    const PT        = 200;

    for (const e of data.earnings) {
        const expectedHra  = Math.round(e.basic * HRA_RATE);
        const expectedDa   = Math.round(e.basic * DA_RATE);
        const expectedGross = e.basic + expectedHra + expectedDa + TRANSPORT + MEDICAL;
        const expectedLop  = e.lopDays > 0 ? Math.round((expectedGross / twd) * e.lopDays) : 0;
        const expectedNetGross = expectedGross - expectedLop;

        if (e.hra !== expectedHra)          calcErrors.push(`${e.employeeId}: HRA expected ${expectedHra}, got ${e.hra}`);
        if (e.da !== expectedDa)            calcErrors.push(`${e.employeeId}: DA expected ${expectedDa}, got ${e.da}`);
        if (e.transport !== TRANSPORT)      calcErrors.push(`${e.employeeId}: Transport expected ${TRANSPORT}, got ${e.transport}`);
        if (e.medical !== MEDICAL)          calcErrors.push(`${e.employeeId}: Medical expected ${MEDICAL}, got ${e.medical}`);
        if (e.gross !== expectedGross)      calcErrors.push(`${e.employeeId}: Gross expected ${expectedGross}, got ${e.gross}`);
        if (e.lopDeduction !== expectedLop) calcErrors.push(`${e.employeeId}: LOP deduction expected ${expectedLop}, got ${e.lopDeduction}`);
        if (e.netGross !== expectedNetGross) calcErrors.push(`${e.employeeId}: NetGross expected ${expectedNetGross}, got ${e.netGross}`);
    }
    checks.push(calcErrors.length === 0
        ? pass('CALC-001', 'pay_calculation', 'All earnings calculations correct (HRA 40%, DA 10%, LOP, gross)')
        : fail('CALC-001', 'pay_calculation', 'Earnings calculations', calcErrors.join('; ')));

    const dedCalcErrors: string[] = [];
    for (const e of data.earnings) {
        const ded = data.deductions.find((d) => d.employeeId === e.employeeId);
        if (!ded) { dedCalcErrors.push(`${e.employeeId}: no matching DEDUCTIONS row`); continue; }
        const expectedPf = Math.round(e.basic * PF_RATE);
        if (ded.pf !== expectedPf)              dedCalcErrors.push(`${e.employeeId}: PF expected ${expectedPf}, got ${ded.pf}`);
        if (ded.professionalTax !== PT)         dedCalcErrors.push(`${e.employeeId}: PT expected ${PT}, got ${ded.professionalTax}`);
        if (ded.tds < 0)                        dedCalcErrors.push(`${e.employeeId}: TDS is negative`);
        const expectedTotalDed = ded.pf + ded.professionalTax + ded.tds;
        if (ded.totalDeductions !== expectedTotalDed) dedCalcErrors.push(`${e.employeeId}: TotalDeductions expected ${expectedTotalDed}, got ${ded.totalDeductions}`);
    }
    checks.push(dedCalcErrors.length === 0
        ? pass('CALC-002', 'pay_calculation', 'All deductions correct (PF 12%, PT ₹200, TDS, total)')
        : fail('CALC-002', 'pay_calculation', 'Deductions calculations', dedCalcErrors.join('; ')));

    const netPayCalcErrors: string[] = [];
    for (const e of data.earnings) {
        const np   = data.netPay.find((n) => n.employeeId === e.employeeId);
        const ded  = data.deductions.find((d) => d.employeeId === e.employeeId);
        if (!np || !ded) { netPayCalcErrors.push(`${e.employeeId}: missing NET PAY or DEDUCTIONS row`); continue; }
        const expectedNetPay = e.netGross - ded.totalDeductions;
        if (np.netPay !== expectedNetPay) netPayCalcErrors.push(`${e.employeeId}: NetPay expected ${expectedNetPay}, got ${np.netPay}`);
        if (np.netGross !== e.netGross)   netPayCalcErrors.push(`${e.employeeId}: NET PAY netGross mismatch with EARNINGS`);
        if (np.totalDeductions !== ded.totalDeductions) netPayCalcErrors.push(`${e.employeeId}: NET PAY deductions mismatch with DEDUCTIONS`);
    }
    checks.push(netPayCalcErrors.length === 0
        ? pass('CALC-003', 'pay_calculation', 'All net pay calculations correct (netGross − totalDeductions)')
        : fail('CALC-003', 'pay_calculation', 'Net pay calculations', netPayCalcErrors.join('; ')));

    // ── Totals cross-check ────────────────────────────────────────────────────
    const sumNetPay = data.netPay.reduce((s, n) => s + n.netPay, 0);
    const summaryTotal = data.summary.totalNetPayDisbursed;
    checks.push(Math.abs(sumNetPay - summaryTotal) < 0.5
        ? pass('TOT-001', 'totals', `Total net pay sum matches summary (₹${summaryTotal.toLocaleString('en-IN')})`)
        : fail('TOT-001', 'totals', 'Total net pay cross-check', `Sum of net pay rows ${sumNetPay} ≠ summary ${summaryTotal}`));

    const headcountCheck = data.earnings.length === data.summary.headcount;
    checks.push(headcountCheck
        ? pass('TOT-002', 'totals', `Headcount matches (${data.summary.headcount})`)
        : fail('TOT-002', 'totals', 'Headcount cross-check', `Earnings rows ${data.earnings.length} ≠ summary headcount ${data.summary.headcount}`));

    return checks;
}

// ── Public API ─────────────────────────────────────────────────────────────────

export class PayrollProcessorService {
    static async loadFromSharedFolder(): Promise<string> {
        return readFile(SHARED_PAYROLL_PATH, 'utf-8');
    }

    static async validateFromSharedFolder(): Promise<PayrollValidationResult> {
        const csv = await this.loadFromSharedFolder();
        return this.validateCsv(csv);
    }

    static validateCsv(csvContent: string): PayrollValidationResult {
        let data: ParsedPayroll;
        try {
            data = parsePayrollCsv(csvContent);
        } catch (err: any) {
            return {
                passed: false,
                errorCount: 1,
                warningCount: 0,
                checks: [{
                    id: 'PARSE-001',
                    category: 'schema',
                    label: 'CSV parse',
                    passed: false,
                    details: err?.message ?? 'Failed to parse CSV',
                    severity: 'error',
                }],
                summaryText: `CSV parse failed: ${err?.message ?? 'unknown error'}`,
            };
        }

        const checks = runValidations(data);
        const errorCount   = checks.filter((c) => !c.passed && c.severity === 'error').length;
        const warningCount = checks.filter((c) => !c.passed && c.severity === 'warning').length;
        const passed = errorCount === 0;

        const passCount = checks.filter((c) => c.passed).length;
        const summaryText = passed
            ? `✅ All ${passCount} checks passed. Payroll register is valid. ${data.earnings.length} employees · ₹${data.summary.totalNetPayDisbursed.toLocaleString('en-IN')} total net pay.`
            : `❌ ${errorCount} error(s), ${warningCount} warning(s) found across ${checks.length} checks.`;

        return { passed, errorCount, warningCount, checks, data, summaryText };
    }

    static formatValidationReport(result: PayrollValidationResult): string {
        const lines: string[] = ['## Payroll Validation Report', ''];
        lines.push(result.summaryText, '');

        const categories = [...new Set(result.checks.map((c) => c.category))];
        for (const cat of categories) {
            const catChecks = result.checks.filter((c) => c.category === cat);
            const catLabel = cat.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
            lines.push(`### ${catLabel}`);
            for (const check of catChecks) {
                const icon = check.passed ? '✅' : check.severity === 'error' ? '❌' : '⚠️';
                lines.push(`${icon} **${check.label}**${check.details ? `: ${check.details}` : ''}`);
            }
            lines.push('');
        }
        return lines.join('\n');
    }

    static formatPayrollSummaryTable(data: ParsedPayroll): string {
        const lines: string[] = [
            `## Payroll Summary — ${data.metadata.payPeriod}`,
            `**Organisation:** ${data.metadata.organisation}`,
            `**Pay Date:** ${data.metadata.payDate}  |  **Working Days:** ${data.metadata.totalWorkingDays}`,
            '',
            '| Emp ID  | Name            | Gross (₹)  | LOP Days | Net Gross (₹) | Deductions (₹) | **Net Pay (₹)** |',
            '|---------|-----------------|-----------|---------|--------------|---------------|----------------|',
        ];

        for (const e of data.earnings) {
            const ded  = data.deductions.find((d) => d.employeeId === e.employeeId);
            const np   = data.netPay.find((n) => n.employeeId === e.employeeId);
            const lopStr = e.lopDays > 0 ? `${e.lopDays} (−${e.lopDeduction.toLocaleString('en-IN')})` : '—';
            lines.push(
                `| ${e.employeeId} | ${e.name.padEnd(15)} | ${e.gross.toLocaleString('en-IN').padStart(9)} | ${lopStr.padEnd(7)} | ${e.netGross.toLocaleString('en-IN').padStart(12)} | ${(ded?.totalDeductions ?? 0).toLocaleString('en-IN').padStart(13)} | **${(np?.netPay ?? 0).toLocaleString('en-IN')}** |`
            );
        }

        lines.push('', `**Total Net Pay Disbursed: ₹${data.summary.totalNetPayDisbursed.toLocaleString('en-IN')}**`);
        lines.push(`**Headcount: ${data.summary.headcount}  |  Total LOP Deductions: ₹${data.summary.totalLopDeductions.toLocaleString('en-IN')}**`);
        return lines.join('\n');
    }

    static formatCoverLetter(data: ParsedPayroll, additionalNotes?: string): string {
        const lopEmployees = data.earnings.filter((e) => e.lopDays > 0);
        const lopList = lopEmployees
            .map((e) => `  • ${e.name} (${e.employeeId}): ${e.lopDays} day(s), ₹${e.lopDeduction.toLocaleString('en-IN')} deducted`)
            .join('\n');

        return [
            '---',
            '# PAYROLL DISBURSEMENT COVER LETTER',
            `**${data.metadata.organisation}**`,
            '',
            `**Pay Period:** ${data.metadata.payPeriod}`,
            `**Pay Date:** ${data.metadata.payDate}`,
            `**Prepared by:** Payroll Processing Agent (AI-Validated, PAYROLL_V1 Policy)`,
            '',
            '---',
            '',
            'Dear Finance & Accounts Team,',
            '',
            `Please find the payroll disbursement instructions for **${data.metadata.payPeriod}** as detailed below.`,
            '',
            '**Disbursement Summary**',
            `- Total Headcount: **${data.summary.headcount} employees**`,
            `- Total Working Days: **${data.metadata.totalWorkingDays}**`,
            `- Total Gross Payroll: ₹${data.summary.totalGrossPayroll.toLocaleString('en-IN')}`,
            `- Total LOP Deductions: ₹${data.summary.totalLopDeductions.toLocaleString('en-IN')}`,
            `- Total PF (Employee): ₹${data.summary.totalPfEmployee.toLocaleString('en-IN')}`,
            `- Total Professional Tax: ₹${data.summary.totalProfessionalTax.toLocaleString('en-IN')}`,
            `- Total TDS: ₹${data.summary.totalTds.toLocaleString('en-IN')}`,
            `- **Total Net Pay Disbursed: ₹${data.summary.totalNetPayDisbursed.toLocaleString('en-IN')}**`,
            '',
            lopEmployees.length > 0
                ? `**Loss of Pay (LOP) Employees (${lopEmployees.length}):**\n${lopList}`
                : '**Loss of Pay:** None',
            '',
            'All calculations have been validated against PAYROLL_V1 policy. All formulas (HRA 40%, DA 10%, PF 12%, LOP pro-rata) have passed automated verification.',
            '',
            additionalNotes ? `**Additional Notes:** ${additionalNotes}\n` : '',
            'Kindly process the disbursements to the individual bank accounts as per the NET PAY register attached.',
            '',
            'Regards,',
            `**${data.metadata.preparedBy}** (AI-Assisted)`,
            data.metadata.organisation,
            '---',
        ].filter((l) => l !== undefined).join('\n');
    }
}
