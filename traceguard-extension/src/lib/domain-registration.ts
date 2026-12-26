/**
 * Domain registration facts shared by the RDAP client, the background grade
 * update, and site details.
 *
 * The cache in chrome.storage.local holds one answer per registrable domain.
 * Answers (found or unavailable) are reused for 30 days; errors retry after 24
 * hours. A stored creation date is never discarded by a failed refresh. The
 * cache is plaintext (like tosdr_cache), included in Export, and removed by
 * Clear data and Reset Privacy Score.
 */
import { calculateDomainAgeScore, calculateSiteGrades } from './scoring';
import type { DomainRegistration, DomainRegistrationStatus, SiteRiskData } from './types';

export const DOMAIN_REGISTRATION_CACHE_KEY = 'domainRegistrationCache';
export const DOMAIN_REGISTRATION_MAX_ENTRIES = 2000;
export const DOMAIN_REGISTRATION_ANSWER_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const DOMAIN_REGISTRATION_ERROR_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Common two-label public suffixes, matching the list in extractMainDomain
 * (`tosdr-api.ts`). A registrable domain keeps one extra label under these.
 */
export const MULTI_PART_PUBLIC_SUFFIXES: readonly string[] = [
    'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au',
    'co.nz', 'net.nz', 'org.nz', 'co.jp', 'ne.jp', 'or.jp', 'com.br',
    'co.in', 'net.in', 'org.in', 'com.mx', 'com.ar', 'com.tr', 'com.cn',
    'com.hk', 'com.sg', 'com.tw', 'co.kr', 'co.za', 'co.il', 'com.ua',
    'co.ke', 'com.ng', 'com.ph', 'com.my', 'com.vn', 'com.pk', 'com.eg',
    'com.sa', 'com.co', 'com.pe', 'com.ve', 'co.th',
];

const STATUSES: readonly DomainRegistrationStatus[] = ['found', 'unavailable', 'error'];
const MAX_REGISTRAR_LENGTH = 200;

const CONTROL_CHAR_LIMIT = 0x20;

/** Replaces control characters with spaces so registry text stays single-line. */
export function cleanRegistrationText(value: string): string {
    let cleaned = '';
    for (const char of value) {
        const code = char.codePointAt(0) ?? 0;
        cleaned += code < CONTROL_CHAR_LIMIT || code === 0x7f ? ' ' : char;
    }
    return cleaned;
}

function normalizeRegistrar(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const cleaned = cleanRegistrationText(value)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, MAX_REGISTRAR_LENGTH);
    return cleaned || null;
}

/** Validates one stored or incoming entry. Invalid shapes are dropped. */
export function normalizeDomainRegistration(raw: unknown): DomainRegistration | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const record = raw as Record<string, unknown>;
    const status = record.status as DomainRegistrationStatus;
    if (!STATUSES.includes(status)) return null;
    const checkedAt = record.checkedAt;
    if (typeof checkedAt !== 'number' || !Number.isFinite(checkedAt) || checkedAt <= 0) return null;
    const rawCreatedAt = record.createdAt;
    const createdAt = typeof rawCreatedAt === 'number' && Number.isFinite(rawCreatedAt) && rawCreatedAt > 0
        ? rawCreatedAt
        : null;
    // A "found" answer with no date is not a usable fact.
    if (status === 'found' && createdAt === null) return null;
    return {
        status,
        createdAt,
        registrar: normalizeRegistrar(record.registrar),
        checkedAt,
    };
}

/** Keeps only valid entries, keyed by lowercase registrable domain. */
export function normalizeDomainRegistrationCache(raw: unknown): Record<string, DomainRegistration> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const cache: Record<string, DomainRegistration> = {};
    for (const [domain, value] of Object.entries(raw as Record<string, unknown>)) {
        const key = typeof domain === 'string' ? domain.trim().toLowerCase() : '';
        if (!key || key.length > 253) continue;
        const entry = normalizeDomainRegistration(value);
        if (entry) cache[key] = entry;
    }
    return cache;
}

/** True while a cached answer may be used without a new request. */
export function isDomainRegistrationFresh(
    entry: DomainRegistration | null | undefined,
    now: number = Date.now(),
): boolean {
    if (!entry || !Number.isFinite(entry.checkedAt)) return false;
    const age = now - entry.checkedAt;
    if (age < 0) return false;
    const ttl = entry.status === 'error'
        ? DOMAIN_REGISTRATION_ERROR_TTL_MS
        : DOMAIN_REGISTRATION_ANSWER_TTL_MS;
    return age <= ttl;
}

/** Evicts the oldest entries by checkedAt. Returns how many were removed. */
export function trimDomainRegistrationCache(
    cache: Record<string, DomainRegistration>,
    max: number = DOMAIN_REGISTRATION_MAX_ENTRIES,
): number {
    const entries = Object.entries(cache);
    if (entries.length <= max) return 0;
    entries.sort(([, a], [, b]) => a.checkedAt - b.checkedAt);
    const remove = entries.length - max;
    for (const [domain] of entries.slice(0, remove)) delete cache[domain];
    return remove;
}

/** Picks the newer of two stored answers for the same site. */
export function pickDomainRegistration(
    existing: DomainRegistration | undefined,
    incoming: DomainRegistration | undefined,
): DomainRegistration | undefined {
    if (!existing) return incoming;
    if (!incoming) return existing;
    return incoming.checkedAt >= existing.checkedAt ? incoming : existing;
}

/**
 * Copies registration facts onto a site and recalculates its grades. The age
 * factor only moves the safety grade; the data grade is recalculated from the
 * same breakdown so the stored pair stays consistent.
 */
export function applyDomainRegistrationToSite(
    site: SiteRiskData,
    registration: DomainRegistration,
    now: number = Date.now(),
): SiteRiskData {
    if (!site.breakdown) {
        return { ...site, domainRegistration: registration };
    }
    const grades = calculateSiteGrades(site.breakdown, {
        secure: site.secure,
        domainAgeScore: calculateDomainAgeScore(registration.createdAt, now),
    });
    return {
        ...site,
        domainRegistration: registration,
        safetyGrade: grades.safety,
        dataGrade: grades.data,
    };
}

/** Formats a registration date (UTC, so the day cannot shift by time zone). */
export function formatRegistrationDate(createdAt: number, locale: string): string {
    return new Date(createdAt).toLocaleDateString(locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
    });
}

/** Formats how long ago a domain was registered, for example "14 days ago". */
export function formatDomainAge(createdAt: number, now: number, locale: string): string {
    const format = new Intl.RelativeTimeFormat(locale, { numeric: 'always' });
    const ageMs = Math.max(0, now - createdAt);
    const days = Math.floor(ageMs / (24 * 60 * 60 * 1000));
    if (days >= 365) return format.format(-Math.floor(days / 365), 'year');
    if (days >= 30) return format.format(-Math.max(1, Math.floor(days / 30.44)), 'month');
    if (days >= 1) return format.format(-days, 'day');
    const minutes = Math.max(1, Math.floor(ageMs / (60 * 1000)));
    return format.format(-minutes, 'minute');
}
