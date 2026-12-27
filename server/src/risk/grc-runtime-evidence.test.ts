import { describe, expect, it } from 'vitest';
import {
    RUNTIME_COLLECT_INTERVAL_DAYS,
    RUNTIME_SIGNAL_TEMPLATES,
    shouldCollectRuntimeEvidence,
} from './grc-runtime-evidence.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const now = new Date('2026-07-17T00:00:00Z');

describe('shouldCollectRuntimeEvidence', () => {
    it('collects when no agent evidence exists yet', () => {
        expect(shouldCollectRuntimeEvidence({ lastCollectedAt: null, now })).toBe(true);
    });

    it('holds while the last snapshot is inside the interval', () => {
        const last = new Date(now.getTime() - (RUNTIME_COLLECT_INTERVAL_DAYS - 1) * DAY_MS);
        expect(shouldCollectRuntimeEvidence({ lastCollectedAt: last, now })).toBe(false);
    });

    it('collects once the last snapshot ages out', () => {
        const last = new Date(now.getTime() - RUNTIME_COLLECT_INTERVAL_DAYS * DAY_MS);
        expect(shouldCollectRuntimeEvidence({ lastCollectedAt: last, now })).toBe(true);
    });

    it('honors a custom interval', () => {
        const last = new Date(now.getTime() - 8 * DAY_MS);
        expect(shouldCollectRuntimeEvidence({ lastCollectedAt: last, now, intervalDays: 7 })).toBe(true);
        expect(shouldCollectRuntimeEvidence({ lastCollectedAt: last, now, intervalDays: 14 })).toBe(false);
    });
});

describe('RUNTIME_SIGNAL_TEMPLATES', () => {
    it('every signal declares a name and a collector', () => {
        for (const signal of Object.values(RUNTIME_SIGNAL_TEMPLATES)) {
            expect(signal.name.length).toBeGreaterThan(0);
            expect(typeof signal.collect).toBe('function');
        }
    });
});
