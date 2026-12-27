import { describe, expect, it } from 'vitest';
import { normalizeCapabilityNames } from './agentRunConsole.utils';

describe('normalizeCapabilityNames', () => {
    it('accepts string and named-object capability contracts', () => {
        expect(normalizeCapabilityNames([
            'claim_task',
            { name: 'list_shared_files' },
            { name: { invalid: true } },
            { description: 'missing name' },
            null,
        ])).toEqual(['claim_task', 'list_shared_files']);
    });
});
