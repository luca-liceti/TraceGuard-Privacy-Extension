/**
 * The privacy score is the headline number of the app, and it is drawn inside an
 * SVG. Without an accessible label a screen reader gets nothing from it, so the
 * chart container must expose the score and its band as an image label.
 */
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import '@/lib/i18n';
import { RadialChartScore } from './radial-chart-score';
import type { AppState, ScoreHistoryEntry } from '@/lib/types';

vi.mock('recharts', async (importOriginal) => {
    const React = await import('react');
    const actual = await importOriginal<typeof import('recharts')>();
    return {
        ...actual,
        Label: ({ content }: { content: (props: { viewBox: { cx: number; cy: number } }) => React.ReactNode }) => content({ viewBox: { cx: 100, cy: 100 } }),
        PolarAngleAxis: () => null,
        PolarGrid: () => null,
        PolarRadiusAxis: ({ children }: { children: React.ReactNode }) => React.createElement('g', null, children),
        RadialBar: () => null,
        RadialBarChart: ({ children }: { children: React.ReactNode }) => React.createElement('svg', null, children),
        ResponsiveContainer: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
    };
});

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();
const history: ScoreHistoryEntry[] = [
    { timestamp: now - 40 * DAY, ups: 90, avgSiteRisk: 30, reason: 'test' },
    { timestamp: now - 10 * DAY, ups: 75, avgSiteRisk: 30, reason: 'test' },
];

function renderChart(overrides: {
    state?: AppState | null;
    history?: ScoreHistoryEntry[];
} = {}) {
    return render(
        <RadialChartScore
            state={overrides.state === undefined ? ({ ups: 72 } as AppState) : overrides.state}
            history={overrides.history ?? history}
            piiEvents={[]}
        />
    );
}

describe('privacy score ring', () => {
    it('exposes the score and band as a labelled image', () => {
        renderChart();
        const chart = screen.getByRole('img');
        expect(chart).toHaveAttribute('aria-label', 'Privacy Score: 72/100, Good');
    });

    it('draws the score with the foreground token so it stays readable in both themes', () => {
        renderChart();
        expect(screen.getByText('72')).toHaveClass('fill-foreground');
        expect(screen.getByText('72')).not.toHaveClass('fill-current');
    });

    it('uses a fixed 30-day window for the change line', () => {
        // 72 now against the 90 recorded before the 30-day window opened.
        renderChart();
        expect(screen.getByText(/Trending down by 18 pts this month/)).toBeInTheDocument();
    });

    it('shows the shared empty state when there is no history', () => {
        renderChart({ history: [] });
        expect(screen.getByText('No data yet')).toBeInTheDocument();
        expect(screen.queryByRole('img')).not.toBeInTheDocument();
    });

    it('matches status band and aria-label to the rounded displayed score', () => {
        renderChart({ state: { ups: 79.6 } as AppState });
        const chart = screen.getByRole('img');
        expect(chart).toHaveAttribute('aria-label', 'Privacy Score: 80/100, Excellent');
        expect(screen.getByText('80')).toBeInTheDocument();
    });
});

