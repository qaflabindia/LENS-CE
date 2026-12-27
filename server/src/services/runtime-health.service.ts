import { monitorEventLoopDelay, type IntervalHistogram } from 'node:perf_hooks';

export interface EventLoopHealthSnapshot {
    sampledAt: string;
    windowMs: number;
    meanMs: number;
    p99Ms: number;
    maxMs: number;
    degraded: boolean;
}

const SAMPLE_WINDOW_MS = 30_000;

function milliseconds(nanoseconds: number): number {
    if (!Number.isFinite(nanoseconds)) return 0;
    return Number((nanoseconds / 1_000_000).toFixed(2));
}

export class RuntimeHealthService {
    private histogram: IntervalHistogram | null = null;
    private timer: NodeJS.Timeout | null = null;
    private lastSnapshot: EventLoopHealthSnapshot = {
        sampledAt: new Date().toISOString(),
        windowMs: SAMPLE_WINDOW_MS,
        meanMs: 0,
        p99Ms: 0,
        maxMs: 0,
        degraded: false,
    };

    start(): void {
        if (this.histogram) return;
        this.histogram = monitorEventLoopDelay({ resolution: 20 });
        this.histogram.enable();
        this.timer = setInterval(() => this.capture(), SAMPLE_WINDOW_MS);
        this.timer.unref();
    }

    stop(): void {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        this.histogram?.disable();
        this.histogram = null;
    }

    getSnapshot(): EventLoopHealthSnapshot {
        if (!this.histogram || this.histogram.count === 0) return this.lastSnapshot;
        return this.snapshot(this.histogram);
    }

    private capture(): void {
        if (!this.histogram || this.histogram.count === 0) return;
        this.lastSnapshot = this.snapshot(this.histogram);
        this.histogram.reset();
    }

    private snapshot(histogram: IntervalHistogram): EventLoopHealthSnapshot {
        const p99Ms = milliseconds(histogram.percentile(99));
        const warningThresholdMs = Number(process.env.LENS_EVENT_LOOP_P99_WARN_MS || 250);
        return {
            sampledAt: new Date().toISOString(),
            windowMs: SAMPLE_WINDOW_MS,
            meanMs: milliseconds(histogram.mean),
            p99Ms,
            maxMs: milliseconds(histogram.max),
            degraded: p99Ms > warningThresholdMs,
        };
    }
}

export const runtimeHealthService = new RuntimeHealthService();
