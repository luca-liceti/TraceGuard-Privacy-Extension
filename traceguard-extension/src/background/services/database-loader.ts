/**
 * =============================================================================
 * DATABASE LOADER, Lazy-loads bundled privacy databases into memory
 * =============================================================================
 *
 * WHAT THIS FILE DOES:
 * Loads the 4 privacy databases that were bundled at build time into memory
 * for fast lookups during enrichment. Uses lazy loading so we only pay the
 * memory cost when the first analysis runs, not on extension startup.
 *
 * DATABASES:
 * - Tracker Radar: domain → { owner, category, prevalence, fingerprinting }
 * - Cookie DB: cookie name → { platform, category, description, retention }
 * - EasyPrivacy: Set of tracker domains
 * - Disconnect: domain → { category, entityName }
 * =============================================================================
 */

import { captureError, logEvent } from '../../lib/diagnostics';
import type { TrackerDetail } from '../../lib/types';

/**
 * Records a successful database load, including its entry count.
 *
 * A database that loads empty is as broken as one that fails to load: an empty
 * EasyPrivacy set makes `isTrackerDomain` return false for every domain, so the
 * tracker table reports "0 trackers" on a page full of them, and an empty cookie
 * database pushes every cookie onto the heuristic path. Entry counts also catch
 * a database that loads with a handful of rows and silently under-detects.
 */
function recordDatabaseLoaded(name: string, entries: number): void {
    if (entries === 0) {
        captureError('enrich', new Error(`${name} database loaded with zero entries`), 'database_empty', { database: name });
        return;
    }
    logEvent('enrich', 'debug', 'database_loaded', `${name} loaded`, { database: name, entries });
}

/**
 * Records a database that could not be read. These are bundled assets, so a
 * failure here means the package is broken and detection is degraded; it used to
 * reach a console nobody had open.
 */
function recordDatabaseFailed(name: string, error: unknown): void {
    captureError('enrich', error, 'database_load_failed', { database: name });
}

/**
 * Read a JSON file bundled with the extension.
 *
 * A plain fetch(...).json() is not enough on every WebKit build: Orion on iOS
 * has answered extension-file fetches with ok false and with json() rejecting
 * while the same file read as text without errors (orionfeedback.org issue
 * 7051). Parse the body regardless of the status flag, and when json() fails,
 * fetch again and read the text. A text result that is already a parsed object
 * is accepted too.
 */
async function readBundledJson(url: string): Promise<any> {
    const response = await fetch(url);
    try {
        return await response.json();
    } catch (jsonError) {
        // The failed json() read has consumed the body, so a second request is
        // simpler than cloning the response, which may be unreliable on the
        // same browsers.
        const retry = await fetch(url);
        const text = (await retry.text()) as unknown;
        if (typeof text === 'string') return JSON.parse(text);
        if (text && typeof text === 'object') return text;
        throw jsonError;
    }
}

interface TrackerRadarEntry {
    owner: string | null;
    displayName: string | null;
    category: string | null;
    prevalence: number;
    fingerprinting: number;
}

interface CookieDBEntry {
    platform: string | null;
    category: string;
    description: string | null;
    retentionPeriod: string | null;
    dataController: string | null;
    privacyUrl: string | null;
}

interface CookieDBWildcard {
    pattern: string;
    regex: string;
    entry: CookieDBEntry;
}

interface CookieDatabase {
    exact: Record<string, CookieDBEntry>;
    wildcards: CookieDBWildcard[];
}

interface DisconnectEntry {
    category: string;
    entityName: string;
}

// Cached databases (null = not loaded yet)
let _trackerRadar: Record<string, TrackerRadarEntry> | null = null;
let _cookieDB: CookieDatabase | null = null;
let _easyPrivacySet: Set<string> | null = null;
let _disconnectMap: Record<string, DisconnectEntry> | null = null;
// ToS;DR is stored in two layers: a small always-resident index (grade, score,
// service, and which shard holds the point list) and detail shards. The index
// is parsed once; shards are fetched one at a time and only a few are kept, so
// memory stays flat no matter how many sites are visited.
interface TosdrIndexEntry {
    // Absent when ToS;DR catalogues the service but gives no verdict; the
    // panel shows N/A and the score is neutral.
    grade?: string;
    score: number;
    serviceId: string | number;
    serviceName: string;
    shard: number;
    serviceUpdatedAt?: string;
}
interface TosdrDetailEntry {
    points: { title: string; classification: string }[];
    documents: { name: string; url: string }[];
}
interface TosdrIndex {
    updatedAt: number;
    shardCount: number;
    count: number;
    entries: Record<string, TosdrIndexEntry>;
}

let _tosdrIndex: TosdrIndex | null = null;
// Concurrent lookups share one in-flight read. A failed read clears the flag so
// the next lookup tries again instead of disabling ratings until the worker
// restarts.
let _tosdrIndexLoading: Promise<TosdrIndex | null> | null = null;
let _tosdrIndexFailureReported = false;
const _tosdrShards = new Map<number, Record<string, TosdrDetailEntry>>();
const TOSDR_SHARD_CACHE_LIMIT = 4;
// Service id -> the ToS;DR `updated_at` the bundled index was built from. Built
// once from the index; the runtime catalog sync diffs against it to find what
// changed since the bundle shipped.
let _tosdrServiceVersions: Map<string, string | undefined> | null = null;

// Compiled wildcard regexes (cached after first load)
let _compiledWildcards: Array<{ regex: RegExp; entry: CookieDBEntry }> | null = null;

/**
 * Load and cache the DuckDuckGo Tracker Radar database.
 */
export async function getTrackerRadar(): Promise<Record<string, TrackerRadarEntry>> {
    if (_trackerRadar) return _trackerRadar;
    try {
        const data = await readBundledJson(chrome.runtime.getURL('assets/tracker-radar.json'));
        _trackerRadar = (data.default || data) as Record<string, TrackerRadarEntry>;
        recordDatabaseLoaded('tracker-radar', Object.keys(_trackerRadar).length);
    } catch (e) {
        recordDatabaseFailed('tracker-radar', e);
        _trackerRadar = {};
    }
    return _trackerRadar;
}

/**
 * Load and cache the Open Cookie Database.
 */
export async function getCookieDB(): Promise<CookieDatabase> {
    if (_cookieDB) return _cookieDB;
    try {
        const data = await readBundledJson(chrome.runtime.getURL('assets/cookie-database.json'));
        _cookieDB = (data.default || data) as CookieDatabase;
        // Pre-compile wildcard regexes
        _compiledWildcards = (_cookieDB.wildcards || []).map(w => ({
            regex: new RegExp(w.regex, 'i'),
            entry: w.entry,
        }));
        recordDatabaseLoaded('cookie-db', Object.keys(_cookieDB.exact).length + _cookieDB.wildcards.length);
    } catch (e) {
        recordDatabaseFailed('cookie-db', e);
        _cookieDB = { exact: {}, wildcards: [] };
        _compiledWildcards = [];
    }
    return _cookieDB;
}

/**
 * Load and cache the EasyPrivacy domain set.
 */
export async function getEasyPrivacySet(): Promise<Set<string>> {
    if (_easyPrivacySet) return _easyPrivacySet;
    try {
        const data = await readBundledJson(chrome.runtime.getURL('assets/easyprivacy-domains.json'));
        const arr = (data.default || data) as string[];
        _easyPrivacySet = new Set(arr);
        recordDatabaseLoaded('easyprivacy', _easyPrivacySet.size);
    } catch (e) {
        recordDatabaseFailed('easyprivacy', e);
        _easyPrivacySet = new Set();
    }
    return _easyPrivacySet;
}

/**
 * Load and cache the Disconnect services map.
 */
export async function getDisconnectMap(): Promise<Record<string, DisconnectEntry>> {
    if (_disconnectMap) return _disconnectMap;
    try {
        const data = await readBundledJson(chrome.runtime.getURL('assets/disconnect-services.json'));
        _disconnectMap = (data.default || data) as Record<string, DisconnectEntry>;
        recordDatabaseLoaded('disconnect', Object.keys(_disconnectMap).length);
    } catch (e) {
        recordDatabaseFailed('disconnect', e);
        _disconnectMap = {};
    }
    return _disconnectMap;
}

/**
 * Load the ToS;DR index, the small always-resident map of domain to grade,
 * score, and the detail shard holding its point list. Returns null when the
 * bundled index cannot be read, so ToS;DR lookups degrade to "no information"
 * without breaking the rest of the package. A failed read is not cached: the
 * next lookup retries it.
 */
async function loadTosdrIndex(): Promise<TosdrIndex | null> {
    if (_tosdrIndex) return _tosdrIndex;
    if (_tosdrIndexLoading) return _tosdrIndexLoading;
    const attempt = (async (): Promise<TosdrIndex | null> => {
        try {
            const data = await readBundledJson(chrome.runtime.getURL('assets/tosdr-index.json'));
            const index = (data?.default || data) as TosdrIndex;
            if (!index || typeof index !== 'object' || !index.entries) {
                throw new Error('tosdr-index.json has no entries');
            }
            _tosdrIndex = index;
            _tosdrIndexFailureReported = false;
            recordDatabaseLoaded('tosdr', Object.keys(index.entries).length);
            return _tosdrIndex;
        } catch (e) {
            // One bad read at worker startup must not disable ratings for the
            // rest of the session. The error log gets one entry per failing
            // streak rather than one per visited site.
            if (!_tosdrIndexFailureReported) {
                _tosdrIndexFailureReported = true;
                recordDatabaseFailed('tosdr-index', e);
            }
            logEvent('enrich', 'warn', 'tosdr_index_load_failed', 'ToS;DR index could not be read; the next lookup retries', {
                error: String(e),
            });
            return null;
        } finally {
            _tosdrIndexLoading = null;
        }
    })();
    _tosdrIndexLoading = attempt;
    return attempt;
}

/**
 * Load one detail shard and keep a small cache of the most recently used ones.
 * Shards are local files, so evicting one only costs a re-read, never a network
 * call, and the cap keeps memory flat however many sites are visited.
 */
async function loadTosdrShard(shard: number): Promise<Record<string, TosdrDetailEntry> | null> {
    const cached = _tosdrShards.get(shard);
    if (cached) {
        // Refresh recency so the most-used shard is the last evicted.
        _tosdrShards.delete(shard);
        _tosdrShards.set(shard, cached);
        return cached;
    }
    try {
        const data = await readBundledJson(chrome.runtime.getURL(`assets/tosdr/details/${shard}.json`));
        const entries = (data.default || data) as Record<string, TosdrDetailEntry>;
        _tosdrShards.set(shard, entries);
        if (_tosdrShards.size > TOSDR_SHARD_CACHE_LIMIT) {
            const oldest = _tosdrShards.keys().next().value;
            if (oldest !== undefined) _tosdrShards.delete(oldest);
        }
        return entries;
    } catch (e) {
        recordDatabaseFailed('tosdr-detail', e);
        return null;
    }
}

/**
 * Look up one domain's ToS;DR rating from the sharded index. Returns undefined
 * when the bundled catalog has no entry for the domain.
 */
export async function getTosDRRecord(domain: string): Promise<any | undefined> {
    const index = await loadTosdrIndex();
    if (!index) return undefined;
    const entry = index.entries[domain];
    if (!entry) return undefined;
    const shard = await loadTosdrShard(entry.shard);
    const detail = shard ? shard[domain] : undefined;
    return {
        found: true,
        grade: entry.grade,
        score: entry.score,
        source: 'tosdr-local',
        serviceName: entry.serviceName,
        serviceId: entry.serviceId,
        points: detail?.points || [],
        documents: detail?.documents || [],
        serviceUpdatedAt: entry.serviceUpdatedAt,
        lastUpdated: index.updatedAt,
    };
}

/**
 * The bundled catalog's build timestamp and its per-service ToS;DR
 * `updated_at` versions. The runtime catalog sync uses both: the timestamp to
 * detect a newly shipped bundle, the versions to find services that changed.
 * Returns null when the index is missing.
 */
export async function getTosdrCatalogMeta(): Promise<{ updatedAt: number; versions: Map<string, string | undefined> } | null> {
    const index = await loadTosdrIndex();
    if (!index) return null;
    if (!_tosdrServiceVersions) {
        const versions = new Map<string, string | undefined>();
        for (const entry of Object.values(index.entries)) {
            if (entry && entry.serviceId != null) {
                versions.set(String(entry.serviceId), entry.serviceUpdatedAt);
            }
        }
        _tosdrServiceVersions = versions;
    }
    return { updatedAt: index.updatedAt, versions: _tosdrServiceVersions };
}

/**
 * Looks up a cookie name in the Open Cookie Database.
 * Checks exact match first, then wildcard patterns.
 * Returns null if not found.
 */
export async function lookupCookie(cookieName: string): Promise<CookieDBEntry | null> {
    const db = await getCookieDB();
    const lowerName = cookieName.toLowerCase();

    // 1. Exact match
    if (db.exact[lowerName]) return db.exact[lowerName];

    // 2. Wildcard match (pre-compiled regexes)
    if (_compiledWildcards) {
        for (const { regex, entry } of _compiledWildcards) {
            if (regex.test(cookieName)) return entry;
        }
    }

    return null;
}

/**
 * Looks up a domain in the Tracker Radar database.
 * Tries exact match, then parent domain (e.g., sub.tracker.com → tracker.com).
 */
export async function lookupTrackerDomain(domain: string): Promise<TrackerRadarEntry | null> {
    const radar = await getTrackerRadar();
    const lower = domain.toLowerCase();

    // 1. Exact match
    if (radar[lower]) return radar[lower];

    // 2. Try parent domain (strip one subdomain level)
    const parts = lower.split('.');
    if (parts.length > 2) {
        const parent = parts.slice(1).join('.');
        if (radar[parent]) return radar[parent];
    }

    // 3. Try two levels up
    if (parts.length > 3) {
        const grandParent = parts.slice(2).join('.');
        if (radar[grandParent]) return radar[grandParent];
    }

    return null;
}

/**
 * Generic content-delivery / cloud-hosting domains. Blocklists like EasyPrivacy
 * flag them because SOME trackers ride on them, but countless legitimate sites
 * serve assets from CloudFront or S3 - counting them as trackers drags the WSS
 * down and can turn an otherwise-safe site into a "risky" one that gets PII
 * penalties. They are never trackers themselves.
 */
const GENERIC_CDN_DOMAINS: readonly string[] = ['cloudfront.net', 'amazonaws.com'];

/**
 * Checks if a domain is in any of the privacy blocklists.
 */
export async function isTrackerDomain(domain: string): Promise<boolean> {
    const lower = domain.toLowerCase();

    // Generic CDN / cloud hosts (and any of their subdomains) are never trackers.
    if (GENERIC_CDN_DOMAINS.some(d => lower === d || lower.endsWith('.' + d))) {
        return false;
    }

    const [radar, easyprivacy, disconnect] = await Promise.all([
        getTrackerRadar(),
        getEasyPrivacySet(),
        getDisconnectMap(),
    ]);

    if (radar[lower]) return true;
    if (easyprivacy.has(lower)) return true;
    if (disconnect[lower]) return true;

    // Check parent domain
    const parts = lower.split('.');
    if (parts.length > 2) {
        const parent = parts.slice(1).join('.');
        if (radar[parent] || easyprivacy.has(parent) || disconnect[parent]) return true;
    }

    return false;
}

/**
 * Gets the Disconnect entity (owner company) for a domain.
 * Falls back to the parent domain like getDisconnectCategory does.
 */
export async function getDisconnectEntity(domain: string): Promise<string | null> {
    const map = await getDisconnectMap();
    const lower = domain.toLowerCase();

    const entry = map[lower] || (domain.split('.').length > 2 ? map[domain.split('.').slice(1).join('.').toLowerCase()] : null);
    return entry?.entityName || null;
}

/**
 * Every category Disconnect actually ships, mapped onto our own vocabulary.
 *
 * This used to fall back to the raw lowercased category name, which let values
 * outside the union reach the UI and made the `TrackerDetail['category']` type a
 * lie. The list below is the complete set present in disconnect-services.json,
 * so an unmapped category is now a data change rather than a silent leak.
 */
const DISCONNECT_CATEGORY_MAP: Record<string, TrackerDetail['category']> = {
    'Advertising': 'advertising',
    'Analytics': 'analytics',
    'Anti-fraud': 'anti-fraud',
    'ConsentManagers': 'consent',
    'Content': 'content',
    'Cryptomining': 'cryptomining',
    'Email': 'email',
    'EmailAggressive': 'email',
    'Fingerprinting': 'fingerprinting',
    'FingerprintingGeneral': 'fingerprinting',
    'FingerprintingInvasive': 'fingerprinting',
    'Social': 'social',
};

/**
 * Gets the Disconnect category for a domain, as one of our own category names.
 *
 * Returns 'unknown' rather than the raw string for a category this build does
 * not know, so a database update can never push an arbitrary value into a
 * typed field or into the UI.
 */
export async function getDisconnectCategory(domain: string): Promise<TrackerDetail['category'] | null> {
    const map = await getDisconnectMap();
    const lower = domain.toLowerCase();

    const entry = map[lower] || (domain.split('.').length > 2 ? map[domain.split('.').slice(1).join('.').toLowerCase()] : null);
    if (!entry) return null;

    return DISCONNECT_CATEGORY_MAP[entry.category] || 'unknown';
}

/**
 * Pre-warms all databases by loading them all at once.
 * Call this during extension startup to avoid cold-load delay on first analysis.
 */
export async function preWarmDatabases(): Promise<void> {
    await Promise.all([
        getTrackerRadar(),
        getCookieDB(),
        getEasyPrivacySet(),
        getDisconnectMap(),
    ]);
    logEvent('background', 'debug', 'databases_prewarmed', 'All databases pre-warmed and ready');
}
