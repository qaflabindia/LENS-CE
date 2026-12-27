import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CAPABILITY_NAMES } from '../agents/constants.js';

const skillPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../skills/document-spreadsheet/SKILL.md',
);

describe('document-spreadsheet skill', () => {
    it('defines the complete spreadsheet intelligence and MIS lifecycle', async () => {
        const content = await readFile(skillPath, 'utf8');
        const requiredConcepts = [
            'Spreadsheet Intelligence and MIS Reporting',
            'Discover and inventory',
            'Model the MIS requirement',
            'Validate and transform source data',
            'Generate or modify the workbook',
            'Recalculate, validate, and reconcile',
            'Visual and business review',
            'Audit and output contract',
            'named ranges',
            'dynamic-array formulas',
            'template hash stability',
            'exit non-zero',
        ];

        for (const concept of requiredConcepts) {
            expect(content).toContain(concept);
        }
    });

    it('uses supported LENS capabilities and rejects spreadsheet-unsafe fallbacks', async () => {
        const content = await readFile(skillPath, 'utf8');
        const requiredCapabilities = [
            CAPABILITY_NAMES.CLAIM_TASK,
            CAPABILITY_NAMES.LIST_SHARED_FILES,
            CAPABILITY_NAMES.DISCOVER_CAPABILITIES,
            CAPABILITY_NAMES.PYTHON_ENVIRONMENT,
            CAPABILITY_NAMES.CODE_WRITE_FILE,
            CAPABILITY_NAMES.CODE_RUN_SCRIPT,
            CAPABILITY_NAMES.CODE_READ_FILE,
            CAPABILITY_NAMES.LOG_EVENT,
            CAPABILITY_NAMES.COMPLETE_STEP,
            CAPABILITY_NAMES.SUBMIT_TASK,
            CAPABILITY_NAMES.HOLD_TASK,
            CAPABILITY_NAMES.SUBMIT_VISUAL_EVIDENCE,
            CAPABILITY_NAMES.APPROVE_TASK,
            CAPABILITY_NAMES.REQUEST_REWORK,
            CAPABILITY_NAMES.REJECT_TASK,
        ];

        for (const capability of requiredCapabilities) {
            expect(content).toContain(`\`${capability}\``);
        }

        expect(content).toContain('Do not use `validate_file` or `generate_report` for Excel workbook integrity');
        expect(content).not.toContain('Call `read_shared_file`');
    });

    it('keeps discovery metadata compact and the body below the LENS authoring limit', async () => {
        const content = await readFile(skillPath, 'utf8');
        const frontmatterEnd = content.indexOf('\n---\n', 3);
        const frontmatter = content.slice(3, frontmatterEnd);
        const body = content.slice(frontmatterEnd + 5);
        const description = frontmatter.match(/description:\s*>\n([\s\S]*?)\nversion:/)?.[1]
            .replace(/^\s+/gm, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        const wordCount = body.trim().split(/\s+/).length;

        expect(frontmatter).toContain('name: document-spreadsheet');
        expect(description?.length).toBeGreaterThan(40);
        expect(description?.length).toBeLessThan(500);
        expect(wordCount).toBeLessThan(2_000);
        expect(body).not.toMatch(/\b[Yy]ou\b/);
    });
});
