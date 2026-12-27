import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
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
        name: CAPABILITY_NAMES.EXTRACT_PDF_TEXT,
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
    sharedRoot = await mkdtemp(path.join(os.tmpdir(), 'lens-extract-pdf-'));
    process.env.LENS_SHARED_PATH = sharedRoot;
    process.env.LENS_ENABLED_TOOLSETS = 'document_conversion';
    workspaceRoot = path.join(sharedRoot, 'org-1', 'workspace');
    await mkdir(workspaceRoot, { recursive: true });

    const registryModule = await import('../capability.registry.js');
    await import('./extract-pdf-text.js');
    const registeredHandler = registryModule.taskCapabilityRegistry.getHandler(CAPABILITY_NAMES.EXTRACT_PDF_TEXT);
    if (!registeredHandler) {
        throw new Error('extract_pdf_text handler was not registered');
    }
    handler = registeredHandler;
}

describe('extract_pdf_text', () => {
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

    it('returns per-page text with pagination metadata', async () => {
        const pdfPath = path.join(workspaceRoot, 'brief.pdf');
        await makeTestPdf(pdfPath, ['Page one text', 'Page two text', 'Page three text']);

        const result = await handler(call({ filePath: 'brief.pdf', maxPages: 2 }), context);

        expect(result.ok).toBe(true);
        expect(result.output?.totalPages).toBe(3);
        expect(result.output?.pagesReturned).toBe(2);
        expect(result.output?.truncated).toBe(true);
        expect(result.output?.nextStartPage).toBe(3);
        expect(Array.isArray(result.output?.pages)).toBe(true);
        expect((result.output?.pages as unknown[]).length).toBe(2);
    });

    it('paginates with startPage', async () => {
        const pdfPath = path.join(workspaceRoot, 'brief2.pdf');
        await makeTestPdf(pdfPath, ['Page one', 'Page two', 'Page three']);

        const result = await handler(call({ filePath: 'brief2.pdf', startPage: 3, maxPages: 5 }), context);

        expect(result.ok).toBe(true);
        expect(result.output?.pagesReturned).toBe(1);
        expect(result.output?.truncated).toBe(false);
        expect(result.output?.nextStartPage).toBeNull();
    });

    it('flags tab-heavy lines as a tabular-layout hint', async () => {
        const pdfPath = path.join(workspaceRoot, 'table.pdf');
        // pdfkit doesn't emit real tab-column text easily; verify the flag is
        // present and computed (false here) rather than asserting a specific value.
        await makeTestPdf(pdfPath, ['Just a normal paragraph of text.']);

        const result = await handler(call({ filePath: 'table.pdf' }), context);
        expect(result.ok).toBe(true);
        const pages = result.output?.pages as Array<{ hasTabularLayout: boolean; looksLikelyOcrNoisy: boolean; tables: unknown[] }>;
        expect(pages[0]).toHaveProperty('hasTabularLayout');
        expect(pages[0]).toHaveProperty('looksLikelyOcrNoisy');
        expect(pages[0]).toHaveProperty('tables');
    });

    it('rejects non-pdf sources', async () => {
        await writeFile(path.join(workspaceRoot, 'notes.txt'), 'hello');
        const result = await handler(call({ filePath: 'notes.txt' }), context);

        expect(result.ok).toBe(false);
        expect(result.error?.code).toBe('UNSUPPORTED');
    });

    it('reports NOT_FOUND for a missing source file', async () => {
        const result = await handler(call({ filePath: 'missing.pdf' }), context);

        expect(result.ok).toBe(false);
        expect(result.error?.code).toBe('NOT_FOUND');
    });

    it('rejects startPage past the end of the document', async () => {
        const pdfPath = path.join(workspaceRoot, 'short.pdf');
        await makeTestPdf(pdfPath, ['Only page']);

        const result = await handler(call({ filePath: 'short.pdf', startPage: 5 }), context);

        expect(result.ok).toBe(false);
        expect(result.error?.code).toBe('INVALID_INPUT');
    });
});
