import type { ExecutionMode, ObservedCall } from '../types.js';

/** What a workflow needs to decide, from facts alone, whether the task was really done. */
export interface VerifyContext {
    mode: ExecutionMode;
    finalText: string;
    calls: readonly ObservedCall[];
    taskStatus: string | null;
    completedStepCount: number;
    readFile(relativePath: string): Promise<string | null>;
}

export interface Verification {
    passed: boolean;
    detail: string;
}

/** Numbers in text, with thousands separators (including Indian 1,23,456 grouping) removed. */
export function numbersIn(text: string): number[] {
    const tokens = text.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
    return tokens.map((token) => Number(token.replace(/,/g, ''))).filter((value) => Number.isFinite(value));
}

export function hasNumber(text: string, expected: number, tolerance = 0.5): boolean {
    return numbersIn(text).some((value) => Math.abs(value - expected) <= tolerance);
}

const MONTHS = ['january', 'february', 'march'];

/** True when the text names the given ISO date (2025-03-09) in any common spelling. */
export function mentionsDate(text: string, isoDate: string): boolean {
    const lower = text.toLowerCase();
    if (lower.includes(isoDate)) return true;
    const [, monthRaw, dayRaw] = isoDate.split('-');
    const day = Number(dayRaw);
    const month = MONTHS[Number(monthRaw) - 1];
    if (!month || !Number.isInteger(day)) return false;
    const short = month.slice(0, 3);
    const dayPattern = `0?${day}(?:st|nd|rd|th)?`;
    return new RegExp(`\\b${dayPattern}\\s+(?:of\\s+)?(?:${month}|${short})\\b|\\b(?:${month}|${short})\\.?\\s+${dayPattern}\\b`).test(lower);
}

export function idsIn(text: string, pattern: RegExp): string[] {
    return [...new Set(text.match(pattern) ?? [])];
}

export function sameSet(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((value) => b.includes(value));
}

export const fail = (detail: string): Verification => ({ passed: false, detail });
export const pass = (detail: string): Verification => ({ passed: true, detail });
