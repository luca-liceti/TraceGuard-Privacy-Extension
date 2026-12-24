/**
 * Traffic summary: which companies your page loads went to, as a share of the
 * visits TraceGuard recorded on this browser since install, and which of those
 * companies actually received personal data.
 *
 * A page load is not a handover. The visit count and the handover list are kept
 * separate so a visited site never reads as if it got your data.
 */

import { siteGradesFor } from './scoring';
import type { CrossSiteExposure, SiteRiskData } from './types';

const MULTI_PART_TLDS = new Set([
    'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au',
    'co.nz', 'net.nz', 'org.nz', 'co.jp', 'ne.jp', 'or.jp', 'com.br',
    'co.in', 'net.in', 'org.in', 'com.mx', 'com.ar', 'com.tr', 'com.cn',
    'com.hk', 'com.sg', 'com.tw', 'co.kr', 'co.za', 'co.il', 'com.ua',
    'co.ke', 'com.ng', 'com.ph', 'com.my', 'com.vn', 'com.pk', 'com.eg',
    'com.sa', 'com.co', 'com.pe', 'com.ve', 'co.th',
]);

/** Collapses a host to the company-level domain that owns it. */
export function companyDomain(host: string): string {
    const normalized = host.toLowerCase().replace(/^www\./, '');
    const parts = normalized.split('.');
    for (const suffix of MULTI_PART_TLDS) {
        if (normalized.endsWith('.' + suffix) && parts.length > suffix.split('.').length) {
            return parts.slice(-(suffix.split('.').length + 1)).join('.');
        }
    }
    return parts.length >= 2 ? parts.slice(-2).join('.') : normalized;
}

export interface TrafficCompany {
    company: string;
    /** Page loads recorded across every site owned by this company. */
    visits: number;
    /** Share of all recorded page loads, 0 to 100, rounded. */
    share: number;
    siteCount: number;
    /** Sites owned by this company, most visited first, so the UI can link each one. */
    sites: string[];
    /** Distinct data types handed over to this company, sorted. */
    handoverFields: string[];
    /** True when at least one handover was recorded for this company. */
    receivedData: boolean;
    /** Weakest current data grade among its sites, or null when none has a breakdown. */
    dataGrade: number | null;
    /** Weakest current safety grade among its sites, or null when none has a breakdown. */
    safetyGrade: number | null;
}

export interface TrafficSummary {
    totalVisits: number;
    companies: TrafficCompany[];
    hasData: boolean;
}

export function buildTrafficSummary(
    siteCache: Record<string, SiteRiskData> | null | undefined,
    exposure?: CrossSiteExposure | null,
): TrafficSummary {
    const byCompany = new Map<string, {
        visits: number;
        sites: Map<string, number>;
        dataGrades: number[];
        safetyGrades: number[];
        handoverFields: Set<string>;
    }>();
    let totalVisits = 0;

    const companyEntry = (company: string) => {
        let entry = byCompany.get(company);
        if (!entry) {
            entry = { visits: 0, sites: new Map(), dataGrades: [], safetyGrades: [], handoverFields: new Set() };
            byCompany.set(company, entry);
        }
        return entry;
    };

    for (const [domain, site] of Object.entries(siteCache ?? {})) {
        const visits = typeof site?.visitCount === 'number' && Number.isFinite(site.visitCount)
            ? Math.max(0, Math.floor(site.visitCount))
            : 0;
        if (visits <= 0) continue;
        const entry = companyEntry(companyDomain(domain));
        entry.visits += visits;
        entry.sites.set(domain, visits);
        const grades = siteGradesFor(site);
        if (typeof grades.data === 'number') entry.dataGrades.push(grades.data);
        if (typeof grades.safety === 'number') entry.safetyGrades.push(grades.safety);
        totalVisits += visits;
    }

    // Handovers are counted separately from visits. A domain that received data
    // appears here even when its visit count is missing.
    for (const [fieldType, domains] of Object.entries(exposure ?? {})) {
        if (!Array.isArray(domains)) continue;
        for (const domain of domains) {
            if (typeof domain !== 'string' || domain.length === 0) continue;
            const entry = companyEntry(companyDomain(domain));
            // A handover-only site has no visit count yet still needs a link.
            if (!entry.sites.has(domain)) entry.sites.set(domain, 0);
            entry.handoverFields.add(fieldType);
        }
    }

    const companies: TrafficCompany[] = [...byCompany.entries()].map(([company, entry]) => {
        const sites = [...entry.sites.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .map(([domain]) => domain);
        return {
            company,
            visits: entry.visits,
            share: totalVisits > 0 ? Math.round((entry.visits / totalVisits) * 100) : 0,
            siteCount: sites.length,
            sites,
            handoverFields: [...entry.handoverFields].sort(),
            receivedData: entry.handoverFields.size > 0,
            dataGrade: entry.dataGrades.length > 0 ? Math.min(...entry.dataGrades) : null,
            safetyGrade: entry.safetyGrades.length > 0 ? Math.min(...entry.safetyGrades) : null,
        };
    });

    companies.sort((a, b) => b.visits - a.visits || a.company.localeCompare(b.company));
    return {
        totalVisits,
        companies,
        hasData: companies.some(company => company.visits > 0 || company.receivedData),
    };
}
