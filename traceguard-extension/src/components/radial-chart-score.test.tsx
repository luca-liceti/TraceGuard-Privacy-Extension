/**
 * The privacy score is the headline number of the app, and it is drawn inside an
 * SVG. Without an accessible label a screen reader gets nothing from it, so the
 * chart container must expose the score as an image role with a label.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { RadialChartScore } from './radial-chart-score';
import { getScoreColor } from '@/lib/risk-utils';
import '@/lib/i18n';

const mockData = vi.hoisted(() => ({
    ups: 100,
    history: [{ timestamp: Date.now(), ups: 100 }] as Array<{ timestamp: number; ups: number }>,
}));

vi.mock('@/lib/useStorage', () => ({
    useAppState: () => ({ ups: mockData.ups }),
    useScoreHistory: () => mockData.history,
    useActivityLogs: () => [],
    useSettings: () => ({ whitelist: [] }),
    useExposureReport: () => ({ piiEvents: [], exposure: {}, siteCache: {}, closures: {} }),
}));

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

describe('privacy score ring', () => {
    beforeEach(() => {
        mockData.ups = 100;
        mockData.history = [{ timestamp: Date.now(), ups: 100 }];
    });

    it('exposes the score as a labelled image', () => {
        render(<RadialChartScore />);
        const chart = screen.getByRole('img');
        expect(chart.getAttribute('aria-label')).toMatch(/Privacy Score: \d+\/100/);
    });

    it('colors the SVG score text using the same score band as the side panel', async () => {
        render(<RadialChartScore />);
        const scoreText = await screen.findByText('100');

        expect(scoreText).toHaveClass('fill-current', getScoreColor(100));
    });

    it('reports the trend from the rounded scores shown in the ring', async () => {
        mockData.ups = 60.5;
        render(<RadialChartScore timeRange="1d" />);

        expect(await screen.findByText('61')).toBeInTheDocument();
        expect(await screen.findByText(/Trending down by 39 pts today/)).toBeInTheDocument();
    });

    it('anchors the weekly trend at the start of the 7-day chart window', async () => {
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        const sevenDaysAgoNoon = new Date(todayStart);
        sevenDaysAgoNoon.setDate(sevenDaysAgoNoon.getDate() - 7);
        sevenDaysAgoNoon.setHours(12, 0, 0, 0);
        const older = new Date(todayStart);
        older.setDate(older.getDate() - 12);

        // The chart window starts 6 days ago silently at 69, so a change from
        // 100 seven days ago is outside the window and must not be reported.
        mockData.ups = 69;
        mockData.history = [
            { timestamp: older.getTime(), ups: 100 },
            { timestamp: sevenDaysAgoNoon.getTime(), ups: 69 },
        ];
        render(<RadialChartScore timeRange="7d" />);

        expect(await screen.findByText(/Score is stable this week/)).toBeInTheDocument();
    });
});
