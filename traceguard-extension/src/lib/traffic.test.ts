import { describe, it, expect } from 'vitest';
import { buildTrafficSummary, companyDomain } from './traffic';
import type { SiteRiskData } from './types';

const site = (domain: string, visitCount: number, dataGrade: number): SiteRiskData => ({
    domain,
    wss: 70,
    safetyGrade: 80,
    dataGrade,
    breakdown: { reputation: 100, tracking: 50, cookies: 50, fingerprinting: 50, input: 100, policy: 50 },
    lastAnalyzed: 1,
    visitCount,
});

describe('companyDomain', () => {
    it('groups subdomains and keeps two-part public suffixes', () => {
        expect(companyDomain('www.google.com')).toBe('google.com');
        expect(companyDomain('mail.google.com')).toBe('google.com');
        expect(companyDomain('shop.example.co.uk')).toBe('example.co.uk');
        expect(companyDomain('news.example.com.ua')).toBe('example.com.ua');
    });
});

describe('buildTrafficSummary', () => {
    it('returns no data for an empty cache', () => {
        expect(buildTrafficSummary({})).toEqual({ totalVisits: 0, companies: [], hasData: false });
    });

    it('shares page loads by company and uses the weakest data grade', () => {
        const summary = buildTrafficSummary({
            'www.google.com': site('www.google.com', 6, 20),
            'mail.google.com': site('mail.google.com', 4, 40),
            'example.com': site('example.com', 10, 80),
        });
        expect(summary.totalVisits).toBe(20);
        expect(summary.companies[0]).toMatchObject({ company: 'example.com', visits: 10, share: 50 });
        const google = summary.companies.find(c => c.company === 'google.com');
        expect(google).toMatchObject({ visits: 10, share: 50, siteCount: 2, dataGrade: 20 });
    });

    it('ignores cached sites with no recorded visits', () => {
        const summary = buildTrafficSummary({ 'example.com': site('example.com', 0, 80) });
        expect(summary.hasData).toBe(false);
    });

    it('keeps handovers separate from visits and lists the fields per company', () => {
        const summary = buildTrafficSummary(
            {
                'www.example.com': site('www.example.com', 4, 80),
                'google.com': site('google.com', 6, 90),
            },
            { password: ['example.com'], email: ['mail.google.com', 'example.com'] },
        );
        const example = summary.companies.find(c => c.company === 'example.com');
        expect(example).toMatchObject({
            visits: 4,
            share: 40,
            receivedData: true,
            handoverFields: ['email', 'password'],
        });
        const google = summary.companies.find(c => c.company === 'google.com');
        expect(google).toMatchObject({ visits: 6, share: 60, receivedData: true, handoverFields: ['email'] });
    });

    it('lists every site for a company, most visited first, including handover-only sites', () => {
        const summary = buildTrafficSummary(
            {
                'mail.google.com': site('mail.google.com', 2, 40),
                'www.google.com': site('www.google.com', 5, 20),
                'example.com': site('example.com', 1, 80),
            },
            { email: ['google.com'] },
        );
        const google = summary.companies.find(c => c.company === 'google.com');
        expect(google?.sites).toEqual([
            'www.google.com',
            'mail.google.com',
            'google.com',
        ]);
        expect(google?.siteCount).toBe(3);
        expect(summary.companies.find(c => c.company === 'example.com')?.sites).toEqual([
            'example.com',
        ]);
    });

    it('lists a handover-only company with zero visits', () => {
        const summary = buildTrafficSummary({}, { 'credit card': ['shop.example.com'] });
        expect(summary.hasData).toBe(true);
        expect(summary.totalVisits).toBe(0);
        expect(summary.companies[0]).toMatchObject({
            company: 'example.com',
            visits: 0,
            share: 0,
            receivedData: true,
            handoverFields: ['credit card'],
        });
    });
});
