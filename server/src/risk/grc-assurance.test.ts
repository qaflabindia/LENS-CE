import { describe, expect, it } from 'vitest';
import {
    acceptanceExpiry,
    DEFAULT_ACCEPTANCE_DAYS,
    isAcceptanceExpired,
    needsSovereignAcceptance,
    REMEDIATION_SLA_DAYS,
    remediationDueDate,
    riskBand,
} from './grc-assurance.js';
import { getAppetiteThreshold, getSovereignAcceptanceBand, type RiskFlagDb } from './risk-flag.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const now = new Date('2026-07-17T00:00:00Z');

describe('remediation SLA', () => {
    it('grades due dates by severity: HIGH 30d, MEDIUM 60d, LOW 90d', () => {
        expect(remediationDueDate('HIGH', now).getTime()).toBe(now.getTime() + 30 * DAY_MS);
        expect(remediationDueDate('MEDIUM', now).getTime()).toBe(now.getTime() + 60 * DAY_MS);
        expect(remediationDueDate('LOW', now).getTime()).toBe(now.getTime() + 90 * DAY_MS);
        expect(REMEDIATION_SLA_DAYS.HIGH).toBeLessThan(REMEDIATION_SLA_DAYS.LOW);
    });
});

describe('time-bound acceptance', () => {
    it('defaults to one year', () => {
        expect(acceptanceExpiry(now).getTime()).toBe(now.getTime() + DEFAULT_ACCEPTANCE_DAYS * DAY_MS);
    });

    it('honors an explicit horizon and rejects nonsense by falling back', () => {
        expect(acceptanceExpiry(now, 90).getTime()).toBe(now.getTime() + 90 * DAY_MS);
        expect(acceptanceExpiry(now, 0).getTime()).toBe(now.getTime() + DEFAULT_ACCEPTANCE_DAYS * DAY_MS);
    });

    it('expires at the boundary instant, never for null', () => {
        expect(isAcceptanceExpired(new Date(now.getTime()), now)).toBe(true);
        expect(isAcceptanceExpired(new Date(now.getTime() + DAY_MS), now)).toBe(false);
        expect(isAcceptanceExpired(null, now)).toBe(false);
    });
});

describe('acceptance authority band (R6)', () => {
    it('requires sovereign approval only strictly above the band', () => {
        expect(needsSovereignAcceptance(21, 20)).toBe(true);
        expect(needsSovereignAcceptance(20, 20)).toBe(false);
        expect(needsSovereignAcceptance(25, null)).toBe(false);
    });
});

describe('riskBand (R7 reporting)', () => {
    it('partitions the 5×5 range', () => {
        expect(riskBand(1)).toBe('LOW');
        expect(riskBand(5)).toBe('LOW');
        expect(riskBand(6)).toBe('MEDIUM');
        expect(riskBand(12)).toBe('MEDIUM');
        expect(riskBand(13)).toBe('HIGH');
        expect(riskBand(19)).toBe('HIGH');
        expect(riskBand(20)).toBe('CRITICAL');
        expect(riskBand(25)).toBe('CRITICAL');
    });
});

describe('per-category appetite (R1)', () => {
    const dbWith = (settings: Record<string, unknown>): RiskFlagDb => ({
        organization: { findUnique: async () => ({ settings: { risk: settings } }) },
    });

    it('category threshold overrides the default', async () => {
        const db = dbWith({ appetite: { default: 12, categories: { cyber: { threshold: 8 } } } });
        expect(await getAppetiteThreshold('org', 12, 'cyber', db)).toBe(8);
        expect(await getAppetiteThreshold('org', 12, 'financial', db)).toBe(12);
    });

    it('honors the legacy flat appetiteThreshold as default', async () => {
        const db = dbWith({ appetiteThreshold: 10 });
        expect(await getAppetiteThreshold('org', 12, 'cyber', db)).toBe(10);
    });

    it('falls back when nothing is configured', async () => {
        expect(await getAppetiteThreshold('org', 12, undefined, dbWith({}))).toBe(12);
    });

    it('reads the sovereign acceptance band, null when unset', async () => {
        expect(await getSovereignAcceptanceBand('org', dbWith({ sovereignAcceptanceAbove: 20 }))).toBe(20);
        expect(await getSovereignAcceptanceBand('org', dbWith({}))).toBeNull();
    });
});
