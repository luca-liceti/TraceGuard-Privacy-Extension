import { describe, expect, it } from 'vitest';
import {
    applyDomainRegistrationToSite,
    formatDomainAge,
    formatRegistrationDate,
    isDomainRegistrationFresh,
    normalizeDomainRegistration,
    normalizeDomainRegistrationCache,
    pickDomainRegistration,
    trimDomainRegistrationCache,
    DOMAIN_REGISTRATION_ANSWER_TTL_MS,
    DOMAIN_REGISTRATION_ERROR_TTL_MS,
} from './domain-registration';
import type { DomainRegistration, SiteRiskData } from './types';

const NOW = Date.UTC(2026, 11, 26);
const DAY = 24 * 60 * 60 * 1000;

function entry(overrides: Partial<DomainRegistration> = {}): DomainRegistration {
    return {
        status: 'found',
        createdAt: NOW - 400 * DAY,
        registrar: 'Example Registrar',
        checkedAt: NOW,
        ...overrides,
    };
}

function site(overrides: Partial<SiteRiskData> = {}): SiteRiskData {
    return {
        domain: 'example.com',
        wss: 100,
        safetyGrade: 100,
        dataGrade: 100,
        breakdown: { reputation: 100, tracking: 100, cookies: 100, fingerprinting: 100, input: 100, policy: 100 },
        lastAnalyzed: NOW,
        visitCount: 1,
        lastVisit: NOW,
        secure: true,
        detectionDetails: {},
        ...overrides,
    };
}

describe('domain registration cache helpers', () => {
    it('drops invalid entries and cleans the registrar name', () => {
        expect(normalizeDomainRegistration(null)).toBeNull();
        expect(normalizeDomainRegistration({ status: 'weird', checkedAt: NOW })).toBeNull();
        expect(normalizeDomainRegistration({ status: 'found', createdAt: null, checkedAt: NOW })).toBeNull();
        expect(normalizeDomainRegistration({ status: 'found', createdAt: NOW, checkedAt: 0 })).toBeNull();
        expect(normalizeDomainRegistration({
            status: 'found',
            createdAt: NOW,
            registrar: '  Example\u0000 Registrar\n Inc. ',
            checkedAt: NOW,
        })).toEqual({
            status: 'found',
            createdAt: NOW,
            registrar: 'Example Registrar Inc.',
            checkedAt: NOW,
        });
        expect(normalizeDomainRegistration({ status: 'error', createdAt: null, registrar: null, checkedAt: NOW }))
            .toEqual({ status: 'error', createdAt: null, registrar: null, checkedAt: NOW });
    });

    it('lowercases cache keys and drops invalid records', () => {
        const cache = normalizeDomainRegistrationCache({
            'Example.COM': entry(),
            'bad.example': { status: 'unknown', checkedAt: NOW },
            'null.example': null,
            'array.example': [],
        });
        expect(Object.keys(cache)).toEqual(['example.com']);
        expect(normalizeDomainRegistrationCache('not an object')).toEqual({});
        expect(normalizeDomainRegistrationCache([])).toEqual({});
    });

    it('uses a 30-day TTL for answers and a 24-hour TTL for errors', () => {
        expect(isDomainRegistrationFresh(entry({ checkedAt: NOW }), NOW + DOMAIN_REGISTRATION_ANSWER_TTL_MS)).toBe(true);
        expect(isDomainRegistrationFresh(entry({ checkedAt: NOW }), NOW + DOMAIN_REGISTRATION_ANSWER_TTL_MS + 1)).toBe(false);
        const error = entry({ status: 'error', checkedAt: NOW });
        expect(isDomainRegistrationFresh(error, NOW + DOMAIN_REGISTRATION_ERROR_TTL_MS)).toBe(true);
        expect(isDomainRegistrationFresh(error, NOW + DOMAIN_REGISTRATION_ERROR_TTL_MS + 1)).toBe(false);
        expect(isDomainRegistrationFresh(entry({ checkedAt: NOW + DAY }), NOW)).toBe(false);
        expect(isDomainRegistrationFresh(null, NOW)).toBe(false);
    });

    it('evicts the oldest entries above the cap', () => {
        const cache: Record<string, DomainRegistration> = {};
        for (let index = 0; index <= 2000; index += 1) {
            cache[`site${index}.com`] = entry({ checkedAt: index + 1 });
        }
        expect(trimDomainRegistrationCache(cache, 2000)).toBe(1);
        expect(Object.keys(cache)).toHaveLength(2000);
        expect(cache['site0.com']).toBeUndefined();
        expect(cache['site1.com']).toBeDefined();
    });

    it('keeps the newer answer when two records for one site merge', () => {
        const older = entry({ checkedAt: NOW - 10 });
        const newer = entry({ checkedAt: NOW });
        expect(pickDomainRegistration(older, newer)).toBe(newer);
        expect(pickDomainRegistration(newer, older)).toBe(newer);
        expect(pickDomainRegistration(undefined, newer)).toBe(newer);
        expect(pickDomainRegistration(older, undefined)).toBe(older);
    });

    it('copies facts onto a site and lowers only the safety grade for young domains', () => {
        const young = entry({ createdAt: NOW - 14 * DAY, registrar: 'Fresh Registrar' });
        const updated = applyDomainRegistrationToSite(site(), young, NOW);
        expect(updated.domainRegistration).toBe(young);
        expect(updated.safetyGrade).toBe(88);
        expect(updated.dataGrade).toBe(100);

        const unknown = entry({ status: 'unavailable', createdAt: null, registrar: null });
        expect(applyDomainRegistrationToSite(site(), unknown, NOW).safetyGrade).toBe(100);
    });

    it('attaches facts even when a site has no detector breakdown yet', () => {
        const bare = site({ breakdown: undefined as unknown as SiteRiskData['breakdown'] });
        const registration = entry();
        const updated = applyDomainRegistrationToSite(bare, registration, NOW);
        expect(updated.domainRegistration).toBe(registration);
        expect(updated.safetyGrade).toBe(100);
    });

    it('formats a UTC registration date and a relative age', () => {
        const createdAt = Date.UTC(2024, 11, 20);
        expect(formatRegistrationDate(createdAt, 'en')).toMatch(/2024/);
        expect(formatDomainAge(NOW - 14 * DAY, NOW, 'en')).toBe('14 days ago');
        expect(formatDomainAge(Date.UTC(2024, 11, 26), NOW, 'en')).toBe('2 years ago');
    });
});
