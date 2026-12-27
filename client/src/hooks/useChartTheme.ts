import { useState, useEffect } from 'react';

export type ChartTheme = {
    primary:      string;
    accent:       string;
    success:      string;
    warning:      string;
    danger:       string;
    info:         string;
    secondary:    string;
    muted:        string;
    grid:         string;
    axis:         string;
    tooltipBg:    string;
    tooltipBorder:string;
    tooltipText:  string;
    tooltipMuted: string;
    // Dedicated categorical palette ("Executive Dark" / light companion) for
    // multi-category charts (e.g. "Time by Bucket") — see `--chart-cat-*`
    // in index.css for why the semantic tokens above aren't used there.
    catIndigo: string;
    catCyan:   string;
    catTeal:   string;
    catPurple: string;
    catGold:   string;
    catGrey:   string;
    catRose:   string;
};

function resolveVar(name: string): string {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888';
}

function buildTheme(): ChartTheme {
    return {
        primary:      resolveVar('--chart-primary'),
        accent:       resolveVar('--chart-accent'),
        success:      resolveVar('--chart-success'),
        warning:      resolveVar('--chart-warning'),
        danger:       resolveVar('--chart-danger'),
        info:         resolveVar('--chart-info'),
        secondary:    resolveVar('--chart-secondary'),
        muted:        resolveVar('--chart-muted'),
        grid:         resolveVar('--chart-grid'),
        axis:         resolveVar('--chart-axis'),
        tooltipBg:    resolveVar('--tooltip-bg'),
        tooltipBorder:resolveVar('--tooltip-border'),
        tooltipText:  resolveVar('--tooltip-text'),
        tooltipMuted: resolveVar('--tooltip-muted'),
        catIndigo: resolveVar('--chart-cat-indigo'),
        catCyan:   resolveVar('--chart-cat-cyan'),
        catTeal:   resolveVar('--chart-cat-teal'),
        catPurple: resolveVar('--chart-cat-purple'),
        catGold:   resolveVar('--chart-cat-gold'),
        catGrey:   resolveVar('--chart-cat-grey'),
        catRose:   resolveVar('--chart-cat-rose'),
    };
}

export function useChartTheme(): ChartTheme {
    const [theme, setTheme] = useState<ChartTheme>(buildTheme);

    useEffect(() => {
        // Force re-read after mount: the useState initializer runs during React's
        // first synchronous render — nested CSS var() chains (e.g. rgb(var(--color-primary)))
        // may not be resolved by the browser yet at that point, causing ECharts canvas
        // to receive unresolvable strings and render black/grey.
        setTheme(buildTheme());

        const refresh = () => setTheme(buildTheme());
        const observer = new MutationObserver(refresh);
        observer.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-theme', 'class'],
        });
        return () => observer.disconnect();
    }, []);

    return theme;
}

/** Shared ECharts tooltip config from resolved CSS vars */
export function ecTooltip(c: ChartTheme) {
    return {
        trigger:         'axis' as const,
        backgroundColor: c.tooltipBg,
        borderColor:     c.tooltipBorder,
        borderWidth:     1,
        borderRadius:    12,
        textStyle:       { color: c.tooltipText, fontSize: 10, fontWeight: 700 },
        axisPointer:     { lineStyle: { color: c.grid } },
    };
}

/** Shared axis style from resolved CSS vars */
export function ecAxisLabel(c: ChartTheme) {
    return { color: c.axis, fontSize: 10, fontWeight: 700 };
}

/**
 * Converts a resolved CSS color (hex, rgb(), or rgb(r g b)) to rgba() with the
 * given alpha — needed because ECharts canvas can't use CSS var() or hex+alpha.
 */
export function withAlpha(color: string, alpha: number): string {
    if (!color || color.startsWith('var(')) return `rgba(128,128,128,${alpha})`;
    if (color.startsWith('#')) {
        const h = color.replace('#', '');
        const r = parseInt(h.slice(0, 2), 16);
        const g = parseInt(h.slice(2, 4), 16);
        const b = parseInt(h.slice(4, 6), 16);
        return `rgba(${r},${g},${b},${alpha})`;
    }
    const nums = color.match(/[\d.]+/g);
    if (nums && nums.length >= 3) return `rgba(${nums[0]},${nums[1]},${nums[2]},${alpha})`;
    return color;
}
