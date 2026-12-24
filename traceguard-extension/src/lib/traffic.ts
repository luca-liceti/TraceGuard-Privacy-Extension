/**
 * Traffic summary: which companies your page loads went to, as a share of the
 * visits TraceGuard recorded on this browser since install.
 *
 * A page load is not a handover. This summary is context only: it says where
 * you browsed, never that the site received personal data. The grade beside a
 * company is the weakest current data grade among the sites that company owns.
 */

import { siteGradesFor } from './scoring';
import type { SiteRiskData } from './types';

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

export function buildTrafficSummary(siteCache: Record<string, SiteRiskData> | null | undefined): TrafficSummary {
    const byCompany = new Map<string, { visits: number; sites: Set<string>; dataGrades: number[]; safetyGrades: number[] }>();
    let totalVisits = 0;

    for (const [domain, site] of Object.entries(siteCache ?? {})) {
        const visits = typeof site?.visitCount === 'number' && Number.isFinite(site.visitCount)
            ? Math.max(0, Math.floor(site.visitCount))
            : 0;
        if (visits <= 0) continue;
        const company = companyDomain(domain);
        let entry = byCompany.get(company);
        if (!entry) {
            entry = { visits: 0, sites: new Set(), dataGrades: [], safetyGrades: [] };
            byCompany.set(company, entry);
        }
        entry.visits += visits;
        entry.sites.add(domain);
        const grades = siteGradesFor(site);
        if (typeof grades.data === 'number') entry.dataGrades.push(grades.data);
        if (typeof grades.safety === 'number') entry.safetyGrades.push(grades.safety);
        totalVisits += visits;
    }

    const companies: TrafficCompany[] = [...byCompany.entries()].map(([company, entry]) => ({
        company,
        visits: entry.visits,
        share: totalVisits > 0 ? Math.round((entry.visits / totalVisits) * 100) : 0,
        siteCount: entry.sites.size,
        dataGrade: entry.dataGrades.length > 0 ? Math.min(...entry.dataGrades) : null,
        safetyGrade: entry.safetyGrades.length > 0 ? Math.min(...entry.safetyGrades) : null,
    }));

    companies.sort((a, b) => b.visits - a.visits || a.company.localeCompare(b.company));
    return { totalVisits, companies, hasData: companies.length > 0 };
}
