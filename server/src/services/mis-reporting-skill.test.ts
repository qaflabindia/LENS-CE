import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const skillPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../skills/mis-reporting/SKILL.md',
);

describe('mis-reporting skill', () => {
    it('defines a reusable management reporting method', async () => {
        const content = await readFile(skillPath, 'utf8');
        const requiredConcepts = [
            'Load and stage data',
            'Validate and clean',
            'Calculate, slice, and explain',
            'Compose and visualize',
            'Validate and publish',
            'Define the metric contract',
            'Completion standard',
            'closing = opening + inflow - outflow +/- adjustments',
            'comparisons use like-for-like populations',
            'facts from hypotheses',
        ];

        for (const concept of requiredConcepts) {
            expect(content).toContain(concept);
        }
    });

    it('remains independent of source and presentation technology', async () => {
        const content = await readFile(skillPath, 'utf8');

        expect(content).toContain('regardless of source system, file format');
        expect(content).toContain('ERP, CRM, databases, APIs, applications, files');
        expect(content).toMatch(/delivery\s+media/);
        expect(content).not.toContain('PAYROLL_V1');
        expect(content).not.toContain('payroll CSV');
        expect(content).not.toContain('tasks-export-');
        expect(content).not.toContain('workforce-export-');
        expect(content).not.toContain('## Tool Signatures');
    });

    it('keeps discovery broad and instructions compact', async () => {
        const content = await readFile(skillPath, 'utf8');
        const frontmatterEnd = content.indexOf('\n---\n', 3);
        const frontmatter = content.slice(3, frontmatterEnd);
        const body = content.slice(frontmatterEnd + 5);
        const description = frontmatter.match(/description:\s*>\n([\s\S]*?)\nversion:/)?.[1]
            .replace(/^\s+/gm, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        const wordCount = body.trim().split(/\s+/).length;

        expect(frontmatter).toContain('name: mis-reporting');
        expect(frontmatter).toContain('version: 2.2.0');
        expect(description?.length).toBeGreaterThan(100);
        expect(description?.length).toBeLessThan(700);
        expect(wordCount).toBeLessThan(2_000);
        expect(body).not.toMatch(/\b[Yy]ou\b/);
    });

    it('requires purposeful visualization, composition, and interaction analysis', async () => {
        const content = await readFile(skillPath, 'utf8');

        expect(content).toContain('Do not complete an MIS without a visual decision layer');
        expect(content).toContain('contribution analysis');
        expect(content).toContain('composition analysis');
        expect(content).toContain('Choose the visual form');
        expect(content).toContain('Decide on interactivity');
        expect(content).toContain('Default composition');
        expect(content).toContain('reconciliation rules that continue to hold under every supported filter state');
    });

    it('defines dynamic and reusable generation and validation controls', async () => {
        const content = await readFile(skillPath, 'utf8');

        expect(content).toContain('never assume a fixed row count or fixed cell range');
        expect(content).toMatch(/create a parameterized validator when none exists/);
        expect(content).toMatch(/create a parameterized generator when\s+none exists/);
        expect(content).toContain('Record pass or fail by report component');
        expect(content).toContain('dynamic data boundaries handle growth and shrinkage safely');
    });

    it('requires structured flow and validation logging without sensitive data', async () => {
        const content = await readFile(skillPath, 'utf8');

        expect(content).toContain('Call `log_event` at the start and completion of every reporting-flow step');
        expect(content).toMatch(/component-level\s+validation result per page, sheet, panel, or exported view/);
        expect(content).toContain('policy evidence kind and the successful supporting tool-call identifier');
        expect(content).toContain('Never log credentials, access tokens, raw personal data');
    });
});
