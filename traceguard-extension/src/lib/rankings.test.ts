/**
 * =============================================================================
 * RANKINGS TESTS
 * =============================================================================
 *
 * The page's claims come from these helpers, so the rules are pinned here:
 *
 * 1. A finding is what isThreatLog counts, and nothing else.
 * 2. Detector averages and affected counts mirror the detector thresholds;
 *    unrated policies (50) are left out of the policy average, like the score.
 * 3. Sorting puts missing analysis dates last in both directions, and the
 *    default order is lowest safety score first.
 *
 * The clock is injected through stored timestamps, so no test depends on the
 * wall clock.
 * =============================================================================
 */
import { describe, it, expect } from 'vitest';
import {
    SAFETY_BAND_ORDER,
    SAFETY_BAND_RANGES,
    bandFor,
    buildBandDistribution,
    buildDetectorStats,
    buildRankingSites,
    countFindingsByDomain,
    countTrackersOnSite,
    driverScoreForSite,
    groupDataTypesByDomain,
    isDetectorFinding,
    sortRankingSites,
    summarizeRankings,
    type RankingSite,
} from './rankings';
import type { DetectorLogEntry, SiteRiskData, TrackerDetail } from './types';

const NOW = new Date(2026, 11, 17, 12, 0).getTime();
const DAY = 24 * 60 * 60 * 1000;

function makeSite(domain: string, overrides: Partial<SiteRiskData> = {}): SiteRiskData {
    return {
        domain,
        wss: 80,
        breakdown: { reputation: 100, tracking: 100, cookies: 90, input: 100, policy: 80 },
        lastAnalyzed: NOW,
        visitCount: 3,
        ...overrides,
    };
}

function makeTracker(organization: string | null, domain = 't.example'): TrackerDetail {
    return {
        url: `https://${domain}/a.js`,
        domain,
        organization,
        category: 'advertising',
        type: 'script',
        status: 'active',
        source: 'dom',
        prevalence: null,
        fingerprinting: null,
    };
}

function makeLog(
    domain: string,
    detector: DetectorLogEntry['detector'],
    score: number,
    details: Record<string, unknown> = {},
): DetectorLogEntry {
    return {
        id: `${domain}:${detector}:${score}:${Math.random()}`,
        timestamp: NOW,
        detector,
        domain,
        score,
        details,
        message: '',
    };
}

function rankingSite(domain: string, overrides: Partial<RankingSite> = {}): RankingSite {
    return {
        domain,
        wss: 80,
        scores: { tracking: 100, cookies: 100, inputs: 100, fingerprinting: 100, reputation: 100, policy: 90 },
        lastAnalyzed: NOW,
        visitCount: 1,
        trackerCount: 0,
        findings: 0,
        dataTypes: [],
        ...overrides,
    };
}

describe('bandFor', () => {
    it('maps scores onto the five safety bands at the exact boundaries', () => {
        expect(bandFor(0)).toBe('Critical');
        expect(bandFor(19)).toBe('Critical');
        expect(bandFor(20)).toBe('Poor');
        expect(bandFor(39)).toBe('Poor');
        expect(bandFor(40)).toBe('Fair');
        expect(bandFor(59)).toBe('Fair');
        expect(bandFor(60)).toBe('Good');
        expect(bandFor(79)).toBe('Good');
        expect(bandFor(80)).toBe('Excellent');
        expect(bandFor(100)).toBe('Excellent');
    });
});

describe('countFindingsByDomain', () => {
    it('counts only the log entries isThreatLog accepts', () => {
        const logs: DetectorLogEntry[] = [
            makeLog('a.test', 'tracking', 85, { trackerCount: 2 }),   // finding
            makeLog('a.test', 'tracking', 100, { trackerCount: 0 }),  // clean visit
            makeLog('a.test', 'cookies', 60),                         // finding
            makeLog('a.test', 'cookies', 80),                         // clean at the threshold
            makeLog('a.test', 'policy', 50),                          // unrated, not a finding
            makeLog('a.test', 'policy', 25),                          // missing policy, a finding
            makeLog('a.test', 'policy', 80),                          // good policy
            makeLog('a.test', 'inputs', 79),                          // finding
            makeLog('a.test', 'inputs', 80),                          // clean
            makeLog('a.test', 'reputation', 100),                     // clean
            makeLog('a.test', 'reputation', 0),                       // finding
            makeLog('a.test', 'permissions', 0),                      // legacy bookkeeping
            makeLog('b.test', 'reputation', 50),                      // finding
        ];

        const counts = countFindingsByDomain(logs);

        expect(counts.get('a.test')).toBe(5);
        expect(counts.get('b.test')).toBe(1);
    });
});

describe('countTrackersOnSite', () => {
    it('counts distinct canonical companies rather than repeated resources', () => {
        const site = makeSite('a.test', {
            enrichedDetails: {
                cookies: { items: [], summary: { total: 0, active: 0, blockedByBrowser: 0, byCategory: {} } },
                trackers: {
                    items: [
                        makeTracker('Google LLC', 'google-analytics.com'),
                        makeTracker('Google', 'doubleclick.net'),
                        makeTracker('Meta Platforms, Inc.'),
                        makeTracker(null),
                    ],
                    summary: { total: 4, active: 4, blockedByBrowser: 0, byCategory: {} },
                },
                networkRequests: { items: [], summary: { total: 0, thirdParty: 0, blockedByBrowser: 0, trackerRequests: 0 } },
                headers: { items: [], summary: { score: 0, present: 0, missing: 0, grade: 'F' } },
                fingerprinting: { items: [], summary: { totalAttempts: 0, techniques: [], riskLevel: 'none' } },
                capturedAt: NOW,
            },
            detectionDetails: { tracking: { count: 9, known: 9, suspicious: 0 } },
        });

        expect(countTrackersOnSite(site)).toBe(2);
    });

    it('falls back to the detector count when the entry has no enrichment', () => {
        const site = makeSite('old.test', {
            detectionDetails: { tracking: { count: 3, known: 2, suspicious: 1 } },
        });
        expect(countTrackersOnSite(site)).toBe(3);
    });

    it('returns zero when there is no tracker data at all', () => {
        expect(countTrackersOnSite(makeSite('clean.test'))).toBe(0);
        expect(countTrackersOnSite(undefined)).toBe(0);
    });
});

describe('groupDataTypesByDomain', () => {
    it('collects the field types per domain without repeats or duplicates', () => {
        const groups = [
            { fieldType: 'email', sites: [{ domain: 'a.test' }, { domain: 'b.test' }] },
            { fieldType: 'password', sites: [{ domain: 'a.test' }] },
            { fieldType: 'email', sites: [{ domain: 'a.test' }] },
        ];

        const byDomain = groupDataTypesByDomain(groups);

        expect(byDomain.get('a.test')).toEqual(['email', 'password']);
        expect(byDomain.get('b.test')).toEqual(['email']);
        expect(byDomain.get('missing.test')).toBeUndefined();
    });
});

describe('buildRankingSites', () => {
    it('maps stored data onto rows, including data types and parsed dates', () => {
        const siteCache = {
            'a.test': makeSite('a.test', {
                wss: 35,
                breakdown: { reputation: 50, tracking: 39, cookies: 60, input: 70, fingerprinting: 76, policy: 50 },
                lastAnalyzed: new Date(NOW - 2 * DAY).toISOString(),
                visitCount: 4,
                enrichedDetails: {
                    cookies: { items: [], summary: { total: 0, active: 0, blockedByBrowser: 0, byCategory: {} } },
                    trackers: {
                        items: [makeTracker('Google LLC'), makeTracker('Meta')],
                        summary: { total: 2, active: 2, blockedByBrowser: 0, byCategory: {} },
                    },
                    networkRequests: { items: [], summary: { total: 0, thirdParty: 0, blockedByBrowser: 0, trackerRequests: 0 } },
                    headers: { items: [], summary: { score: 0, present: 0, missing: 0, grade: 'F' } },
                    fingerprinting: { items: [], summary: { totalAttempts: 0, techniques: [], riskLevel: 'none' } },
                    capturedAt: NOW,
                },
            }),
            'b.test': makeSite('b.test', { visitCount: undefined, lastAnalyzed: 'not a date' }),
        };
        const logs = [
            makeLog('a.test', 'tracking', 39, { trackerCount: 2 }),
            makeLog('a.test', 'cookies', 60),
            makeLog('a.test', 'cookies', 80),
            makeLog('b.test', 'reputation', 0),
        ];
        const dataTypesByDomain = new Map([['a.test', ['email', 'password']]]);

        const sites = buildRankingSites({ siteCache, logs, dataTypesByDomain }).sort((a, b) =>
            a.domain.localeCompare(b.domain)
        );

        expect(sites).toHaveLength(2);

        const [a, b] = sites;
        expect(a.domain).toBe('a.test');
        expect(a.wss).toBe(35);
        expect(a.scores).toEqual({ tracking: 39, cookies: 60, inputs: 70, fingerprinting: 76, reputation: 50, policy: 50 });
        expect(a.findings).toBe(2);
        expect(a.trackerCount).toBe(2);
        expect(a.visitCount).toBe(4);
        expect(a.lastAnalyzed).toBe(NOW - 2 * DAY);
        expect(a.dataTypes).toEqual(['email', 'password']);

        expect(b.wss).toBe(80);
        expect(b.scores.fingerprinting).toBeNull();
        expect(b.findings).toBe(1);
        expect(b.visitCount).toBeNull();
        expect(b.lastAnalyzed).toBeNull();
        expect(b.dataTypes).toEqual([]);
    });

    it('keeps an empty cache as an empty list', () => {
        expect(buildRankingSites({ siteCache: {}, logs: [] })).toEqual([]);
    });
});

describe('summarizeRankings', () => {
    it('counts sites below the threshold strictly, and sums findings and data holders', () => {
        const sites = [
            rankingSite('a.test', { wss: 59, findings: 2, dataTypes: ['email'] }),
            rankingSite('b.test', { wss: 60, findings: 0, dataTypes: [] }),
            rankingSite('c.test', { wss: 30, findings: 3, dataTypes: ['email', 'password'] }),
        ];

        expect(summarizeRankings(sites, 60)).toEqual({
            sitesAnalyzed: 3,
            belowThreshold: 2,
            findings: 5,
            sitesWithData: 2,
        });
        expect(summarizeRankings([], 60)).toEqual({
            sitesAnalyzed: 0,
            belowThreshold: 0,
            findings: 0,
            sitesWithData: 0,
        });
    });
});

describe('driverScoreForSite', () => {
    it('returns null for a missing score and for an unrated policy', () => {
        const site = rankingSite('a.test', {
            scores: { tracking: 100, cookies: null, inputs: 0, fingerprinting: 100, reputation: 100, policy: 50 },
        });

        expect(driverScoreForSite(site, 'cookies')).toBeNull();
        expect(driverScoreForSite(site, 'policy')).toBeNull();
        expect(driverScoreForSite(site, 'inputs')).toBe(0);
        expect(driverScoreForSite(site, 'tracking')).toBe(100);
    });
});

describe('buildDetectorStats', () => {
    const sites = [
        rankingSite('a.test', {
            wss: 30,
            scores: { tracking: 39, cookies: 60, inputs: 70, fingerprinting: 64, reputation: 100, policy: 50 },
        }),
        rankingSite('b.test', {
            wss: 70,
            scores: { tracking: 85, cookies: 90, inputs: 95, fingerprinting: 100, reputation: 50, policy: 65 },
        }),
        rankingSite('c.test', {
            wss: 95,
            scores: { tracking: 100, cookies: 100, inputs: 100, fingerprinting: 100, reputation: 100, policy: 90 },
        }),
    ];

    it('uses the detector thresholds for affected sites and averages every score', () => {
        const stats = Object.fromEntries(buildDetectorStats(sites).map(stat => [stat.key, stat]));

        expect(stats.tracking).toMatchObject({
            avgScore: 75,
            affectedSites: 2,
            lowestSites: [{ domain: 'a.test', score: 39 }, { domain: 'b.test', score: 85 }],
        });
        expect(stats.cookies).toMatchObject({
            avgScore: 83,
            affectedSites: 1,
            lowestSites: [{ domain: 'a.test', score: 60 }],
        });
        expect(stats.inputs).toMatchObject({
            avgScore: 88,
            affectedSites: 1,
            lowestSites: [{ domain: 'a.test', score: 70 }],
        });
        expect(stats.fingerprinting).toMatchObject({
            avgScore: 88,
            affectedSites: 1,
            lowestSites: [{ domain: 'a.test', score: 64 }],
        });
        expect(stats.reputation).toMatchObject({
            avgScore: 83,
            affectedSites: 1,
            lowestSites: [{ domain: 'b.test', score: 50 }],
        });
    });

    it('leaves unrated policies out of the average and the affected count', () => {
        const stats = Object.fromEntries(buildDetectorStats(sites).map(stat => [stat.key, stat]));

        // Rated policies are 65 and 90. The 50 on a.test is neutral, not a score.
        expect(stats.policy.avgScore).toBe(78);
        expect(stats.policy.affectedSites).toBe(1);
        expect(stats.policy.lowestSites).toEqual([{ domain: 'b.test', score: 65 }]);
    });

    it('reports no policy average when every policy is unrated', () => {
        const unrated = [
            rankingSite('a.test', {
                scores: { tracking: 100, cookies: 100, inputs: 100, fingerprinting: 100, reputation: 100, policy: 50 },
            }),
            rankingSite('b.test', {
                scores: { tracking: 100, cookies: 100, inputs: 100, fingerprinting: 100, reputation: 100, policy: 50 },
            }),
        ];
        const stats = Object.fromEntries(buildDetectorStats(unrated).map(stat => [stat.key, stat]));
        expect(stats.policy.avgScore).toBeNull();
        expect(stats.policy.affectedSites).toBe(0);
        expect(stats.policy.lowestSites).toEqual([]);
    });

    it('never ranks a site as affected when its detector score is missing', () => {
        const missing = [
            rankingSite('a.test', {
                scores: { tracking: null, cookies: null, inputs: null, fingerprinting: null, reputation: null, policy: null },
            }),
        ];
        const stats = buildDetectorStats(missing);
        expect(stats.every(stat => stat.avgScore === null && stat.affectedSites === 0 && stat.lowestSites.length === 0)).toBe(true);
    });

    it('uses the same rules as the log-based isThreatLog checks', () => {
        expect(isDetectorFinding(sites[0], 'tracking')).toBe(true);
        expect(isDetectorFinding(sites[0], 'cookies')).toBe(true);
        expect(isDetectorFinding(sites[0], 'inputs')).toBe(true);
        expect(isDetectorFinding(sites[0], 'fingerprinting')).toBe(true);
        expect(isDetectorFinding(sites[1], 'fingerprinting')).toBe(false);
        expect(isDetectorFinding(sites[0], 'reputation')).toBe(false);
        expect(isDetectorFinding(sites[0], 'policy')).toBe(false);
        expect(isDetectorFinding(sites[2], 'policy')).toBe(false);
        expect(isDetectorFinding(sites[1], 'policy')).toBe(true);
    });
});

describe('buildBandDistribution', () => {
    it('groups sites into the five bands in order, with rounded percentages', () => {
        const scores = [19, 20, 39, 40, 59, 60, 79, 80, 100];
        const sites = scores.map((wss, index) => rankingSite(`s${index}.test`, { wss }));

        const distribution = buildBandDistribution(sites);

        expect(distribution.map(item => item.band)).toEqual(SAFETY_BAND_ORDER);
        expect(distribution.map(item => item.range)).toEqual(
            SAFETY_BAND_ORDER.map(band => SAFETY_BAND_RANGES[band])
        );
        expect(distribution.map(item => item.count)).toEqual([1, 2, 2, 2, 2]);
        expect(distribution.map(item => item.pct)).toEqual([11, 22, 22, 22, 22]);
        expect(distribution.every(item => typeof item.pct === 'number')).toBe(true);
    });

    it('returns zero counts and percentages for an empty list', () => {
        expect(buildBandDistribution([]).map(item => [item.count, item.pct])).toEqual(
            SAFETY_BAND_ORDER.map(() => [0, 0])
        );
    });
});

describe('sortRankingSites', () => {
    const sites = [
        rankingSite('b.test', { wss: 60, findings: 1, trackerCount: 2, lastAnalyzed: NOW - 5 * DAY }),
        rankingSite('a.test', { wss: 60, findings: 3, trackerCount: 0, lastAnalyzed: null }),
        rankingSite('c.test', { wss: 30, findings: 1, trackerCount: 1, lastAnalyzed: NOW - 1 * DAY }),
    ];

    const order = (sort: Parameters<typeof sortRankingSites>[1]) =>
        sortRankingSites(sites, sort).map(site => site.domain);

    it('sorts by score with the domain as a stable tie-breaker', () => {
        expect(order({ key: 'score', dir: 'asc' })).toEqual(['c.test', 'a.test', 'b.test']);
        expect(order({ key: 'score', dir: 'desc' })).toEqual(['a.test', 'b.test', 'c.test']);
    });

    it('sorts names in either direction', () => {
        expect(order({ key: 'site', dir: 'asc' })).toEqual(['a.test', 'b.test', 'c.test']);
        expect(order({ key: 'site', dir: 'desc' })).toEqual(['c.test', 'b.test', 'a.test']);
    });

    it('sorts findings and trackers with domain tie-breakers', () => {
        expect(order({ key: 'findings', dir: 'desc' })).toEqual(['a.test', 'b.test', 'c.test']);
        expect(order({ key: 'findings', dir: 'asc' })).toEqual(['b.test', 'c.test', 'a.test']);
        expect(order({ key: 'trackers', dir: 'desc' })).toEqual(['b.test', 'c.test', 'a.test']);
    });

    it('keeps a site with no analysis date last in both directions', () => {
        expect(order({ key: 'lastAnalyzed', dir: 'desc' })).toEqual(['c.test', 'b.test', 'a.test']);
        expect(order({ key: 'lastAnalyzed', dir: 'asc' })).toEqual(['b.test', 'c.test', 'a.test']);
    });

    it('does not mutate the input list', () => {
        const input = [...sites];
        sortRankingSites(input, { key: 'score', dir: 'asc' });
        expect(input.map(site => site.domain)).toEqual(['b.test', 'a.test', 'c.test']);
    });

    it('sorts by a driver and keeps missing and unrated sites last in both directions', () => {
        const policySites = [
            rankingSite('good.test', {
                scores: { tracking: 100, cookies: 100, inputs: 100, fingerprinting: 100, reputation: 100, policy: 95 },
            }),
            rankingSite('bad.test', {
                scores: { tracking: 100, cookies: 100, inputs: 100, fingerprinting: 100, reputation: 100, policy: 25 },
            }),
            rankingSite('unrated.test', {
                scores: { tracking: 100, cookies: 100, inputs: 100, fingerprinting: 100, reputation: 100, policy: 50 },
            }),
            rankingSite('missing.test', {
                scores: { tracking: 100, cookies: 100, inputs: 100, fingerprinting: 100, reputation: 100, policy: null },
            }),
        ];
        const order = (dir: 'asc' | 'desc') =>
            sortRankingSites(policySites, { key: 'policy', dir }).map(site => site.domain);

        expect(order('asc')).toEqual(['bad.test', 'good.test', 'missing.test', 'unrated.test']);
        expect(order('desc')).toEqual(['good.test', 'bad.test', 'missing.test', 'unrated.test']);
    });
});
