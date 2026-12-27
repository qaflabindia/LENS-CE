/**
 * Short-lived in-process cache for validated file data.
 * Keyed by `orgId:filename`. Entries expire after 30 minutes.
 * Shared between validate_file and generate_report handlers so the report
 * generator doesn't re-parse the same file in the same chat session.
 */
import type { PayrollValidationResult } from '../../../services/payroll-processor.service.js';

const TTL_MS = 30 * 60 * 1000;

interface CacheEntry {
    result: PayrollValidationResult;
    expiresAt: number;
}

const cache = new Map<string, CacheEntry>();

export function cacheKey(orgId: string, filename: string): string {
    return `${orgId}:${filename}`;
}

export function getCachedValidation(orgId: string, filename: string): PayrollValidationResult | null {
    const entry = cache.get(cacheKey(orgId, filename));
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) { cache.delete(cacheKey(orgId, filename)); return null; }
    return entry.result;
}

export function setCachedValidation(orgId: string, filename: string, result: PayrollValidationResult): void {
    cache.set(cacheKey(orgId, filename), { result, expiresAt: Date.now() + TTL_MS });
}
