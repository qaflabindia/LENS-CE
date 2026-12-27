import {
    addMonths,
    addQuarters,
    addYears,
    startOfMonth,
    endOfMonth,
    startOfQuarter,
    endOfQuarter,
    startOfYear,
    endOfYear,
    isWeekend,
    addDays,
    subDays,
    startOfWeek
} from 'date-fns';

export interface WorkdayOptions {
    fyStart?: Date;
    fyEnd?: Date;
    holidays?: Set<string>; // Set of 'YYYY-MM-DD' formatted dates
}

/**
 * FAIR SCHEDULER: WORKDAY CALCULATOR
 * 
 * Handles the calculation of specific workdays within a period.
 * Supports m+n, m-n, q+n, q-n, etc., skipping weekends and assigned holidays.
 */
export class WorkdayCalculator {
    /**
     * Formats date as YYYY-MM-DD for fast Set lookup.
     */
    static formatDateKey(date: Date): string {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    /**
     * Checks if a date is a valid working day (not weekend, not in holiday set).
     */
    static isWorkingDay(date: Date, holidays?: Set<string>): boolean {
        if (isWeekend(date)) return false;
        if (holidays && holidays.size > 0 && holidays.has(this.formatDateKey(date))) {
            return false;
        }
        return true;
    }

    /**
     * Finds the nth workday in a given range.
     * @param start The date to start searching from
     * @param count The number of workdays to count (positive or negative)
     * @param direction 'forward' or 'backward'
     * @param holidays Optional set of 'YYYY-MM-DD' holiday strings
     */
    static findWorkday(start: Date, count: number, direction: 'forward' | 'backward', holidays?: Set<string>): Date {
        let current = new Date(start);
        let workdaysFound = 0;
        const target = Math.abs(count);

        if (this.isWorkingDay(current, holidays)) {
            workdaysFound = 1;
        }

        while (workdaysFound < target) {
            current = direction === 'forward' ? addDays(current, 1) : subDays(current, 1);
            if (this.isWorkingDay(current, holidays)) {
                workdaysFound++;
            }

            // Safety break to prevent infinite loops (max 90 days search)
            if (Math.abs(current.getTime() - start.getTime()) > 90 * 24 * 60 * 60 * 1000) {
                break;
            }
        }

        return current;
    }

    /**
     * Calculates the target date based on a frequency notation.
     * @param baseDate The month/quarter/year to calculate within
     * @param notation The frequency string (e.g., 'm+1', 'q-5', 'a+1')
     * @param options Fiscal year boundaries and optional holiday set
     */
    static calculateDate(baseDate: Date, notation: string, options?: WorkdayOptions): Date {
        const type = notation[0].toLowerCase();
        const value = parseInt(notation.slice(1));
        const direction = value >= 0 ? 'forward' : 'backward';

        let rangeStart: Date;
        let rangeEnd: Date;

        switch (type) {
            case 'm':
                rangeStart = startOfMonth(baseDate);
                rangeEnd = endOfMonth(baseDate);
                break;
            case 'q':
                rangeStart = startOfQuarter(baseDate);
                rangeEnd = endOfQuarter(baseDate);
                break;
            case 'a': // Financial Year Annual (a+1 = 1st workday of FY)
                if (options?.fyStart && options?.fyEnd) {
                    const yearDiff = baseDate.getFullYear() - options.fyStart.getFullYear();
                    rangeStart = addYears(options.fyStart, yearDiff);
                    rangeEnd = addYears(options.fyEnd, yearDiff);
                } else {
                    rangeStart = startOfYear(baseDate);
                    rangeEnd = endOfYear(baseDate);
                }
                break;
            case 'h': // Half Year (Lens Logic: Jan-Jun or Jul-Dec)
                const isSecondHalf = baseDate.getMonth() >= 6;
                rangeStart = new Date(baseDate.getFullYear(), isSecondHalf ? 6 : 0, 1);
                rangeEnd = isSecondHalf ? endOfYear(baseDate) : new Date(baseDate.getFullYear(), 5, 30);
                break;
            case 'y':
                rangeStart = startOfYear(baseDate);
                rangeEnd = endOfYear(baseDate);
                break;
            case 'w': {
                // For weekly, w1-w7 refers to the day of the week
                const weekStart = startOfWeek(baseDate, { weekStartsOn: 0 }); // Sunday
                const targetDay = addDays(weekStart, value - 1);
                if (!this.isWorkingDay(targetDay, options?.holidays)) {
                    return this.findWorkday(targetDay, 1, 'forward', options?.holidays);
                }
                return targetDay;
            }
            default:
                return baseDate;
        }

        if (direction === 'forward') {
            return this.findWorkday(rangeStart, Math.abs(value === 0 ? 1 : value), 'forward', options?.holidays);
        } else {
            return this.findWorkday(rangeEnd, Math.abs(value), 'backward', options?.holidays);
        }
    }

    /**
     * Generates all occurrences for a schedule request within a window.
     */
    static getOccurrences(notation: string, startDate: Date, endDate: Date, options?: WorkdayOptions): Date[] {
        const occurrences: Date[] = [];
        let current = new Date(startDate);

        const type = notation[0].toLowerCase();

        while (current <= endDate) {
            if (type === 'd') {
                if (this.isWorkingDay(current, options?.holidays)) {
                    occurrences.push(new Date(current));
                }
            } else {
                const occurrence = this.calculateDate(current, notation, options);
                if (occurrence >= startDate && occurrence <= endDate) {
                    occurrences.push(occurrence);
                }
            }

            switch (type) {
                case 'm': current = addMonths(current, 1); break;
                case 'q': current = addQuarters(current, 1); break;
                case 'a':
                case 'y': current = addYears(current, 1); break;
                case 'h': current = addMonths(current, 6); break;
                case 'w': current = addDays(current, 7); break;
                case 'd': current = addDays(current, 1); break;
                default: current = addMonths(current, 1);
            }

            // Expanded failsafe for 7 years of propagation
            if (occurrences.length > 3000) break;
        }

        return occurrences;
    }
}
