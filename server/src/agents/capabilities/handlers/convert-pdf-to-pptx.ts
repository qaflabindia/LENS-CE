import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { PDFParse } from 'pdf-parse';
import pptxgen from 'pptxgenjs';
import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { resolveWorkspaceRoot, resolveExistingPathWithin, resolveWritablePathWithin, workspacePathGuard } from './shared-paths.js';

const HARD_MAX_PAGES = 150;
const DEFAULT_MAX_PAGES = 60;
const MAX_BULLETS_PER_SLIDE = 16;
const MAX_OUTLINE_SLIDES = 150;
const MAX_TABLE_ROWS = 40;

const PALETTE = {
    titleBackground: '1E2761',
    titleText: 'FFFFFF',
    titleAccent: 'CADCFC',
    headerText: '1E2761',
    bodyText: '2B2B2B',
    mutedText: '6B7280',
};

interface PdfPage {
    num: number;
    text: string;
}

interface OutlineTableSpec {
    headers?: string[];
    rows: string[][];
}

interface OutlineItem {
    heading: string;
    bullets?: string[];
    table?: OutlineTableSpec;
    notes?: string;
}

function splitIntoLines(pageText: string): string[] {
    return pageText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
}

function bulletFontSize(lineCount: number): number {
    if (lineCount <= 6) return 20;
    if (lineCount <= 10) return 16;
    if (lineCount <= MAX_BULLETS_PER_SLIDE) return 13;
    return 11;
}

function deriveHeadingAndBody(lines: string[], pageNum: number): { heading: string; body: string[] } {
    if (lines.length > 1 && lines[0].length <= 70) {
        return { heading: lines[0], body: lines.slice(1) };
    }
    return { heading: `Page ${pageNum}`, body: lines };
}

/**
 * Validates a caller-supplied slide outline. Kept deliberately strict — this is
 * the path where an agent's own reasoning (OCR cleanup, table reconstruction,
 * condensation) drives deck content, so malformed input should fail loudly
 * rather than render a broken or misleading slide.
 */
function parseOutline(raw: unknown): OutlineItem[] | string {
    if (!Array.isArray(raw)) return 'outline must be an array of slide objects';
    if (raw.length === 0) return 'outline must contain at least one slide';
    if (raw.length > MAX_OUTLINE_SLIDES) return `outline cannot exceed ${MAX_OUTLINE_SLIDES} slides`;

    const items: OutlineItem[] = [];
    for (let i = 0; i < raw.length; i += 1) {
        const entry = raw[i] as Record<string, unknown> | null;
        if (!entry || typeof entry !== 'object') return `outline[${i}] must be an object`;

        const heading = typeof entry.heading === 'string' ? entry.heading.trim() : '';
        if (!heading) return `outline[${i}].heading is required`;

        const bullets = Array.isArray(entry.bullets)
            ? entry.bullets.filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
            : undefined;

        let table: OutlineTableSpec | undefined;
        if (entry.table && typeof entry.table === 'object') {
            const t = entry.table as Record<string, unknown>;
            const rawRows = Array.isArray(t.rows) ? t.rows : [];
            const rows = rawRows
                .filter((r): r is unknown[] => Array.isArray(r))
                .map((r) => r.map((cell) => String(cell)));
            if (rows.length === 0) return `outline[${i}].table.rows must be a non-empty array of rows`;
            const headers = Array.isArray(t.headers) ? t.headers.map((h) => String(h)) : undefined;
            table = { headers, rows: rows.slice(0, MAX_TABLE_ROWS) };
        }

        if (!(bullets && bullets.length > 0) && !table) {
            return `outline[${i}] needs either a non-empty "bullets" array or a "table"`;
        }

        items.push({
            heading,
            bullets: bullets && bullets.length > 0 ? bullets : undefined,
            table,
            notes: typeof entry.notes === 'string' ? entry.notes : undefined,
        });
    }
    return items;
}

function addOutlineSlide(pres: pptxgen, item: OutlineItem): void {
    const slide = pres.addSlide();
    slide.background = { color: 'FFFFFF' };
    slide.addText(item.heading, {
        x: 0.6, y: 0.4, w: 12.1, h: 0.8,
        fontSize: 28, bold: true, color: PALETTE.headerText, fontFace: 'Calibri',
    });

    if (item.table) {
        const { headers, rows } = item.table;
        const tableRows = [];
        if (headers && headers.length > 0) {
            tableRows.push(headers.map((h) => ({
                text: h,
                options: { bold: true, color: PALETTE.titleText, fill: { color: PALETTE.headerText }, fontSize: 12 },
            })));
        }
        for (const row of rows) {
            tableRows.push(row.map((cell) => ({ text: cell, options: { color: PALETTE.bodyText, fontSize: 11 } })));
        }
        slide.addTable(tableRows, {
            x: 0.6, y: 1.5, w: 12.1, h: 5.2,
            fontSize: 11, fontFace: 'Calibri',
            border: { type: 'solid', color: 'D9D9D9', pt: 0.5 },
            autoPage: false,
        });
    } else {
        const bullets = item.bullets ?? [];
        const displayed = bullets.slice(0, MAX_BULLETS_PER_SLIDE);
        const remainder = bullets.length - displayed.length;
        const bulletItems = displayed.map((line, index) => ({
            text: line,
            options: {
                bullet: true,
                color: PALETTE.bodyText,
                breakLine: index < displayed.length - 1 || remainder > 0,
            },
        }));
        if (remainder > 0) {
            bulletItems.push({
                text: `+${remainder} more point${remainder === 1 ? '' : 's'}`,
                options: { bullet: true, color: PALETTE.mutedText, breakLine: false },
            });
        }
        slide.addText(bulletItems, {
            x: 0.6, y: 1.5, w: 12.1, h: 5.4,
            fontSize: bulletFontSize(bullets.length), color: PALETTE.bodyText,
            fontFace: 'Calibri', valign: 'top', paraSpaceAfter: 8,
        });
    }

    const notesFallback = item.table
        ? [item.table.headers?.join(' | '), ...item.table.rows.map((r) => r.join(' | '))].filter(Boolean).join('\n')
        : (item.bullets ?? []).join('\n');
    slide.addNotes(item.notes ?? notesFallback);
}

registerCapability(
    {
        name: CAPABILITY_NAMES.CONVERT_PDF_TO_PPTX,
        description:
            'Converts a PDF file from the workspace into a PowerPoint (.pptx) deck. Two modes: (1) raw — one slide per PDF page, mechanical text-to-bullet dump, no reasoning applied; use for quick conversions. (2) outline — pass a curated "outline" array (built by first calling extract_pdf_text and reasoning over OCR quality, tables, and dense paragraphs) to control exactly what each slide says; use this when the source PDF mixes clean text, OCR/scanned pages, and tables, since the raw mode cannot tell those apart. Saves the result to the workspace and returns the output filename.',
        inputSchema: {
            type: 'object',
            properties: {
                filePath: {
                    type: 'string',
                    description: 'Workspace-relative path to the source .pdf file, as returned by list_shared_files.',
                },
                title: {
                    type: 'string',
                    description: 'Title for the deck\'s title slide. Defaults to the PDF\'s own metadata title, or its filename.',
                },
                maxPages: {
                    type: 'integer',
                    description: `Raw mode only. Maximum number of PDF pages to convert, in page order. Defaults to ${DEFAULT_MAX_PAGES}, capped at ${HARD_MAX_PAGES}. Ignored when "outline" is supplied.`,
                    minimum: 1,
                    maximum: HARD_MAX_PAGES,
                },
                outline: {
                    type: 'array',
                    description: `Optional curated slide plan — when present, this drives slide content instead of the raw per-page dump. One entry per slide (after the title slide), up to ${MAX_OUTLINE_SLIDES}. Each entry needs a "heading" plus either a non-empty "bullets" array of strings or a "table" object ({ headers?: string[], rows: string[][] }); "notes" is optional speaker-notes text (defaults to the bullets/table joined). Build this by calling extract_pdf_text first and reasoning over the extracted text — cleaning OCR noise, condensing paragraphs to real bullets, reconstructing tables — rather than passing raw page text through unmodified.`,
                    items: { type: 'object' },
                },
                outputFilename: {
                    type: 'string',
                    description: 'Optional output filename. Defaults to "<source-basename>.pptx"; a numeric suffix is added on collision.',
                },
            },
            required: ['filePath'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'WRITE',
        inputGuard: workspacePathGuard('filePath'),
        toolset: 'data',
        maxOutputChars: 4000,
        requires: {
            toolsets: ['document_conversion'],
            packages: ['pdf-parse', 'pptxgenjs'],
        },
        setup: {
            missingMessage: 'PDF-to-PPTX conversion requires the document_conversion toolset.',
            instructions: 'Add "document_conversion" to the LENS_ENABLED_TOOLSETS environment variable and restart the LENS server. Both dependencies (pdf-parse, pptxgenjs) ship with LENS by default.',
            selfServiceable: true,
            configKey: 'LENS_ENABLED_TOOLSETS',
        },
    },
    async (call) => {
        const { filePath, title, maxPages, outputFilename, outline: rawOutline } = call.input as {
            filePath: string;
            title?: string;
            maxPages?: number;
            outputFilename?: string;
            outline?: unknown;
        };

        if (path.extname(filePath).toLowerCase() !== '.pdf') {
            return fail(`"${filePath}" is not a .pdf file — this tool only converts PDF sources.`, 'UNSUPPORTED', false);
        }

        let outlineItems: OutlineItem[] | undefined;
        if (rawOutline !== undefined) {
            const parsed = parseOutline(rawOutline);
            if (typeof parsed === 'string') {
                return fail(parsed, 'INVALID_INPUT', false);
            }
            outlineItems = parsed;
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

        const parser = new PDFParse({ data: pdfBuffer });
        let totalPages: number;
        let pdfTitle: string | undefined;
        let rawPages: PdfPage[] = [];
        try {
            const info = await parser.getInfo();
            totalPages = info.total;
            pdfTitle = typeof info.info?.Title === 'string' ? info.info.Title.trim() : undefined;

            if (!outlineItems) {
                const pageLimit = Math.min(maxPages ?? DEFAULT_MAX_PAGES, HARD_MAX_PAGES);
                const textResult = await parser.getText({ first: Math.min(totalPages, pageLimit) });
                rawPages = textResult.pages;
            }
        } catch (err: unknown) {
            const error = err as { message?: string };
            return fail(`Could not parse "${filePath}" as a PDF: ${error.message ?? 'unknown error'}`, 'PARSE_ERROR', false);
        } finally {
            await parser.destroy();
        }

        if (!outlineItems && rawPages.length === 0) {
            return fail(`"${filePath}" has no pages to convert.`, 'UNSUPPORTED', false);
        }

        const baseName = path.basename(filePath, path.extname(filePath));
        const deckTitle = (title ?? pdfTitle ?? baseName).trim() || baseName;

        const pres = new pptxgen();
        pres.layout = 'LAYOUT_WIDE';
        pres.title = deckTitle;

        const titleSlide = pres.addSlide();
        titleSlide.background = { color: PALETTE.titleBackground };
        titleSlide.addText(deckTitle, {
            x: 0.7, y: 2.6, w: 11.9, h: 1.6,
            fontSize: 40, bold: true, color: PALETTE.titleText, fontFace: 'Calibri',
        });
        titleSlide.addText(`Converted from ${path.basename(filePath)} · ${totalPages} page${totalPages === 1 ? '' : 's'}`, {
            x: 0.7, y: 4.2, w: 11.9, h: 0.6,
            fontSize: 16, color: PALETTE.titleAccent, fontFace: 'Calibri',
        });

        let emptyPageCount = 0;
        if (outlineItems) {
            for (const item of outlineItems) {
                addOutlineSlide(pres, item);
            }
        } else {
            for (const page of rawPages) {
                const lines = splitIntoLines(page.text);
                const slide = pres.addSlide();
                slide.background = { color: 'FFFFFF' };

                if (lines.length === 0) {
                    emptyPageCount += 1;
                    slide.addText(`Page ${page.num}`, {
                        x: 0.6, y: 0.4, w: 12.1, h: 0.8,
                        fontSize: 28, bold: true, color: PALETTE.headerText, fontFace: 'Calibri',
                    });
                    slide.addText('[No extractable text — this page may be a scanned image or contain only graphics.]', {
                        x: 0.6, y: 1.6, w: 12.1, h: 1,
                        fontSize: 14, italic: true, color: PALETTE.mutedText, fontFace: 'Calibri',
                    });
                    slide.addNotes(page.text);
                    continue;
                }

                const { heading, body } = deriveHeadingAndBody(lines, page.num);
                const displayed = body.slice(0, MAX_BULLETS_PER_SLIDE);
                const remainder = body.length - displayed.length;

                slide.addText(heading, {
                    x: 0.6, y: 0.4, w: 12.1, h: 0.8,
                    fontSize: 28, bold: true, color: PALETTE.headerText, fontFace: 'Calibri',
                });

                const bulletItems = displayed.map((line, index) => ({
                    text: line,
                    options: {
                        bullet: true,
                        color: PALETTE.bodyText,
                        breakLine: index < displayed.length - 1 || remainder > 0,
                    },
                }));
                if (remainder > 0) {
                    bulletItems.push({
                        text: `+${remainder} more line${remainder === 1 ? '' : 's'} — see speaker notes for full text`,
                        options: { bullet: true, color: PALETTE.mutedText, breakLine: false },
                    });
                }

                slide.addText(bulletItems, {
                    x: 0.6, y: 1.5, w: 12.1, h: 5.4,
                    fontSize: bulletFontSize(body.length), color: PALETTE.bodyText,
                    fontFace: 'Calibri', valign: 'top', paraSpaceAfter: 8,
                });

                slide.addNotes(page.text);
            }
        }

        const rawDesiredName = path.basename((outputFilename?.trim() || baseName)).replace(/\.pptx$/i, '');
        let finalName = `${rawDesiredName}.pptx`;
        let attempt = 1;
        while (attempt < 50 && await stat(path.join(workspaceRoot, finalName)).then(() => true, () => false)) {
            finalName = `${rawDesiredName}-${attempt}.pptx`;
            attempt += 1;
        }
        const outputPath = await resolveWritablePathWithin(workspaceRoot, finalName);
        if (!outputPath) {
            return fail('Could not resolve a safe output path for the converted deck.', 'IO_ERROR', false);
        }

        try {
            await pres.writeFile({ fileName: outputPath });
        } catch (err: unknown) {
            const error = err as { message?: string };
            return fail(`Failed to write the converted deck: ${error.message ?? 'unknown error'}`, 'IO_ERROR', false);
        }

        const slideCount = (outlineItems ? outlineItems.length : rawPages.length) + 1;
        return ok({
            filePath,
            savedAs: finalName,
            mode: outlineItems ? 'outline' : 'raw',
            slideCount,
            pagesConverted: outlineItems ? undefined : rawPages.length,
            outlineSlideCount: outlineItems ? outlineItems.length : undefined,
            totalPagesInSource: totalPages,
            truncated: outlineItems ? undefined : totalPages > rawPages.length,
            emptyTextPages: outlineItems ? undefined : emptyPageCount,
            message: outlineItems
                ? `Built a ${slideCount}-slide deck from the supplied outline (${totalPages}-page source). Reference it as: ${finalName}`
                : `Converted ${rawPages.length} of ${totalPages} page(s) to a ${slideCount}-slide deck. Reference it as: ${finalName}`,
        });
    },
);
