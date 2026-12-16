import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import '@/lib/i18n';
import { SiteDetailsProvider } from '@/components/traceguard/site-details-context';
import type { SiteRiskData } from '@/lib/types';
import RankingsPage, {
    SafetyScoreBar,
    buildActivitySeries,
    buildDetectorAverages,
    detectorCountsInRange,
} from './rankings';

const DAY = 86400000;

function site(domain: string, wss: number, overrides: Partial<SiteRiskData> = {}): SiteRiskData {
    return {
        domain,
        wss,
        breakdown: {
            reputation: 90,
            tracking: 40,
            cookies: 80,
            input: 90,
            policy: 50,
            fingerprinting: 90,
        },
        lastAnalyzed: Date.now() - DAY,
        visitCount: 3,
        ...overrides,
    };
}

async function seedRankings() {
    const now = Date.now();
    await chrome.storage.local.set({
        detectorLogs: [
            {
                id: 'today-finding',
                timestamp: now - 1000,
                detector: 'tracking',
                domain: 'low.com',
                score: 40,
                details: { trackerCount: 2 },
                message: 'Trackers found',
            },
            {
                id: 'ten-day-finding',
                timestamp: now - 10 * DAY,
                detector: 'cookies',
                domain: 'high.com',
                score: 60,
                details: {},
                message: 'Cookies found',
            },
        ],
        piiDetections: [],
        'siteCache:v1:00': {
            'low.com': site('low.com', 30),
            'high.com': site('high.com', 90, {
                breakdown: {
                    reputation: 90,
                    tracking: 40,
                    cookies: 80,
                    input: 90,
                    policy: 90,
                    fingerprinting: 90,
                },
            }),
        },
        settings: { wssThreshold: 60 },
    });
}

function renderPage() {
    return render(
        <MemoryRouter>
            <SiteDetailsProvider>
                <RankingsPage />
            </SiteDetailsProvider>
        </MemoryRouter>
    );
}

describe('SafetyScoreBar', () => {
    it('names the detector and reads the score as a value out of 100', () => {
        render(<SafetyScoreBar label="Tracking" score={42} hasData />);

        const bar = screen.getByRole('progressbar', { name: 'Tracking' });
        expect(bar).toHaveAttribute('aria-valuemin', '0');
        expect(bar).toHaveAttribute('aria-valuemax', '100');
        expect(bar).toHaveAttribute('aria-valuenow', '42');
        expect(bar).toHaveAttribute('aria-valuetext', '42 out of 100');
    });

    it('says No data when the detector has no events', () => {
        render(<SafetyScoreBar label="Cookies" score={0} hasData={false} />);

        const bar = screen.getByRole('progressbar', { name: 'Cookies' });
        expect(bar).toHaveAttribute('aria-valuenow', '0');
        expect(bar).toHaveAttribute('aria-valuetext', 'No data');
        // A full gray bar would look like a perfect score. No data is empty.
        expect(bar.firstElementChild).toHaveStyle({ width: '0%' });
    });
});

describe('buildActivitySeries', () => {
    it('stops today at the current hour and ignores future records', () => {
        const now = new Date(2026, 11, 14, 15, 30).getTime();
        const logs = [
            { timestamp: new Date(2026, 11, 14, 9, 0).getTime() },
            { timestamp: new Date(2026, 11, 14, 16, 0).getTime() },
            { timestamp: new Date(2026, 11, 13, 9, 0).getTime() },
        ];

        const today = buildActivitySeries(logs, '1d', now);

        expect(today).toHaveLength(16);
        expect(today[9].events).toBe(1);
        expect(today.reduce((sum, point) => sum + point.events, 0)).toBe(1);
    });

    it('builds one bucket per day for the last 7 days', () => {
        const now = new Date(2026, 11, 14, 15, 30).getTime();
        const logs = [
            { timestamp: new Date(2026, 11, 14, 9, 0).getTime() },
            { timestamp: new Date(2026, 11, 13, 9, 0).getTime() },
        ];

        const week = buildActivitySeries(logs, '7d', now);

        expect(week).toHaveLength(7);
        expect(week[6].events).toBe(1);
        expect(week[5].events).toBe(1);
    });
});

describe('detectorCountsInRange', () => {
    it('counts only findings inside the selected calendar range', () => {
        const now = new Date(2026, 11, 14, 12, 0).getTime();
        const logs = [
            { timestamp: now - 1000, detector: 'tracking' },
            { timestamp: new Date(2026, 11, 10, 12, 0).getTime(), detector: 'policy' },
            { timestamp: new Date(2026, 11, 7, 12, 0).getTime(), detector: 'cookies' },
        ];

        expect(detectorCountsInRange(logs, '7d', now)).toEqual({
            tracking: 1,
            cookies: 0,
            inputs: 0,
            reputation: 0,
            policy: 1,
        });
    });
});

describe('buildDetectorAverages', () => {
    it('averages current site breakdowns, skips the neutral policy sentinel, and puts the weakest first', () => {
        const rows = buildDetectorAverages([
            site('a.com', 50, {
                breakdown: {
                    reputation: 100,
                    tracking: 40,
                    cookies: 80,
                    input: 90,
                    policy: 50,
                    fingerprinting: 70,
                },
            }),
            site('b.com', 60, {
                breakdown: {
                    reputation: 80,
                    tracking: 60,
                    cookies: 80,
                    input: 90,
                    policy: 90,
                    fingerprinting: 70,
                },
            }),
        ]);

        const tracking = rows.find(row => row.detector === 'tracking')!;
        expect(tracking.avgSafety).toBe(50);
        expect(tracking.sites).toBe(2);

        // The 50 on a.com means "policy found, not rated". It is not a rating,
        // so the average must use only b.com's 90.
        const policy = rows.find(row => row.detector === 'policy')!;
        expect(policy.avgSafety).toBe(90);
        expect(policy.sites).toBe(1);

        expect(rows[0].detector).toBe('tracking');
    });
});

describe('rankings page', () => {
    it('moves only the chart when the chart range changes', async () => {
        await seedRankings();
        renderPage();

        const value = (await screen.findByText('Privacy findings')).parentElement as HTMLElement;
        const chart = screen.getByRole('region', { name: 'Privacy findings over time' });
        const plot = within(chart).getByRole('img');

        // The range control lives in the chart card, next to the data it moves,
        // and the plot names the period it is showing.
        expect(within(chart).getByRole('radio', { name: 'Last 30 days' })).toHaveAttribute('aria-checked', 'true');
        expect(plot).toHaveAttribute('aria-label', 'Privacy findings over time: 2, Last 30 days');
        expect(within(value).getByText('2')).toBeInTheDocument();

        fireEvent.click(within(chart).getByRole('radio', { name: 'Last 7 days' }));

        await waitFor(() => {
            expect(plot).toHaveAttribute('aria-label', 'Privacy findings over time: 1, Last 7 days');
        });
        // The metric row is a 30-day figure, so the chart control cannot move it.
        expect(within(value).getByText('2')).toBeInTheDocument();
    });

    it('ranks the lowest-scoring site first and opens its details', async () => {
        await seedRankings();
        renderPage();

        const region = await screen.findByRole('region', { name: 'Lowest-scoring sites' });
        const low = await within(region).findByRole('button', { name: 'View details: low.com' });
        const rows = within(region).getAllByRole('row');
        expect(within(rows[1]).getByRole('button', { name: 'View details: low.com' })).toBeInTheDocument();
        // The Weakest area column is gone, on every width.
        expect(within(region).queryByText(/Weakest area/)).not.toBeInTheDocument();
        expect(within(rows[1]).getByText('Poor')).toHaveAttribute('title', 'Safety score: 30/100');

        fireEvent.click(low);
        expect(await screen.findByRole('dialog')).toBeInTheDocument();
    });

    it('reads the detector lists without filtering the site table', async () => {
        await seedRankings();
        renderPage();

        const findings = await screen.findByRole('region', { name: 'Findings by detector' });
        const scores = screen.getByRole('region', { name: 'Detector scores' });

        // The rows report a figure. They are not controls that change another card.
        expect(within(findings).queryAllByRole('button')).toHaveLength(0);
        expect(within(scores).queryAllByRole('button')).toHaveLength(0);
        expect(within(findings).getByText('Tracking')).toBeInTheDocument();
        expect(within(scores).getByText('Tracking')).toBeInTheDocument();

        // Detector averages state how many sites had a rating for each signal.
        expect(within(scores).getByRole('columnheader', { name: 'Sites with data' })).toBeInTheDocument();
        const policyRow = within(scores).getAllByRole('row')
            .find(row => within(row).queryByText('Privacy Policy'))!;
        expect(within(policyRow).getByText('1')).toBeInTheDocument();
        expect(within(policyRow).getByText('90/100')).toBeInTheDocument();

        const sites = screen.getByRole('region', { name: 'Lowest-scoring sites' });
        expect(within(sites).getByText('Lowest-scoring sites')).toBeInTheDocument();
        expect(within(sites).queryByRole('button', { name: 'Clear filter' })).toBeNull();
    });

    it('shows the safety band word with the score in the tooltip', async () => {
        await seedRankings();
        renderPage();

        const region = await screen.findByRole('region', { name: 'Lowest-scoring sites' });
        const rows = within(region).getAllByRole('row');

        // low.com scores 30, the Poor band. The badge carries the word alone,
        // the number is in the tooltip and as a separate readable score.
        const badge = within(rows[1]).getByText('Poor');
        expect(badge).toHaveTextContent(/^Poor$/);
        expect(badge).toHaveAttribute('title', 'Safety score: 30/100');
        expect(within(rows[1]).getByText('30/100')).toBeInTheDocument();
    });

    it('links the below-threshold tile to the filtered ranking and keeps global ranks', async () => {
        await seedRankings();
        renderPage();

        const tile = await screen.findByRole('link', { name: /Sites below 60/ });
        expect(tile).toHaveAttribute('href', '/rankings?below=1');

        const region = await screen.findByRole('region', { name: 'Lowest-scoring sites' });
        const search = within(region).getByRole('textbox', { name: 'Search sites' });

        // Searching narrows the rows without renumbering them: high.com is still #2.
        fireEvent.change(search, { target: { value: 'high' } });
        await waitFor(() => {
            expect(within(region).queryByRole('button', { name: 'View details: low.com' })).not.toBeInTheDocument();
        });
        const highRow = within(region).getAllByRole('row')[1];
        expect(within(highRow).getByText('2')).toBeInTheDocument();
        expect(within(region).getByText('1 of 2 sites')).toBeInTheDocument();

        fireEvent.change(search, { target: { value: '' } });
        const belowToggle = within(region).getByRole('button', { name: 'Show only sites below 60' });
        expect(belowToggle).toHaveAttribute('aria-pressed', 'false');
        fireEvent.click(belowToggle);
        await waitFor(() => {
            expect(within(region).queryByRole('button', { name: 'View details: high.com' })).not.toBeInTheDocument();
        });
        expect(within(region).getByRole('button', { name: 'View details: low.com' })).toBeInTheDocument();
        expect(within(region).getByText('1 of 2 sites')).toBeInTheDocument();

        fireEvent.change(search, { target: { value: 'missing' } });
        expect(await within(region).findByText('No matching sites')).toBeInTheDocument();
        fireEvent.click(within(region).getByRole('button', { name: 'Clear filters' }));
        expect(await within(region).findByRole('button', { name: 'View details: high.com' })).toBeInTheDocument();
        expect(search).toHaveValue('');
        expect(within(region).getByRole('button', { name: 'Show only sites below 60' })).toHaveAttribute('aria-pressed', 'false');
    });
});
