import { describe, expect, it } from 'vitest';
import {
    isAgentResponseMode,
    responseModeStorageKey,
    toggleAgentResponseMode,
} from './workflowAssistantResponseMode';

describe('workflow assistant response mode', () => {
    it('accepts only supported stored modes', () => {
        expect(isAgentResponseMode('standard')).toBe(true);
        expect(isAgentResponseMode('caveman')).toBe(true);
        expect(isAgentResponseMode('mece')).toBe(true);
        expect(isAgentResponseMode('MECE')).toBe(false);
        expect(isAgentResponseMode('')).toBe(false);
        expect(isAgentResponseMode(null)).toBe(false);
    });

    it('keeps persistence scoped to the active organization', () => {
        expect(responseModeStorageKey('org-a')).toBe('lens_agent_response_mode_v1_org-a');
        expect(responseModeStorageKey('org-b')).toBe('lens_agent_response_mode_v1_org-b');
        expect(responseModeStorageKey('org-a')).not.toBe(responseModeStorageKey('org-b'));
    });

    it('toggles MECE without allowing Caveman to remain active', () => {
        expect(toggleAgentResponseMode('standard', 'mece')).toBe('mece');
        expect(toggleAgentResponseMode('mece', 'mece')).toBe('standard');
        expect(toggleAgentResponseMode('caveman', 'mece')).toBe('mece');
    });

    it('toggles Caveman without allowing MECE to remain active', () => {
        expect(toggleAgentResponseMode('standard', 'caveman')).toBe('caveman');
        expect(toggleAgentResponseMode('caveman', 'caveman')).toBe('standard');
        expect(toggleAgentResponseMode('mece', 'caveman')).toBe('caveman');
    });
});
