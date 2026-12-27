import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import type { State, StateReading } from '../types.js';

const MAX_READINGS = 30;

function statePath(env: string): string {
    const dir = join(homedir(), '.lens-doctor');
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    return join(dir, `state-${env}.json`);
}

export function loadState(env: string): State {
    const p = statePath(env);
    if (!existsSync(p)) return { readings: [], baselines: { apiErrorsPerDay: 0, failedSessionsPerDay: 0 } };
    try {
        return JSON.parse(readFileSync(p, 'utf8')) as State;
    } catch {
        return { readings: [], baselines: { apiErrorsPerDay: 0, failedSessionsPerDay: 0 } };
    }
}

export function appendReading(env: string, reading: StateReading): State {
    const state = loadState(env);
    state.readings.push(reading);
    if (state.readings.length > MAX_READINGS) {
        state.readings = state.readings.slice(-MAX_READINGS);
    }
    writeFileSync(statePath(env), JSON.stringify(state, null, 2));
    return state;
}

export function updateBaselines(
    env: string,
    baselines: Partial<State['baselines']>,
): void {
    const state = loadState(env);
    state.baselines = { ...state.baselines, ...baselines };
    writeFileSync(statePath(env), JSON.stringify(state, null, 2));
}

/**
 * Linear regression over the last N readings for a given metric.
 * Returns rate per hour and projected hours until threshold.
 * Returns null if insufficient data (< 2 readings).
 */
export function projectEta(
    readings: StateReading[],
    getValue: (r: StateReading) => number,
    threshold: number,
): { ratePerHour: number; etaHours: number | null } | null {
    if (readings.length < 2) return null;

    const points = readings
        .map((r) => ({
            t: new Date(r.ts).getTime() / 3_600_000,  // hours since epoch
            v: getValue(r),
        }))
        .filter((p) => isFinite(p.v));

    if (points.length < 2) return null;

    const n   = points.length;
    const tBar = points.reduce((s, p) => s + p.t, 0) / n;
    const vBar = points.reduce((s, p) => s + p.v, 0) / n;

    const num = points.reduce((s, p) => s + (p.t - tBar) * (p.v - vBar), 0);
    const den = points.reduce((s, p) => s + (p.t - tBar) ** 2, 0);

    if (den === 0) return { ratePerHour: 0, etaHours: null };

    const slope = num / den;  // units per hour
    const lastV = points[points.length - 1].v;

    const etaHours =
        slope > 0 && threshold > lastV
            ? (threshold - lastV) / slope
            : slope < 0 && threshold < lastV
            ? (threshold - lastV) / slope
            : null;

    return { ratePerHour: slope, etaHours };
}
