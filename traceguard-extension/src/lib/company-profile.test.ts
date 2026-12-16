import { describe, expect, it } from 'vitest';
import { buildCompanyProfile } from './company-profile';
import { buildExposureReport } from './exposure';
import type { SiteRiskData } from './types';

function site(domain: string, wss: number, overrides: Partial<SiteRiskData> = {}): SiteRiskData {
    return {
        domain,
        wss,
        breakdown: { reputation: 90, tracking: 40, cookies: 80, input: 90, policy: 50, fingerprinting: 90 },
        lastAnalyzed: 1_700_000_000_000,
        visitCount: 3,
        ...overrides,
    };
}

function enriched(domain: string, trackers: Array<{ organization: string; category: string; domain: string }>, defaultOrg?: string) {
    const ownerOrg = defaultOrg ?? trackers[0]?.organization ?? 'Google LLC';
    return site(domain, 60, {
        enrichedDetails: {
            trackers: {
                items: trackers.map(item => ({
                    url: `https://${item.domain}/tracker.js`,
                    domain: item.domain,
                    organization: item.organization,
                    category: item.category as never,
                    type: 'script',
                    status: 'active',
                    source: 'network',
                    prevalence: null,
                    fingerprinting: null,
                })),
                summary: { total: trackers.length, active: trackers.length, blockedByBrowser: 0, byCategory: {} },
            },
            cookies: {
                items: [{
                    name: '_ga',
                    domain: `.${domain}`,
                    category: 'analytics',
                    organization: ownerOrg,
                    platform: 'Analytics',
                    purpose: null,
                    retentionPeriod: null,
                    privacyUrl: null,
                    httpOnly: false,
                    secure: true,
                    sameSite: 'Lax',
                    expirationDate: null,
                    isThirdParty: true,
                    invasivenessWeight: 1,
                    status: 'active',
                }],
                summary: { total: 1, active: 1, blockedByBrowser: 0, byCategory: {} },
            },
            networkRequests: { items: [], summary: { total: 0, thirdParty: 0, blockedByBrowser: 0, trackerRequests: 0 } },
            headers: { items: [], summary: { score: 80, present: 4, missing: 2, grade: 'B' } },
            fingerprinting: {
                items: [{
                    technique: 'canvas',
                    detected: true,
                    scriptDomain: domain,
                    organization: ownerOrg,
                    description: 'Canvas read',
                    risk: 'medium',
                }],
                summary: { totalAttempts: 1, techniques: ['canvas'], riskLevel: 'medium' },
            },
            capturedAt: 1_700_000_000_000,
        },
    });
}

describe('buildCompanyProfile', () => {
    it('collects the sites, resources, and data types tied to one company', () => {
        const siteCache: Record<string, SiteRiskData> = {
            'a.com': enriched('a.com', [
                { organization: 'Google LLC', category: 'analytics', domain: 'google-analytics.com' },
                { organization: 'Google LLC', category: 'advertising', domain: 'googletagmanager.com' },
            ]),
            'b.com': enriched('b.com', [
                { organization: 'Google', category: 'analytics', domain: 'google-analytics.com' },
            ]),
            'c.com': enriched('c.com', [
                { organization: 'Meta Platforms, Inc.', category: 'social', domain: 'connect.facebook.net' },
            ]),
        };
        const report = buildExposureReport({
            exposure: { email: ['a.com'], password: ['b.com'] },
            siteCache,
            now: 1_700_000_000_000,
        });

        const profile = buildCompanyProfile({ organization: 'Google', report, siteCache });

        expect(profile.organization).toBe('Google');
        expect(profile.siteCount).toBe(2);
        // Counts match the deduplicated lists below, not raw hits across sites.
        expect(profile.trackerCount).toBe(2);
        expect(profile.cookieCount).toBe(1);
        expect(profile.fingerprintingCount).toBe(1);
        expect(profile.categories).toEqual(['advertising', 'analytics']);
        expect(profile.dataTypes).toEqual(['email', 'password']);
        expect(profile.trackerDomains).toEqual(['google-analytics.com', 'googletagmanager.com']);
        expect(profile.cookieNames).toEqual(['_ga']);
        expect(profile.fingerprintingTechniques).toEqual(['canvas']);
        expect(profile.sites.map(entry => entry.domain)).toEqual(['a.com', 'b.com']);
        expect(profile.sites[0].dataTypes).toEqual(['email']);
        expect(profile.sites[1].dataTypes).toEqual(['password']);
    });

    it('keeps the data types when the ledger and the cache differ by www', () => {
        const siteCache: Record<string, SiteRiskData> = {
            'www.a.com': enriched('www.a.com', [
                { organization: 'Google LLC', category: 'analytics', domain: 'google-analytics.com' },
            ]),
        };
        const report = buildExposureReport({
            exposure: { email: ['a.com'] },
            siteCache,
            now: 1_700_000_000_000,
        });

        const profile = buildCompanyProfile({ organization: 'Google', report, siteCache });

        expect(profile.sites[0].domain).toBe('www.a.com');
        expect(profile.sites[0].dataTypes).toEqual(['email']);
    });

    it('excludes resources the browser stopped before loading', () => {
        const base = enriched('a.com', [
            { organization: 'Google LLC', category: 'analytics', domain: 'google-analytics.com' },
            { organization: 'Google LLC', category: 'advertising', domain: 'stopped.example' },
        ]);
        const items = base.enrichedDetails!.trackers.items;
        items[1] = { ...items[1], status: 'blockedByBrowser' };
        const cookie = base.enrichedDetails!.cookies.items[0];
        base.enrichedDetails!.cookies.items = [
            { ...cookie, name: '_ga' },
            { ...cookie, name: '_blocked', status: 'blockedByBrowser' },
        ];
        const siteCache: Record<string, SiteRiskData> = { 'a.com': base };
        const report = buildExposureReport({ exposure: { email: ['a.com'] }, siteCache, now: 1_700_000_000_000 });

        const profile = buildCompanyProfile({ organization: 'Google', report, siteCache });

        expect(profile.trackerDomains).toEqual(['google-analytics.com']);
        expect(profile.trackerCount).toBe(1);
        expect(profile.cookieNames).toEqual(['_ga']);
        expect(profile.cookieCount).toBe(1);
    });

    it('includes sites tied to the company via active cookies or fingerprinting without a tracker script', () => {
        const siteCache: Record<string, SiteRiskData> = {
            'cookie-only.example': enriched('cookie-only.example', [], 'Tracker Corp'),
        };
        const report = buildExposureReport({ exposure: { email: ['cookie-only.example'] }, siteCache, now: 1_700_000_000_000 });

        const profile = buildCompanyProfile({ organization: 'Tracker Corp', report, siteCache });

        expect(profile.siteCount).toBe(1);
        expect(profile.sites.map(entry => entry.domain)).toEqual(['cookie-only.example']);
        expect(profile.cookieNames).toEqual(['_ga']);
        expect(profile.fingerprintingTechniques).toEqual(['canvas']);
    });

    it('returns an empty profile for a company with no matching trackers', () => {
        const siteCache = { 'a.com': enriched('a.com', []) };
        const report = buildExposureReport({ exposure: {}, siteCache, now: 0 });

        const profile = buildCompanyProfile({ organization: 'Unknown Co', report, siteCache });

        expect(profile.siteCount).toBe(0);
        expect(profile.sites).toEqual([]);
        expect(profile.trackerDomains).toEqual([]);
    });
});
