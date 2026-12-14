import type { SummaryRequest } from './types';

/**
 * The last summary per subject, kept in session storage. It survives closing
 * the popup or side panel, and it is gone when the browser closes. The facts
 * key lets a view hide a result after the underlying findings change.
 */
export const SUMMARY_STORE_KEY = 'localSummaries';
export const SUMMARY_STORE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** A worker that stops mid-job cannot write a final state. Do not spin forever. */
export const SUMMARY_JOB_STALE_MS = 4 * 60 * 1000;
export const MAX_ENTRIES = 100;

export type StoredSummaryStatus = 'running' | 'done' | 'error';

export interface StoredSummary {
    status: StoredSummaryStatus;
    factsKey: string;
    subject: 'site' | 'log';
    subjectName: string;
    model: string;
    startedAt: number;
    text?: string;
    generatedAt?: number;
    error?: string;
}

type StoreMap = Record<string, StoredSummary>;

/** One entry per site or per log, independent of the facts snapshot. */
export function summaryStoreKey(request: SummaryRequest): string {
    return `${request.subject}:${request.subjectName}`;
}

/** A stable snapshot of the facts a summary was made from. */
export function summaryFactsKey(request: SummaryRequest): string {
    return JSON.stringify(request.facts);
}

async function readAll(): Promise<StoreMap> {
    try {
        const stored = await chrome.storage.session.get(SUMMARY_STORE_KEY);
        const value = stored?.[SUMMARY_STORE_KEY];
        return value && typeof value === 'object' ? { ...(value as StoreMap) } : {};
    } catch {
        return {};
    }
}

export function summaryJobIsStale(entry: StoredSummary): boolean {
    return entry.status === 'running' && Date.now() - entry.startedAt > SUMMARY_JOB_STALE_MS;
}

export async function readStoredSummary(key: string): Promise<StoredSummary | null> {
    const all = await readAll();
    const entry = all[key];
    if (!entry || !Number.isFinite(entry.startedAt)) return null;
    if (Date.now() - entry.startedAt > SUMMARY_STORE_TTL_MS) return null;
    return entry;
}

export async function saveStoredSummary(key: string, entry: StoredSummary): Promise<void> {
    try {
        const all = await readAll();
        const now = Date.now();
        for (const [storedKey, stored] of Object.entries(all)) {
            if (!stored || now - stored.startedAt > SUMMARY_STORE_TTL_MS) delete all[storedKey];
        }
        all[key] = entry;
        const entries = Object.entries(all);
        if (entries.length > MAX_ENTRIES) {
            entries
                .sort((a, b) => a[1].startedAt - b[1].startedAt)
                .slice(0, entries.length - MAX_ENTRIES)
                .forEach(([storedKey]) => delete all[storedKey]);
        }
        await chrome.storage.session.set({ [SUMMARY_STORE_KEY]: all });
    } catch {
        // The caller still gets the result in the message response.
    }
}
