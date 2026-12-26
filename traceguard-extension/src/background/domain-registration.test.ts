import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./rdap', () => ({
    resolveDomainRegistration: vi.fn(),
}));

import { resolveDomainRegistration } from './rdap';
import { refreshDomainRegistration, type DomainRegistrationDeps } from './domain-registration';
import { exportKey, generateAesKey } from '../lib/crypto';
import { readSiteEntry, writeSiteCacheEntry } from '../lib/site-cache';
import type { DomainRegistration, SiteRiskData } from '../lib/types';

const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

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

function resolution(entry: DomainRegistration) {
    return {
        registrable: { domain: 'example.com', tld: 'com' },
        entry,
        decision: 'network' as const,
    };
}

let key: CryptoKey;
let afterGradeChange: ReturnType<typeof vi.fn<(key: CryptoKey | null) => Promise<void>>>;
let deps: DomainRegistrationDeps;

beforeEach(async () => {
    key = await generateAesKey();
    await chrome.storage.session.set({ cryptoKeyHex: await exportKey(key) });
    vi.mocked(resolveDomainRegistration).mockReset();
    afterGradeChange = vi.fn(async () => {});
    deps = {
        getCryptoKey: async () => key,
        queueWrite: async (task) => { await task(); },
        afterGradeChange,
    };
});

describe('refreshDomainRegistration', () => {
    it('stores facts on the visited site, lowers the safety grade, and reprices handovers', async () => {
        await writeSiteCacheEntry(site(), key);
        const entry: DomainRegistration = {
            status: 'found',
            createdAt: Date.now() - 14 * DAY,
            registrar: 'Example Registrar',
            checkedAt: Date.now(),
        };
        vi.mocked(resolveDomainRegistration).mockResolvedValue(resolution(entry));

        await refreshDomainRegistration('example.com', deps);

        const updated = await readSiteEntry('example.com', key);
        expect(updated?.domainRegistration).toEqual(entry);
        expect(updated?.safetyGrade).toBe(88);
        expect(updated?.dataGrade).toBe(100);
        expect(afterGradeChange).toHaveBeenCalledWith(key);
        // The default setting is off, so the lookup is cache-only.
        expect(resolveDomainRegistration).toHaveBeenCalledWith('example.com', {
            allowNetwork: false,
            now: expect.any(Number),
        });
    });

    it('passes the setting through when domain age lookup is on', async () => {
        await chrome.storage.local.set({ settings: { domainAgeLookup: true } });
        await writeSiteCacheEntry(site(), key);
        vi.mocked(resolveDomainRegistration).mockResolvedValue(resolution({
            status: 'unavailable',
            createdAt: null,
            registrar: null,
            checkedAt: Date.now(),
        }));

        await refreshDomainRegistration('example.com', deps);

        expect(resolveDomainRegistration).toHaveBeenCalledWith('example.com', {
            allowNetwork: true,
            now: expect.any(Number),
        });
        const updated = await readSiteEntry('example.com', key);
        expect(updated?.domainRegistration?.status).toBe('unavailable');
        expect(updated?.safetyGrade).toBe(100);
    });

    it('keeps earlier facts when a refresh fails and does not change the grade', async () => {
        const createdAt = Date.parse('2020-01-02T00:00:00Z');
        const previous: DomainRegistration = {
            status: 'found',
            createdAt,
            registrar: 'Old Registrar',
            checkedAt: Date.now() - 40 * DAY,
        };
        await writeSiteCacheEntry(site({ domainRegistration: previous }), key);
        vi.mocked(resolveDomainRegistration).mockResolvedValue(resolution({
            status: 'error',
            createdAt,
            registrar: 'Old Registrar',
            checkedAt: Date.now(),
        }));

        await refreshDomainRegistration('example.com', deps);

        const updated = await readSiteEntry('example.com', key);
        expect(updated?.domainRegistration).toMatchObject({
            status: 'error',
            createdAt,
            registrar: 'Old Registrar',
        });
        expect(updated?.safetyGrade).toBe(100);
        expect(afterGradeChange).toHaveBeenCalledWith(key);
    });

    it('skips sites with no detector breakdown yet and unchanged answers', async () => {
        await writeSiteCacheEntry(site({ breakdown: undefined as unknown as SiteRiskData['breakdown'] }), key);
        vi.mocked(resolveDomainRegistration).mockResolvedValue(resolution({
            status: 'unavailable',
            createdAt: null,
            registrar: null,
            checkedAt: Date.now(),
        }));

        await refreshDomainRegistration('example.com', deps);
        expect(afterGradeChange).not.toHaveBeenCalled();
        expect((await readSiteEntry('example.com', key))?.domainRegistration).toBeUndefined();

        const entry: DomainRegistration = {
            status: 'unavailable',
            createdAt: null,
            registrar: null,
            checkedAt: Date.now(),
        };
        await writeSiteCacheEntry(site(), key);
        vi.mocked(resolveDomainRegistration).mockResolvedValue(resolution(entry));
        await refreshDomainRegistration('example.com', deps);
        await refreshDomainRegistration('example.com', deps);
        expect(afterGradeChange).toHaveBeenCalledTimes(1);
    });
});
