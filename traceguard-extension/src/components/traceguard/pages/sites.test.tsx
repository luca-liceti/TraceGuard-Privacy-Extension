import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import '@/lib/i18n';
import { SiteDetailsProvider } from '@/components/traceguard/site-details-context';
import type { SiteRiskData } from '@/lib/types';
import SitesPage, {
    SafetyScoreBar,
    buildDetectorAverages,
    detectorCountsInRange,
    getActiveTrackerCount,
} from './sites';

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

async function seedSites() {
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
                id: 'fp-finding',
                timestamp: now - 2000,
                detector: 'fingerprinting',
                domain: 'low.com',
                score: 50,
                details: { count: 1 },
                message: 'Fingerprinting detected',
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
        'siteCache:v1:00': {
            'low.com': site('low.com', 30, {
                enrichedDetails: {
                    trackers: {
                        items: [
                            { url: 'https://t1.example/a.js', domain: 't1.example', organization: 'AdCo', category: 'advertising', type: 'script', status: 'active', source: 'network', prevalence: null, fingerprinting: null },
                            { url: 'https://t2.example/b.js', domain: 't2.example', organization: 'AdCo', category: 'advertising', type: 'script', status: 'blockedByBrowser', source: 'network', prevalence: null, fingerprinting: null },
                        ],
                        summary: { total: 2, active: 1, blockedByBrowser: 1, byCategory: {} },
                    },
                    cookies: { items: [], summary: { total: 0, active: 0, blockedByBrowser: 0, byCategory: {} } },
                    networkRequests: { items: [], summary: { total: 0, thirdParty: 0, blockedByBrowser: 0, trackerRequests: 0 } },
                    headers: { items: [], summary: { score: 80, present: 4, missing: 2, grade: 'B' } },
                    fingerprinting: { items: [], summary: { totalAttempts: 0, techniques: [], riskLevel: 'none' } },
                    capturedAt: now,
                },
            }),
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

function renderPage(initialPath = '/sites') {
    return render(
        <MemoryRouter initialEntries={[initialPath]}>
            <SiteDetailsProvider>
                <SitesPage />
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
        expect(bar.firstElementChild).toHaveStyle({ width: '0%' });
    });
});

describe('detectorCountsInRange', () => {
    it('counts all six detectors including fingerprinting inside the selected range', () => {
        const now = new Date(2026, 11, 14, 12, 0).getTime();
        const logs = [
            { timestamp: now - 1000, detector: 'tracking' },
            { timestamp: now - 2000, detector: 'fingerprinting' },
            { timestamp: new Date(2026, 11, 10, 12, 0).getTime(), detector: 'policy' },
            { timestamp: new Date(2026, 11, 7, 12, 0).getTime(), detector: 'cookies' },
        ];

        expect(detectorCountsInRange(logs, '7d', now)).toEqual({
            tracking: 1,
            cookies: 0,
            inputs: 0,
            reputation: 0,
            policy: 1,
            fingerprinting: 1,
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

        const policy = rows.find(row => row.detector === 'policy')!;
        expect(policy.avgSafety).toBe(90);
        expect(policy.sites).toBe(1);

        expect(rows[0].detector).toBe('tracking');
    });
});

describe('getActiveTrackerCount', () => {
    it('excludes browser-stopped trackers', () => {
        const s = site('a.com', 50, {
            enrichedDetails: {
                trackers: {
                    items: [
                        { url: 'https://t1.example/a.js', domain: 't1.example', organization: 'AdCo', category: 'advertising', type: 'script', status: 'active', source: 'network', prevalence: null, fingerprinting: null },
                        { url: 'https://t2.example/b.js', domain: 't2.example', organization: 'AdCo', category: 'advertising', type: 'script', status: 'blockedByBrowser', source: 'network', prevalence: null, fingerprinting: null },
                    ],
                    summary: { total: 2, active: 1, blockedByBrowser: 1, byCategory: {} },
                },
                cookies: { items: [], summary: { total: 0, active: 0, blockedByBrowser: 0, byCategory: {} } },
                networkRequests: { items: [], summary: { total: 0, thirdParty: 0, blockedByBrowser: 0, trackerRequests: 0 } },
                headers: { items: [], summary: { score: 80, present: 4, missing: 2, grade: 'B' } },
                fingerprinting: { items: [], summary: { totalAttempts: 0, techniques: [], riskLevel: 'none' } },
                capturedAt: Date.now(),
            },
        });
        expect(getActiveTrackerCount(s)).toBe(1);
    });
});

describe('sites page', () => {
    it('ranks the lowest-scoring site first, shows active trackers only, and opens site details', async () => {
        await seedSites();
        renderPage();

        const region = await screen.findByRole('region', { name: 'Analyzed sites' });
        const low = await within(region).findByRole('button', { name: 'View details: low.com' });
        const rows = within(region).getAllByRole('row');
        expect(within(rows[1]).getByRole('button', { name: 'View details: low.com' })).toBeInTheDocument();
        expect(within(rows[1]).getByText('Poor')).toHaveAttribute('title', 'Safety score: 30/100');
        expect(within(rows[1]).getByText('30/100')).toBeInTheDocument();
        const cells = within(rows[1]).getAllByRole('cell');
        expect(cells[0]).toHaveTextContent('1');
        expect(cells[3]).toHaveTextContent('1');

        fireEvent.click(low);
        expect(await screen.findByRole('dialog')).toBeInTheDocument();
    });

    it('reads detector cards without filtering the table and includes fingerprinting', async () => {
        await seedSites();
        renderPage();

        const findings = await screen.findByRole('region', { name: 'Findings by detector' });
        const scores = screen.getByRole('region', { name: 'Detector scores' });

        expect(within(findings).queryAllByRole('button')).toHaveLength(0);
        expect(within(scores).queryAllByRole('button')).toHaveLength(0);
        expect(within(findings).getByText('Tracking')).toBeInTheDocument();
        expect(within(findings).getByText('Fingerprinting')).toBeInTheDocument();
        expect(within(scores).getByText('Tracking')).toBeInTheDocument();

        expect(within(scores).getByRole('columnheader', { name: 'Sites with data' })).toBeInTheDocument();
        const policyRow = within(scores).getAllByRole('row')
            .find(row => within(row).queryByText('Privacy Policy'))!;
        expect(within(policyRow).getByText('1')).toBeInTheDocument();
        expect(within(policyRow).getByText('90/100')).toBeInTheDocument();
    });

    it('keeps global lowest-score ranks while searching and toggles ?below=1', async () => {
        await seedSites();
        renderPage('/sites?below=1');

        const region = await screen.findByRole('region', { name: 'Analyzed sites' });
        expect(within(region).queryByRole('button', { name: 'View details: high.com' })).not.toBeInTheDocument();
        expect(within(region).getByRole('button', { name: 'View details: low.com' })).toBeInTheDocument();

        const belowToggle = within(region).getByRole('button', { name: 'Show only sites below 60' });
        expect(belowToggle).toHaveAttribute('aria-pressed', 'true');
        fireEvent.click(belowToggle);

        await waitFor(() => {
            expect(within(region).getByRole('button', { name: 'View details: high.com' })).toBeInTheDocument();
        });

        const search = within(region).getByRole('textbox', { name: 'Search sites' });
        fireEvent.change(search, { target: { value: 'high' } });
        await waitFor(() => {
            expect(within(region).queryByRole('button', { name: 'View details: low.com' })).not.toBeInTheDocument();
        });
        const highRow = within(region).getAllByRole('row')[1];
        expect(within(highRow).getByText('2')).toBeInTheDocument();
        expect(within(region).getByText('1 of 2 sites')).toBeInTheDocument();

        fireEvent.change(search, { target: { value: 'missing' } });
        expect(await within(region).findByText('No matching sites')).toBeInTheDocument();
        fireEvent.click(within(region).getByRole('button', { name: 'Clear filters' }));
        expect(await within(region).findByRole('button', { name: 'View details: low.com' })).toBeInTheDocument();
    });
});
