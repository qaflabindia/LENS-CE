import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PDFParse } from 'pdf-parse';
import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { resolveWorkspaceRoot, resolveExistingPathWithin, workspacePathGuard } from './shared-paths.js';

const HARD_MAX_PAGES = 40;
const DEFAULT_MAX_PAGES = 20;

/**
 * Cheap, non-authoritative signal for the agent — pdf-parse's own column/cell
 * detection (ParseParameters.cellSeparator) emits tab characters between
 * detected columns, so repeated tabs across lines usually means a table-like
 * grid rendered as plain text.
 */
function hasTabularLayout(text: string): boolean {
    const tabbedLines = text.split(/\r?\n/).filter((line) => (line.match(/\t/g) ?? []).length >= 2);
    return tabbedLines.length >= 2;
}

/**
 * Cheap, non-authoritative signal — a high ratio of stray single-character
 * "words" is typical of OCR misrecognition. The agent should still read the
 * actual text and judge quality itself; this flag is a hint, not a verdict.
 */
function looksLikelyOcrNoisy(text: string): boolean {
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length < 8) return false;
    const strayChars = words.filter((w) => w.length === 1 && /[a-zA-Z]/.test(w)).length;
    return strayChars / words.length > 0.15;
}

registerCapability(
    {
        name: CAPABILITY_NAMES.EXTRACT_PDF_TEXT,
        description:
            'Extracts per-page text (and grid-detected tables) from a workspace PDF so the calling agent can read and reason about the actual content — classify pages as clean text, OCR/scanned, table, mixed, or image-only, clean up OCR noise, and condense dense paragraphs — before building a curated outline for convert_pdf_to_pptx. Paginate large PDFs with startPage/maxPages. Table detection only finds grid tables with visible ruling lines; for borderless tables, read the raw text and reconstruct the table yourself using the hasTabularLayout hint.',
        inputSchema: {
            type: 'object',
            properties: {
                filePath: {
                    type: 'string',
                    description: 'Workspace-relative path to the source .pdf file, as returned by list_shared_files.',
                },
                startPage: {
                    type: 'integer',
                    description: '1-based page number to start from. Defaults to 1.',
                    minimum: 1,
                },
                maxPages: {
                    type: 'integer',
                    description: `Number of pages to return starting at startPage. Defaults to ${DEFAULT_MAX_PAGES}, capped at ${HARD_MAX_PAGES}. Call again with a later startPage for the rest of a large PDF.`,
                    minimum: 1,
                    maximum: HARD_MAX_PAGES,
                },
                includeTables: {
                    type: 'boolean',
                    description: 'Run grid-based table detection alongside text extraction. Defaults to true.',
                    default: true,
                },
            },
            required: ['filePath'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        observedContent: true,
        inputGuard: workspacePathGuard('filePath'),
        toolset: 'data',
        maxOutputChars: 14000,
        requires: {
            toolsets: ['document_conversion'],
            packages: ['pdf-parse'],
        },
        setup: {
            missingMessage: 'PDF text extraction requires the document_conversion toolset.',
            instructions: 'Add "document_conversion" to the LENS_ENABLED_TOOLSETS environment variable and restart the LENS server.',
            selfServiceable: true,
            configKey: 'LENS_ENABLED_TOOLSETS',
        },
    },
    async (call) => {
        const { filePath, startPage, maxPages, includeTables } = call.input as {
            filePath: string;
            startPage?: number;
            maxPages?: number;
            includeTables?: boolean;
        };

        if (path.extname(filePath).toLowerCase() !== '.pdf') {
            return fail(`"${filePath}" is not a .pdf file.`, 'UNSUPPORTED', false);
        }

        const workspaceRoot = await resolveWorkspaceRoot(call.workspaceRootId, call.orgId, call.workspaceUserId ?? undefined);
        let sourcePath: string | null;
        try {
            sourcePath = await resolveExistingPathWithin(workspaceRoot, filePath);
        } catch (err: unknown) {
            const error = err as { code?: string };
            if (error.code === 'ENOENT') return fail(`File not found: ${filePath}. Call list_shared_files to confirm the exact path.`, 'NOT_FOUND', false);
            throw err;
        }
        if (!sourcePath) {
            return fail('Path traversal not allowed. Use a workspace-relative path from list_shared_files.', 'INVALID_INPUT', false);
        }

        let pdfBuffer: Buffer;
        try {
            pdfBuffer = await readFile(sourcePath);
        } catch (err: unknown) {
            const error = err as { message?: string };
            return fail(`Cannot read "${filePath}": ${error.message ?? 'unknown error'}`, 'IO_ERROR', false);
        }

        const from = Math.max(1, startPage ?? 1);
        const count = Math.min(maxPages ?? DEFAULT_MAX_PAGES, HARD_MAX_PAGES);
        const wantTables = includeTables ?? true;

        const parser = new PDFParse({ data: pdfBuffer });
        try {
            const info = await parser.getInfo();
            const totalPages = info.total;
            if (from > totalPages) {
                return fail(`startPage ${from} is past the end of the document (${totalPages} pages).`, 'INVALID_INPUT', false);
            }
            const pageNumbers = Array.from(
                { length: Math.min(count, totalPages - from + 1) },
                (_, i) => from + i,
            );

            const textResult = await parser.getText({ partial: pageNumbers });
            const tablesByPage = new Map<number, string[][][]>();
            if (wantTables) {
                const tableResult = await parser.getTable({ partial: pageNumbers });
                for (const page of tableResult.pages) {
                    if (page.tables.length > 0) tablesByPage.set(page.num, page.tables);
                }
            }

            const pages = textResult.pages.map((page) => ({
                num: page.num,
                text: page.text,
                charCount: page.text.length,
                lineCount: page.text.split(/\r?\n/).filter((l) => l.trim()).length,
                hasTabularLayout: hasTabularLayout(page.text),
                looksLikelyOcrNoisy: looksLikelyOcrNoisy(page.text),
                tables: tablesByPage.get(page.num) ?? [],
            }));

            return ok({
                filePath,
                totalPages,
                startPage: from,
                pagesReturned: pages.length,
                truncated: from + pages.length - 1 < totalPages,
                nextStartPage: from + pages.length <= totalPages ? from + pages.length : null,
                pages,
            });
        } catch (err: unknown) {
            const error = err as { message?: string };
            return fail(`Could not parse "${filePath}" as a PDF: ${error.message ?? 'unknown error'}`, 'PARSE_ERROR', false);
        } finally {
            await parser.destroy();
        }
    },
);
