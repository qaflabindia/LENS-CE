import { describe, expect, it } from 'vitest';
import { nudgeText } from './nudge.js';

describe('nudgeText', () => {
    it('starts with a bare continue and then restates the request', () => {
        expect(nudgeText(0, 'Do the MIS.')).toBe('Please continue.');
        expect(nudgeText(1, 'Do the MIS.')).toBe('Yes, go ahead and do everything I asked: Do the MIS.');
        expect(nudgeText(2, 'Do the MIS.')).toContain('Do the MIS.');
    });
});
