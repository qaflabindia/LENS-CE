import { describe, expect, it } from 'vitest';
import { PROBES, selectProbes } from './probes.js';

describe('probe selection', () => {
    it('has unique ids', () => {
        expect(new Set(PROBES.map((probe) => probe.id)).size).toBe(PROBES.length);
    });

    it('returns everything for "all" and only the requested probes otherwise', () => {
        expect(selectProbes('all')).toHaveLength(PROBES.length);
        expect(selectProbes(['read-list-files']).map((probe) => probe.id)).toEqual(['read-list-files']);
    });

    it('rejects unknown ids and lists the valid ones', () => {
        expect(() => selectProbes(['nope'])).toThrow(/Unknown probe\(s\): nope\. Available: read-list-files/);
    });
});
