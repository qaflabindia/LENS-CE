import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { PayrollProcessorService } from '../../../services/payroll-processor.service.js';
import { setCachedValidation } from './file-io-cache.js';
import { resolveWorkspaceRoot, resolveExistingPathWithin } from './shared-paths.js';

function isPayrollCsv(content: string): boolean {
    return content.includes('EARNINGS') && content.includes('DEDUCTIONS') && content.includes('NET PAY');
}

registerCapability(
    {
        name: 'validate_file',
        description: 'Validates a data file from the agent workspace root. Auto-detects file type: for payroll CSV files (containing EARNINGS/DEDUCTIONS/NET PAY sections) it runs full payroll validation — schema, data types, null checks, workday ceiling, days-worked, pay calculations, and totals cross-check. Returns a detailed validation report with pass/fail status for each check.',
        inputSchema: {
            type: 'object',
            properties: {
                filename: {
                    type: 'string',
                    description: 'Filename in the workspace root to validate (e.g. "may-2026-payroll-register.csv"). Leave blank to auto-select the first CSV file found.',
                },
            },
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        toolset: 'data',
        maxOutputChars: 6000,
    },
    async (call) => {
        let { filename } = call.input as { filename?: string };
        const workspaceRoot = await resolveWorkspaceRoot(call.workspaceRootId, call.orgId, call.workspaceUserId ?? undefined);

        if (!filename) {
            try {
                const { readdir } = await import('node:fs/promises');
                const entries = await readdir(workspaceRoot);
                filename = entries.find((e) => e.endsWith('.csv')) ?? '';
            } catch {
                return fail('Could not list workspace root folder', 'IO_ERROR', false);
            }
        }

        const safe = path.basename(filename);
        const fullPath = safe ? await resolveExistingPathWithin(workspaceRoot, safe) : null;
        if (!fullPath) {
            return fail('Invalid filename', 'INVALID_INPUT', false);
        }

        let content: string;
        try {
            content = await readFile(fullPath, 'utf-8');
        } catch {
            return fail(`File "${safe}" not found in workspace`, 'NOT_FOUND', false);
        }

        if (isPayrollCsv(content)) {
            const result = PayrollProcessorService.validateCsv(content);
            setCachedValidation(call.orgId, safe, result);
            return ok({
                filename: safe,
                fileType: 'payroll_csv',
                passed: result.passed,
                errorCount: result.errorCount,
                warningCount: result.warningCount,
                report: PayrollProcessorService.formatValidationReport(result),
            });
        }

        // Generic CSV: count rows/cols and check for obvious issues
        const lines = content.split('\n').filter((l) => l.trim());
        const headers = lines[0]?.split(',').map((h) => h.trim()) ?? [];
        const dataRows = lines.slice(1).filter((l) => !l.startsWith('TOTAL'));
        const emptyFieldCount = dataRows.reduce((n, row) => {
            const cols = row.split(',');
            return n + cols.filter((c) => c.trim() === '').length;
        }, 0);

        const passed = emptyFieldCount === 0;
        return ok({
            filename: safe,
            fileType: 'generic_csv',
            passed,
            rows: dataRows.length,
            columns: headers.length,
            emptyFields: emptyFieldCount,
            report: passed
                ? `✅ ${safe}: ${dataRows.length} rows × ${headers.length} columns — no empty fields found.`
                : `⚠️ ${safe}: ${emptyFieldCount} empty field(s) found across ${dataRows.length} rows.`,
        });
    },
);
