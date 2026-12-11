import { useEffect, useState } from 'react';
import type { SummaryRequest } from '@/lib/ai/types';
import {
    SUMMARY_STORE_KEY,
    readStoredSummary,
    summaryStoreKey,
    type StoredSummary,
} from '@/lib/ai/summary-store';

/**
 * Read the last summary for a request and follow changes from the worker or
 * another extension page. The hook does not start a job.
 */
export function useStoredSummary(request: SummaryRequest | null): StoredSummary | null {
    const [entry, setEntry] = useState<StoredSummary | null>(null);
    const key = request ? summaryStoreKey(request) : '';

    useEffect(() => {
        if (!key) {
            setEntry(null);
            return;
        }
        let active = true;
        const load = () => {
            void readStoredSummary(key).then((value) => {
                if (active) setEntry(value);
            });
        };
        load();
        const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
            if (areaName === 'session' && SUMMARY_STORE_KEY in changes) load();
        };
        chrome.storage.onChanged.addListener(listener);
        return () => {
            active = false;
            chrome.storage.onChanged.removeListener(listener);
        };
    }, [key]);

    return entry;
}
