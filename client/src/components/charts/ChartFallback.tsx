import React from 'react';

type Props = {
    fallback: React.ReactNode;
    children: React.ReactNode;
};

type State = { hasError: boolean };

/**
 * Wraps an ECharts chart. If ECharts throws during render, the recharts fallback
 * is shown instead — keeping the dashboard functional.
 */
export class ChartFallback extends React.Component<Props, State> {
    state: State = { hasError: false };

    static getDerivedStateFromError(): State {
        return { hasError: true };
    }

    componentDidCatch(error: Error) {
        console.warn('[ChartFallback] ECharts render failed, using recharts fallback.', error.message);
    }

    render() {
        return this.state.hasError ? this.props.fallback : this.props.children;
    }
}
