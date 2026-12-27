import { describe, expect, it } from 'vitest';
import { deriveStepAcceptanceCriteria } from './step-acceptance.service.js';

describe('deriveStepAcceptanceCriteria', () => {
    it('uses the persisted machine-readable acceptance contract', () => {
        expect(deriveStepAcceptanceCriteria({
            title: 'Validate dashboard',
            metadata: {
                acceptanceContract: {
                    schemaVersion: 1,
                    criteria: [
                        { id: 'final-workbook', description: 'Validated final workbook' },
                        { id: 'validation-log', description: 'Sheet-by-sheet validation log' },
                    ],
                },
            },
        })).toEqual([
            { id: 'final-workbook', description: 'Validated final workbook' },
            { id: 'validation-log', description: 'Sheet-by-sheet validation log' },
        ]);
    });

    it('derives deterministic criteria from SIPOC outputs for existing workflows', () => {
        expect(deriveStepAcceptanceCriteria({
            title: 'Load data',
            sipoc: { outputs: ['Staged dataset', 'Anomaly report'] },
        })).toEqual([
            { id: 'output-1', description: 'Staged dataset' },
            { id: 'output-2', description: 'Anomaly report' },
        ]);
    });
});
