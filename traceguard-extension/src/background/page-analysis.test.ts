import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exportKey, generateAesKey } from '../lib/crypto';
import {
    readSiteCache,
    readSiteEntry,
    siteCacheShard,
    siteCacheShardKey,
} from '../lib/site-cache';
import { handlePageAnalysis } from './index';
import { readBuffer, getBufferedVisitCount, writeBuffer, BUFFERED_SITE_MAX } from '../lib/storage';

const SCORES = {
    reputation: 100,
    tracking: 100,
    cookies: 100,
    fingerprinting: 100,
    input: 100,
    policy: 100,
};

function senderFor(url: string): chrome.runtime.MessageSender {
    return { url } as chrome.runtime.MessageSender;
}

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
        await handlePageAnalysis(payload('https://alpha.example.com/'), senderFor('https://alpha.example.com/'));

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

        await handlePageAnalysis(payload(`https://${first}/`), senderFor(`https://${first}/`));

        const firstShard = siteCacheShardKey(siteCacheShard(first));
        const before = (await chrome.storage.local.get(firstShard))[firstShard];
        const set = chrome.storage.local.set as unknown as ReturnType<typeof vi.fn>;
        set.mockClear();

        await handlePageAnalysis(payload(`https://${second}/`), senderFor(`https://${second}/`));

        const written = (set.mock.calls as Array<[Record<string, unknown>]>)
            .flatMap(call => Object.keys(call[0]));
        expect(written).toContain(siteCacheShardKey(siteCacheShard(second)));
        expect(written).not.toContain(firstShard);
        expect((await chrome.storage.local.get(firstShard))[firstShard]).toBe(before);
        expect(await readSiteEntry(first, key)).toMatchObject({ visitCount: 1 });
    });

    it('does not count a mutation-triggered re-analysis twice', async () => {
        await handlePageAnalysis(payload('https://alpha.example.com/'), senderFor('https://alpha.example.com/'));
        expect((await readSiteEntry('alpha.example.com', key))?.visitCount).toBe(1);

        await handlePageAnalysis(payload('https://alpha.example.com/', false), senderFor('https://alpha.example.com/'));
        expect((await readSiteEntry('alpha.example.com', key))?.visitCount).toBe(1);
    });

    it('uses the sender URL, not a URL claimed inside the message', async () => {
        await handlePageAnalysis(
            payload('https://claimed.example.com/'),
            senderFor('https://real.example.com/'),
        );

        expect(await readSiteEntry('real.example.com', key)).toMatchObject({ domain: 'real.example.com' });
        expect(await readSiteEntry('claimed.example.com', key)).toBeUndefined();
    });

    it('ignores an analysis with no sender URL', async () => {
        await handlePageAnalysis(payload('https://alpha.example.com/'), {} as chrome.runtime.MessageSender);

        expect(await readSiteCache(key)).toEqual({});
    });

    it('ignores a malformed payload without writing the cache', async () => {
        await handlePageAnalysis({ type: 'PAGE_ANALYSIS_RESULT', url: 'https://alpha.example.com/' }, senderFor('https://alpha.example.com/'));

        expect(await readSiteCache(key)).toEqual({});
    });

    it('rejects an out-of-range or unknown score', async () => {
        await handlePageAnalysis(
            { ...payload('https://alpha.example.com/'), scores: { ...SCORES, tracking: 101 } },
            senderFor('https://alpha.example.com/'),
        );
        await handlePageAnalysis(
            { ...payload('https://alpha.example.com/'), scores: { ...SCORES, madeUp: 50 } },
            senderFor('https://alpha.example.com/'),
        );

        expect(await readSiteCache(key)).toEqual({});
    });

    it('accepts a ToS;DR-sized policy payload', async () => {
        // Real seed entries exceed the original caps: capcut.com has 117 points
        // and vons.com has 23 documents. Those analyses used to be rejected
        // whole, so the sites never appeared on any surface.
        const points = Array.from({ length: 117 }, (_, index) => ({
            title: `Point ${index}`,
            classification: 'neutral',
        }));
        const documents = Array.from({ length: 23 }, (_, index) => ({
            name: `Document ${index}`,
            url: `https://alpha.example.com/legal/${index}`,
        }));

        await handlePageAnalysis(
            {
                ...payload('https://alpha.example.com/'),
                detectionDetails: { policy: { source: 'tosdr', score: 20, points, documents } },
            },
            senderFor('https://alpha.example.com/'),
        );

        expect(await readSiteEntry('alpha.example.com', key)).toMatchObject({ domain: 'alpha.example.com' });
    });

    it('rejects malformed detection details', async () => {
        await handlePageAnalysis(
            { ...payload('https://alpha.example.com/'), detectionDetails: { cookies: { total: 'many' } } },
            senderFor('https://alpha.example.com/'),
        );
        await handlePageAnalysis(
            { ...payload('https://alpha.example.com/'), detectionDetails: { unknownDetector: {} } },
            senderFor('https://alpha.example.com/'),
        );

        expect(await readSiteCache(key)).toEqual({});
    });
});

describe('handlePageAnalysis while the vault is locked', () => {
    it('buffers the analysis in session storage instead of the shard', async () => {
        await chrome.storage.session.remove('cryptoKeyHex');

        await handlePageAnalysis(payload('https://locked.example.com/'), senderFor('https://locked.example.com/'));

        const buffered = await readBuffer<Record<string, { visitCount?: number }>>('bufferedSiteCache');
        expect(buffered?.['locked.example.com']).toMatchObject({ visitCount: 1 });
        expect(await getBufferedVisitCount()).toBe(1);
        expect(await readSiteCache(key)).toEqual({});
    });

    it('trims the buffer when the handler writes past the cap', async () => {
        await chrome.storage.session.remove('cryptoKeyHex');
        const buffered: Record<string, any> = {};
        for (let index = 0; index < BUFFERED_SITE_MAX; index += 1) {
            buffered[`old${index}.example.com`] = {
                domain: `old${index}.example.com`,
                wss: 50,
                breakdown: {},
                lastAnalyzed: index,
                visitCount: 1,
            };
        }
        await writeBuffer('bufferedSiteCache', buffered);

        await handlePageAnalysis(payload('https://new.example.com/'), senderFor('https://new.example.com/'));

        const after = await readBuffer<Record<string, any>>('bufferedSiteCache');
        expect(Object.keys(after ?? {})).toHaveLength(BUFFERED_SITE_MAX);
        expect(after?.['new.example.com']).toBeDefined();
        expect(after?.['old0.example.com']).toBeUndefined();
    });
});
