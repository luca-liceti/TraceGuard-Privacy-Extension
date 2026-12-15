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
    countWithinDays,
    detectorCountsInRange,
    riskLevelFor,
    weakestArea,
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
            'high.com': site('high.com', 90),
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

describe('riskLevelFor', () => {
    it('maps the average safety to the four levels', () => {
        expect(riskLevelFor(80)).toBe('Low');
        expect(riskLevelFor(50)).toBe('Medium');
        expect(riskLevelFor(20)).toBe('High');
        expect(riskLevelFor(19)).toBe('Critical');
    });

    it('returns null when the detector has no events, so it cannot read Low', () => {
        expect(riskLevelFor(null)).toBeNull();
    });
});

describe('countWithinDays', () => {
    const now = Date.UTC(2026, 11, 14);

    it('includes the boundary and excludes older records', () => {
        expect(countWithinDays([
            { timestamp: now },
            { timestamp: now - 30 * DAY },
            { timestamp: now - 30 * DAY - 1 },
        ], now)).toBe(2);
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

describe('weakestArea', () => {
    it('names the lowest real signal and skips the neutral policy sentinel', () => {
        const weakest = weakestArea(site('a.com', 50, {
            breakdown: {
                reputation: 100,
                tracking: 40,
                cookies: 80,
                input: 90,
                policy: 50,
                fingerprinting: 70,
            },
        }));

        expect(weakest).toEqual({ detector: 'tracking', label: 'Tracking', score: 40 });
    });

    it('does not blame a site for an unrated policy', () => {
        const weakest = weakestArea(site('b.com', 70, {
            breakdown: {
                reputation: 100,
                tracking: 100,
                cookies: 100,
                input: 100,
                policy: 50,
                fingerprinting: 100,
            },
        }));

        expect(weakest?.detector).not.toBe('policy');
    });
});

describe('rankings page', () => {
    it('moves only the chart when the chart range changes', async () => {
        await seedRankings();
        renderPage();

        const value = (await screen.findByText('Privacy findings')).parentElement as HTMLElement;
        const chart = screen.getByRole('region', { name: 'Privacy findings over time' });

        // The range control lives in the chart card, next to the data it moves.
        expect(within(chart).getByRole('radio', { name: 'Last 30 days' })).toHaveAttribute('aria-checked', 'true');
        expect(within(value).getByText('2')).toBeInTheDocument();
        expect(chart).toHaveTextContent('Findings detected over the last 30 days');

        fireEvent.click(within(chart).getByRole('radio', { name: 'Last 7 days' }));

        await waitFor(() => {
            expect(chart).toHaveTextContent('Findings detected over the last 7 days');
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
        expect(within(rows[1]).getByText(/30/)).toBeInTheDocument();
        // The reason stays visible under the site on narrow screens.
        expect(within(rows[1]).getByText('Weakest area: Tracking 40')).toBeInTheDocument();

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

        const sites = screen.getByRole('region', { name: 'Lowest-scoring sites' });
        expect(within(sites).getByText('Lowest-scoring sites')).toBeInTheDocument();
        expect(within(sites).queryByRole('button', { name: 'Clear filter' })).toBeNull();
    });

    it('shows the safety score as the number alone', async () => {
        await seedRankings();
        renderPage();

        const region = await screen.findByRole('region', { name: 'Lowest-scoring sites' });
        const rows = within(region).getAllByRole('row');

        // low.com scores 30, the Poor band. The badge carries the number, and
        // the band name is the colour and the tooltip, not a second word.
        const badge = within(rows[1]).getByText('30');
        expect(badge).toHaveTextContent(/^30$/);
        expect(badge).toHaveAttribute('title', 'Poor');
    });
});
