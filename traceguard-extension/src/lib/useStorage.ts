/**
 * =============================================================================
 * USE STORAGE - React Hooks for Chrome Storage
 * =============================================================================
 * 
 * WHAT THIS FILE DOES:
 * This file provides React hooks that make it easy to use Chrome's storage
 * in React components. Instead of manually loading data, these hooks handle
 * everything automatically - including real-time updates!
 * 
 * WHAT ARE REACT HOOKS?
 * Hooks are special functions in React that let components access features
 * like state and side effects. Hooks start with "use" (like useState, useEffect).
 * 
 * HOOKS PROVIDED:
 * 
 * useAppState() - Get the extension's main state
 *   Returns: { ups, sitesAnalyzed, trackersDetected, piiEventsCount, etc. }
 * 
 * useSettings() - Get user preferences
 *   Returns: { theme, notifications, whitelist, blacklist, etc. }
 * 
 * useScoreHistory() - Get UPS score history over time
 *   Returns: Array of { timestamp, ups } entries
 * 
 * useActivityLogs() - Get PII detection events
 *   Returns: Array of PII detection entries
 *
 * useExposureReport() - Get the aggregated footprint ledger
 *   Returns: { report, isLoading } - what you handed over, and who saw you
 * 
 * useDetectorLogs() - Get detector scan logs
 *   Returns: Array of detector log entries for each site visit
 * 
 * useNotifications() - Get and manage notification events
 *   Returns: { notifications, unreadCount, markAsRead, markAllAsRead, clearAll }
 * 
 * HOW THEY WORK:
 * 1. Initial Load: When a component mounts, the hook fetches data from storage
 * 2. Subscribe: The hook sets up a listener for storage changes
 * 3. Auto-Update: When data changes anywhere, the component updates automatically
 * 4. Cleanup: When the component unmounts, the listener is removed
 * 
 * EXAMPLE USAGE:
 * ```tsx
 * function MyComponent() {
 *     const state = useAppState();
 *     return <div>Your UPS: {state?.ups}</div>;
 * }
 * ```
 * =============================================================================
 */

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { storage } from './storage';
import { AppState, UserSettings, SiteRiskData, CrossSiteExposure, PIIDetectionEvent } from './types';
import { buildExposureReport, ExposureReport } from './exposure';
import { importKey, decryptData } from './crypto';
import {
    SITE_CACHE_PREFIX,
    decryptSiteCacheShard,
    flattenSiteCacheShards,
    parseSiteCacheShardKey,
    readSiteCacheShards,
    readSiteEntry,
    siteCacheShard,
    siteCacheShardKey,
} from './site-cache';
import { logEvent } from './diagnostics';
import { resolveCurrentSiteView, CurrentSiteView } from './site-sync';
import { POLICY_REPORT_CACHE_KEY, readCachedPolicyReports } from './ai/policy-report-cache';

export interface StorageResourceStatus {
    isLoading: boolean;
    error: string | null;
    reload: () => void;
}

function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

async function getSessionKey(): Promise<CryptoKey | null> {
    try {
        const session = await chrome.storage.session.get<{ cryptoKeyHex?: string }>('cryptoKeyHex');
        return session.cryptoKeyHex ? importKey(session.cryptoKeyHex) : null;
    } catch (error) {
        logEvent('storage', 'warn', 'vault_key_unavailable', error instanceof Error ? error.message : String(error));
        return null;
    }
}

// Helper to decrypt data if it was encrypted
async function decryptIfNeeded(data: any): Promise<any> {
    if (typeof data !== 'string') return data;
    try {
        const session = await chrome.storage.session.get<{ cryptoKeyHex?: string }>('cryptoKeyHex');
        if (!session.cryptoKeyHex) return null; // Vault is locked
        const key = await importKey(session.cryptoKeyHex);
        return await decryptData(key, data);
    } catch (e) {
        logEvent('storage', 'warn', 'vault_decrypt_failed', e instanceof Error ? e.message : String(e));
        return null;
    }
}

// =============================================================================
// APP STATE HOOK
// Gets and subscribes to the main application state
// =============================================================================

/**
 * App state with its load status. The plain `useAppState` wrapper keeps the
 * old return shape for callers that only need the value.
 */
export function useAppStateState(): { state: AppState | null } & StorageResourceStatus {
    const [state, setState] = useState<AppState | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [version, setVersion] = useState(0);
    const reload = useCallback(() => setVersion(v => v + 1), []);

    useEffect(() => {
        let isMounted = true;
        setIsLoading(true);
        setError(null);

        storage.getState()
            .then((next) => {
                if (!isMounted) return;
                setState(next);
                setIsLoading(false);
            })
            .catch((readError) => {
                logEvent('storage', 'warn', 'app_state_read_failed', errorText(readError));
                if (!isMounted) return;
                setError(errorText(readError));
                setIsLoading(false);
            });

        const listener = (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
            if (areaName === 'local' && changes.state) {
                setState(changes.state.newValue as AppState);
                setError(null);
                setIsLoading(false);
            }
        };

        chrome.storage.onChanged.addListener(listener);
        return () => {
            isMounted = false;
            chrome.storage.onChanged.removeListener(listener);
        };
    }, [version]);

    return { state, isLoading, error, reload };
}

/**
 * Hook to access the extension's current state.
 * Automatically updates when state changes anywhere in the extension.
 * 
 * @returns AppState object or null while loading
 */
export function useAppState() {
    return useAppStateState().state;
}

// =============================================================================
// SETTINGS HOOK
// Gets and subscribes to user preferences
// =============================================================================

/**
 * User settings with load status. The plain `useSettings` wrapper keeps the
 * old return shape for callers that only need the value.
 */
export function useSettingsState(): { settings: UserSettings | null } & StorageResourceStatus {
    const [settings, setSettings] = useState<UserSettings | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [version, setVersion] = useState(0);
    const reload = useCallback(() => setVersion(v => v + 1), []);

    useEffect(() => {
        let isMounted = true;
        setIsLoading(true);
        setError(null);

        storage.getSettings()
            .then((next) => {
                if (!isMounted) return;
                setSettings(next);
                setIsLoading(false);
            })
            .catch((readError) => {
                logEvent('storage', 'warn', 'settings_read_failed', errorText(readError));
                if (!isMounted) return;
                setError(errorText(readError));
                setIsLoading(false);
            });

        const listener = (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
            if (areaName === 'local' && changes.settings) {
                setSettings(changes.settings.newValue as UserSettings);
                setError(null);
                setIsLoading(false);
            }
        };

        chrome.storage.onChanged.addListener(listener);
        return () => {
            isMounted = false;
            chrome.storage.onChanged.removeListener(listener);
        };
    }, [version]);

    return { settings, isLoading, error, reload };
}

/**
 * Hook to access user settings/preferences.
 * Automatically updates when settings change.
 * 
 * @returns UserSettings object or null while loading
 */
export function useSettings() {
    return useSettingsState().settings;
}

export function useUserName() {
    const [userName, setUserName] = useState<string | null>(null);

    useEffect(() => {
        chrome.storage.local.get<{ userName?: string }>('userName').then(res => {
            setUserName(res.userName || null);
        });

        const listener = (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
            if (areaName === 'local' && changes.userName) {
                setUserName((changes.userName.newValue as string | undefined) || null);
            }
        };
        chrome.storage.onChanged.addListener(listener);
        return () => chrome.storage.onChanged.removeListener(listener);
    }, []);

    return userName;
}

export function useScoreHistoryState(): {
    history: import('./types').ScoreHistoryEntry[] | null;
} & StorageResourceStatus {
    const [history, setHistory] = useState<import('./types').ScoreHistoryEntry[] | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [version, setVersion] = useState(0);
    const lastUpdateRef = useRef<number>(0);
    const reload = useCallback(() => setVersion(v => v + 1), []);

    useEffect(() => {
        let isMounted = true;
        setIsLoading(true);
        setError(null);
        // Capture timestamp BEFORE fetch to correctly guard against stale data
        const fetchTimestamp = Date.now();
        chrome.storage.local.get('scoreHistory')
            .then(async res => {
                const decrypted = await decryptIfNeeded(res.scoreHistory);
                if (isMounted && fetchTimestamp >= lastUpdateRef.current) {
                    lastUpdateRef.current = fetchTimestamp;
                    setHistory((decrypted || []) as import('./types').ScoreHistoryEntry[]);
                    setIsLoading(false);
                }
            })
            .catch((readError) => {
                logEvent('storage', 'warn', 'score_history_read_failed', errorText(readError));
                if (!isMounted) return;
                setError(errorText(readError));
                setIsLoading(false);
            });

        const listener = async (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
            if (areaName === 'local' && changes.scoreHistory) {
                const timestamp = Date.now();
                const decrypted = await decryptIfNeeded(changes.scoreHistory.newValue);
                if (isMounted && timestamp >= lastUpdateRef.current) {
                    lastUpdateRef.current = timestamp;
                    setHistory((decrypted || []) as import('./types').ScoreHistoryEntry[]);
                    setError(null);
                    setIsLoading(false);
                }
            }
        };
        chrome.storage.onChanged.addListener(listener);
        return () => {
            isMounted = false;
            chrome.storage.onChanged.removeListener(listener);
        };
    }, [version]);

    return { history, isLoading, error, reload };
}

export function useScoreHistory() {
    return useScoreHistoryState().history;
}

export function useActivityLogsState(): {
    logs: import('./types').PIIDetectionEvent[];
} & StorageResourceStatus {
    const [logs, setLogs] = useState<import('./types').PIIDetectionEvent[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [version, setVersion] = useState(0);
    const lastUpdateRef = useRef<number>(0);
    const reload = useCallback(() => setVersion(v => v + 1), []);

    useEffect(() => {
        let isMounted = true;
        setIsLoading(true);
        setError(null);
        // Capture timestamp BEFORE fetch to correctly guard against stale data
        const fetchTimestamp = Date.now();
        chrome.storage.local.get('piiDetections')
            .then(async res => {
                const decrypted = await decryptIfNeeded(res.piiDetections);
                if (isMounted && fetchTimestamp >= lastUpdateRef.current) {
                    lastUpdateRef.current = fetchTimestamp;
                    setLogs((decrypted || []) as import('./types').PIIDetectionEvent[]);
                    setIsLoading(false);
                }
            })
            .catch((readError) => {
                logEvent('storage', 'warn', 'pii_events_read_failed', errorText(readError));
                if (!isMounted) return;
                setError(errorText(readError));
                setIsLoading(false);
            });

        const listener = async (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
            if (areaName === 'local' && changes.piiDetections) {
                const timestamp = Date.now();
                const decrypted = await decryptIfNeeded(changes.piiDetections.newValue);
                if (isMounted && timestamp >= lastUpdateRef.current) {
                    lastUpdateRef.current = timestamp;
                    setLogs((decrypted || []) as import('./types').PIIDetectionEvent[]);
                    setError(null);
                    setIsLoading(false);
                }
            }
        };
        chrome.storage.onChanged.addListener(listener);
        return () => {
            isMounted = false;
            chrome.storage.onChanged.removeListener(listener);
        };
    }, [version]);

    return { logs, isLoading, error, reload };
}

export function useActivityLogs() {
    return useActivityLogsState().logs;
}

// =============================================================================
// FOOTPRINT LEDGER HOOK
// Reads the three stored inputs and aggregates them into the ledger.
// =============================================================================

/** Narrow decrypted storage into the shapes the aggregation expects. */
function asObject<T extends object>(value: any): T {
    return (value && typeof value === 'object' && !Array.isArray(value)) ? value as T : {} as T;
}

function asArray<T>(value: any): T[] {
    return Array.isArray(value) ? value as T[] : [];
}

/**
 * Hook to access the footprint ledger.
 *
 * Reads `crossSiteExposure`, `piiDetections` and `siteCache` (each may be
 * encrypted), decrypts them, and aggregates them with `buildExposureReport`.
 * The aggregation itself is pure, so all of the logic worth testing lives in
 * `exposure.ts` rather than here.
 *
 * The raw `siteCache` and `piiEvents` are returned with the report so a page
 * that also builds the weekly digest from the same records does not decrypt
 * every shard and the personal-info list a second time.
 *
 * @returns { report, siteCache, piiEvents, isLoading }
 */
export function useExposureReport(lowTrustThreshold?: number): {
    report: ExposureReport;
    siteCache: Record<string, SiteRiskData>;
    piiEvents: PIIDetectionEvent[];
    isLoading: boolean;
    error: string | null;
    reload: () => void;
} {
    const [exposure, setExposure] = useState<CrossSiteExposure>({});
    const [piiEvents, setPiiEvents] = useState<PIIDetectionEvent[]>([]);
    // The site cache has its own subscription; reuse it instead of decrypting
    // every shard a second time here.
    const {
        siteCache,
        isLoading: isSiteCacheLoading,
        error: siteCacheError,
        reload: reloadSiteCache,
    } = useSiteCache();
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [version, setVersion] = useState(0);

    useEffect(() => {
        let isMounted = true;
        setIsLoading(true);
        setError(null);

        const load = async (raw: Record<string, any>) => {
            const [decryptedExposure, decryptedPii] = await Promise.all([
                decryptIfNeeded(raw.crossSiteExposure),
                decryptIfNeeded(raw.piiDetections),
            ]);
            if (!isMounted) return;
            setExposure(asObject<CrossSiteExposure>(decryptedExposure));
            setPiiEvents(asArray<PIIDetectionEvent>(decryptedPii));
            setError(null);
            setIsLoading(false);
        };

        chrome.storage.local
            .get(['crossSiteExposure', 'piiDetections'])
            .then(load)
            .catch((readError) => {
                logEvent('storage', 'warn', 'exposure_read_failed', errorText(readError));
                if (!isMounted) return;
                setError(errorText(readError));
                setIsLoading(false);
            });

        const listener = async (
            changes: { [key: string]: chrome.storage.StorageChange },
            areaName: string
        ) => {
            if (areaName !== 'local') return;
            const touched = ['crossSiteExposure', 'piiDetections'];
            if (!touched.some(k => changes[k])) return;
            await load(await chrome.storage.local.get(touched));
        };

        chrome.storage.onChanged.addListener(listener);
        return () => {
            isMounted = false;
            chrome.storage.onChanged.removeListener(listener);
        };
    }, [version]);

    const reload = useCallback(() => {
        setVersion(v => v + 1);
        reloadSiteCache();
    }, [reloadSiteCache]);

    // Aggregating on every render of a large site cache would be wasteful; the
    // inputs only change when the storage listener above fires.
    const report = useMemo(
        () => buildExposureReport({ exposure, piiEvents, siteCache, lowTrustThreshold }),
        [exposure, piiEvents, siteCache, lowTrustThreshold]
    );

    return {
        report,
        siteCache,
        piiEvents,
        isLoading: isLoading || isSiteCacheLoading,
        error: error ?? siteCacheError,
        reload,
    };
}

/**
 * Reads the timestamped personal-info events without building the full
 * footprint report. The weekly digest needs only this list and the site cache;
 * keeping it separate avoids aggregating every exposure on each dashboard load.
 */
export function usePiiEvents(): {
    piiEvents: PIIDetectionEvent[];
    isLoading: boolean;
    error: string | null;
    reload: () => void;
} {
    const [piiEvents, setPiiEvents] = useState<PIIDetectionEvent[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [version, setVersion] = useState(0);
    const reload = useCallback(() => setVersion(v => v + 1), []);

    useEffect(() => {
        let isMounted = true;
        setIsLoading(true);
        setError(null);

        const load = async (raw: Record<string, any>) => {
            const decrypted = await decryptIfNeeded(raw.piiDetections);
            if (!isMounted) return;
            setPiiEvents(asArray<PIIDetectionEvent>(decrypted));
            setError(null);
            setIsLoading(false);
        };

        chrome.storage.local
            .get('piiDetections')
            .then(load)
            .catch((readError) => {
                logEvent('storage', 'warn', 'pii_events_read_failed', errorText(readError));
                if (!isMounted) return;
                setError(errorText(readError));
                setIsLoading(false);
            });

        const listener = async (
            changes: { [key: string]: chrome.storage.StorageChange },
            areaName: string
        ) => {
            if (areaName !== 'local' || !changes.piiDetections) return;
            await load(await chrome.storage.local.get('piiDetections'));
        };

        chrome.storage.onChanged.addListener(listener);
        return () => {
            isMounted = false;
            chrome.storage.onChanged.removeListener(listener);
        };
    }, [version]);

    return { piiEvents, isLoading, error, reload };
}

export function useDetectorLogsState(): {
    logs: import('./types').DetectorLogEntry[];
} & StorageResourceStatus {
    const [logs, setLogs] = useState<import('./types').DetectorLogEntry[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [version, setVersion] = useState(0);
    const reload = useCallback(() => setVersion(v => v + 1), []);

    useEffect(() => {
        let isMounted = true;
        setIsLoading(true);
        setError(null);

        chrome.storage.local.get('detectorLogs')
            .then(async res => {
                // detectorLogs may be encrypted; decrypt if needed
                const decrypted = await decryptIfNeeded(res.detectorLogs);
                if (!isMounted) return;
                setLogs((decrypted || []) as import('./types').DetectorLogEntry[]);
                setIsLoading(false);
            })
            .catch((readError) => {
                logEvent('storage', 'warn', 'detector_logs_read_failed', errorText(readError));
                if (!isMounted) return;
                setError(errorText(readError));
                setIsLoading(false);
            });

        const listener = async (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
            if (areaName === 'local' && changes.detectorLogs) {
                const decrypted = await decryptIfNeeded(changes.detectorLogs.newValue);
                if (isMounted) {
                    setLogs((decrypted || []) as import('./types').DetectorLogEntry[]);
                    setError(null);
                    setIsLoading(false);
                }
            }
        };
        chrome.storage.onChanged.addListener(listener);
        return () => {
            isMounted = false;
            chrome.storage.onChanged.removeListener(listener);
        };
    }, [version]);

    return { logs, isLoading, error, reload };
}

export function useDetectorLogs() {
    return useDetectorLogsState().logs;
}

export function useNotifications() {
    const [notifications, setNotifications] = useState<import('./types').NotificationEvent[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);

    useEffect(() => {
        let isMounted = true;
        // Initial fetch, notifications may now be encrypted
        chrome.storage.local.get('notifications').then(async res => {
            const decrypted = await decryptIfNeeded(res.notifications);
            const notifs = (decrypted || []) as import('./types').NotificationEvent[];
            if (isMounted) {
                setNotifications(notifs);
                setUnreadCount(notifs.filter(n => !n.read).length);
            }
        });

        // Listen for changes
        const listener = async (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
            if (areaName === 'local' && changes.notifications) {
                const decrypted = await decryptIfNeeded(changes.notifications.newValue);
                const notifs = (decrypted || []) as import('./types').NotificationEvent[];
                if (isMounted) {
                    setNotifications(notifs);
                    setUnreadCount(notifs.filter(n => !n.read).length);
                }
            }
        };
        chrome.storage.onChanged.addListener(listener);
        return () => {
            isMounted = false;
            chrome.storage.onChanged.removeListener(listener);
        };
    }, []);

    const markAsRead = async (id: string) => {
        await storage.markAsRead(id);
    };

    const markAllAsRead = async () => {
        await storage.markAllAsRead();
    };

    const clearAll = async () => {
        await storage.clearNotifications();
    };

    const removeNotification = async (id: string) => {
        await storage.removeNotification(id);
    };

    return {
        notifications,
        unreadCount,
        markAsRead,
        markAllAsRead,
        clearAll,
        removeNotification
    };
}

// =============================================================================
// SITE CACHE HOOK
// Gets and subscribes to the analyzed sites cache
// =============================================================================

/**
 * Hook to access the site cache (all analyzed websites).
 * This replaces the duplicate data loading pattern that was in:
 * - website-safety.tsx
 * - sites-analyzed.tsx
 * - trackers.tsx
 * - overview.tsx
 * 
 * @returns Object containing:
 *   - siteCache: Record of domain -> SiteRiskData
 *   - sites: Array of [domain, data] entries for easy iteration
 *   - isLoading: Whether the initial load is still in progress
 */
export function useSiteCache(): {
    siteCache: Record<string, SiteRiskData>;
    sites: Array<[string, SiteRiskData]>;
    isLoading: boolean;
    error: string | null;
    reload: () => void;
} {
    const [shards, setShards] = useState<Record<number, Record<string, SiteRiskData>>>({});
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [version, setVersion] = useState(0);
    const shardsRef = useRef(shards);
    const reload = useCallback(() => setVersion(v => v + 1), []);

    useEffect(() => {
        let isMounted = true;
        setIsLoading(true);
        setError(null);

        const loadAll = async () => {
            const key = await getSessionKey();
            const next = await readSiteCacheShards(key);
            if (!isMounted) return;
            shardsRef.current = next;
            setShards(next);
            setError(null);
            setIsLoading(false);
        };

        loadAll().catch((readError) => {
            logEvent('storage', 'warn', 'site_cache_read_failed', errorText(readError));
            if (!isMounted) return;
            setError(errorText(readError));
            setIsLoading(false);
        });

        // A shard change decrypts only that shard. A legacy `siteCache` change
        // means the one-time migration is still running, so reload everything.
        const listener = async (
            changes: { [key: string]: chrome.storage.StorageChange },
            areaName: string
        ) => {
            if (areaName !== 'local') return;
            try {
                if (changes.siteCache) {
                    await loadAll();
                    return;
                }
                const touched = Object.keys(changes).filter(key => key.startsWith(SITE_CACHE_PREFIX));
                if (touched.length === 0) return;

                const key = await getSessionKey();
                const next = { ...shardsRef.current };
                for (const storageKey of touched) {
                    const shard = parseSiteCacheShardKey(storageKey);
                    if (shard === null) continue;
                    const raw = changes[storageKey].newValue;
                    next[shard] = raw === undefined
                        ? {}
                        : await decryptSiteCacheShard(raw, key, shard);
                }
                if (!isMounted) return;
                shardsRef.current = next;
                setShards(next);
                setError(null);
            } catch (updateError) {
                logEvent('storage', 'warn', 'site_cache_update_failed', errorText(updateError));
                if (isMounted) setError(errorText(updateError));
            }
        };

        chrome.storage.onChanged.addListener(listener);
        return () => {
            isMounted = false;
            chrome.storage.onChanged.removeListener(listener);
        };
    }, [version]);

    // Flattening is cheap and only runs when a shard changed.
    const siteCache = useMemo(() => flattenSiteCacheShards(shards), [shards]);
    const sites = useMemo(() => Object.entries(siteCache), [siteCache]);

    return {
        siteCache,
        sites,
        isLoading,
        error,
        reload,
    };
}

/**
 * Policy grades this device generated for a site, keyed by domain.
 *
 * A site's own record only carries a ToS;DR rating. The local report lives in
 * its own cache, written by the side panel and the dashboard's details panel,
 * so a list that shows a grade (the activity log) reads it here. The hook
 * follows the cache, so a report that finishes while the dashboard is open
 * replaces `N/A` without a reload.
 */
export function useLocalPolicyGrades(): Record<string, string> {
    const [grades, setGrades] = useState<Record<string, string>>({});

    useEffect(() => {
        let isMounted = true;

        const load = () => {
            readCachedPolicyReports()
                .then((reports) => {
                    if (!isMounted) return;
                    const next: Record<string, string> = {};
                    for (const [domain, report] of Object.entries(reports)) {
                        if (report?.grade) next[domain] = report.grade;
                    }
                    setGrades(next);
                })
                .catch((readError) => {
                    logEvent('storage', 'warn', 'local_policy_grades_read_failed', errorText(readError));
                });
        };

        load();

        const listener = (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
            if (areaName === 'local' && changes[POLICY_REPORT_CACHE_KEY]) load();
        };

        chrome.storage.onChanged.addListener(listener);
        return () => {
            isMounted = false;
            chrome.storage.onChanged.removeListener(listener);
        };
    }, []);

    return grades;
}

/**
 * Returns the full (decrypted) SiteRiskData for the currently active site,
 * read from the encrypted siteCache rather than the plaintext `state`.
 * `state.currentSite` is intentionally slimmed to non-sensitive fields, so
 * detailed breakdowns (detectionDetails/enrichedDetails) must come from here.
 *
 * The entry is stored together with the domain it was read for. While the new
 * domain's entry is still loading, `site` stays undefined instead of showing
 * the previous site under the new tab's score.
 */
export function useCurrentSite(): CurrentSiteView {
    const state = useAppState();
    const [loaded, setLoaded] = useState<{ domain: string; site: SiteRiskData | undefined } | null>(null);
    const domain = state?.currentSite?.domain;
    const shardKey = domain ? siteCacheShardKey(siteCacheShard(domain)) : null;

    useEffect(() => {
        if (!domain) return;
        let isMounted = true;

        const load = async () => {
            const key = await getSessionKey();
            const entry = await readSiteEntry(domain, key);
            if (isMounted) setLoaded({ domain, site: entry });
        };

        load().catch((error) => {
            logEvent('storage', 'warn', 'current_site_read_failed', error instanceof Error ? error.message : String(error));
            // An unreadable entry must not leave the panel loading forever.
            if (isMounted) setLoaded({ domain, site: undefined });
        });

        const listener = (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
            if (areaName !== 'local') return;
            // `siteCache` is the legacy key removed by the one-time migration.
            if (changes.siteCache || (shardKey && changes[shardKey])) load();
        };
        chrome.storage.onChanged.addListener(listener);
        return () => {
            isMounted = false;
            chrome.storage.onChanged.removeListener(listener);
        };
    }, [domain, shardKey]);

    return resolveCurrentSiteView(domain, loaded?.domain ?? null, loaded?.site);
}
