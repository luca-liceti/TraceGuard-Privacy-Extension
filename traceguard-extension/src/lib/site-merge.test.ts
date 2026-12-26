import { describe, expect, it } from 'vitest';
import { mergeSiteObservation } from './site-merge';
import type { EnrichedDetectionDetails, SiteRiskData } from './types';

const NOW = 1_800_000_000_000;

function site(overrides: Partial<SiteRiskData> = {}): SiteRiskData {
    return {
        domain: 'example.com',
        wss: 60,
        safetyGrade: 60,
        dataGrade: 60,
        breakdown: { reputation: 100, tracking: 100, cookies: 100, fingerprinting: 100, input: 100, policy: 100 },
        lastAnalyzed: NOW,
        visitCount: 1,
        lastVisit: NOW,
        secure: true,
        detectionDetails: {},
        ...overrides,
    };
}

function enriched(overrides: Partial<EnrichedDetectionDetails> = {}): EnrichedDetectionDetails {
    return {
        cookies: { items: [], summary: { total: 0, active: 0, blockedByBrowser: 0, byCategory: {} } },
        trackers: { items: [], summary: { total: 0, active: 0, blockedByBrowser: 0, byCategory: {} } },
        networkRequests: { items: [], summary: { total: 0, thirdParty: 0, blockedByBrowser: 0, trackerRequests: 0 } },
        headers: { items: [], summary: { score: 0, present: 0, missing: 0, grade: 'F' } },
        fingerprinting: { items: [], summary: { totalAttempts: 0, techniques: [], riskLevel: 'none' } },
        capturedAt: NOW,
        ...overrides,
    };
}

describe('mergeSiteObservation', () => {
    it('keeps trackers, cookies, form fields, and fingerprinting from earlier pages', () => {
        const home = site({
            visitCount: 1,
            breakdown: { reputation: 100, tracking: 40, cookies: 55, fingerprinting: 60, input: 40, policy: 100 },
            detectionDetails: { input: { total: 2, sensitive: 1, types: ['email', 'password'] } },
            enrichedDetails: enriched({
                trackers: {
                    items: [{
                        url: 'https://ads.example/t.js', domain: 'ads.example', organization: 'Ads',
                        category: 'advertising', type: 'script', status: 'active', source: 'dom',
                        prevalence: null, fingerprinting: null,
                    }],
                    summary: { total: 1, active: 1, blockedByBrowser: 0, byCategory: { advertising: 1 } },
                },
                cookies: {
                    items: [{
                        name: 'tracker', domain: '.example.com', category: 'marketing', status: 'active',
                        invasivenessWeight: 4, isThirdParty: false, description: '', type: 'persistent',
                    } as any],
                    summary: { total: 1, active: 1, blockedByBrowser: 0, byCategory: { marketing: 1 } },
                },
                fingerprinting: {
                    items: [{ technique: 'canvas', detected: true, scriptDomain: null, organization: null, description: '', risk: 'medium' }],
                    summary: { totalAttempts: 1, techniques: ['canvas'], riskLevel: 'medium' },
                },
            }),
        });
        const privacy = site({
            visitCount: 2,
            breakdown: { reputation: 100, tracking: 100, cookies: 100, fingerprinting: 100, input: 100, policy: 100 },
            detectionDetails: { input: { total: 0, sensitive: 0, types: [] } },
            enrichedDetails: enriched(),
        });

        const merged = mergeSiteObservation(home, privacy);

        expect(merged.visitCount).toBe(2);
        expect(merged.enrichedDetails?.trackers.items.map(t => t.domain)).toEqual(['ads.example']);
        expect(merged.enrichedDetails?.cookies.items.map(c => c.name)).toEqual(['tracker']);
        expect(merged.enrichedDetails?.fingerprinting.items.map(f => f.technique)).toEqual(['canvas']);
        expect(merged.detectionDetails?.input?.types).toEqual(['email', 'password']);
        expect(merged.detectionDetails?.input?.total).toBe(2);
        expect(merged.breakdown.tracking).toBeLessThan(100);
        expect(merged.breakdown.cookies).toBeLessThan(100);
        expect(merged.breakdown.input).toBe(40);
        expect(merged.dataGrade).toBeLessThan(100);
    });

    it('unions new evidence instead of replacing it', () => {
        const first = site({
            enrichedDetails: enriched({
                trackers: {
                    items: [{
                        url: 'https://a.example/t.js', domain: 'a.example', organization: 'A', category: 'analytics',
                        type: 'script', status: 'active', source: 'dom', prevalence: null, fingerprinting: null,
                    }],
                    summary: { total: 1, active: 1, blockedByBrowser: 0, byCategory: { analytics: 1 } },
                },
            }),
        });
        const second = site({
            detectionDetails: { input: { total: 1, sensitive: 0, types: ['email'] } },
            enrichedDetails: enriched({
                trackers: {
                    items: [{
                        url: 'https://b.example/t.js', domain: 'b.example', organization: 'B', category: 'advertising',
                        type: 'script', status: 'active', source: 'dom', prevalence: null, fingerprinting: null,
                    }],
                    summary: { total: 1, active: 1, blockedByBrowser: 0, byCategory: { advertising: 1 } },
                },
            }),
        });

        const merged = mergeSiteObservation(first, second);

        expect(merged.enrichedDetails?.trackers.items.map(t => t.domain)).toEqual(['a.example', 'b.example']);
        expect(merged.detectionDetails?.input?.types).toEqual(['email']);
    });

    it('keeps the newer domain registration facts and lowers the safety grade for a young domain', () => {
        const oldFacts = { status: 'found' as const, createdAt: NOW - 800 * 86400000, registrar: 'Old', checkedAt: NOW - 5000 };
        const newFacts = { status: 'found' as const, createdAt: NOW - 14 * 86400000, registrar: 'New', checkedAt: NOW };
        const stored = site({ domainRegistration: oldFacts });
        const incoming = site({ domainRegistration: newFacts });

        const merged = mergeSiteObservation(stored, incoming, NOW);

        expect(merged.domainRegistration).toEqual(newFacts);
        expect(merged.safetyGrade).toBe(88);
        expect(merged.dataGrade).toBe(100);

        // A page observation with no facts must not erase saved ones.
        const later = mergeSiteObservation(merged, site(), NOW + 1000);
        expect(later.domainRegistration).toEqual(newFacts);
        expect(later.safetyGrade).toBe(88);
    });
});
