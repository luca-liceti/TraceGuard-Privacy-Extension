import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/utils', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../lib/utils')>();
    return { ...actual, fetchWithTimeout: vi.fn() };
});

// Run rate-limited work at once; spacing is covered by rate-limiter tests.
vi.mock('../lib/rate-limiter', () => ({
    rateLimiters: { rdap: { execute: (fn: () => Promise<unknown>) => fn() } },
}));

import { fetchWithTimeout } from '../lib/utils';
import {
    parsePublicSuffixRules,
    parseRdapBootstrap,
    parseRdapDomainResponse,
    parseRegistrationDate,
    resetRdapForTests,
    resolveDomainRegistration,
    splitRegistrableDomain,
} from './rdap';

const NOW = Date.UTC(2026, 11, 26);
const DAY = 24 * 60 * 60 * 1000;

const RULE_LIST = ['co.uk', 'com.pl', 'org.uk', '*.ck', '!www.ck'];
const RULES = parsePublicSuffixRules(RULE_LIST)!;

const IANA_MAP = {
    tlds: {
        com: 'https://rdap.verisign.com/com/v1/',
        org: 'https://rdap.publicinterestregistry.org/org/',
        uk: 'https://rdap.nominet.uk/uk/',
        pl: 'https://rdap.dns.pl/',
        kg: 'http://rdap.kg/',
    },
    publicSuffixes: RULE_LIST,
};

const globalFetch = vi.fn();

function response(status: number, body?: unknown, headers: Record<string, string> = {}) {
    return {
        ok: status >= 200 && status < 300,
        status,
        headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
        text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    };
}

function rdapBody(createdAt: string, extras: Record<string, unknown> = {}) {
    return {
        objectClassName: 'domain',
        events: [{ eventAction: 'registration', eventDate: createdAt }],
        entities: [{
            roles: ['registrar'],
            vcardArray: ['vcard', [['version', {}, 'text', '4.0'], ['fn', {}, 'text', 'Example Registrar LLC']]],
        }],
        ...extras,
    };
}

async function storedCache(): Promise<Record<string, any>> {
    const { domainRegistrationCache } = await chrome.storage.local.get('domainRegistrationCache');
    return (domainRegistrationCache ?? {}) as Record<string, any>;
}

beforeEach(() => {
    resetRdapForTests();
    vi.mocked(fetchWithTimeout).mockReset();
    globalFetch.mockReset();
    globalFetch.mockResolvedValue({ ok: true, status: 200, json: async () => IANA_MAP });
    vi.stubGlobal('fetch', globalFetch);
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('splitRegistrableDomain', () => {
    it('keeps one label under a two-part public suffix and strips subdomains', () => {
        expect(splitRegistrableDomain('shop.example.co.uk', RULES)).toEqual({ domain: 'example.co.uk', tld: 'uk' });
        expect(splitRegistrableDomain('www.Example.COM.', RULES)).toEqual({ domain: 'example.com', tld: 'com' });
        expect(splitRegistrableDomain('example.co.uk', RULES)).toEqual({ domain: 'example.co.uk', tld: 'uk' });
    });

    it('uses the public suffix rules for long-tail endings and wildcards', () => {
        expect(splitRegistrableDomain('shop.example.com.pl', RULES)).toEqual({ domain: 'example.com.pl', tld: 'pl' });
        expect(splitRegistrableDomain('a.foo.ck', RULES)).toEqual({ domain: 'a.foo.ck', tld: 'ck' });
        expect(splitRegistrableDomain('www.ck', RULES)).toEqual({ domain: 'www.ck', tld: 'ck' });
        expect(splitRegistrableDomain('example.ck', RULES)).toBeNull();
        // Private hosting suffixes are not ICANN rules: the hosting domain is sent.
        expect(splitRegistrableDomain('user.github.io', RULES)).toEqual({ domain: 'github.io', tld: 'io' });
    });

    it('rejects hosts with no registrable domain', () => {
        expect(splitRegistrableDomain('localhost', RULES)).toBeNull();
        expect(splitRegistrableDomain('127.0.0.1', RULES)).toBeNull();
        expect(splitRegistrableDomain('192.168.1.10', RULES)).toBeNull();
        expect(splitRegistrableDomain('[::1]', RULES)).toBeNull();
        expect(splitRegistrableDomain('', RULES)).toBeNull();
        expect(splitRegistrableDomain('bad_label.com', RULES)).toBeNull();
        expect(splitRegistrableDomain('co.uk', RULES)).toBeNull();
    });
});

describe('parseRdapBootstrap and public suffix rules', () => {
    it('keeps HTTPS service bases and parses exact, wildcard, and exception rules', () => {
        const parsed = parseRdapBootstrap(IANA_MAP);
        expect(parsed?.tlds.com).toBe('https://rdap.verisign.com/com/v1/');
        expect(parsed?.tlds.kg).toBeUndefined();
        expect(parsed?.publicSuffixes.exact.has('co.uk')).toBe(true);
        expect(parsed?.publicSuffixes.wildcard.has('ck')).toBe(true);
        expect(parsed?.publicSuffixes.exception.has('www.ck')).toBe(true);
        expect(parsed?.publicSuffixes.exact.has('ck')).toBe(false);
    });

    it('rejects a malformed or empty map instead of returning an empty one', () => {
        expect(parseRdapBootstrap(null)).toBeNull();
        expect(parseRdapBootstrap({})).toBeNull();
        expect(parseRdapBootstrap({ tlds: IANA_MAP.tlds })).toBeNull();
        expect(parseRdapBootstrap({ tlds: { com: 'http://rdap.example/com/' }, publicSuffixes: RULE_LIST })).toBeNull();
        expect(parseRdapBootstrap({ tlds: IANA_MAP.tlds, publicSuffixes: [] })).toBeNull();
        expect(parsePublicSuffixRules('not a list')).toBeNull();
        expect(parsePublicSuffixRules(['', 4, null])).toBeNull();
    });
});

describe('parseRdapDomainResponse', () => {
    it('reads the registration event and the registrar entity', () => {
        const parsed = parseRdapDomainResponse(rdapBody('2020-01-02T00:00:00Z'), NOW);
        expect(parsed).toEqual({
            createdAt: Date.parse('2020-01-02T00:00:00Z'),
            registrar: 'Example Registrar LLC',
        });
    });

    it('finds a nested registrar entity and falls back to its handle', () => {
        const nested = parseRdapDomainResponse({
            events: [],
            entities: [{
                roles: ['technical'],
                entities: [{ roles: ['REGISTRAR'], handle: 'REG-42' }],
            }],
        }, NOW);
        expect(nested).toEqual({ createdAt: null, registrar: 'REG-42' });
    });

    it('ignores a future or malformed date and rejects a malformed body', () => {
        expect(parseRdapDomainResponse(rdapBody('2027-06-01T00:00:00Z'), NOW)?.createdAt).toBeNull();
        expect(parseRdapDomainResponse(rdapBody('not a date'), NOW)?.createdAt).toBeNull();
        expect(parseRdapDomainResponse([], NOW)).toBeNull();
        expect(parseRdapDomainResponse('text', NOW)).toBeNull();
        expect(parseRegistrationDate('2020-01-02', NOW)).toBe(Date.parse('2020-01-02'));
        expect(parseRegistrationDate('January 2, 2020', NOW)).toBeNull();
        expect(parseRegistrationDate(123, NOW)).toBeNull();
    });
});

describe('resolveDomainRegistration', () => {
    it('uses a fresh cached answer without a network request', async () => {
        await chrome.storage.local.set({
            domainRegistrationCache: {
                'example.com': { status: 'found', createdAt: NOW - 400 * DAY, registrar: 'Cached', checkedAt: NOW - DAY },
            },
        });

        const result = await resolveDomainRegistration('shop.example.com', { allowNetwork: true, now: NOW });

        expect(result.decision).toBe('cache-hit');
        expect(result.entry).toMatchObject({ status: 'found', registrar: 'Cached' });
        expect(result.registrable).toEqual({ domain: 'example.com', tld: 'com' });
        expect(fetchWithTimeout).not.toHaveBeenCalled();
    });

    it('sends only the registrable domain over HTTPS with no credentials and no redirects', async () => {
        vi.mocked(fetchWithTimeout).mockResolvedValue(response(200, rdapBody('2020-01-02T00:00:00Z')) as any);

        const result = await resolveDomainRegistration('account.shop.example.co.uk', { allowNetwork: true, now: NOW });

        expect(fetchWithTimeout).toHaveBeenCalledWith(
            'https://rdap.nominet.uk/uk/domain/example.co.uk',
            expect.objectContaining({
                method: 'GET',
                credentials: 'omit',
                redirect: 'error',
                cache: 'no-store',
                headers: { Accept: 'application/rdap+json' },
            }),
            8000,
        );
        expect(result.decision).toBe('network');
        expect(result.entry).toEqual({
            status: 'found',
            createdAt: Date.parse('2020-01-02T00:00:00Z'),
            registrar: 'Example Registrar LLC',
            checkedAt: NOW,
        });
        expect((await storedCache())['example.co.uk']).toEqual(result.entry);
    });

    it('sends the right domain for a long-tail public suffix', async () => {
        vi.mocked(fetchWithTimeout).mockResolvedValue(response(200, rdapBody('2020-01-02T00:00:00Z')) as any);

        const result = await resolveDomainRegistration('shop.example.com.pl', { allowNetwork: true, now: NOW });

        expect(fetchWithTimeout).toHaveBeenCalledWith(
            'https://rdap.dns.pl/domain/example.com.pl',
            expect.anything(),
            8000,
        );
        expect((await storedCache())['example.com.pl']?.status).toBe('found');
        expect(result.registrable).toEqual({ domain: 'example.com.pl', tld: 'pl' });
    });

    it('makes no network request while the setting is off and keeps saved facts usable', async () => {
        const saved = { status: 'found', createdAt: NOW - 10 * DAY, registrar: 'Saved', checkedAt: NOW - 40 * DAY };
        await chrome.storage.local.set({ domainRegistrationCache: { 'example.com': saved } });

        const withCache = await resolveDomainRegistration('example.com', { allowNetwork: false, now: NOW });
        expect(withCache.decision).toBe('cache-only');
        expect(withCache.entry).toEqual(saved);

        const noCache = await resolveDomainRegistration('other.org', { allowNetwork: false, now: NOW });
        expect(noCache.decision).toBe('cache-only');
        expect(noCache.entry).toBeNull();

        expect(fetchWithTimeout).not.toHaveBeenCalled();
    });

    it('caches an HTTP-only ending as unavailable without any request', async () => {
        const result = await resolveDomainRegistration('example.kg', { allowNetwork: true, now: NOW });

        expect(result.decision).toBe('unsupported-tld');
        expect(result.entry).toEqual({ status: 'unavailable', createdAt: null, registrar: null, checkedAt: NOW });
        expect((await storedCache())['example.kg']).toMatchObject({ status: 'unavailable' });
        expect(fetchWithTimeout).not.toHaveBeenCalled();
    });

    it('caches an ending absent from the map as unavailable without a request', async () => {
        const result = await resolveDomainRegistration('example.zz', { allowNetwork: true, now: NOW });

        expect(result.decision).toBe('unsupported-tld');
        expect(result.entry?.status).toBe('unavailable');
        expect(fetchWithTimeout).not.toHaveBeenCalled();
    });

    it('caches a 404 as unavailable and a 500 as an error that keeps earlier facts', async () => {
        vi.mocked(fetchWithTimeout).mockResolvedValueOnce(response(404) as any);
        const missing = await resolveDomainRegistration('example.com', { allowNetwork: true, now: NOW });
        expect(missing.entry?.status).toBe('unavailable');

        const previous = {
            status: 'found' as const,
            createdAt: NOW - 400 * DAY,
            registrar: 'Earlier Registrar',
            checkedAt: NOW - 40 * DAY,
        };
        await chrome.storage.local.set({ domainRegistrationCache: { 'other.org': previous } });
        vi.mocked(fetchWithTimeout).mockResolvedValueOnce(response(500) as any);

        const failed = await resolveDomainRegistration('other.org', { allowNetwork: true, now: NOW });

        expect(failed.entry).toEqual({
            status: 'error',
            createdAt: previous.createdAt,
            registrar: 'Earlier Registrar',
            checkedAt: NOW,
        });
        expect((await storedCache())['other.org'].createdAt).toBe(previous.createdAt);
        expect(fetchWithTimeout).toHaveBeenCalledTimes(2);
    });

    it('retries an error after 24 hours and reuses it before that', async () => {
        await chrome.storage.local.set({
            domainRegistrationCache: {
                'example.com': { status: 'error', createdAt: NOW - 400 * DAY, registrar: 'Kept', checkedAt: NOW },
            },
        });
        vi.mocked(fetchWithTimeout).mockResolvedValueOnce(response(200, rdapBody('2020-01-02T00:00:00Z')) as any);

        const cached = await resolveDomainRegistration('example.com', { allowNetwork: true, now: NOW + DAY - 1 });
        expect(cached.decision).toBe('cache-hit');
        expect(fetchWithTimeout).not.toHaveBeenCalled();

        const retried = await resolveDomainRegistration('example.com', { allowNetwork: true, now: NOW + DAY + 1 });
        expect(retried.decision).toBe('network');
        expect(retried.entry?.status).toBe('found');
        expect(fetchWithTimeout).toHaveBeenCalledTimes(1);
    });

    it('backs off one registry on 429 and resumes after the wait', async () => {
        vi.mocked(fetchWithTimeout).mockResolvedValueOnce(
            response(429, {}, { 'retry-after': '120' }) as any,
        );
        await resolveDomainRegistration('one.com', { allowNetwork: true, now: NOW });
        expect((await storedCache())['one.com'].status).toBe('error');

        vi.mocked(fetchWithTimeout).mockResolvedValue(response(200, rdapBody('2020-01-02T00:00:00Z')) as any);
        const skipped = await resolveDomainRegistration('two.com', { allowNetwork: true, now: NOW + 60_000 });
        expect(skipped.entry?.status).toBe('error');
        expect(fetchWithTimeout).toHaveBeenCalledTimes(1);

        const resumed = await resolveDomainRegistration('three.com', { allowNetwork: true, now: NOW + 125_000 });
        expect(resumed.entry?.status).toBe('found');
        expect(fetchWithTimeout).toHaveBeenCalledTimes(2);
    });

    it('backs off for five minutes on 503 without a Retry-After header', async () => {
        vi.mocked(fetchWithTimeout).mockResolvedValueOnce(response(503) as any);
        await resolveDomainRegistration('one.com', { allowNetwork: true, now: NOW });

        vi.mocked(fetchWithTimeout).mockResolvedValue(response(200, rdapBody('2020-01-02T00:00:00Z')) as any);
        await resolveDomainRegistration('two.com', { allowNetwork: true, now: NOW + 4 * 60_000 });
        expect(fetchWithTimeout).toHaveBeenCalledTimes(1);

        await resolveDomainRegistration('three.com', { allowNetwork: true, now: NOW + 6 * 60_000 });
        expect(fetchWithTimeout).toHaveBeenCalledTimes(2);
    });

    it('treats an oversized, invalid, or shapeless answer as an error', async () => {
        vi.mocked(fetchWithTimeout).mockResolvedValueOnce(
            response(200, `{"events":[${' '.repeat(512 * 1024)}]}`) as any,
        );
        expect((await resolveDomainRegistration('one.com', { allowNetwork: true, now: NOW })).entry?.status).toBe('error');

        vi.mocked(fetchWithTimeout).mockResolvedValueOnce(response(200, 'not json') as any);
        expect((await resolveDomainRegistration('two.com', { allowNetwork: true, now: NOW })).entry?.status).toBe('error');

        vi.mocked(fetchWithTimeout).mockResolvedValueOnce(response(200, ['not', 'an', 'object']) as any);
        expect((await resolveDomainRegistration('three.com', { allowNetwork: true, now: NOW })).entry?.status).toBe('error');
    });

    it('times out a stalled response body as an error', async () => {
        vi.useFakeTimers();
        vi.mocked(fetchWithTimeout).mockResolvedValue({
            ok: true,
            status: 200,
            headers: { get: () => null },
            body: {
                getReader: () => ({
                    read: () => new Promise(() => {}),
                    cancel: async () => {},
                }),
            },
        } as any);

        const pending = resolveDomainRegistration('example.com', { allowNetwork: true, now: NOW });
        await vi.advanceTimersByTimeAsync(0);
        await vi.advanceTimersByTimeAsync(9000);
        const result = await pending;

        expect(result.decision).toBe('network');
        expect(result.entry?.status).toBe('error');
    });

    it('reports a missing bootstrap asset and caches nothing so the next visit retries', async () => {
        globalFetch.mockRejectedValueOnce(new Error('offline'));
        const first = await resolveDomainRegistration('example.com', { allowNetwork: true, now: NOW });
        expect(first.decision).toBe('bootstrap-unavailable');
        expect(first.entry).toBeNull();
        expect(await storedCache()).toEqual({});

        vi.mocked(fetchWithTimeout).mockResolvedValue(response(200, rdapBody('2020-01-02T00:00:00Z')) as any);
        const second = await resolveDomainRegistration('example.com', { allowNetwork: true, now: NOW });
        expect(second.decision).toBe('network');
        expect(globalFetch).toHaveBeenCalledTimes(2);
    });

    it('rejects a malformed bootstrap asset instead of caching sites as unavailable', async () => {
        globalFetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({}) });
        const first = await resolveDomainRegistration('example.com', { allowNetwork: true, now: NOW });
        expect(first.decision).toBe('bootstrap-unavailable');
        expect(await storedCache()).toEqual({});

        vi.mocked(fetchWithTimeout).mockResolvedValueOnce(response(200, rdapBody('2020-01-02T00:00:00Z')) as any);
        const second = await resolveDomainRegistration('example.com', { allowNetwork: true, now: NOW });
        expect(second.decision).toBe('network');
        expect((await storedCache())['example.com']?.status).toBe('found');
    });
});
