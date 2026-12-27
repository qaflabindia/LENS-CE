import { describe, expect, it } from 'vitest';
import { parseArgs } from './args.js';

describe('parseArgs', () => {
    it('defaults to the free probe suite', () => {
        const args = parseArgs([]);
        expect(args.suites).toEqual(['probes']);
        expect(args.modes).toEqual(['manual', 'supervised', 'autonomous']);
        expect(args.database).toBe('lens_bench');
    });

    it('refuses to run the live suite without an explicit spend cap', () => {
        expect(() => parseArgs(['--suite', 'live'])).toThrow(/--budget-usd/);
        expect(() => parseArgs(['--suite', 'all'])).toThrow(/--budget-usd/);
        expect(parseArgs(['--suite', 'live', '--budget-usd', '5']).budgetUsd).toBe(5);
    });

    it('lets help and dry-run skip the spend check', () => {
        expect(parseArgs(['--suite', 'live', '--help']).help).toBe(true);
        expect(parseArgs(['--suite', 'live', '--dry-run']).dryRun).toBe(true);
    });

    it('validates modes, numbers and the database identifier', () => {
        expect(() => parseArgs(['--modes', 'manual,turbo'])).toThrow(/Unknown mode/);
        expect(() => parseArgs(['--repeats', '0'])).toThrow(/>= 1/);
        expect(() => parseArgs(['--database', 'lens; drop'])).toThrow(/identifier/);
        expect(() => parseArgs(['--bogus'])).toThrow(/Unknown flag/);
        expect(() => parseArgs(['--model'])).toThrow(/needs a value/);
    });

    it('selects probes and workflows by id', () => {
        expect(parseArgs([]).probes).toBe('all');
        expect(parseArgs(['--probes', 'read-list-files, write-output-file']).probes).toEqual(['read-list-files', 'write-output-file']);
        expect(parseArgs(['--probes', 'all']).probes).toBe('all');
    });

    it('takes the last value when a flag repeats (run-at-rev passes --out first)', () => {
        expect(parseArgs(['--out', 'a', '--out', 'b']).outDir).toBe('b');
    });
});
