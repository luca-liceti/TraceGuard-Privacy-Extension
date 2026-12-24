/**
 * =============================================================================
 * FOOTPRINT LEDGER - Aggregating What You Have Handed Over, and to Whom
 * =============================================================================
 *
 * WHAT THIS FILE DOES:
 * Turns three things the extension already stores into two plain-language lists
 * about the user's own footprint, rather than about the websites themselves:
 *
 *   1. "What you handed over" - for each kind of personal data (email, password,
 *      card...), which domains hold it, when it was first and last seen, and
 *      whether the entry is SURPRISING.
 *   2. "Who has seen you" - which tracker organizations (parent companies from
 *      DuckDuckGo Tracker Radar) appeared across the sites you visited, ranked by
 *      how many of your sites each one covered.
 *
 * WHY IT IS A PURE FUNCTION:
 * No `chrome.*` calls, no React, no I/O. Everything comes in as arguments and
 * goes out as a plain object, so the whole aggregation is unit-testable and
 * deterministic. The hook in `useStorage.ts` is responsible for reading and
 * decrypting the underlying storage; the page is responsible for rendering.
 *
 * INPUTS (all already stored and encrypted elsewhere):
 *   - `crossSiteExposure` - `{ [fieldType]: string[] }`, field type to domains.
 *   - `piiDetections`     - `PIIDetectionEvent[]` (capped at 100 by the
 *                           background worker), used for timestamps and for the
 *                           site's safety score at the moment of entry.
 *   - `siteCache`         - `Record<domain, SiteRiskData>`, used for visit counts
 *                           and for the enriched tracker organizations.
 *
 * IMPORTANT: nothing here is a judgement about whether a site is "bad". It is a
 * record of what the user did. The `surprising` flag only highlights entries the
 * user is most likely to have forgotten; every flag carries a human-readable
 * reason so the UI can explain it and the user can judge it.
 * =============================================================================
 */

import type { CrossSiteExposure, PIIDetectionEvent, SiteClosureMap, SiteRiskData } from './types';
import { SAFE_WSS_THRESHOLD } from './pii';
import { siteGradesFor } from './scoring';

// =============================================================================
// TUNING CONSTANTS
// These decide what counts as "surprising". They are deliberately conservative:
// flagging something the user knowingly did is noise, and noise makes the whole
// list ignorable. Keep them explainable and keep them in one place.
// =============================================================================

/** A domain visited once is more likely to have been forgotten than a daily one. */
export const SINGLE_VISIT_THRESHOLD = 1;

/** Not visited (or analysed) in this many days reads as "forgotten". */
export const DORMANT_DAYS = 180;

/** Below this WSS at the moment of entry, the handover is flagged as low-trust. */
export const LOW_TRUST_WSS = 50;

/** How many watchers to surface. The long tail is not informative. */
export const MAX_WATCHERS = 25;

/**
 * How many sites may be recorded per data type in crossSiteExposure.
 *
 * It is the only collection with no natural limit: the journal is capped at 100
 * entries and the site cache is keyed by domain, but the exposure map grows with
 * every new site that receives a data type, for as long as the extension is
 * installed. The cap is generous, so it only ever trims pathological growth, and
 * entries are appended in the order they happened, so the oldest go first.
 */
export const MAX_EXPOSURE_DOMAINS_PER_TYPE = 500;

/** Trims a domain list to the cap, dropping the oldest entries. */
export function trimExposureDomains(domains: string[]): string[] {
    return domains.length > MAX_EXPOSURE_DOMAINS_PER_TYPE
        ? domains.slice(-MAX_EXPOSURE_DOMAINS_PER_TYPE)
        : domains;
}

// =============================================================================
// OUTPUT TYPES
// Derived, not stored - these never touch chrome.storage.
// =============================================================================

/** Why a particular handover was flagged as surprising. */
export type SurpriseReason =
    | 'single-visit'        // the site was visited only once
    | 'dormant'             // no visit recorded in a long time
    | 'low-trust'           // data was entered while the site scored poorly
    | 'not-recently-visited'; // no current site-cache entry at all

/** One domain that received one kind of personal data. */
export interface ExposureSite {
    domain: string;
    /** First time we recorded an entry of this data type here, or null if unknown. */
    firstSeen: number | null;
    /** Most recent entry of this data type here, or null if unknown. */
    lastSeen: number | null;
    /** Visits recorded in the site cache; 0 when the domain is no longer cached. */
    visitCount: number;
    /** Site safety score from the cache, or null when the domain is not cached. */
    wss: number | null;
    /** True when at least one reason applies. */
    surprising: boolean;
    /** Every reason that applies, so the UI can explain the flag. */
    reasons: SurpriseReason[];
}

/** All the domains holding one kind of personal data. */
export interface HandoverGroup {
    fieldType: string;
    sites: ExposureSite[];
    siteCount: number;
    surprisingCount: number;
}

/** One tracker organization, and how much of the user's browsing it covered. */
export interface Watcher {
    organization: string;
    /** How many distinct sites you visited loaded this organization's trackers. */
    siteCount: number;
    /** Total tracker resources observed from this organization. */
    trackerCount: number;
    /** Tracker categories seen for this organization, sorted. */
    categories: string[];
    /** The domains it was seen on, sorted. */
    domains: string[];
}

/** A site whose handovers were cleared after the user marked it done. */
export interface ClosedSiteRecord {
    domain: string;
    fields: string[];
    lastSeen: number | null;
    closedAt: number;
}

/** The complete ledger. */
export interface ExposureReport {
    handedOver: HandoverGroup[];
    /** Sites marked done with no open handover after the closure mark. */
    closedSites: ClosedSiteRecord[];
    watchers: Watcher[];
    totals: {
        /** Distinct kinds of personal data recorded. */
        fieldTypes: number;
        /** Distinct domains that hold at least one kind of data. */
        domains: number;
        /** Distinct tracker organizations seen. */
        organizations: number;
        /** Entries flagged as surprising across all groups. */
        surprising: number;
        /** Sites with a cached analysis - the denominator for "how much of your browsing". */
        sitesVisited: number;
        /**
         * Share of handovers (field type on a site) that happened on a site we
         * could vouch for: a site scoring at or above SAFE_WSS_THRESHOLD, or an
         * entry the gate exempted as expected use. Context, not a score: it
         * reports where the data went, it does not claim the user earned it.
         * Null when nothing has been handed over yet.
         */
        highTrustShare: number | null;
    };
    /** False when there is nothing to show yet (fresh install). */
    hasData: boolean;
}

export interface BuildExposureReportInput {
    exposure?: CrossSiteExposure | null;
    piiEvents?: PIIDetectionEvent[] | null;
    siteCache?: Record<string, SiteRiskData> | null;
    closures?: SiteClosureMap | null;
    /** Injectable clock, for deterministic tests. Defaults to Date.now(). */
    now?: number;
}

/** True when a closure mark clears a handover last seen at `lastSeen`. */
export function handoverClearedByClosure(
    closedAt: number | undefined,
    lastSeen: number | null | undefined,
): boolean {
    if (typeof closedAt !== 'number') return false;
    // Same boundary as lib/ups.ts: an entry at the exact closure millisecond is
    // a new handover after the mark, not part of the cleared history.
    return typeof lastSeen !== 'number' || lastSeen < closedAt;
}

/** True when a closure mark clears a personal-info event. */
export function eventClearedByClosure(
    site: string,
    timestamp: number | null | undefined,
    closures: SiteClosureMap | null | undefined,
): boolean {
    const closedAt = closures?.[site]?.closedAt;
    return typeof closedAt === 'number'
        && (typeof timestamp !== 'number' || timestamp < closedAt);
}

/**
 * The exposure map with handovers cleared by a closure mark removed. Used where
 * only open handovers matter, such as the Traffic tab.
 */
export function openExposureFor(
    exposure: CrossSiteExposure | null | undefined,
    piiEvents: readonly PIIDetectionEvent[] | null | undefined,
    closures: SiteClosureMap | null | undefined,
): CrossSiteExposure {
    if (!closures || Object.keys(closures).length === 0) return exposure ?? {};
    const lastEvent = new Map<string, number>();
    for (const event of piiEvents ?? []) {
        if (!event || typeof event.site !== 'string' || typeof event.fieldType !== 'string') continue;
        if (typeof event.timestamp !== 'number') continue;
        const key = `${event.fieldType}\u0000${event.site}`;
        lastEvent.set(key, Math.max(lastEvent.get(key) ?? -Infinity, event.timestamp));
    }
    const open: CrossSiteExposure = {};
    for (const [fieldType, domains] of Object.entries(exposure ?? {})) {
        if (!Array.isArray(domains)) continue;
        const kept = domains.filter((domain) => {
            if (typeof domain !== 'string' || domain.length === 0) return false;
            const lastSeen = lastEvent.get(`${fieldType}\u0000${domain}`) ?? null;
            return !handoverClearedByClosure(closures[domain]?.closedAt, lastSeen);
        });
        if (kept.length > 0) open[fieldType] = kept;
    }
    return open;
}

/** One site that holds personal data, with everything the ledger knows about it. */
export interface SiteLedgerEntry {
    domain: string;
    /** When the user marked this site done and no new handover was recorded after. */
    closedAt?: number | null;
    /** Field types cleared by the closure mark. Shown as history, not as open holdings. */
    clearedFields?: string[];
    /** Site safety score from the cache, or null when the domain is not cached. */
    wss: number | null;
    /** Safe from scams grade, or null when the domain has no breakdown. */
    safetyGrade?: number | null;
    /** Respects your data grade, or null when the domain has no breakdown. */
    dataGrade?: number | null;
    /** Visits recorded in the site cache; 0 when the domain is no longer cached. */
    visitCount: number;
    /** Most recent entry of any data type here, or null if unknown. */
    lastSeen: number | null;
    /** Every kind of data recorded here, in the report's group order. */
    fields: string[];
    /** Every reason that applies to any handover here, de-duplicated. */
    reasons: SurpriseReason[];
    /** True when at least one reason applies. */
    surprising: boolean;
    /** Distinct tracker organizations seen on this site in the site cache. */
    trackerCount: number;
}

export interface BuildSiteLedgerInput {
    report: ExposureReport;
    siteCache?: Record<string, SiteRiskData> | null;
    closures?: SiteClosureMap | null;
}

// =============================================================================
// HELPERS
// =============================================================================

const DAY_MS = 24 * 60 * 60 * 1000;

/** Last known activity for a cached site, preferring the real visit time. */
function lastActivityOf(site: SiteRiskData | undefined): number | null {
    if (!site) return null;
    const raw = site.lastVisit ?? site.lastAnalyzed;
    if (typeof raw === 'number') return raw;
    if (typeof raw === 'string') {
        const parsed = new Date(raw).getTime();
        return Number.isNaN(parsed) ? null : parsed;
    }
    return null;
}

/**
 * Decide whether a single handover is likely to be forgotten, and why.
 * Every branch is a rule a user could be shown in a sentence.
 */
function judge(
    domain: string,
    site: SiteRiskData | undefined,
    minWssAtEntry: number | null,
    now: number
): SurpriseReason[] {
    const reasons: SurpriseReason[] = [];

    if (!site) {
        // Nothing in the cache: we have no record of visiting it recently, which
        // is exactly the "wait, that site still has my email?" case.
        reasons.push('not-recently-visited');
    } else {
        if (typeof site.visitCount === 'number' && site.visitCount <= SINGLE_VISIT_THRESHOLD) {
            reasons.push('single-visit');
        }
        const last = lastActivityOf(site);
        if (last !== null && now - last >= DORMANT_DAYS * DAY_MS) {
            reasons.push('dormant');
        }
    }

    // The score at the moment of entry is the more honest signal when we have it;
    // the cached score is the fallback.
    const score = minWssAtEntry ?? site?.wss;
    if (typeof score === 'number' && score < LOW_TRUST_WSS) {
        reasons.push('low-trust');
    }

    return reasons;
}

// =============================================================================
// ORGANIZATION NORMALIZATION
// The tracker databases report one company under several names - "Google" and
// "Google LLC", "Meta" and "Meta Platforms, Inc.". Left alone, a single company
// splits into several rows and the "on N of your sites" count comes out too low,
// which is the one number this list exists to show.
//
// This is best-effort and deliberately conservative: an alias table for the
// companies that actually appear, plus trailing legal-suffix stripping for the
// rest. Unknown names are left alone rather than re-cased, because brands like
// "LiveRamp" and "OneTrust" would be mangled by naive title-casing.
// =============================================================================

/** Keyed by lower-cased, whitespace-collapsed name. */
const ORG_ALIASES: Record<string, string> = {
    'google': 'Google',
    'google llc': 'Google',
    'google inc': 'Google',
    'google ireland limited': 'Google',
    'meta': 'Meta',
    'meta platforms': 'Meta',
    'meta platforms, inc.': 'Meta',
    'meta platforms inc': 'Meta',
    'facebook': 'Meta',
    'facebook inc': 'Meta',
    'amazon': 'Amazon',
    'amazon.com': 'Amazon',
    'amazon.com, inc.': 'Amazon',
    'amazon technologies': 'Amazon',
    'cloudflare': 'Cloudflare',
    'cloudflare, inc.': 'Cloudflare',
    'reddit': 'Reddit',
    'liveramp': 'LiveRamp',
    'liveramp, inc.': 'LiveRamp',
    'onetrust': 'OneTrust',
    'onetrust, llc': 'OneTrust',
    'the trade desk': 'The Trade Desk',
    'the trade desk, inc.': 'The Trade Desk',
};

const LEGAL_SUFFIXES = [
    'incorporated', 'corporation', 'company', 'limited', 'holdings',
    'inc', 'llc', 'ltd', 'corp', 'gmbh', 'plc', 'spa', 'pte', 'ag', 'oy', 'ab',
];

// Only strips a suffix preceded by a comma or whitespace, so single-word brand
// names that merely end in the same letters ("Grab" vs " AG") are left intact.
const LEGAL_SUFFIX_PATTERN = new RegExp(
    `[,\\s]+(${LEGAL_SUFFIXES.map(s => s.replace(/\./g, '\\.')).join('|')})\\.?$`,
    'i'
);

function orgKey(raw: string): string {
    return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

function stripLegalSuffix(name: string): string {
    let current = name.trim();
    for (let i = 0; i < 3; i++) {
        const next = current.replace(LEGAL_SUFFIX_PATTERN, '').trim();
        if (!next || next === current) break;
        current = next;
    }
    return current;
}

/**
 * Collapse the several names one company is reported under into one label.
 * Returns an empty string for missing input.
 */
export function canonicalOrganization(raw: string | null | undefined): string {
    if (!raw) return '';
    const direct = ORG_ALIASES[orgKey(raw)];
    if (direct) return direct;

    const stripped = stripLegalSuffix(raw);
    if (!stripped) return raw.trim();
    return ORG_ALIASES[orgKey(stripped)] ?? stripped;
}

// =============================================================================
// CATEGORY LABELS
// The enriched tracker data carries the databases' own category names
// ("FingerprintingGeneral", "ConsentManagers"). They are readable enough for a
// log but not for a badge, and not translatable. Map them onto a small, known
// set of labels; anything unrecognised falls back to a spaced, capitalised form
// of whatever arrived.
// =============================================================================

const CATEGORY_LABELS: Record<string, string> = {
    ad: 'Advertising',
    ads: 'Advertising',
    advertising: 'Advertising',
    analytics: 'Analytics',
    social: 'Social',
    content: 'Content',
    cdn: 'CDN',
    fingerprinting: 'Fingerprinting',
    fingerprintinggeneral: 'Fingerprinting',
    consent: 'Consent managers',
    consentmanager: 'Consent managers',
    consentmanagers: 'Consent managers',
    cryptomining: 'Cryptomining',
    email: 'Email',
    emailaggressive: 'Email',
    antifraud: 'Anti-fraud',
    marketing: 'Advertising',
    functional: 'Functional',
    sso: 'Single sign-on',
    unknown: 'Unknown',
};

/** Human-readable, translatable label for a raw tracker category. */
export function categoryLabelKey(raw: string | null | undefined): string {
    if (!raw) return 'Unknown';
    const key = raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (CATEGORY_LABELS[key]) return CATEGORY_LABELS[key];

    // "SomeNewCategory" -> "Some new category".
    const spaced = raw.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
    if (!spaced) return 'Unknown';
    return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

// =============================================================================
// MAIN
// =============================================================================

/**
 * Build the footprint ledger from already-stored data.
 *
 * Pure and deterministic: the same inputs and the same `now` always produce the
 * same report.
 */
export function buildExposureReport(input: BuildExposureReportInput): ExposureReport {
    const exposure = input.exposure ?? {};
    const piiEvents = input.piiEvents ?? [];
    const siteCache = input.siteCache ?? {};
    const closures = input.closures ?? {};
    const now = input.now ?? Date.now();

    // -------------------------------------------------------------------------
    // Index the PII events by field type + domain, for dates and entry-time score
    // -------------------------------------------------------------------------
    const eventsByHandover = new Map<string, { first: number; last: number; minWss: number | null; exemptAny: boolean }>();

    for (const event of piiEvents) {
        if (!event || typeof event.site !== 'string' || typeof event.fieldType !== 'string') continue;
        if (typeof event.timestamp !== 'number') continue;

        const key = `${event.fieldType}\u0000${event.site}`;
        const existing = eventsByHandover.get(key);
        // `exempt` is written by the journal but is not on the public event type.
        const wasExempt = (event as { exempt?: boolean }).exempt === true;

        if (!existing) {
            eventsByHandover.set(key, {
                first: event.timestamp,
                last: event.timestamp,
                minWss: typeof event.siteWSS === 'number' ? event.siteWSS : null,
                exemptAny: wasExempt,
            });
        } else {
            existing.first = Math.min(existing.first, event.timestamp);
            existing.last = Math.max(existing.last, event.timestamp);
            existing.exemptAny = existing.exemptAny || wasExempt;
            if (typeof event.siteWSS === 'number') {
                existing.minWss = existing.minWss === null
                    ? event.siteWSS
                    : Math.min(existing.minWss, event.siteWSS);
            }
        }
    }

    // -------------------------------------------------------------------------
    // "What you handed over"
    // -------------------------------------------------------------------------
    const handedOver: HandoverGroup[] = [];
    const allDomains = new Set<string>();
    const clearedByDomain = new Map<string, { fields: string[]; lastSeen: number | null; closedAt: number }>();
    let totalSurprising = 0;
    let handoversJudged = 0;
    let handoversHighTrust = 0;

    for (const [fieldType, rawDomains] of Object.entries(exposure)) {
        if (!Array.isArray(rawDomains)) continue;

        const sites: ExposureSite[] = [];
        const seen = new Set<string>();

        for (const domain of rawDomains) {
            if (typeof domain !== 'string' || domain.length === 0) continue;
            if (seen.has(domain)) continue;
            seen.add(domain);

            const site = siteCache[domain];
            const timing = eventsByHandover.get(`${fieldType}\u0000${domain}`);
            const closedAt = closures[domain]?.closedAt;
            if (handoverClearedByClosure(closedAt, timing?.last)) {
                const cleared = clearedByDomain.get(domain) ?? { fields: [], lastSeen: null, closedAt: closedAt as number };
                cleared.fields.push(fieldType);
                if (typeof timing?.last === 'number') {
                    cleared.lastSeen = cleared.lastSeen === null ? timing.last : Math.max(cleared.lastSeen, timing.last);
                }
                clearedByDomain.set(domain, cleared);
                continue;
            }
            allDomains.add(domain);
            const reasons = judge(domain, site, timing?.minWss ?? null, now);

            // A handover went to a trusted place when the gate exempted it or
            // every entry happened on a site scoring at or above the safe
            // threshold. Counted per handover, not per site.
            const highTrust = timing?.exemptAny === true
                || (typeof timing?.minWss === 'number' && timing.minWss >= SAFE_WSS_THRESHOLD);
            handoversJudged += 1;
            if (highTrust) handoversHighTrust += 1;

            sites.push({
                domain,
                firstSeen: timing?.first ?? null,
                lastSeen: timing?.last ?? null,
                visitCount: typeof site?.visitCount === 'number' ? site.visitCount : 0,
                wss: typeof site?.wss === 'number' ? site.wss : null,
                surprising: reasons.length > 0,
                reasons,
            });
        }

        if (sites.length === 0) continue;

        // Surprising first (that is the finding), then most recently seen.
        sites.sort((a, b) => {
            if (a.surprising !== b.surprising) return a.surprising ? -1 : 1;
            const aLast = a.lastSeen ?? -1;
            const bLast = b.lastSeen ?? -1;
            if (aLast !== bLast) return bLast - aLast;
            return a.domain.localeCompare(b.domain);
        });

        const surprisingCount = sites.filter(s => s.surprising).length;
        totalSurprising += surprisingCount;

        handedOver.push({
            fieldType,
            sites,
            siteCount: sites.length,
            surprisingCount,
        });
    }

    // The group with the most findings leads; ties by breadth.
    handedOver.sort((a, b) => {
        if (a.surprisingCount !== b.surprisingCount) return b.surprisingCount - a.surprisingCount;
        if (a.siteCount !== b.siteCount) return b.siteCount - a.siteCount;
        return a.fieldType.localeCompare(b.fieldType);
    });

    const closedSites: ClosedSiteRecord[] = [...clearedByDomain.entries()]
        .filter(([domain]) => !allDomains.has(domain))
        .map(([domain, cleared]) => ({
            domain,
            fields: [...new Set(cleared.fields)].sort(),
            lastSeen: cleared.lastSeen,
            closedAt: cleared.closedAt,
        }))
        .sort((a, b) => (b.lastSeen ?? -1) - (a.lastSeen ?? -1) || a.domain.localeCompare(b.domain));

    // -------------------------------------------------------------------------
    // "Who has seen you"
    // Aggregated from the enriched tracker items. One site counts once per
    // organization, so `siteCount` means "how many of your sites loaded them".
    // -------------------------------------------------------------------------
    const watcherMap = new Map<string, { sites: Set<string>; trackerCount: number; categories: Set<string> }>();

    for (const [domain, site] of Object.entries(siteCache)) {
        const items = site?.enrichedDetails?.trackers?.items;
        if (!items || items.length === 0) continue;

        // Collapse repeated hits from the same organization on one page.
        const perSite = new Map<string, { count: number; categories: Set<string> }>();

        for (const item of items) {
            const organization = canonicalOrganization(item?.organization);
            if (!organization) continue;

            const entry = perSite.get(organization) ?? { count: 0, categories: new Set<string>() };
            entry.count += 1;
            if (item.category) entry.categories.add(item.category);
            perSite.set(organization, entry);
        }

        for (const [organization, entry] of perSite) {
            const watcher = watcherMap.get(organization) ?? {
                sites: new Set<string>(),
                trackerCount: 0,
                categories: new Set<string>(),
            };
            watcher.sites.add(domain);
            watcher.trackerCount += entry.count;
            for (const category of entry.categories) watcher.categories.add(category);
            watcherMap.set(organization, watcher);
        }
    }

    const watchers: Watcher[] = [...watcherMap.entries()]
        .map(([organization, data]) => ({
            organization,
            siteCount: data.sites.size,
            trackerCount: data.trackerCount,
            categories: [...data.categories].sort(),
            domains: [...data.sites].sort(),
        }))
        // Breadth first: "on 34 of your sites" is the meaningful fact, not volume.
        .sort((a, b) => {
            if (a.siteCount !== b.siteCount) return b.siteCount - a.siteCount;
            if (a.trackerCount !== b.trackerCount) return b.trackerCount - a.trackerCount;
            return a.organization.localeCompare(b.organization);
        })
        .slice(0, MAX_WATCHERS);

    return {
        handedOver,
        closedSites,
        watchers,
        totals: {
            fieldTypes: handedOver.length,
            domains: allDomains.size,
            organizations: watcherMap.size,
            surprising: totalSurprising,
            sitesVisited: Object.keys(siteCache).length,
            highTrustShare: handoversJudged === 0
                ? null
                : Math.round((handoversHighTrust / handoversJudged) * 100),
        },
        hasData: handedOver.length > 0 || closedSites.length > 0 || watchers.length > 0,
    };
}

// =============================================================================
// SITE-FIRST LEDGER
// The report groups handovers by data type, so one site can appear in several
// groups. The table on Your Footprint needs one row per site: every field type
// it holds, the union of its flags, and how many distinct tracker companies
// were seen there.
// =============================================================================

/** Count distinct tracker organizations seen on one cached site. */
function countSiteTrackers(site: SiteRiskData | undefined): number {
    const items = site?.enrichedDetails?.trackers?.items;
    if (!Array.isArray(items) || items.length === 0) return 0;

    const organizations = new Set<string>();
    for (const item of items) {
        const organization = canonicalOrganization(item?.organization);
        if (organization) organizations.add(organization);
    }
    return organizations.size;
}

/**
 * Collapse the per-field handover groups into one row per site.
 *
 * Tracker counts come from the site cache rather than `report.watchers`,
 * because the watcher list is capped at MAX_WATCHERS and would silently drop
 * companies from a site's count. Sites are ordered surprising first, then most
 * recently seen, then by domain; the page applies its own sort on top.
 */
export function buildSiteLedger({ report, siteCache, closures }: BuildSiteLedgerInput): SiteLedgerEntry[] {
    const byDomain = new Map<string, SiteLedgerEntry>();

    for (const group of report.handedOver) {
        for (const site of group.sites) {
            let entry = byDomain.get(site.domain);
            if (!entry) {
                entry = {
                    domain: site.domain,
                    closedAt: null,
                    clearedFields: [],
                    wss: null,
                    safetyGrade: null,
                    dataGrade: null,
                    visitCount: 0,
                    lastSeen: null,
                    fields: [],
                    reasons: [],
                    surprising: false,
                    trackerCount: 0,
                };
                byDomain.set(site.domain, entry);
            }

            entry.fields.push(group.fieldType);

            if (entry.wss === null && typeof site.wss === 'number') entry.wss = site.wss;
            if (typeof site.visitCount === 'number' && Number.isFinite(site.visitCount)) {
                entry.visitCount = Math.max(entry.visitCount, site.visitCount);
            }
            if (typeof site.lastSeen === 'number' && Number.isFinite(site.lastSeen)) {
                entry.lastSeen = entry.lastSeen === null ? site.lastSeen : Math.max(entry.lastSeen, site.lastSeen);
            }
            for (const reason of site.reasons) {
                if (!entry.reasons.includes(reason)) entry.reasons.push(reason);
            }
        }
    }

    // Keep sites that were marked done (and have no open handover since) as
    // historical rows, so the user can see the change and undo the mark.
    for (const closed of report.closedSites ?? []) {
        if (byDomain.has(closed.domain)) continue;
        const site = siteCache?.[closed.domain];
        const entry: SiteLedgerEntry = {
            domain: closed.domain,
            closedAt: closed.closedAt ?? closures?.[closed.domain]?.closedAt ?? null,
            clearedFields: [...closed.fields],
            wss: typeof site?.wss === 'number' ? site.wss : null,
            safetyGrade: null,
            dataGrade: null,
            visitCount: typeof site?.visitCount === 'number' && Number.isFinite(site.visitCount) ? site.visitCount : 0,
            lastSeen: closed.lastSeen,
            fields: [],
            reasons: [],
            surprising: false,
            trackerCount: countSiteTrackers(site),
        };
        const grades = siteGradesFor(site);
        entry.safetyGrade = grades.safety;
        entry.dataGrade = grades.data;
        byDomain.set(closed.domain, entry);
    }

    const entries = [...byDomain.values()];
    for (const entry of entries) {
        if (!entry.closedAt) entry.surprising = entry.reasons.length > 0;
        entry.trackerCount = countSiteTrackers(siteCache?.[entry.domain]);
        const grades = siteGradesFor(siteCache?.[entry.domain]);
        entry.safetyGrade = grades.safety;
        entry.dataGrade = grades.data;
    }

    entries.sort((a, b) => {
        const aClosed = Boolean(a.closedAt);
        const bClosed = Boolean(b.closedAt);
        if (aClosed !== bClosed) return aClosed ? 1 : -1;
        if (a.surprising !== b.surprising) return a.surprising ? -1 : 1;
        const aLast = a.lastSeen ?? -1;
        const bLast = b.lastSeen ?? -1;
        if (aLast !== bLast) return bLast - aLast;
        return a.domain.localeCompare(b.domain);
    });

    return entries;
}
