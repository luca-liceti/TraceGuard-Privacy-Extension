/**
 * RDAP DOMAIN REGISTRATION LOOKUP
 *
 * Looks up public registration facts for a site's registrable domain through
 * the registry's RDAP service over HTTPS. Only the registrable domain is sent,
 * with no cookies or credentials. Redirects are rejected so HTTPS cannot be
 * downgraded, and the timeout covers reading the body.
 *
 * The TLD-to-base-URL map and the ICANN public suffix rules are bundled from
 * scripts/build-rdap-bootstrap.js, so no separate map request is made. Private
 * hosting suffixes (for example github.io) are not included, so those sites
 * reduce to the hosting domain rather than sending a user's subdomain. A TLD
 * with no HTTPS endpoint (including .kg and .mg) is cached as unavailable
 * without a request. See record 0020.
 */
import { captureError, logEvent } from '../lib/diagnostics';
import {
    cleanRegistrationText,
    DOMAIN_REGISTRATION_CACHE_KEY,
    DOMAIN_REGISTRATION_MAX_ENTRIES,
    isDomainRegistrationFresh,
    normalizeDomainRegistrationCache,
    trimDomainRegistrationCache,
} from '../lib/domain-registration';
import type { DomainRegistration } from '../lib/types';
import { rateLimiters } from '../lib/rate-limiter';
import { fetchWithTimeout } from '../lib/utils';

const BOOTSTRAP_ASSET_PATH = 'assets/rdap-bootstrap.json';
const RDAP_TIMEOUT_MS = 8000;
const RDAP_MAX_BODY_BYTES = 512 * 1024;
const DEFAULT_BACKOFF_MS = 5 * 60 * 1000;
const MAX_BACKOFF_MS = 60 * 60 * 1000;

const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD_PATTERN = /^[a-z0-9-]{2,63}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2}))?$/;

export interface PublicSuffixRules {
    /** Exact multi-label rules, for example co.uk or com.pl. */
    exact: Set<string>;
    /** Wildcard rule bases, for example ck for *.ck. */
    wildcard: Set<string>;
    /** Exception rules without the leading !, for example www.ck. */
    exception: Set<string>;
}

export interface RdapBootstrap {
    tlds: Record<string, string>;
    publicSuffixes: PublicSuffixRules;
}

export interface RegistrableDomain {
    /** The registrable domain sent to the registry, for example example.com. */
    domain: string;
    /** The top-level label used to pick the RDAP service, for example com. */
    tld: string;
}

let bootstrapPromise: Promise<RdapBootstrap> | null = null;
let cacheChain: Promise<void> = Promise.resolve();
const backoffUntil = new Map<string, number>();

/** Test helper: clears the bootstrap promise, cache chain, and backoffs. */
export function resetRdapForTests(): void {
    bootstrapPromise = null;
    cacheChain = Promise.resolve();
    backoffUntil.clear();
}

function isSuffixBody(value: string): boolean {
    if (!value || value.length > 253) return false;
    return value.split('.').every(label => HOST_LABEL.test(label));
}

/** Validates the bundled public suffix rules. Returns null when unusable. */
export function parsePublicSuffixRules(list: unknown): PublicSuffixRules | null {
    if (!Array.isArray(list)) return null;
    const exact = new Set<string>();
    const wildcard = new Set<string>();
    const exception = new Set<string>();
    for (const raw of list) {
        if (typeof raw !== 'string') continue;
        const rule = raw.trim().toLowerCase();
        if (!rule) continue;
        if (rule.startsWith('!')) {
            const body = rule.slice(1);
            if (isSuffixBody(body)) exception.add(body);
        } else if (rule.startsWith('*.')) {
            const base = rule.slice(2);
            if (isSuffixBody(base)) wildcard.add(base);
        } else if (isSuffixBody(rule)) {
            exact.add(rule);
        }
    }
    if (exact.size === 0 && wildcard.size === 0) return null;
    return { exact, wildcard, exception };
}

/**
 * Keeps only valid HTTPS registry bases and public suffix rules from the
 * bundled map. Returns null when the map is malformed or empty, so a broken
 * asset is reported instead of marking every site unavailable.
 */
export function parseRdapBootstrap(raw: unknown): RdapBootstrap | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const record = raw as { tlds?: unknown; publicSuffixes?: unknown };
    if (!record.tlds || typeof record.tlds !== 'object' || Array.isArray(record.tlds)) return null;
    const publicSuffixes = parsePublicSuffixRules(record.publicSuffixes);
    if (!publicSuffixes) return null;

    const tlds: Record<string, string> = {};
    let skipped = 0;
    for (const [rawTld, rawBase] of Object.entries(record.tlds as Record<string, unknown>)) {
        const tld = rawTld.trim().toLowerCase();
        if (!TLD_PATTERN.test(tld) || typeof rawBase !== 'string' || !rawBase.startsWith('https://')) {
            skipped += 1;
            continue;
        }
        let parsed: URL;
        try {
            parsed = new URL(rawBase.endsWith('/') ? rawBase : `${rawBase}/`);
        } catch {
            skipped += 1;
            continue;
        }
        if (parsed.protocol !== 'https:') {
            skipped += 1;
            continue;
        }
        tlds[tld] = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
    }
    if (skipped > 0) {
        logEvent('enrich', 'warn', 'rdap_bootstrap_entries_skipped', 'Skipped invalid entries in the RDAP bootstrap map', {
            skipped,
            kept: Object.keys(tlds).length,
        });
    }
    if (Object.keys(tlds).length === 0 || publicSuffixes.exact.size + publicSuffixes.wildcard.size === 0) {
        return null;
    }
    return { tlds, publicSuffixes };
}

async function fetchRdapBootstrap(): Promise<RdapBootstrap> {
    const url = chrome.runtime.getURL(BOOTSTRAP_ASSET_PATH);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${BOOTSTRAP_ASSET_PATH} responded ${response.status}`);
    const parsed = parseRdapBootstrap(await response.json());
    if (!parsed) throw new Error(`${BOOTSTRAP_ASSET_PATH} is malformed`);
    return parsed;
}

/** Loads the bundled map once. A rejection is not cached. */
export function loadRdapBootstrap(): Promise<RdapBootstrap> {
    if (!bootstrapPromise) {
        bootstrapPromise = fetchRdapBootstrap().catch(error => {
            bootstrapPromise = null;
            throw error;
        });
    }
    return bootstrapPromise;
}

/** Lowercase labels for a valid hostname, or null for an IP or invalid host. */
function hostnameLabels(hostname: string): string[] | null {
    if (typeof hostname !== 'string') return null;
    const host = hostname.trim().toLowerCase().replace(/\.$/, '');
    if (!host || host.length > 253 || host.includes(':') || host.startsWith('[')) return null;
    const labels = host.split('.');
    if (labels.length < 2) return null;
    if (labels.some(label => !HOST_LABEL.test(label))) return null;
    // Numeric IPv4 literals have no registration record.
    if (labels.every(label => /^\d{1,3}$/.test(label))) return null;
    return labels;
}

/**
 * Reduces a hostname to its registrable domain and TLD using the public suffix
 * rules (standard PSL algorithm). Returns null for a single label, an IP
 * address, an invalid host, or a host that is itself a public suffix.
 */
export function splitRegistrableDomain(hostname: string, rules: PublicSuffixRules): RegistrableDomain | null {
    const labels = hostnameLabels(hostname);
    if (!labels) return null;
    const tld = labels[labels.length - 1];

    // Exception rules win over all other rules. The longest match comes first
    // because the loop starts at the full host.
    for (let index = 0; index < labels.length; index += 1) {
        const candidate = labels.slice(index).join('.');
        if (rules.exception.has(candidate)) {
            return { domain: candidate, tld };
        }
    }

    // Prevailing rule: the matching exact or wildcard rule with most labels,
    // with the implicit * rule giving a public suffix of one label.
    let suffixLength = 1;
    for (let index = 0; index < labels.length; index += 1) {
        const candidate = labels.slice(index).join('.');
        const candidateLength = labels.length - index;
        if (rules.exact.has(candidate)) suffixLength = Math.max(suffixLength, candidateLength);
        if (rules.wildcard.has(candidate)) suffixLength = Math.max(suffixLength, candidateLength + 1);
    }
    if (labels.length <= suffixLength) return null;
    return {
        domain: labels.slice(-(suffixLength + 1)).join('.'),
        tld,
    };
}

/** Serialized read-modify-write so two lookups cannot drop each other's answer. */
export function updateDomainRegistrationCache(
    mutate: (cache: Record<string, DomainRegistration>) => void,
): Promise<Record<string, DomainRegistration>> {
    const task = cacheChain.then(async () => {
        const cache = await readDomainRegistrationCache();
        mutate(cache);
        const removed = trimDomainRegistrationCache(cache, DOMAIN_REGISTRATION_MAX_ENTRIES);
        if (removed > 0) {
            logEvent('enrich', 'debug', 'rdap_cache_trimmed', 'Trimmed the domain registration cache to its cap', {
                removed,
                remaining: Object.keys(cache).length,
            });
        }
        await chrome.storage.local.set({ [DOMAIN_REGISTRATION_CACHE_KEY]: cache });
        return cache;
    });
    // Keep the chain alive after a failure; the caller still gets the rejection.
    cacheChain = task.then(() => undefined, () => undefined);
    return task;
}

export async function readDomainRegistrationCache(): Promise<Record<string, DomainRegistration>> {
    const stored = await chrome.storage.local.get(DOMAIN_REGISTRATION_CACHE_KEY);
    return normalizeDomainRegistrationCache(stored[DOMAIN_REGISTRATION_CACHE_KEY]);
}

export function saveDomainRegistrationEntry(
    domain: string,
    entry: DomainRegistration,
): Promise<Record<string, DomainRegistration>> {
    const key = domain.toLowerCase();
    return updateDomainRegistrationCache(cache => {
        cache[key] = entry;
    });
}

/** Reads an ISO 8601 registration date. Missing, invalid, or future dates return null. */
export function parseRegistrationDate(value: unknown, now: number = Date.now()): number | null {
    if (typeof value !== 'string') return null;
    const text = value.trim();
    if (!ISO_DATE.test(text)) return null;
    const parsed = Date.parse(text);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > now) return null;
    return parsed;
}

function readVcardName(entity: Record<string, unknown>): string | null {
    const vcard = entity.vcardArray;
    if (!Array.isArray(vcard) || !Array.isArray(vcard[1])) return null;
    for (const item of vcard[1]) {
        if (!Array.isArray(item) || item[0] !== 'fn') continue;
        const value = item[3];
        if (typeof value !== 'string') continue;
        const cleaned = cleanRegistrationText(value).replace(/\s+/g, ' ').trim();
        if (cleaned) return cleaned.slice(0, 120);
    }
    return null;
}

/** Finds the registrar entity, including nested entities, with bounded depth. */
function findRegistrarName(entities: unknown, depth = 0): string | null {
    if (!Array.isArray(entities) || depth > 3) return null;
    for (const raw of entities) {
        if (!raw || typeof raw !== 'object') continue;
        const entity = raw as Record<string, unknown>;
        const roles = Array.isArray(entity.roles) ? entity.roles : [];
        if (roles.some(role => typeof role === 'string' && role.toLowerCase() === 'registrar')) {
            const name = readVcardName(entity);
            if (name) return name;
            if (typeof entity.handle === 'string') {
                const handle = cleanRegistrationText(entity.handle).trim().slice(0, 120);
                if (handle) return handle;
            }
        }
        const nested = findRegistrarName(entity.entities, depth + 1);
        if (nested) return nested;
    }
    return null;
}

export interface ParsedRdapDomain {
    createdAt: number | null;
    registrar: string | null;
}

/**
 * Extracts the registration date and registrar from an RDAP domain object.
 * Returns null only when the body is not a JSON object (a malformed answer);
 * a valid object without a usable date is an unavailable result.
 */
export function parseRdapDomainResponse(body: unknown, now: number = Date.now()): ParsedRdapDomain | null {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    const record = body as Record<string, unknown>;
    let createdAt: number | null = null;
    if (Array.isArray(record.events)) {
        for (const raw of record.events) {
            if (!raw || typeof raw !== 'object') continue;
            const event = raw as Record<string, unknown>;
            if (typeof event.eventAction !== 'string' || event.eventAction.toLowerCase() !== 'registration') continue;
            createdAt = parseRegistrationDate(event.eventDate, now);
            break;
        }
    }
    return { createdAt, registrar: findRegistrarName(record.entities) };
}

function withReadTimeout<T>(promise: Promise<T>, deadline: number): Promise<T> {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return Promise.reject(new Error('RDAP response body timed out'));
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('RDAP response body timed out')), remaining);
        promise.then(
            value => {
                clearTimeout(timer);
                resolve(value);
            },
            error => {
                clearTimeout(timer);
                reject(error);
            },
        );
    });
}

async function cancelReader(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
    try {
        await reader.cancel();
    } catch (error) {
        logEvent('enrich', 'debug', 'rdap_body_cancel_failed', 'Could not cancel an RDAP response body', {
            error: error instanceof Error ? error.message : String(error),
        });
    }
}

/** Reads the body up to a byte cap within the remaining request time. */
async function readBoundedText(response: Response, maxBytes: number, timeoutMs: number): Promise<string | null> {
    const deadline = Date.now() + Math.max(1, timeoutMs);
    if (!response.body) {
        const text = await withReadTimeout(response.text(), deadline);
        return new TextEncoder().encode(text).byteLength > maxBytes ? null : text;
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
        for (;;) {
            const { done, value } = await withReadTimeout(reader.read(), deadline);
            if (done) break;
            if (!value) continue;
            total += value.byteLength;
            if (total > maxBytes) {
                await cancelReader(reader);
                return null;
            }
            chunks.push(value);
        }
    } catch (error) {
        await cancelReader(reader);
        throw error;
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return new TextDecoder().decode(merged);
}

function retryAfterMs(response: Response, now: number): number {
    const raw = response.headers?.get?.('retry-after');
    if (!raw) return DEFAULT_BACKOFF_MS;
    const seconds = Number(raw.trim());
    if (Number.isFinite(seconds) && seconds > 0) {
        return Math.min(MAX_BACKOFF_MS, Math.max(1000, seconds * 1000));
    }
    const date = Date.parse(raw);
    if (Number.isFinite(date) && date > now) {
        return Math.min(MAX_BACKOFF_MS, Math.max(1000, date - now));
    }
    return DEFAULT_BACKOFF_MS;
}

/** A failed refresh keeps any creation date already known; it does not change. */
function failedEntry(previous: DomainRegistration | undefined, now: number): DomainRegistration {
    return {
        status: 'error',
        createdAt: previous?.createdAt ?? null,
        registrar: previous?.registrar ?? null,
        checkedAt: now,
    };
}

async function fetchDomainRegistration(
    registrable: RegistrableDomain,
    base: string,
    previous: DomainRegistration | undefined,
    now: number,
): Promise<DomainRegistration> {
    const until = backoffUntil.get(base) ?? 0;
    if (now < until) {
        logEvent('enrich', 'debug', 'rdap_backoff_skipped', 'RDAP lookup skipped while the registry backoff is active', {
            tld: registrable.tld,
            retryInMs: until - now,
        });
        return failedEntry(previous, now);
    }

    const url = `${base}domain/${registrable.domain}`;
    const startedAt = Date.now();
    try {
        const response = await rateLimiters.rdap.execute(() => fetchWithTimeout(url, {
            method: 'GET',
            headers: { Accept: 'application/rdap+json' },
            credentials: 'omit',
            cache: 'no-store',
            redirect: 'error',
        }, RDAP_TIMEOUT_MS));
        const durationMs = Date.now() - startedAt;

        if (response.status === 429 || response.status === 503) {
            const wait = retryAfterMs(response, now);
            backoffUntil.set(base, now + wait);
            logEvent('enrich', 'warn', 'rdap_lookup_rate_limited', 'RDAP registry asked TraceGuard to back off', {
                tld: registrable.tld,
                status: response.status,
                backoffMs: wait,
                durationMs,
            });
            return failedEntry(previous, now);
        }
        if (response.status === 404 || response.status === 410) {
            logEvent('enrich', 'debug', 'rdap_lookup_complete', 'RDAP lookup finished', {
                tld: registrable.tld,
                decision: 'network',
                status: 'unavailable',
                httpStatus: response.status,
                durationMs,
            });
            return { status: 'unavailable', createdAt: null, registrar: null, checkedAt: now };
        }
        if (!response.ok) {
            logEvent('enrich', 'warn', 'rdap_lookup_failed', 'RDAP registry returned an error status', {
                tld: registrable.tld,
                status: response.status,
                durationMs,
            });
            return failedEntry(previous, now);
        }

        const remainingMs = RDAP_TIMEOUT_MS - (Date.now() - startedAt);
        const text = await readBoundedText(response, RDAP_MAX_BODY_BYTES, remainingMs);
        if (text === null) {
            logEvent('enrich', 'warn', 'rdap_lookup_failed', 'RDAP response was larger than allowed', {
                tld: registrable.tld,
                durationMs,
            });
            return failedEntry(previous, now);
        }
        let body: unknown;
        try {
            body = JSON.parse(text);
        } catch (error) {
            logEvent('enrich', 'warn', 'rdap_lookup_failed', 'RDAP response was not valid JSON', {
                tld: registrable.tld,
                error: error instanceof Error ? error.message : String(error),
                durationMs,
            });
            return failedEntry(previous, now);
        }
        const parsed = parseRdapDomainResponse(body, now);
        if (!parsed) {
            logEvent('enrich', 'warn', 'rdap_lookup_failed', 'RDAP response had an unexpected shape', {
                tld: registrable.tld,
                durationMs,
            });
            return failedEntry(previous, now);
        }
        if (parsed.createdAt === null) {
            logEvent('enrich', 'debug', 'rdap_lookup_complete', 'RDAP lookup finished', {
                tld: registrable.tld,
                decision: 'network',
                status: 'unavailable',
                durationMs,
                hasRegistrar: parsed.registrar !== null,
            });
            return { status: 'unavailable', createdAt: null, registrar: parsed.registrar, checkedAt: now };
        }
        logEvent('enrich', 'debug', 'rdap_lookup_complete', 'RDAP lookup finished', {
            tld: registrable.tld,
            decision: 'network',
            status: 'found',
            durationMs,
            hasRegistrar: parsed.registrar !== null,
        });
        return { status: 'found', createdAt: parsed.createdAt, registrar: parsed.registrar, checkedAt: now };
    } catch (error) {
        logEvent('enrich', 'warn', 'rdap_lookup_failed', 'RDAP lookup failed', {
            tld: registrable.tld,
            error: error instanceof Error ? error.message : String(error),
            durationMs: Date.now() - startedAt,
        });
        return failedEntry(previous, now);
    }
}

export interface DomainRegistrationResolution {
    registrable: RegistrableDomain | null;
    entry: DomainRegistration | null;
    decision: 'invalid-host' | 'cache-hit' | 'cache-only' | 'unsupported-tld' | 'network' | 'bootstrap-unavailable';
}

/**
 * Finds the registration facts for a hostname. Fresh cached answers are used
 * without a network request. When the setting is off, no network request is
 * made and saved facts stay usable. Errors are retried after 24 hours; answers
 * after 30 days.
 */
export async function resolveDomainRegistration(
    hostname: string,
    options: { allowNetwork: boolean; now?: number },
): Promise<DomainRegistrationResolution> {
    const now = options.now ?? Date.now();
    if (!hostnameLabels(hostname)) {
        return { registrable: null, entry: null, decision: 'invalid-host' };
    }

    let bootstrap: RdapBootstrap;
    try {
        bootstrap = await loadRdapBootstrap();
    } catch (error) {
        // A missing or malformed bundled map is a broken asset, not a site
        // without data: report it and cache nothing so the next visit retries.
        captureError('enrich', error, 'rdap_bootstrap_load_failed');
        return { registrable: null, entry: null, decision: 'bootstrap-unavailable' };
    }
    const registrable = splitRegistrableDomain(hostname, bootstrap.publicSuffixes);
    if (!registrable) {
        return { registrable: null, entry: null, decision: 'invalid-host' };
    }

    const cache = await readDomainRegistrationCache();
    const cached = cache[registrable.domain];
    if (cached && isDomainRegistrationFresh(cached, now)) {
        logEvent('enrich', 'debug', 'rdap_lookup_complete', 'RDAP lookup finished', {
            tld: registrable.tld,
            decision: 'cache-hit',
            status: cached.status,
        });
        return { registrable, entry: cached, decision: 'cache-hit' };
    }
    if (!options.allowNetwork) {
        // Setting off: stop new requests, keep saved registration facts.
        if (cached) {
            logEvent('enrich', 'debug', 'rdap_lookup_complete', 'RDAP lookup finished', {
                tld: registrable.tld,
                decision: 'cache-only',
                status: cached.status,
            });
        }
        return { registrable, entry: cached ?? null, decision: 'cache-only' };
    }

    const base = bootstrap.tlds[registrable.tld] ?? null;
    if (!base) {
        // No HTTPS RDAP endpoint for this ending (including .kg and .mg).
        const entry: DomainRegistration = { status: 'unavailable', createdAt: null, registrar: null, checkedAt: now };
        await saveDomainRegistrationEntry(registrable.domain, entry);
        logEvent('enrich', 'debug', 'rdap_lookup_complete', 'RDAP lookup finished', {
            tld: registrable.tld,
            decision: 'unsupported-tld',
            status: entry.status,
        });
        return { registrable, entry, decision: 'unsupported-tld' };
    }

    const entry = await fetchDomainRegistration(registrable, base, cached, now);
    await saveDomainRegistrationEntry(registrable.domain, entry);
    return { registrable, entry, decision: 'network' };
}
