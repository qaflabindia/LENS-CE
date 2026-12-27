import { readFile } from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';
import { computeCoverage, type CoverageRequirementInput } from './grc-coverage.service.js';
import {
    flattenRequirements,
    proposeMappings,
    validateGrcPack,
    type GrcPackSuggestedMapping,
} from './pack-schema.js';

const PACKS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'packs');

const minimalPack = {
    framework: 'demo',
    version:   '1.0',
    metadata:  { name: 'Demo framework' },
    requirements: [
        { ref: 'R1', title: 'Top', children: [{ ref: 'R1.1', title: 'Child' }] },
        { ref: 'R2', title: 'Second' },
    ],
    controlTemplates: [
        { key: 'ctl-a', name: 'Control A', description: 'Does A.', domain: 'Access' },
    ],
    suggestedMappings: [
        { requirement: 'R1.1', controlTemplate: 'ctl-a', strength: 'FULL' },
    ],
};

describe('GRC pack validation', () => {
    it('accepts the shipped SOC 2 starter pack', async () => {
        const raw = await readFile(path.join(PACKS_DIR, 'soc2-2017-tsc.pack.json'), 'utf8');
        const result = validateGrcPack(JSON.parse(raw));
        expect(result.ok).toBe(true);
        if (result.ok) {
            expect(result.pack.framework).toBe('soc2');
            expect(flattenRequirements(result.pack.requirements).length).toBeGreaterThan(10);
        }
    });

    it('accepts a minimal valid pack', () => {
        expect(validateGrcPack(minimalPack)).toEqual({ ok: true, pack: minimalPack });
    });

    it('rejects a pack without metadata.name', () => {
        const result = validateGrcPack({ ...minimalPack, metadata: {} });
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.errors).toContain('metadata.name is required');
    });

    it('rejects duplicate requirement refs', () => {
        const result = validateGrcPack({
            ...minimalPack,
            requirements: [{ ref: 'R1', title: 'A' }, { ref: 'R1', title: 'B' }],
            suggestedMappings: [],
        });
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.errors).toContain('duplicate requirement ref "R1"');
    });

    it('rejects mappings pointing at unknown refs or templates or strengths', () => {
        const result = validateGrcPack({
            ...minimalPack,
            suggestedMappings: [{ requirement: 'NOPE', controlTemplate: 'missing', strength: 'MAYBE' }],
        });
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.some((e) => e.includes('"NOPE" does not match any requirement ref'))).toBe(true);
            expect(result.errors.some((e) => e.includes('"missing" does not match any controlTemplates key'))).toBe(true);
            expect(result.errors.some((e) => e.includes('strength must be FULL or PARTIAL'))).toBe(true);
        }
    });
});

describe('flattenRequirements', () => {
    it('flattens the tree with parent refs', () => {
        const flat = flattenRequirements(minimalPack.requirements);
        expect(flat).toEqual([
            { ref: 'R1', title: 'Top', text: null, parentRef: null },
            { ref: 'R1.1', title: 'Child', text: null, parentRef: 'R1' },
            { ref: 'R2', title: 'Second', text: null, parentRef: null },
        ]);
    });
});

describe('proposeMappings', () => {
    it('matches templates to org controls and reports the unmatched', () => {
        const suggested: GrcPackSuggestedMapping[] = [
            { requirement: 'R1', controlTemplate: 'ctl-a', strength: 'FULL' },
            { requirement: 'R2', controlTemplate: 'ctl-b', strength: 'PARTIAL' },
        ];
        const result = proposeMappings(suggested, new Map([['ctl-a', 'control-1']]));
        expect(result.proposals).toEqual([
            { requirementRef: 'R1', controlId: 'control-1', strength: 'FULL' },
        ]);
        expect(result.unmatchedTemplates).toEqual(['ctl-b']);
    });
});

describe('computeCoverage', () => {
    const row = (id: string, mappings: CoverageRequirementInput['mappings']): CoverageRequirementInput =>
        ({ requirementId: id, ref: id, title: id, mappings });

    it('classifies covered, partial, and gap requirements discretely', () => {
        const summary = computeCoverage([
            row('covered',  [{ strength: 'FULL', status: 'CONFIRMED', controlStatus: 'OPERATING' }]),
            row('partial',  [{ strength: 'PARTIAL', status: 'CONFIRMED', controlStatus: 'NEEDS_EVIDENCE' }]),
            row('gap',      []),
        ]);
        expect(summary).toMatchObject({ total: 3, covered: 1, partiallyCovered: 1, gaps: 1 });
        expect(summary.requirements.map((r) => r.coverage)).toEqual(['COVERED', 'PARTIAL', 'GAP']);
    });

    it('excludes unconfirmed mappings and failing or unimplemented controls', () => {
        const summary = computeCoverage([
            row('proposed-only',   [{ strength: 'FULL', status: 'PROPOSED', controlStatus: 'OPERATING' }]),
            row('failing-control', [{ strength: 'FULL', status: 'CONFIRMED', controlStatus: 'FAILING' }]),
            row('not-implemented', [{ strength: 'FULL', status: 'CONFIRMED', controlStatus: 'NOT_IMPLEMENTED' }]),
        ]);
        expect(summary).toMatchObject({ total: 3, covered: 0, partiallyCovered: 0, gaps: 3 });
    });

    it('a full mapping to a healthy control wins over a failing one', () => {
        const summary = computeCoverage([
            row('mixed', [
                { strength: 'FULL', status: 'CONFIRMED', controlStatus: 'FAILING' },
                { strength: 'FULL', status: 'CONFIRMED', controlStatus: 'OPERATING' },
            ]),
        ]);
        expect(summary.covered).toBe(1);
    });

    it('carries the best assurance among covering full mappings (R3)', () => {
        const summary = computeCoverage([
            row('tested', [
                { strength: 'FULL', status: 'CONFIRMED', controlStatus: 'OPERATING', controlAssurance: 'SELF_ATTESTED' },
                { strength: 'FULL', status: 'CONFIRMED', controlStatus: 'OPERATING', controlAssurance: 'INDEPENDENTLY_TESTED' },
            ]),
            row('attested', [
                { strength: 'FULL', status: 'CONFIRMED', controlStatus: 'OPERATING' },
            ]),
            row('partial', [
                { strength: 'PARTIAL', status: 'CONFIRMED', controlStatus: 'OPERATING', controlAssurance: 'INDEPENDENTLY_TESTED' },
            ]),
        ]);
        expect(summary.coveredIndependentlyTested).toBe(1);
        expect(summary.requirements.map((r) => r.assurance)).toEqual([
            'INDEPENDENTLY_TESTED', 'SELF_ATTESTED', null,
        ]);
    });
});
