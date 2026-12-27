import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const skillPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../skills/mece/SKILL.md',
);

describe('mece skill', () => {
    it('preserves the complete MECE decision method', async () => {
        const content = await readFile(skillPath, 'utf8');
        const requiredConcepts = [
            'Frame the Problem',
            'Select the Structural Lens',
            'Decompose MECE',
            'Apply First-Principles Discipline',
            'Compare Options Consistently',
            'Map Failure Modes and Fragility',
            'Synthesize the Decision',
            'Strategic Systems',
            'Economic',
            'Technical Architecture',
            'Organisational',
            'Mutually exclusive',
            'Collectively exhaustive',
            'Verified fact',
            'Logical inference',
            'Assumption',
            'Structural diagnosis',
            'Reversibility',
            'Confidence',
        ];

        for (const concept of requiredConcepts) {
            expect(content).toContain(concept);
        }
    });

    it('keeps LENS governance and task authority above the reasoning overlay', async () => {
        const content = await readFile(skillPath, 'utf8');

        expect(content).toContain('LENS identity');
        expect(content).toContain('authority mode');
        expect(content).toContain('governance policy');
        expect(content).toContain('higher-priority constraints');
        expect(content).toContain('Never treat this mode as permission');
        expect(content).toContain("LENS governance and the user's requested scope remain intact");
    });

    it('keeps analytical structure proportional to the request', async () => {
        const content = await readFile(skillPath, 'utf8');

        expect(content).toContain('Keep routine acknowledgements, execution updates, tool-result summaries, and simple factual answers concise');
        expect(content).toContain('Do not force a long framework onto a narrow request');
        expect(content).toContain('Use the full method for analytical deliverables');
        expect(content).toContain('Never invent facts, metrics, sources, certainty, or tool outcomes');
    });

    it('uses valid compact skill metadata and imperative authoring', async () => {
        const content = await readFile(skillPath, 'utf8');
        const frontmatterEnd = content.indexOf('\n---\n', 3);
        const frontmatter = content.slice(3, frontmatterEnd);
        const body = content.slice(frontmatterEnd + 5);
        const description = frontmatter.match(/description:\s*>\n([\s\S]*?)\nversion:/)?.[1]
            .replace(/^\s+/gm, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        const wordCount = body.trim().split(/\s+/).length;

        expect(frontmatter).toContain('name: mece');
        expect(frontmatter).toContain('version: 1.0.0');
        expect(frontmatter).toContain('category: reasoning');
        expect(description?.length).toBeGreaterThan(100);
        expect(description?.length).toBeLessThan(500);
        expect(wordCount).toBeLessThan(2_000);
        expect(body).not.toMatch(/\b[Yy]ou\b/);
    });

    it('defines a readable output contract without exposing raw internals', async () => {
        const content = await readFile(skillPath, 'utf8');

        expect(content).toContain('## Problem Framing');
        expect(content).toContain('## MECE Decomposition');
        expect(content).toContain('## Evidence and Assumptions');
        expect(content).toContain('## Failure Modes');
        expect(content).toContain('## Decision Synthesis');
        expect(content).toContain('Avoid raw JSON, ASCII box or tree art');
        expect(content).toContain('Do not expose hidden reasoning');
    });
});
