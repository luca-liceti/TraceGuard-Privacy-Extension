/**
 * =============================================================================
 * RANKINGS - A ranked view of the analyzed sites, and what pulled scores down
 * =============================================================================
 *
 * The Rankings & Stats page shows one row per analyzed site, the safety band
 * distribution, and the average score per detector. All of that is derived
 * here from the data the extension already stores:
 *
 *   - `siteCache` holds the current analysis for each domain (score, detector
 *     breakdown, visit count, tracker items, last analyzed time).
 *   - `detectorLogs` holds one entry per detector per visit. A finding is a log
 *     entry that `isThreatLog` counts, so the page's "Findings" column matches
 *     the journal every other page reads.
 *   - The footprint report's `handedOver` groups name the personal data types
 *     recorded on each domain.
 *
 * Keeping the math pure means the page renders and the rules can be tested
 * without storage. Every threshold here mirrors `isThreatLog` in risk-utils.ts
 * and the scoring rules in scoring.ts, so a site's badge and its detector rows
 * always agree.
 * =============================================================================
 */

import type { DetectorLogEntry, SiteRiskData } from './types';
import { getSafetyLabel, getSafetyLevel, isThreatLog } from './risk-utils';
import { POLICY_UNRATED_SCORE } from './scoring';
import { canonicalOrganization } from './exposure';

// =============================================================================
// SAFETY BANDS
// =============================================================================

/** The five display bands, from worst to best. Matches getSafetyLevel. */
export type SafetyBand = 'Critical' | 'Poor' | 'Fair' | 'Good' | 'Excellent';

export const SAFETY_BAND_ORDER: SafetyBand[] = ['Critical', 'Poor', 'Fair', 'Good', 'Excellent'];

export const SAFETY_BAND_RANGES: Record<SafetyBand, string> = {
    Critical: '0-19',
    Poor: '20-39',
    Fair: '40-59',
    Good: '60-79',
    Excellent: '80-100',
};

export function bandFor(wss: number): SafetyBand {
    return getSafetyLabel(getSafetyLevel(wss)) as SafetyBand;
}

// =============================================================================
// DETECTORS
// =============================================================================

/**
 * The six detectors that make up the WSS. Fingerprinting has no rows in the
 * detector journal, so its affected count comes from the cached breakdown
 * score instead of recorded findings.
 */
export type RankingDetectorKey =
    | 'tracking'
    | 'cookies'
    | 'inputs'
    | 'fingerprinting'
    | 'reputation'
    | 'policy';

export const RANKING_DETECTOR_KEYS: RankingDetectorKey[] = [
    'tracking',
    'cookies',
    'inputs',
    'fingerprinting',
    'reputation',
    'policy',
];

/** Maps a page detector to the key used in ScoreBreakdown. */
const BREAKDOWN_KEYS: Record<
    RankingDetectorKey,
    'tracking' | 'cookies' | 'input' | 'fingerprinting' | 'reputation' | 'policy'
> = {
    tracking: 'tracking',
    cookies: 'cookies',
    inputs: 'input',
    fingerprinting: 'fingerprinting',
    reputation: 'reputation',
    policy: 'policy',
};

// =============================================================================
// INPUT AND OUTPUT SHAPES
// =============================================================================

export interface RankingSite {
    domain: string;
    /** Website Safety Score, 0-100 (higher is safer). */
    wss: number;
    /** Breakdown score per page detector, or null when the cache entry lacks it. */
    scores: Record<RankingDetectorKey, number | null>;
    /** Epoch milliseconds, or null when the stored value is missing or invalid. */
    lastAnalyzed: number | null;
    visitCount: number | null;
    /** Distinct tracker companies seen on the site, with the detector count as fallback. */
    trackerCount: number;
    /** Recorded detector findings for this domain, using isThreatLog rules. */
    findings: number;
    /** Personal data types recorded on this domain. */
    dataTypes: string[];
}

export interface RankingDetectorStat {
    key: RankingDetectorKey;
    /** Mean detector score across rated sites, or null when nothing is rated. */
    avgScore: number | null;
    /** Sites with a finding for this detector, using isThreatLog rules. */
    affectedSites: number;
    /** Up to two lowest-scoring affected sites, worst first. */
    lowestSites: { domain: string; score: number }[];
}

export interface RankingBandStat {
    band: SafetyBand;
    range: string;
    count: number;
    pct: number;
}

export interface RankingSummary {
    sitesAnalyzed: number;
    belowThreshold: number;
    findings: number;
    sitesWithData: number;
}

export type SiteSortKey = 'site' | 'score' | 'findings' | 'trackers' | 'lastAnalyzed' | RankingDetectorKey;
export type SortDir = 'asc' | 'desc';

export interface SiteSortState {
    key: SiteSortKey;
    dir: SortDir;
}

export interface BuildRankingSitesInput {
    siteCache: Record<string, SiteRiskData>;
    logs: DetectorLogEntry[];
    /** Personal data types per domain, from the footprint report. */
    dataTypesByDomain?: Map<string, string[]>;
}

// =============================================================================
// VALUE HELPERS
// =============================================================================

/** Clamp a detector score to a whole number in 0-100, or null when unusable. */
function scoreValue(value: unknown): number | null {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Turn `lastAnalyzed` (epoch milliseconds or an ISO string on older entries)
 * into a timestamp, or null when there is nothing usable to sort or show.
 */
function timestampValue(value: number | string | null | undefined): number | null {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = new Date(value).getTime();
        return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
}

/**
 * Distinct tracker companies seen on one cached site.
 *
 * Organizations are canonicalized the same way as the footprint ledger, so
 * "Google LLC" and "Google" count once. When the entry predates enrichment the
 * tracking detector's own count is used instead of reporting zero; that count
 * is tracker domains rather than companies, which is why the table column is
 * labelled "Trackers" and the summary's company total comes from the report.
 */
export function countTrackersOnSite(site: SiteRiskData | undefined): number {
    if (!site) return 0;

    const items = site.enrichedDetails?.trackers?.items;
    if (Array.isArray(items) && items.length > 0) {
        const organizations = new Set<string>();
        for (const item of items) {
            const organization = canonicalOrganization(item?.organization);
            if (organization) organizations.add(organization);
        }
        if (organizations.size > 0) return organizations.size;
    }

    const count = site.detectionDetails?.tracking?.count;
    return typeof count === 'number' && Number.isFinite(count) && count > 0
        ? Math.round(count)
        : 0;
}

/** Count recorded findings per domain. Only entries isThreatLog accepts count. */
export function countFindingsByDomain(logs: DetectorLogEntry[]): Map<string, number> {
    const counts = new Map<string, number>();
    for (const log of logs) {
        if (log.detector === 'permissions' || !isThreatLog(log)) continue;
        counts.set(log.domain, (counts.get(log.domain) ?? 0) + 1);
    }
    return counts;
}

/** The shape of one footprint report group: a field type and the sites holding it. */
export interface DataTypeGroup {
    fieldType: string;
    sites: { domain: string }[];
}

/**
 * Collapse the footprint report's field-type groups into one list per domain.
 * Field types keep the report's order and are never repeated for a domain.
 */
export function groupDataTypesByDomain(groups: DataTypeGroup[]): Map<string, string[]> {
    const byDomain = new Map<string, string[]>();
    for (const group of groups) {
        for (const site of group.sites) {
            const types = byDomain.get(site.domain) ?? [];
            if (!types.includes(group.fieldType)) types.push(group.fieldType);
            byDomain.set(site.domain, types);
        }
    }
    return byDomain;
}

// =============================================================================
// BUILD THE RANKING
// =============================================================================

export function buildRankingSites({
    siteCache,
    logs,
    dataTypesByDomain,
}: BuildRankingSitesInput): RankingSite[] {
    const findingsByDomain = countFindingsByDomain(logs);

    return Object.entries(siteCache).map(([domain, data]) => {
        const breakdown = data?.breakdown;
        const scores = {} as Record<RankingDetectorKey, number | null>;
        for (const detector of RANKING_DETECTOR_KEYS) {
            scores[detector] = scoreValue(breakdown?.[BREAKDOWN_KEYS[detector]]);
        }

        const rawWss = scoreValue(data?.wss) ?? 0;
        const rawVisits = data?.visitCount;

        return {
            domain,
            wss: rawWss,
            scores,
            lastAnalyzed: timestampValue(data?.lastAnalyzed),
            visitCount: typeof rawVisits === 'number' && Number.isFinite(rawVisits)
                ? Math.max(0, Math.round(rawVisits))
                : null,
            trackerCount: countTrackersOnSite(data),
            findings: findingsByDomain.get(domain) ?? 0,
            dataTypes: dataTypesByDomain?.get(domain) ?? [],
        };
    });
}

/**
 * True when a detector flags the site. The thresholds mirror `isThreatLog`:
 * reputation and tracking are clean only at 100, cookies and inputs are
 * findings below 80, and policy is a finding below 80 except the neutral 50
 * ("link found, no rating"). Fingerprinting scores 100 only when no technique
 * was detected, so any score below 100 means an attempt was recorded.
 */
export function isDetectorFinding(site: RankingSite, key: RankingDetectorKey): boolean {
    const score = site.scores[key];
    if (score === null) return false;
    switch (key) {
        case 'tracking':
        case 'fingerprinting':
        case 'reputation':
            return score < 100;
        case 'cookies':
        case 'inputs':
            return score < 80;
        case 'policy':
            return score < 80 && score !== POLICY_UNRATED_SCORE;
    }
}

/**
 * The score a site shows for one driver, or null when that driver has no
 * usable value. An unrated privacy policy (50) is a sentinel, not a score, so
 * it is left out of the policy filter and sort the same way it is left out of
 * the policy average and the site score.
 */
export function driverScoreForSite(site: RankingSite, key: RankingDetectorKey): number | null {
    const score = site.scores[key];
    if (score === null) return null;
    if (key === 'policy' && score === POLICY_UNRATED_SCORE) return null;
    return score;
}

/** True when a string is one of the six score drivers. */
export function isRankingDetectorKey(value: string): value is RankingDetectorKey {
    return (RANKING_DETECTOR_KEYS as string[]).includes(value);
}

export function buildDetectorStats(sites: RankingSite[]): RankingDetectorStat[] {
    return RANKING_DETECTOR_KEYS.map(key => {
        // The policy average leaves out unrated policies (50), the same way the
        // score does. Averaging 50 in would read as a middling policy.
        const rated: number[] = [];
        for (const site of sites) {
            const score = driverScoreForSite(site, key);
            if (score === null) continue;
            rated.push(score);
        }
        const avgScore = rated.length > 0
            ? Math.round(rated.reduce((sum, score) => sum + score, 0) / rated.length)
            : null;

        const affected = sites.filter(site => isDetectorFinding(site, key));
        const lowestSites = affected
            .map(site => ({ domain: site.domain, score: site.scores[key] as number }))
            .sort((a, b) => a.score - b.score || a.domain.localeCompare(b.domain))
            .slice(0, 2);

        return {
            key,
            avgScore,
            affectedSites: affected.length,
            lowestSites,
        };
    });
}

export function buildBandDistribution(sites: RankingSite[]): RankingBandStat[] {
    const total = sites.length;
    return SAFETY_BAND_ORDER.map(band => {
        const count = sites.filter(site => bandFor(site.wss) === band).length;
        return {
            band,
            range: SAFETY_BAND_RANGES[band],
            count,
            pct: total > 0 ? Math.round((count / total) * 100) : 0,
        };
    });
}

export function summarizeRankings(sites: RankingSite[], threshold: number): RankingSummary {
    return {
        sitesAnalyzed: sites.length,
        belowThreshold: sites.filter(site => site.wss < threshold).length,
        findings: sites.reduce((sum, site) => sum + site.findings, 0),
        sitesWithData: sites.filter(site => site.dataTypes.length > 0).length,
    };
}

// =============================================================================
// SORTING
// =============================================================================

export function sortRankingSites(sites: RankingSite[], sort: SiteSortState): RankingSite[] {
    const direction = sort.dir === 'asc' ? 1 : -1;
    return [...sites].sort((a, b) => {
        switch (sort.key) {
            case 'site':
                return a.domain.localeCompare(b.domain) * direction;
            case 'score':
                return (a.wss - b.wss) * direction || a.domain.localeCompare(b.domain);
            case 'findings':
                return (a.findings - b.findings) * direction || a.domain.localeCompare(b.domain);
            case 'trackers':
                return (a.trackerCount - b.trackerCount) * direction || a.domain.localeCompare(b.domain);
            case 'lastAnalyzed': {
                // A site with no recorded analysis always sorts last, in either
                // direction, so a missing date never reads as the oldest.
                if (a.lastAnalyzed === null && b.lastAnalyzed === null) return a.domain.localeCompare(b.domain);
                if (a.lastAnalyzed === null) return 1;
                if (b.lastAnalyzed === null) return -1;
                return (a.lastAnalyzed - b.lastAnalyzed) * direction || a.domain.localeCompare(b.domain);
            }
            case 'tracking':
            case 'cookies':
            case 'inputs':
            case 'fingerprinting':
            case 'reputation':
            case 'policy': {
                // Missing scores and unrated policies sort last in both
                // directions, so they never read as the best or worst score.
                const aScore = driverScoreForSite(a, sort.key);
                const bScore = driverScoreForSite(b, sort.key);
                if (aScore === null && bScore === null) return a.domain.localeCompare(b.domain);
                if (aScore === null) return 1;
                if (bScore === null) return -1;
                return (aScore - bScore) * direction || a.domain.localeCompare(b.domain);
            }
        }
    });
}
