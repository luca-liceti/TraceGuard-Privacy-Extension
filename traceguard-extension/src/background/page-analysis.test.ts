import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exportKey, generateAesKey } from '../lib/crypto';
import {
    readSiteCache,
    readSiteEntry,
    siteCacheShard,
    siteCacheShardKey,
} from '../lib/site-cache';
import { storage } from '../lib/storage';
import { handlePageAnalysis } from './index';

const SCORES = {
    reputation: 100,
    tracking: 100,
    cookies: 100,
    fingerprinting: 100,
    input: 100,
    policy: 100,
};

const sender = {} as chrome.runtime.MessageSender;

function payload(url: string, isInitialLoad = true) {
    return {
        type: 'PAGE_ANALYSIS_RESULT',
        url,
        isInitialLoad,
        scores: SCORES,
        detectionDetails: {},
    };
}

let key: CryptoKey;

beforeEach(async () => {
    key = await generateAesKey();
    await chrome.storage.session.set({ cryptoKeyHex: await exportKey(key) });
    await chrome.storage.local.set({
        settings: {
            enabled: true,
            wssThreshold: 60,
            whitelist: [],
            blacklist: [],
            theme: 'system',
        },
        state: { ups: 100, sitesAnalyzed: 0, trackersDetected: 0, piiEventsCount: 0 },
    });
});

describe('handlePageAnalysis site cache writes', () => {
    it('stores an analyzed site in its shard', async () => {
        await handlePageAnalysis(payload('https://alpha.example.com/'), sender);

        expect(await readSiteEntry('alpha.example.com', key)).toMatchObject({
            domain: 'alpha.example.com',
            visitCount: 1,
        });
    });

    it('writes only the analyzed domain shard and leaves other shards untouched', async () => {
        const first = 'alpha.example.com';
        let second = '';
        let index = 0;
        do {
            second = `other${index}.example.com`;
            index += 1;
        } while (siteCacheShard(second) === siteCacheShard(first));

        await handlePageAnalysis(payload(`https://${first}/`), sender);

        const firstShard = siteCacheShardKey(siteCacheShard(first));
        const before = (await chrome.storage.local.get(firstShard))[firstShard];
        const set = chrome.storage.local.set as unknown as ReturnType<typeof vi.fn>;
        set.mockClear();

        await handlePageAnalysis(payload(`https://${second}/`), sender);

        const written = (set.mock.calls as Array<[Record<string, unknown>]>)
            .flatMap(call => Object.keys(call[0]));
        expect(written).toContain(siteCacheShardKey(siteCacheShard(second)));
        expect(written).not.toContain(firstShard);
        expect((await chrome.storage.local.get(firstShard))[firstShard]).toBe(before);
        expect(await readSiteEntry(first, key)).toMatchObject({ visitCount: 1 });
    });

    it('does not count a mutation-triggered re-analysis twice', async () => {
        await handlePageAnalysis(payload('https://alpha.example.com/'), sender);
        expect((await readSiteEntry('alpha.example.com', key))?.visitCount).toBe(1);

        await handlePageAnalysis(payload('https://alpha.example.com/', false), sender);
        expect((await readSiteEntry('alpha.example.com', key))?.visitCount).toBe(1);
    });

    it('stores plain HTTP as insecure so the UI can explain the safety cap', async () => {
        await handlePageAnalysis(payload('http://plain.example.com/'), sender);

        expect((await readSiteEntry('plain.example.com', key))?.secure).toBe(false);
    });

    it('gives the detector rows of one navigation a shared visitId', async () => {
        await handlePageAnalysis(payload('https://alpha.example.com/one'), sender);
        await handlePageAnalysis(payload('https://alpha.example.com/two'), sender);

        const logs = await storage.getDetectorLogs(key);
        const visitIds = new Set(logs.map((log: any) => log.visitId));
        expect(logs.length).toBeGreaterThanOrEqual(2);
        expect([...visitIds]).toHaveLength(2);
        expect(logs.every((log: any) => typeof log.visitId === 'string' && log.visitId.length > 0)).toBe(true);
    });

    it('ignores a malformed payload without writing the cache', async () => {
        await handlePageAnalysis({ type: 'PAGE_ANALYSIS_RESULT', url: 'https://alpha.example.com/' }, sender);

        expect(await readSiteCache(key)).toEqual({});
    });
});

describe('handlePageAnalysis settings suggestions', () => {
    function unratedPolicyPayload(url: string) {
        return {
            ...payload(url),
            scores: { ...SCORES, policy: 50 },
            detectionDetails: { policy: { source: 'local', hasLocalPolicy: true } },
        };
    }

    it('suggests Local Policy Reports once on a site with an unrated policy', async () => {
        await handlePageAnalysis(unratedPolicyPayload('https://unrated-one.example.com/'), sender);
        await handlePageAnalysis(unratedPolicyPayload('https://unrated-two.example.com/'), sender);

        const notifications = await storage.getNotifications(undefined, key);
        const suggestions = notifications.filter(n => n.titleKey === 'Local Policy Reports is off');
        expect(suggestions).toHaveLength(1);
        expect(suggestions[0]).toMatchObject({
            severity: 'info',
            actionUrl: '/overview?openSettings=privacy',
        });
    });

    it('does not suggest Local Policy Reports when the setting is already on', async () => {
        await chrome.storage.local.set({
            settings: {
                enabled: true,
                wssThreshold: 60,
                whitelist: [],
                blacklist: [],
                theme: 'system',
                enableLocalPolicyReports: true,
            },
        });

        await handlePageAnalysis(unratedPolicyPayload('https://unrated.example.com/'), sender);

        expect(await storage.getNotifications(undefined, key)).toHaveLength(0);
    });

    it('does not suggest Local Policy Reports when the site has no policy at all', async () => {
        await handlePageAnalysis({
            ...payload('https://no-policy.example.com/'),
            scores: { ...SCORES, policy: 25 },
            detectionDetails: { policy: { source: 'fallback', hasLocalPolicy: false } },
        }, sender);

        expect(await storage.getNotifications(undefined, key)).toHaveLength(0);
    });
});
