import { describe, it, expect } from 'vitest';
import { WorkdayCalculator } from './workdayCalculator.js';

describe('WorkdayCalculator', () => {
    describe('calculateDate', () => {
        it('should correctly calculate m+1 (1st workday of month)', () => {
            // Jan 1, 2024 was a Monday
            const jan1 = new Date(2024, 0, 1);
            const result = WorkdayCalculator.calculateDate(jan1, 'm+1');
            expect(result.getDate()).toBe(1);
            expect(result.getMonth()).toBe(0);
        });

        it('should correctly calculate m+1 when 1st is a weekend', () => {
            // June 1, 2024 was a Saturday
            const june1 = new Date(2024, 5, 1);
            const result = WorkdayCalculator.calculateDate(june1, 'm+1');
            // Should be June 3 (Monday)
            expect(result.getDate()).toBe(3);
            expect(result.getMonth()).toBe(5);
        });

        it('should correctly calculate m-1 (last workday of month)', () => {
            // Jan 31, 2024 was a Wednesday
            const jan1 = new Date(2024, 0, 1);
            const result = WorkdayCalculator.calculateDate(jan1, 'm-1');
            expect(result.getDate()).toBe(31);
        });

        it('should correctly calculate m-1 when last day is a weekend', () => {
            // March 31, 2024 was a Sunday
            const march1 = new Date(2024, 2, 1);
            const result = WorkdayCalculator.calculateDate(march1, 'm-1');
            // Should be March 29 (Friday)
            expect(result.getDate()).toBe(29);
        });

        it('should skip a holiday on m+1 and advance to the next working day', () => {
            // Jan 1, 2024 was Monday. If Jan 1 is a holiday, 1st workday is Jan 2 (Tuesday)
            const jan1 = new Date(2024, 0, 1);
            const holidays = new Set(['2024-01-01']);
            const result = WorkdayCalculator.calculateDate(jan1, 'm+1', { holidays });
            expect(result.getDate()).toBe(2);
            expect(result.getMonth()).toBe(0);
        });

        it('should skip a holiday adjacent to a weekend on m+1', () => {
            // June 1, 2024 was Saturday, June 2 Sunday.
            // If June 3 (Monday) is a holiday, m+1 should advance to June 4 (Tuesday).
            const june1 = new Date(2024, 5, 1);
            const holidays = new Set(['2024-06-03']);
            const result = WorkdayCalculator.calculateDate(june1, 'm+1', { holidays });
            expect(result.getDate()).toBe(4);
            expect(result.getMonth()).toBe(5);
        });

        it('should skip a holiday on m-1 and step back to the prior working day', () => {
            // Jan 31, 2024 was Wednesday. If Jan 31 is a holiday, last workday is Jan 30 (Tuesday)
            const jan1 = new Date(2024, 0, 1);
            const holidays = new Set(['2024-01-31']);
            const result = WorkdayCalculator.calculateDate(jan1, 'm-1', { holidays });
            expect(result.getDate()).toBe(30);
            expect(result.getMonth()).toBe(0);
        });

        it('should skip a holiday on weekly w2 (Monday) and advance to Tuesday', () => {
            // Week starting Sunday May 5, 2024. Monday is May 6.
            // If May 6 is a holiday (e.g. UK Early May Bank Holiday), advance to May 7 (Tuesday).
            const may5 = new Date(2024, 4, 5);
            const holidays = new Set(['2024-05-06']);
            const result = WorkdayCalculator.calculateDate(may5, 'w2', { holidays });
            expect(result.getDate()).toBe(7);
            expect(result.getMonth()).toBe(4);
        });
    });

    describe('getOccurrences with holidays', () => {
        it('should exclude holidays and weekends when generating daily occurrences', () => {
            // Monday Jan 15 to Friday Jan 19, 2024.
            // Suppose Wednesday Jan 17 is a public holiday.
            const start = new Date(2024, 0, 15);
            const end = new Date(2024, 0, 19);
            const holidays = new Set(['2024-01-17']);
            const occurrences = WorkdayCalculator.getOccurrences('d', start, end, { holidays });
            const dates = occurrences.map(d => d.getDate());
            expect(dates).toEqual([15, 16, 18, 19]); // 17 is excluded!
        });

        it('should correctly shift monthly occurrences across a holiday calendar', () => {
            // 3-month window: Jan 1 to Mar 31, 2024 with m+1
            // Jan 1 holiday -> Jan 2
            // Feb 1 (Thursday) -> Feb 1
            // Mar 1 (Friday) -> Mar 1
            const start = new Date(2024, 0, 1);
            const end = new Date(2024, 2, 31);
            const holidays = new Set(['2024-01-01']);
            const occurrences = WorkdayCalculator.getOccurrences('m+1', start, end, { holidays });
            expect(occurrences).toHaveLength(3);
            expect(occurrences[0].getDate()).toBe(2);
            expect(occurrences[1].getDate()).toBe(1);
            expect(occurrences[2].getDate()).toBe(1);
        });
    });
});
