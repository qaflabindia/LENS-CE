import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAPABILITY_NAMES } from '../../constants.js';
import type {
    AgentCapabilityCall,
    CapabilityExecutionContext,
    CapabilityHandler,
} from '../capability.types.js';

const previousSharedPath = process.env.LENS_SHARED_PATH;
const previousToolsets = process.env.LENS_ENABLED_TOOLSETS;

let sharedRoot: string;
let workspaceRoot: string;
let handler: CapabilityHandler;

const context: CapabilityExecutionContext = {
    agentUserId: 'agent-user-1',
    agentEmail: 'agent@example.com',
    agentDid: 'did:lens:agent-user-1',
    sessionKey: 'session-key',
    anchoringFailureMode: 'queue_for_retry',
    sandboxed: true,
};

function call(input: Record<string, unknown>): AgentCapabilityCall {
    return {
        id: 'call-1',
        name: CAPABILITY_NAMES.CONVERT_PDF_TO_PPTX,
        input,
        orgId: 'org-1',
        taskId: 'task-1',
        agentRole: 'DOER',
        sessionKey: 'session-key',
        workspaceRootId: 'workspace',
    };
}

async function makeTestPdf(destPath: string, pageTexts: string[]) {
    const doc = new PDFDocument({ autoFirstPage: false });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    const finished = new Promise<void>((resolve) => doc.on('end', () => resolve()));

    for (const text of pageTexts) {
        doc.addPage();
        if (text) doc.fontSize(14).text(text);
    }
    doc.end();
    await finished;
    await writeFile(destPath, Buffer.concat(chunks));
}

async function loadHandler() {
    vi.resetModules();
    sharedRoot = await mkdtemp(path.join(os.tmpdir(), 'lens-pdf-to-pptx-'));
    process.env.LENS_SHARED_PATH = sharedRoot;
    process.env.LENS_ENABLED_TOOLSETS = 'document_conversion';
    workspaceRoot = path.join(sharedRoot, 'org-1', 'workspace');
    await mkdir(workspaceRoot, { recursive: true });

    const registryModule = await import('../capability.registry.js');
    await import('./convert-pdf-to-pptx.js');
    const registeredHandler = registryModule.taskCapabilityRegistry.getHandler(CAPABILITY_NAMES.CONVERT_PDF_TO_PPTX);
    if (!registeredHandler) {
        throw new Error('convert_pdf_to_pptx handler was not registered');
    }
    handler = registeredHandler;
}

describe('convert_pdf_to_pptx', () => {
    beforeEach(async () => {
        await loadHandler();
    });

    afterEach(async () => {
        if (sharedRoot) {
            await rm(sharedRoot, { recursive: true, force: true });
        }
        if (previousSharedPath === undefined) delete process.env.LENS_SHARED_PATH;
        else process.env.LENS_SHARED_PATH = previousSharedPath;
        if (previousToolsets === undefined) delete process.env.LENS_ENABLED_TOOLSETS;
        else process.env.LENS_ENABLED_TOOLSETS = previousToolsets;
        vi.resetModules();
    });

    it('converts a multi-page PDF into a .pptx deck in the workspace', async () => {
        const pdfPath = path.join(workspaceRoot, 'brief.pdf');
        await makeTestPdf(pdfPath, [
            'Quarterly Update\nRevenue grew 12% quarter over quarter.\nChurn held steady at 3%.',
            'Next Steps\nExpand the sales team.\nShip the new pricing page.',
        ]);

        const result = await handler(call({ filePath: 'brief.pdf' }), context);

        expect(result.ok).toBe(true);
        expect(result.output?.savedAs).toBe('brief.pptx');
        expect(result.output?.pagesConverted).toBe(2);
        expect(result.output?.slideCount).toBe(3);

        const outputPath = path.join(workspaceRoot, 'brief.pptx');
        const stats = await stat(outputPath);
        expect(stats.size).toBeGreaterThan(0);

        const header = (await readFile(outputPath)).subarray(0, 2).toString('ascii');
        expect(header).toBe('PK');
    });

    it('rejects non-pdf sources', async () => {
        await writeFile(path.join(workspaceRoot, 'notes.txt'), 'hello');
        const result = await handler(call({ filePath: 'notes.txt' }), context);

        expect(result.ok).toBe(false);
        expect(result.error?.code).toBe('UNSUPPORTED');
    });

    it('rejects paths outside the workspace', async () => {
        await writeFile(path.join(sharedRoot, 'org-1', 'outside.pdf'), 'not a workspace file');
        const result = await handler(call({ filePath: '../outside.pdf' }), context);

        expect(result.ok).toBe(false);
        expect(result.error?.code).toBe('INVALID_INPUT');
    });

    it('reports NOT_FOUND for a missing source file', async () => {
        const result = await handler(call({ filePath: 'missing.pdf' }), context);

        expect(result.ok).toBe(false);
        expect(result.error?.code).toBe('NOT_FOUND');
    });

    it('avoids overwriting an existing file with the same name', async () => {
        const pdfPath = path.join(workspaceRoot, 'report.pdf');
        await makeTestPdf(pdfPath, ['Hello world']);
        await writeFile(path.join(workspaceRoot, 'report.pptx'), 'not a real deck');

        const result = await handler(call({ filePath: 'report.pdf' }), context);

        expect(result.ok).toBe(true);
        expect(result.output?.savedAs).toBe('report-1.pptx');
    });

    describe('outline mode', () => {
        it('renders a curated outline instead of the raw page dump', async () => {
            const pdfPath = path.join(workspaceRoot, 'scanned.pdf');
            // Deliberately garbled "OCR-like" source text — outline mode should
            // ignore it entirely and render only the caller-supplied outline.
            await makeTestPdf(pdfPath, ['Q u a r t e r l y   R e p o r t\nr3v3nu3 up']);

            const result = await handler(call({
                filePath: 'scanned.pdf',
                title: 'Quarterly Report',
                outline: [
                    { heading: 'Revenue', bullets: ['Revenue grew 12% QoQ', 'Churn held at 3%'] },
                    {
                        heading: 'Regional Breakdown',
                        table: { headers: ['Region', 'Revenue'], rows: [['APAC', '$1.2M'], ['EMEA', '$0.9M']] },
                    },
                ],
            }), context);

            expect(result.ok).toBe(true);
            expect(result.output?.mode).toBe('outline');
            expect(result.output?.outlineSlideCount).toBe(2);
            expect(result.output?.slideCount).toBe(3);
            expect(result.output?.pagesConverted).toBeUndefined();

            const outputPath = path.join(workspaceRoot, 'scanned.pptx');
            const stats = await stat(outputPath);
            expect(stats.size).toBeGreaterThan(0);
        });

        it('rejects an outline entry with neither bullets nor a table', async () => {
            const pdfPath = path.join(workspaceRoot, 'brief2.pdf');
            await makeTestPdf(pdfPath, ['Some text']);

            const result = await handler(call({
                filePath: 'brief2.pdf',
                outline: [{ heading: 'Empty slide' }],
            }), context);

            expect(result.ok).toBe(false);
            expect(result.error?.code).toBe('INVALID_INPUT');
            expect(result.error?.message).toContain('outline[0]');
        });

        it('rejects an outline entry missing a heading', async () => {
            const pdfPath = path.join(workspaceRoot, 'brief3.pdf');
            await makeTestPdf(pdfPath, ['Some text']);

            const result = await handler(call({
                filePath: 'brief3.pdf',
                outline: [{ bullets: ['no heading here'] }],
            }), context);

            expect(result.ok).toBe(false);
            expect(result.error?.code).toBe('INVALID_INPUT');
        });

        it('rejects a non-array outline', async () => {
            const pdfPath = path.join(workspaceRoot, 'brief4.pdf');
            await makeTestPdf(pdfPath, ['Some text']);

            const result = await handler(call({ filePath: 'brief4.pdf', outline: { heading: 'oops' } }), context);

            expect(result.ok).toBe(false);
            expect(result.error?.code).toBe('INVALID_INPUT');
        });
    });
});
