import { describe, expect, it } from 'vitest';
import { composeAgentResponseModePrompt, resolveAgentResponseMode } from './response-mode.js';

describe('agent response mode', () => {
    it('defaults to the standard LENS Agent response contract', () => {
        expect(resolveAgentResponseMode(undefined, undefined)).toEqual({ ok: true, mode: 'standard' });
        expect(resolveAgentResponseMode(false, false)).toEqual({ ok: true, mode: 'standard' });
        expect(resolveAgentResponseMode('true', 1)).toEqual({ ok: true, mode: 'standard' });
    });

    it('selects exactly one requested response mode', () => {
        expect(resolveAgentResponseMode(true, false)).toEqual({ ok: true, mode: 'caveman' });
        expect(resolveAgentResponseMode(false, true)).toEqual({ ok: true, mode: 'mece' });
    });

    it('rejects conflicting response modes', () => {
        expect(resolveAgentResponseMode(true, true)).toEqual({
            ok: false,
            error: 'MECE and Caveman modes cannot be active together.',
        });
    });

    it('leaves the base prompt unchanged in standard mode', () => {
        expect(composeAgentResponseModePrompt('base prompt')).toBe('base prompt');
        expect(composeAgentResponseModePrompt('base prompt', null)).toBe('base prompt');
    });

    it('appends one active mode skill after the LENS Agent prompt', () => {
        expect(composeAgentResponseModePrompt('base prompt', 'MECE instructions')).toBe(
            'base prompt\n\n---\nMECE instructions',
        );
    });
});
