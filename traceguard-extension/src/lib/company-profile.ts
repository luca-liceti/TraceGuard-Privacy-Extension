/**
 * =============================================================================
 * COMPANY PROFILE - one tracker company, and everything it touched
 * =============================================================================
 *
 * The tracker table names a company and a count. That is enough to notice a
 * company, not enough to decide what to do about it. This module turns the same
 * stored records into one profile:
 *
 *   - which of your sites loaded its code;
 *   - which tracker domains, cookies, and fingerprinting techniques it used;
 *   - which kinds of personal data you entered on those sites;
 *   - how safe each of those sites is now.
 *
 * Pure and deterministic, like `buildExposureReport`. The page owns the sheet
 * and the storage hooks; this file owns the aggregation.
 * =============================================================================
 */

import type { ExposureReport } from './exposure';
import { canonicalOrganization } from './exposure';
import { isStoppedBeforeLoading } from './tracker-status';
import type { SiteRiskData } from './types';

export interface CompanySiteProfile {
    domain: string;
    wss: number | null;
    lastSeen: number | null;
    visitCount: number;
    trackerCount: number;
    categories: string[];
    dataTypes: string[];
}

export interface CompanyProfile {
    organization: string;
    siteCount: number;
    trackerCount: number;
    cookieCount: number;
    fingerprintingCount: number;
    categories: string[];
    dataTypes: string[];
    trackerDomains: string[];
    cookieNames: string[];
    fingerprintingTechniques: string[];
    sites: CompanySiteProfile[];
}

export interface BuildCompanyProfileInput {
    organization: string;
    report: ExposureReport;
    siteCache: Record<string, SiteRiskData>;
}

function lastActivityOf(site: SiteRiskData): number | null {
    const raw = site.lastVisit ?? site.lastAnalyzed;
    if (typeof raw === 'number') return raw;
    if (typeof raw === 'string') {
        const parsed = new Date(raw).getTime();
        return Number.isNaN(parsed) ? null : parsed;
    }
    return null;
}

/**
 * The same host without a leading `www.`.
 *
 * The exposure ledger and the site cache both key on `location.hostname`, but
 * a redirect can leave one of them on `www.example.com` and the other on
 * `example.com`. Matching on this key keeps the Data held column filled for
 * those sites instead of showing an empty cell.
 */
function domainKey(domain: string): string {
    return domain.toLowerCase().replace(/^www\./, '');
}

/**
 * Builds one company profile from the footprint report and the site cache.
 *
 * A site belongs to the profile when at least one tracker item on that site
 * names the company. Cookies and fingerprinting items from those same sites
 * are included, because they are part of the same visit. Data types come from
 * the footprint report, so the profile never invents a handover.
 */
export function buildCompanyProfile(input: BuildCompanyProfileInput): CompanyProfile {
    const organization = canonicalOrganization(input.organization);
    const dataTypesByDomain = new Map<string, Set<string>>();

    for (const group of input.report.handedOver) {
        for (const site of group.sites) {
            // Index the exact host and the bare host, so a lookup finds the
            // handover whichever form the site cache stored.
            for (const key of new Set([site.domain, domainKey(site.domain)])) {
                const types = dataTypesByDomain.get(key) ?? new Set<string>();
                types.add(group.fieldType);
                dataTypesByDomain.set(key, types);
            }
        }
    }

    const categories = new Set<string>();
    const dataTypes = new Set<string>();
    const trackerDomains = new Set<string>();
    const cookieNames = new Set<string>();
    const fingerprintingTechniques = new Set<string>();
    const sites: CompanySiteProfile[] = [];

    for (const [domain, site] of Object.entries(input.siteCache)) {
        const trackers = site.enrichedDetails?.trackers?.items ?? [];
        // A resource the browser stopped before loading was not loaded by the
        // site. Keep it out of the company's loaded-resource profile.
        const companyTrackers = trackers.filter(item =>
            canonicalOrganization(item.organization) === organization
            && !isStoppedBeforeLoading(item.status)
        );
        const cookies = (site.enrichedDetails?.cookies?.items ?? [])
            .filter(item =>
                canonicalOrganization(item.organization) === organization
                && !isStoppedBeforeLoading(item.status)
            );
        const fingerprints = (site.enrichedDetails?.fingerprinting?.items ?? [])
            .filter(item =>
                canonicalOrganization(item.organization) === organization
                && !isStoppedBeforeLoading((item as { status?: unknown }).status)
            );

        if (companyTrackers.length === 0 && cookies.length === 0 && fingerprints.length === 0) continue;

        const siteCategories = new Set<string>();
        for (const item of companyTrackers) {
            if (item.category) siteCategories.add(item.category);
            if (item.domain) trackerDomains.add(item.domain);
        }

        for (const cookie of cookies) {
            if (cookie.name) cookieNames.add(cookie.name);
            if (cookie.category) siteCategories.add(cookie.category);
        }

        for (const fingerprint of fingerprints) {
            if (fingerprint.technique) fingerprintingTechniques.add(fingerprint.technique);
        }

        const siteDataTypes = [
            ...(dataTypesByDomain.get(domain) ?? dataTypesByDomain.get(domainKey(domain)) ?? []),
        ].sort();
        for (const category of siteCategories) categories.add(category);
        for (const dataType of siteDataTypes) dataTypes.add(dataType);

        sites.push({
            domain,
            wss: typeof site.wss === 'number' ? site.wss : null,
            lastSeen: lastActivityOf(site),
            visitCount: typeof site.visitCount === 'number' ? site.visitCount : 0,
            trackerCount: companyTrackers.length,
            categories: [...siteCategories].sort(),
            dataTypes: siteDataTypes,
        });
    }

    sites.sort((a, b) => {
        const aScore = a.wss ?? 101;
        const bScore = b.wss ?? 101;
        if (aScore !== bScore) return aScore - bScore;
        return a.domain.localeCompare(b.domain);
    });

    return {
        organization,
        siteCount: sites.length,
        // Match the deduplicated lists on the page, so a tile never shows a
        // larger number than the names beneath it.
        trackerCount: trackerDomains.size,
        cookieCount: cookieNames.size,
        fingerprintingCount: fingerprintingTechniques.size,
        categories: [...categories].sort(),
        dataTypes: [...dataTypes].sort(),
        trackerDomains: [...trackerDomains].sort(),
        cookieNames: [...cookieNames].sort(),
        fingerprintingTechniques: [...fingerprintingTechniques].sort(),
        sites,
    };
}
