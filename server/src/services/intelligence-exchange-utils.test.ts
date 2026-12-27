import { describe, expect, it } from 'vitest';
import {
    applyInputMapping,
    applyOutputMapping,
    assertOutput,
    renderTemplate,
    validateJsonSchema,
} from './intelligence-exchange-utils.js';
import type { JsonRecord } from './intelligence-exchange.types.js';

describe('LIX foundation utilities', () => {
    it('renders typed prompt variables from nested input', () => {
        const rendered = renderTemplate(
            'Summarise {{company.name}} for {{audience}} with {{limits.count}} bullets.',
            {
                company: { name: 'Acme' },
                audience: 'investors',
                limits: { count: 3 },
            },
        );

        expect(rendered).toBe('Summarise Acme for investors with 3 bullets.');
    });

    it('maps step inputs and outputs through the skill accumulator', () => {
        const state: JsonRecord = {
            input: { document: { title: 'Q2 report' } },
            output: {},
            steps: { '1': { score: 0.8 } },
            last: { score: 0.8 },
        };

        const mapped = applyInputMapping({
            title: 'input.document.title',
            priorScore: 'steps.1.score',
        }, state);

        const accumulator: JsonRecord = {};
        applyOutputMapping({ text: 'summary.text' }, accumulator, { text: 'Looks good' }, 2);

        expect(mapped).toEqual({ title: 'Q2 report', priorScore: 0.8 });
        expect(accumulator).toEqual({ summary: { text: 'Looks good' }, last: { text: 'Looks good' } });
    });

    it('validates JSON schema assertions without provider coupling', () => {
        const violations = validateJsonSchema(
            { verdict: 'pass', score: 0.91 },
            {
                type: 'object',
                required: ['verdict', 'score'],
                properties: {
                    verdict: { type: 'string' },
                    score: { type: 'number' },
                },
            },
        );

        const assertion = assertOutput(
            'json_schema',
            '{"verdict":"pass","score":0.91}',
            '{"type":"object","required":["verdict"],"properties":{"verdict":{"type":"string"}}}',
        );

        expect(violations).toEqual([]);
        expect(assertion.passed).toBe(true);
    });
});
