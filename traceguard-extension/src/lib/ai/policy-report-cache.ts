import { logEvent } from '../diagnostics';
import { decryptData, encryptData, importKey } from '../crypto';
import type { PolicyReportResult } from './policy-report';

/**
 * Reports generated on this device, so a policy is analyzed once rather than on
 * every visit. A policy changes rarely; seven days is short enough to pick up
 * a rewrite without asking the model again on every tab.
 *
 * The store is encrypted with the vault key. One report is stored per content
 * hash, model, and prompt version, and any number of domains point at it, so
 * the same policy served from two sites is analyzed once.
 */
export const POLICY_REPORT_CACHE_KEY = 'localPolicyReports';
export const POLICY_REPORT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Bound on stored reports, oldest dropped first. */
const MAX_ENTRIES = 200;

export interface PolicyReportCacheEntry {
    report: PolicyReportResult;
    savedAt: number;
}

interface DomainLink {
    reportKey: string;
    /** The policy page this domain served. Two domains can share a report. */
    policyUrl: string;
}

interface CacheStore {
    reports: Record<string, PolicyReportCacheEntry>;
    domains: Record<string, DomainLink>;
}

const emptyStore = (): CacheStore => ({ reports: {}, domains: {} });

async function getVaultKey(): Promise<CryptoKey | null> {
    try {
        const session = await chrome.storage.session.get('cryptoKeyHex');
        const hex = (session as { cryptoKeyHex?: unknown }).cryptoKeyHex;
        return typeof hex === 'string' && hex.length > 0 ? await importKey(hex) : null;
    } catch (error) {
        logEvent('storage', 'warn', 'policy_report_cache_key_unavailable', 'Could not read the vault key for the policy report cache', {
            error: error instanceof Error ? error.message : String(error),
        });
        return null;
    }
}

function isCacheEntry(value: unknown): value is PolicyReportCacheEntry {
    if (!value || typeof value !== 'object') return false;
    const entry = value as { report?: unknown; savedAt?: unknown };
    if (!Number.isFinite(entry.savedAt)) return false;
    const report = entry.report;
    if (!report || typeof report !== 'object') return false;
    const candidate = report as Partial<PolicyReportResult>;
    return typeof candidate.contentHash === 'string'
        && candidate.contentHash.length > 0
        && typeof candidate.policyUrl === 'string'
        && typeof candidate.model === 'string'
        && typeof candidate.promptVersion === 'string'
        && Array.isArray(candidate.points)
        && typeof candidate.score === 'number';
}

async function readAll(): Promise<CacheStore> {
    let raw: unknown;
    try {
        const stored = await chrome.storage.local.get(POLICY_REPORT_CACHE_KEY);
        raw = stored?.[POLICY_REPORT_CACHE_KEY];
    } catch (error) {
        logEvent('storage', 'warn', 'policy_report_cache_read_failed', 'Could not read the policy report cache', {
            error: error instanceof Error ? error.message : String(error),
        });
        return emptyStore();
    }
    if (raw === undefined) return emptyStore();
    if (typeof raw !== 'string') {
        // Builds before the cache was encrypted stored a plaintext object. Do
        // not read it, and remove it now so reports and policy addresses do not
        // stay unencrypted until the next save.
        logEvent('storage', 'warn', 'policy_report_cache_plaintext_removed', 'Removed an unencrypted policy report cache');
        try {
            await chrome.storage.local.remove(POLICY_REPORT_CACHE_KEY);
        } catch (error) {
            logEvent('storage', 'warn', 'policy_report_cache_plaintext_remove_failed', 'Could not remove the unencrypted policy report cache', {
                error: error instanceof Error ? error.message : String(error),
            });
        }
        return emptyStore();
    }
    const key = await getVaultKey();
    if (!key) return emptyStore();
    const decoded = await decryptData<Partial<CacheStore>>(key, raw);
    if (!decoded || typeof decoded !== 'object' || !decoded.reports || !decoded.domains) {
        logEvent('storage', 'warn', 'policy_report_cache_invalid', 'The decrypted policy report cache had an unexpected shape');
        return emptyStore();
    }
    const store = emptyStore();
    for (const [reportKey, entry] of Object.entries(decoded.reports)) {
        if (isCacheEntry(entry)) store.reports[reportKey] = entry;
    }
    for (const [domain, link] of Object.entries(decoded.domains)) {
        if (typeof link === 'string') {
            // Older encrypted stores linked a domain directly to a report key.
            const entry = store.reports[link];
            if (entry) store.domains[domain] = { reportKey: link, policyUrl: entry.report.policyUrl };
            continue;
        }
        if (link && typeof link === 'object'
            && typeof link.reportKey === 'string'
            && typeof link.policyUrl === 'string'
            && store.reports[link.reportKey]) {
            store.domains[domain] = { reportKey: link.reportKey, policyUrl: link.policyUrl };
        }
    }
    return store;
}

function isFresh(entry: PolicyReportCacheEntry, now: number): boolean {
    return now - entry.savedAt <= POLICY_REPORT_TTL_MS;
}

/** The stored key names the page, the exact text, the model, and the prompt. */
function reportKeyFor(report: PolicyReportResult): string {
    return `${report.policyUrl}|${report.contentHash}|${report.model}|${report.promptVersion}`;
}

/** A report for the same text under another URL is the same analysis. */
function contentKeyFor(report: PolicyReportResult): string {
    return `${report.contentHash}|${report.model}|${report.promptVersion}`;
}

/** Every cached report that is still fresh, keyed by domain. */
export async function readCachedPolicyReports(): Promise<Record<string, PolicyReportResult>> {
    const all = await readAll();
    const now = Date.now();
    const fresh: Record<string, PolicyReportResult> = {};
    for (const [domain, link] of Object.entries(all.domains)) {
        const entry = all.reports[link.reportKey];
        if (entry && isFresh(entry, now)) fresh[domain] = { ...entry.report, policyUrl: link.policyUrl };
    }
    return fresh;
}

/** A cached report for this domain that is still fresh, or null. */
export async function readCachedPolicyReport(domain: string): Promise<PolicyReportResult | null> {
    const all = await readAll();
    const link = all.domains[domain];
    const entry = link ? all.reports[link.reportKey] : undefined;
    if (!entry || !isFresh(entry, Date.now())) return null;
    // The report is shared by content, but each site keeps its own policy
    // address, so its evidence link opens the page that site served.
    return { ...entry.report, policyUrl: link.policyUrl };
}

/**
 * Find a report for the same policy text, even after its time to live. The
 * caller refetches the policy first and compares the content hash, so an
 * unchanged policy does not need the model again.
 */
export async function findCachedPolicyReportByContent(
    contentHash: string,
    model: string,
    promptVersion: string,
): Promise<PolicyReportResult | null> {
    const all = await readAll();
    const wanted = `${contentHash}|${model}|${promptVersion}`;
    for (const entry of Object.values(all.reports)) {
        if (contentKeyFor(entry.report) === wanted) return entry.report;
    }
    return null;
}

export async function saveCachedPolicyReport(domain: string, report: PolicyReportResult): Promise<void> {
    const key = await getVaultKey();
    if (!key) {
        // The report still reaches the caller; only the cache is skipped. This
        // happens when the vault locks between the job and the write.
        logEvent('storage', 'warn', 'policy_report_cache_skipped_locked', 'A policy report was not cached because the vault is locked');
        return;
    }
    const all = await readAll();
    const now = Date.now();

    // Drop expired reports and the domain links that point at them.
    for (const [reportKey, entry] of Object.entries(all.reports)) {
        if (!entry || !isFresh(entry, now)) {
            delete all.reports[reportKey];
            for (const [domainKey, linked] of Object.entries(all.domains)) {
                if (linked.reportKey === reportKey) delete all.domains[domainKey];
            }
        }
    }

    // Reuse the first report for this text instead of storing a second copy.
    const wanted = contentKeyFor(report);
    let reportKey = Object.keys(all.reports).find(existing => contentKeyFor(all.reports[existing].report) === wanted);
    if (!reportKey) {
        reportKey = reportKeyFor(report);
        all.reports[reportKey] = { report, savedAt: now };
    } else {
        all.reports[reportKey].savedAt = now;
    }
    all.domains[domain] = { reportKey, policyUrl: report.policyUrl };

    const entries = Object.entries(all.reports);
    if (entries.length > MAX_ENTRIES) {
        for (const [oldKey] of entries.sort((a, b) => a[1].savedAt - b[1].savedAt).slice(0, entries.length - MAX_ENTRIES)) {
            delete all.reports[oldKey];
            for (const [domainKey, linked] of Object.entries(all.domains)) {
                if (linked.reportKey === oldKey) delete all.domains[domainKey];
            }
        }
    }

    try {
        await chrome.storage.local.set({ [POLICY_REPORT_CACHE_KEY]: await encryptData(key, all) });
    } catch (error) {
        // A full or unavailable store only costs a second analysis.
        logEvent('storage', 'warn', 'policy_report_cache_write_failed', 'Could not write the policy report cache', {
            error: error instanceof Error ? error.message : String(error),
        });
    }
}

/** Drop every stored report, used when the model or setting changes. */
export async function clearCachedPolicyReports(): Promise<void> {
    try {
        await chrome.storage.local.remove(POLICY_REPORT_CACHE_KEY);
    } catch (error) {
        // Nothing stored, nothing to clear. Record it so a real removal
        // failure is not silent.
        logEvent('storage', 'warn', 'policy_report_cache_clear_failed', 'Could not clear the policy report cache', {
            error: error instanceof Error ? error.message : String(error),
        });
    }
}
