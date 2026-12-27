import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { PayrollProcessorService } from '../../../services/payroll-processor.service.js';
import { getCachedValidation, setCachedValidation } from './file-io-cache.js';
import { resolveWorkspaceRoot, resolveExistingPathWithin, resolveWritablePathWithin } from './shared-paths.js';

const sanitizePdfText = (value: string) => value
    .replace(/₹/g, 'Rs. ')
    .replace(/[–—]/g, '-')
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, '');

const escapePdfText = (value: string) => value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

const wrapPdfLine = (line: string, width = 92) => {
    if (line.length <= width) return [line];
    const words = line.split(/\s+/);
    const wrapped: string[] = [];
    let current = '';
    for (const word of words) {
        if (!current) {
            current = word;
            continue;
        }
        if (`${current} ${word}`.length > width) {
            wrapped.push(current);
            current = word;
        } else {
            current = `${current} ${word}`;
        }
    }
    if (current) wrapped.push(current);
    return wrapped.length ? wrapped : [''];
};

const createTextPdfBuffer = (content: string) => {
    const lines = sanitizePdfText(content)
        .split(/\r?\n/)
        .flatMap((line) => wrapPdfLine(line));
    const linesPerPage = 50;
    const pages: string[][] = [];
    for (let index = 0; index < lines.length; index += linesPerPage) {
        pages.push(lines.slice(index, index + linesPerPage));
    }
    if (pages.length === 0) pages.push(['']);

    const fontObjectNumber = 3 + pages.length * 2;
    const objects: string[] = [];
    const pageRefs = pages.map((_, index) => `${3 + index * 2} 0 R`).join(' ');

    objects.push('<< /Type /Catalog /Pages 2 0 R >>');
    objects.push(`<< /Type /Pages /Kids [${pageRefs}] /Count ${pages.length} >>`);

    pages.forEach((pageLines, index) => {
        const pageObjectNumber = 3 + index * 2;
        const contentObjectNumber = pageObjectNumber + 1;
        const textStream = [
            'BT',
            '/F1 10 Tf',
            '50 760 Td',
            '14 TL',
            ...pageLines.map((line) => `(${escapePdfText(line)}) Tj T*`),
            'ET',
        ].join('\n');

        objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontObjectNumber} 0 R >> >> /Contents ${contentObjectNumber} 0 R >>`);
        objects.push(`<< /Length ${Buffer.byteLength(textStream, 'latin1')} >>\nstream\n${textStream}\nendstream`);
    });

    objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    objects.forEach((object, index) => {
        offsets.push(Buffer.byteLength(pdf, 'latin1'));
        pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    });

    const xrefOffset = Buffer.byteLength(pdf, 'latin1');
    pdf += `xref\n0 ${objects.length + 1}\n`;
    pdf += '0000000000 65535 f \n';
    for (let index = 1; index < offsets.length; index += 1) {
        pdf += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

    return Buffer.from(pdf, 'latin1');
};

registerCapability(
    {
        name: 'generate_report',
        description: 'Generates a formatted report artifact from a validated data file. For payroll CSV files produces either a per-employee summary table or a disbursement cover letter (or both). Must call validate_file successfully before calling this.',
        inputSchema: {
            type: 'object',
            properties: {
                filename: {
                    type: 'string',
                    description: 'Filename that was previously validated with validate_file.',
                },
                reportType: {
                    type: 'string',
                    enum: ['summary', 'cover_letter', 'both'],
                    description: '"summary" = employee net-pay table, "cover_letter" = disbursement letter, "both" = summary + letter.',
                },
                additionalNotes: {
                    type: 'string',
                    description: 'Optional notes to include in the cover letter.',
                },
                outputFormat: {
                    type: 'string',
                    enum: ['txt', 'pdf'],
                    description: 'Artifact format. Use "pdf" for payroll documents or when the task requests PDF output. The pdf_renderer toolset is built-in and always available.',
                },
            },
            required: ['filename', 'reportType'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'WRITE',
        toolset: 'data',
        maxOutputChars: 8000,
        requires: {
            // pdf_renderer is the built-in text-to-PDF renderer; always available by default.
            // If someone requests rich PDF (tables, fonts, branding), they need pdf_renderer_rich.
            toolsets: ['pdf_renderer'],
        },
        setup: {
            missingMessage: 'PDF generation requires the pdf_renderer toolset. Add "pdf_renderer" to LENS_ENABLED_TOOLSETS and restart.',
            instructions: 'Set LENS_ENABLED_TOOLSETS=pdf_renderer in your environment variables and restart the LENS server. The basic PDF renderer is built-in and requires no additional packages.',
            selfServiceable: true,
            configKey: 'LENS_ENABLED_TOOLSETS',
        },
    },
    async (call) => {
        const { filename, reportType, additionalNotes } = call.input as {
            filename: string;
            reportType: 'summary' | 'cover_letter' | 'both';
            additionalNotes?: string;
            outputFormat?: 'txt' | 'pdf';
        };

        const safe = path.basename(filename);
        const workspaceRoot = await resolveWorkspaceRoot(call.workspaceRootId, call.orgId, call.workspaceUserId ?? undefined);

        let cached = getCachedValidation(call.orgId, safe);
        if (!cached) {
            const fullPath = await resolveExistingPathWithin(workspaceRoot, safe);
            if (!fullPath) {
                return fail('Invalid filename', 'INVALID_INPUT', false);
            }
            let content: string;
            try {
                content = await readFile(fullPath, 'utf-8');
            } catch {
                return fail(`File "${safe}" not found — run validate_file first`, 'NOT_FOUND', false);
            }
            if (!(content.includes('EARNINGS') && content.includes('DEDUCTIONS'))) {
                return fail(`"${safe}" is not a payroll CSV — report generation only supports payroll files`, 'UNSUPPORTED', false);
            }
            const result = PayrollProcessorService.validateCsv(content);
            if (!result.passed) {
                return fail('Validation errors exist — fix them before generating a report', 'VALIDATION_FAILED', false);
            }
            setCachedValidation(call.orgId, safe, result);
            cached = result;
        }

        if (!cached.data) {
            return fail('No parsed payroll data available — run validate_file first', 'NO_DATA', false);
        }
        if (!cached.passed) {
            return fail('Validation errors exist — fix them before generating a report', 'VALIDATION_FAILED', false);
        }

        const parts: string[] = [];
        if (reportType === 'summary' || reportType === 'both') {
            parts.push(PayrollProcessorService.formatPayrollSummaryTable(cached.data));
        }
        if (reportType === 'cover_letter' || reportType === 'both') {
            parts.push(PayrollProcessorService.formatCoverLetter(cached.data, additionalNotes));
        }

        const reportContent = parts.join('\n\n---\n\n');

        // Save to file — never return PII content directly to the LLM context
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const baseName = path.basename(safe, path.extname(safe));
        const outputFormat = (call.input as { outputFormat?: 'txt' | 'pdf' }).outputFormat || 'txt';
        const outputFilename = `${baseName}-${reportType}-${timestamp}.${outputFormat}`;
        const outputPath = await resolveWritablePathWithin(workspaceRoot, outputFilename);
        if (!outputPath) {
            return fail('Invalid output filename', 'INVALID_INPUT', false);
        }
        await mkdir(workspaceRoot, { recursive: true });
        if (outputFormat === 'pdf') {
            await writeFile(outputPath, createTextPdfBuffer(reportContent));
        } else {
            await writeFile(outputPath, reportContent, 'utf-8');
        }

        return ok({
            filename: safe,
            reportType,
            outputFormat,
            savedAs: outputFilename,
            savedPath: outputFilename,
            lineCount: reportContent.split('\n').length,
            message: `Report saved. Reference it as: ${outputFilename}`,
        });
    },
);
