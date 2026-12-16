/**
 * =============================================================================
 * STORAGE UTILITY - Saving and Loading Extension Data
 * =============================================================================
 * 
 * WHAT THIS FILE DOES:
 * This file provides easy ways to save and load data using Chrome's storage.
 * Think of it like a filing cabinet for the extension - we can store settings,
 * logs, site data, and notifications here.
 * 
 * WHY WE NEED THIS:
 * Chrome extensions can't use normal databases. Instead, we use chrome.storage
 * which saves data locally on your computer. This file wraps that API to make
 * it easier to use throughout the extension.
 * 
 * WHAT WE STORE:
 * 1. Settings - Your preferences (theme, notifications, whitelist/blacklist)
 * 2. App State - Your UPS score and site counters
 * 3. Detector Logs - History of what we've detected on sites (ENCRYPTED)
 * 4. Notifications - Alerts and warnings we've shown you (ENCRYPTED)
 * 5. Cross-Site Exposure - Which sites know your email, phone, etc. (ENCRYPTED)
 * 6. Site Cache - Analyzed data about websites you've visited (ENCRYPTED)
 * 
 * ENCRYPTION:
 * Sensitive data (detectorLogs, notifications, crossSiteExposure) is encrypted
 * with the user's vault key when the vault is unlocked. When locked, writes are
 * either deferred (via the background buffer) or skipped. Reads of encrypted
 * fields are handled by the background service worker which has access to the key.
 * 
 * STORAGE LIMITS:
 * Chrome defaults chrome.storage.local to 10MB. The extension requests
 * `unlimitedStorage` because per-site enriched details (cookies, trackers,
 * network requests) can make individual siteCache entries large, and a heavy
 * user can legitimately exceed 10MB. Counts are still bounded:
 * - Clean up old logs based on retention settings
 * - Limit logs to 5000 entries max
 * - Limit notifications to 100 entries max
 * =============================================================================
 *
 * Locked-vault telemetry is buffered in chrome.storage.session (in-memory)
 * rather than chrome.storage.local, so it is never persisted to disk while the
 * vault is locked.
 */

import { StorageSchema, UserSettings, AppState, SiteRiskData } from './types';
import { encryptData, decryptDataStrict, generateAesKey, exportKey, importKey, DECRYPT_FAILED } from './crypto';
import { captureError, logEvent } from './diagnostics';
import { MAX_EXPOSURE_DOMAINS_PER_TYPE, trimExposureDomains } from './exposure';
import { removeSiteCache } from './site-cache';

// =============================================================================
// IN-MEMORY BUFFER (vault locked)
// Telemetry recorded while the vault is locked is buffered in
// chrome.storage.session (encrypted with an in-memory buffer key) and flushed
// into the vault-encrypted store when the vault is unlocked. Because the
// buffer key and the buffered data both live only in session storage, locked
// entries are cleared when the browser closes - they are never persisted to
// disk in a form a local attacker could decrypt without the master password.
// =============================================================================

const BUFFER_KEY = 'bufferKeyHex';

/**
 * AES key for the locked-vault buffer. Stored in chrome.storage.session so it
 * lives only in memory and is cleared when the browser closes - matching the
 * PRIVACY.md guarantee that locked-vault entries are temporary and never
 * persisted to disk.
 */
export async function getBufferKey(): Promise<CryptoKey> {
    const stored = await chrome.storage.session.get<Record<string, any>>(BUFFER_KEY);
    if (stored[BUFFER_KEY]) return importKey(stored[BUFFER_KEY]);
    const key = await generateAesKey();
    await chrome.storage.session.set({ [BUFFER_KEY]: await exportKey(key) });
    return key;
}

/**
 * Reads a buffered value, transparently decrypting it. Also handles values
 * written by older versions in plaintext.
 */
export async function readBuffer<T = any>(name: string): Promise<T | null> {
    const stored = await chrome.storage.session.get<Record<string, any>>(name);
    const raw = stored[name];
    if (raw === undefined) return null;
    if (typeof raw === 'string') {
        const key = await getBufferKey();
        const decrypted = await decryptDataStrict<T>(key, raw);
        if (decrypted === DECRYPT_FAILED) {
            // A lock or a corrupt buffer must not read as an empty one: the
            // flush path clears buffers it believes were merged, so silence
            // here would delete the buffered records.
            captureError('storage', new Error(`buffered ${name} could not be decrypted`), 'buffer_read_failed', { name });
            throw new Error(`Buffered ${name} is unreadable`);
        }
        return decrypted ?? null;
    }
    return raw as T;
}

/** Encrypts and writes a value into the in-memory (session) buffer. */
export async function writeBuffer(name: string, value: any): Promise<void> {
    const key = await getBufferKey();
    await chrome.storage.session.set({ [name]: await encryptData(key, value) });
}

/**
 * Limits for the locked-vault site buffer. The buffer is one encrypted value in
 * chrome.storage.session, which Chrome caps at 10 MB for the whole session, so
 * it is bounded twice: at most 500 sites, and at most 4 MB of JSON before
 * encryption. A worst-case site record with enriched details is about 134 KB,
 * so the byte limit is the one that protects the quota; the count limit stops
 * many small records from making the read-modify-write slow. Base64 adds about
 * a third, so 4 MB of JSON stores at roughly 5.4 MB and leaves room for the
 * other buffers and the vault key.
 */
export const BUFFERED_SITE_MAX = 500;
export const BUFFERED_SITE_BYTES = 4 * 1024 * 1024;

/**
 * Trims the locked-vault site buffer to both limits, dropping the site analyzed
 * longest ago first, the same order the site cache cap uses. The trim is logged
 * at warn because the dropped entries were never written to disk and cannot be
 * recovered.
 */
export function trimBufferedSiteCache(map: Record<string, SiteRiskData>): number {
    const entries = Object.entries(map);
    if (entries.length === 0) return 0;

    // Measure each entry as it is written: quoted domain, colon, value, comma.
    // The sum overestimates the whole object by at most one comma, so a total
    // under the budget always serializes under the budget.
    const encoder = new TextEncoder();
    const encodedSize = (value: unknown) => encoder.encode(JSON.stringify(value) ?? '').length;
    const sizes = new Map<string, number>();
    let totalBytes = 2; // the enclosing braces
    for (const [domain, site] of entries) {
        const size = encodedSize(domain) + 1 + encodedSize(site) + 1;
        sizes.set(domain, size);
        totalBytes += size;
    }

    const overCount = Math.max(0, entries.length - BUFFERED_SITE_MAX);
    if (overCount === 0 && totalBytes <= BUFFERED_SITE_BYTES) return 0;

    entries.sort(([, a], [, b]) => Number(a.lastAnalyzed ?? 0) - Number(b.lastAnalyzed ?? 0));
    let removed = 0;
    for (const [domain] of entries) {
        if (removed >= overCount && totalBytes <= BUFFERED_SITE_BYTES) break;
        delete map[domain];
        totalBytes -= sizes.get(domain) ?? 0;
        removed += 1;
    }
    if (removed === 0) return 0;
    logEvent('storage', 'warn', 'buffered_site_cache_trimmed', 'Trimmed the locked-vault site buffer to its limits', {
        removed,
        remaining: entries.length - removed,
        bytes: totalBytes,
    });
    return removed;
}

/**
 * Limits for the locked-vault detector log buffer. The flush path keeps at
 * most 5,000 logs, but that journal is read back only after an unlock, and the
 * session area is shared with the site buffer and every other writer. Without
 * a bound here, a long locked session grew this buffer for every navigation
 * and could reach the 10 MB quota silently. Base64 adds about a third, so the
 * 512 KB JSON budget stores at roughly 0.7 MB and keeps the measured total
 * under the quota even when every other writer is at its cap.
 */
export const BUFFERED_LOG_MAX = 1_000;
export const BUFFERED_LOG_BYTES = 512 * 1024;

/**
 * Trims the locked-vault detector log buffer, dropping the oldest entries
 * first, the same order the flush and the site buffer use. The trim is logged
 * at warn because the dropped entries were never written to disk. The newest
 * entry is always kept, so the current page's findings survive even if one
 * record is larger than the whole budget.
 */
export function trimBufferedDetectorLogs(logs: import('./types').DetectorLogEntry[]): number {
    if (logs.length === 0) return 0;
    const encoder = new TextEncoder();
    const sizeOf = (entry: unknown) => encoder.encode(JSON.stringify(entry) ?? '').length;

    const overCount = Math.max(0, logs.length - BUFFERED_LOG_MAX);
    const totalBytes = logs.reduce((sum, entry) => sum + sizeOf(entry) + 1, 2);
    if (overCount === 0 && totalBytes <= BUFFERED_LOG_BYTES) return 0;

    // Walk from the newest entry and keep what fits both limits.
    let keptBytes = 2;
    let kept = 0;
    for (let index = logs.length - 1; index >= 0 && kept < BUFFERED_LOG_MAX; index -= 1) {
        const size = sizeOf(logs[index]) + 1;
        if (kept > 0 && keptBytes + size > BUFFERED_LOG_BYTES) break;
        keptBytes += size;
        kept += 1;
    }
    const removed = logs.length - kept;
    if (removed === 0) return 0;
    logs.splice(0, removed);
    logEvent('storage', 'warn', 'buffered_detector_logs_trimmed', 'Trimmed the locked-vault detector log buffer to its limits', {
        removed,
        remaining: logs.length,
        bytes: keptBytes,
    });
    return removed;
}

/** Stores one site analysis while the vault is locked, then trims to the cap. */
export async function bufferSiteData(site: SiteRiskData): Promise<void> {
    if (!site?.domain) return;
    const buffered = (await readBuffer<Record<string, SiteRiskData>>('bufferedSiteCache')) || {};
    buffered[site.domain] = site;
    trimBufferedSiteCache(buffered);
    await writeBuffer('bufferedSiteCache', buffered);
}

/**
 * Visits recorded since the lock that are not in the encrypted store yet. Sums
 * the per-site counts, because the buffer holds one record per domain with a
 * cumulative count rather than one record per visit.
 */
export async function getBufferedVisitCount(): Promise<number> {
    const buffered = await readBuffer<Record<string, SiteRiskData>>('bufferedSiteCache');
    if (!buffered) return 0;
    let visits = 0;
    for (const site of Object.values(buffered)) {
        const count = Number(site?.visitCount);
        if (Number.isFinite(count) && count > 0) visits += count;
    }
    return visits;
}

// =============================================================================
// DEFAULT VALUES
// These are used when data doesn't exist yet (first install)
// =============================================================================

/**
 * Default settings for a new user.
 * These are sensible defaults that work well for most people.
 */
const DEFAULT_SETTINGS: UserSettings = {
    enabled: true,                // Extension is active
    notifications: true,          // Show alerts for risky sites
    theme: 'system',              // Match your OS theme (light/dark)
    whitelist: [],                // Sites you've marked as always safe
    blacklist: [],                // Sites you've marked as always dangerous
    logRetentionDays: 30,         // Days to keep activity logs before auto-deletion
    databaseRefreshDays: 7,       // Background ratings refresh every 7 days by default; the sweep sends no browsing data. Existing installs keep 0 (migration 1 -> 2).
    enableCloudTosdr: false,      // Live rating updates defaults to false (privacy-first)
    displayMode: 'sidebar',       // Open the side panel when clicking the extension icon
    enableLocalSummaries: false,  // Local-model requests are opt-in
    localSummaryModel: 'qwen3.5:0.8b', // Edit to the exact model name installed in Ollama
    enableLocalPolicyReports: false, // Policy text is sent only when opted in and an unrated site is viewed
    weeklyDigest: true,           // Once-a-week in-app summary; computed from local data only
    devMode: false               // Verbose diagnostics are off until explicitly enabled
};

/**
 * Default app state for a new user.
 * Everyone starts with a perfect privacy score!
 */
const DEFAULT_STATE: AppState = {
    ups: 100,                     // User Privacy Score (starts at 100)
    sitesAnalyzed: 0,             // Number of sites we've analyzed
    trackersDetected: 0,          // Total trackers found across all sites
    piiEventsCount: 0             // Times you've entered personal info
};

/**
 * Shared implementation for addDetectorLog / addDetectorLogs. Reads the
 * encrypted log array once, appends, applies retention + the 1,000-entry cap,
 * and writes back once.
 */
async function persistDetectorLogs(
    newLogs: Array<Omit<import('./types').DetectorLogEntry, 'id' | 'timestamp'>>,
    key?: CryptoKey | null
): Promise<void> {
    const result = await chrome.storage.local.get('detectorLogs');
    const raw = result.detectorLogs;

    // Decrypt existing logs if they are encrypted
    let logs: import('./types').DetectorLogEntry[];
    if (key && typeof raw === 'string') {
        const decrypted = await decryptDataStrict<import('./types').DetectorLogEntry[]>(key, raw);
        if (decrypted === DECRYPT_FAILED) {
            // The stored journal exists but cannot be read. Writing the new logs
            // would replace it with a one-entry array, so drop only this input.
            captureError('storage', new Error('detectorLogs could not be decrypted'), 'detector_logs_unreadable');
            return;
        }
        logs = decrypted || [];
    } else if (typeof raw === 'string') {
        // Vault is locked and data is encrypted, buffer the new logs in the
        // encrypted session buffer so they are not lost.
        const buffered = (await readBuffer<import('./types').DetectorLogEntry[]>('bufferedDetectorLogs')) || [];
        const stamped = newLogs.map(log => ({
            ...log,
            id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
            timestamp: Date.now()
        }));
        const combined = [...buffered, ...stamped];
        trimBufferedDetectorLogs(combined);
        await writeBuffer('bufferedDetectorLogs', combined);
        return;
    } else {
        logs = (raw || []) as import('./types').DetectorLogEntry[];
    }

    for (const log of newLogs) {
        logs.push({
            ...log,
            id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
            timestamp: Date.now()
        });
    }

    // Cleanup old logs based on retention policy
    const settings = await storage.getSettings();
    const retentionDays = settings.logRetentionDays || 0; // 0 = forever
    const now = Date.now();
    const retentionMs = retentionDays * 24 * 60 * 60 * 1000;

    let filteredLogs = logs;
    if (retentionDays > 0) {
        filteredLogs = logs.filter(l => (now - l.timestamp) < retentionMs);
    }

    // Keep max 5000 logs, remove oldest if exceeded
    if (filteredLogs.length > 5000) {
        filteredLogs = filteredLogs.slice(-5000);
    }

    // Encrypt on write when key is available
    if (key) {
        await storage.set({ detectorLogs: await encryptData(key, filteredLogs) as any });
    } else {
        await storage.set({ detectorLogs: filteredLogs });
    }
}

/**
 * Notification writes read the encrypted list before rewriting it. While the
 * vault is locked that list cannot be decrypted, and writing an empty array over
 * it would erase every stored notification, so the write is refused.
 */
async function notificationsWritable(key: CryptoKey | null): Promise<boolean> {
    if (key) return true;
    const current = await chrome.storage.local.get('notifications');
    if (typeof current.notifications !== 'string') return true;
    logEvent('storage', 'warn', 'notifications_write_blocked_locked', 'Skipped a notification update while the vault is locked');
    return false;
}

/**
 * Reads notifications for a read-modify-write cycle. Returns null when the
 * stored list exists but cannot be decrypted, so the caller must not write an
 * empty list over the user's notifications.
 */
async function readNotificationsForWrite(
    key: CryptoKey | null
): Promise<import('./types').NotificationEvent[] | null> {
    const result = await chrome.storage.local.get('notifications');
    const raw = result.notifications;
    if (key && typeof raw === 'string') {
        const decrypted = await decryptDataStrict<import('./types').NotificationEvent[]>(key, raw);
        if (decrypted === DECRYPT_FAILED) {
            captureError('storage', new Error('notifications could not be decrypted'), 'notifications_write_unreadable');
            return null;
        }
        return decrypted || [];
    }
    if (typeof raw === 'string') return null;
    return (raw || []) as import('./types').NotificationEvent[];
}

export const storage = {
    get: async <K extends keyof StorageSchema>(keys: K | K[]): Promise<Pick<StorageSchema, K>> => {
        return chrome.storage.local.get(keys) as Promise<Pick<StorageSchema, K>>;
    },

    set: async (items: Partial<StorageSchema>): Promise<void> => {
        try {
            await chrome.storage.local.set(items);
        } catch (error: any) {
            if (error?.message?.includes('QUOTA_BYTES') || error?.name === 'QuotaExceededError') {
                // Session log only: writing this to the durable error log during a
                // quota failure would fail the same way it just did.
                logEvent('storage', 'error', 'quota_exceeded', 'chrome.storage.local quota exceeded', {
                    error: String(error),
                });
                if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('QUOTA_EXCEEDED'));
                } else {
                    chrome.runtime.sendMessage({ type: 'QUOTA_EXCEEDED' }).catch((notifyError) => {
                        logEvent('storage', 'error', 'quota_notify_failed', 'Could not notify the background about the quota failure', {
                            error: String(notifyError),
                        });
                    });
                }
            }
            throw error;
        }
    },

    // Helper to get all settings with defaults applied
    getSettings: async (): Promise<UserSettings> => {
        const result = await chrome.storage.local.get('settings');
        return { ...DEFAULT_SETTINGS, ...(result.settings || {}) };
    },

    // Serializes settings writes. A caller may pass a partial patch or a reducer
    // that computes the patch from the freshest stored settings inside the
    // chain, so concurrent read-modify-write callers (two allow toggles, an
    // allow toggle and a background confirmation) never overwrite each other.
    updateSettings: (function() {
        let chain: Promise<void> = Promise.resolve();
        return (settings: Partial<UserSettings> | ((current: UserSettings) => Partial<UserSettings>)): Promise<void> => {
            const run = chain.then(async () => {
                const current = await storage.getSettings();
                const patch = typeof settings === 'function' ? settings(current) : settings;
                await storage.set({ settings: { ...current, ...patch } });
            });
            // Keep the chain alive after a failed write so later writes still run.
            chain = run.catch((error) => captureError('storage', error, 'settings_write_failed'));
            return run;
        };
    })(),

    // Helper to get app state with defaults
    getState: async (): Promise<AppState> => {
        const result = await chrome.storage.local.get('state');
        return { ...DEFAULT_STATE, ...(result.state || {}) };
    },

    // Serializes state writes. A shared chain guarantees every caller's write is
    // applied in order and every returned promise resolves exactly once, the
    // previous debounced implementation could orphan a caller's promise (clearing
    // its timer) and permanently hang the telemetry write queue.
    updateState: (function() {
        let chain: Promise<void> = Promise.resolve();
        // Accepts either a partial patch or a reducer that computes the patch
        // from the freshest state inside the serialized chain. Reducers avoid
        // lost updates when two callers increment a counter concurrently.
        return (state: Partial<AppState> | ((current: AppState) => Partial<AppState>)): Promise<void> => {
            const run = chain.then(async () => {
                const current = await storage.getState();
                const patch = typeof state === 'function' ? state(current) : state;
                await storage.set({ state: { ...current, ...patch } });
            });
            // Keep the chain alive even if this write fails, so later writes still run.
            chain = run.catch((error) => captureError('storage', error, 'state_write_failed'));
            return run;
        };
    })(),

    // ==========================================================================
    // Add a detector log entry.
    // Pass `key` (the vault CryptoKey) to encrypt the log on write.
    // ==========================================================================
    addDetectorLog: async (
        log: Omit<import('./types').DetectorLogEntry, 'id' | 'timestamp'>,
        key?: CryptoKey | null
    ): Promise<void> => {
        await persistDetectorLogs([log], key);
    },

    // Bulk variant: appends many logs with a single read-decrypt-encrypt-write
    // cycle instead of one per entry (used by the page-analysis pipeline).
    addDetectorLogs: async (
        logs: Array<Omit<import('./types').DetectorLogEntry, 'id' | 'timestamp'>>,
        key?: CryptoKey | null
    ): Promise<void> => {
        if (!logs.length) return;
        await persistDetectorLogs(logs, key);
    },

    // Returns the vault CryptoKey from session storage, or null when locked.
    getVaultKey: async (): Promise<CryptoKey | null> => {
        const session = await chrome.storage.session.get<{ cryptoKeyHex?: string }>('cryptoKeyHex');
        return session.cryptoKeyHex ? importKey(session.cryptoKeyHex) : null;
    },

    // Writes one baseline point into `scoreHistory`, so a brand-new account has a
    // starting value to chart. The score is derived from handovers and browsing
    // writes no history of its own (only a handover, the daily snapshot, or this
    // seed does), so without it the Overview ring and chart would read "No data
    // yet" until the first handover, which looks like a broken dashboard.
    // An existing history is never overwritten: an imported backup brings its own.
    seedScoreHistoryBaseline: async (key: CryptoKey): Promise<void> => {
        const stored = await chrome.storage.local.get('scoreHistory');
        if (stored.scoreHistory !== undefined) return;
        const seed: import('./types').ScoreHistoryEntry[] = [{
            timestamp: Date.now(),
            ups: DEFAULT_STATE.ups,
            avgSiteRisk: 0,
            reason: 'Account created',
        }];
        await storage.set({ scoreHistory: await encryptData(key, seed) as any });
    },

    // Reads detector logs, transparently decrypting them when the vault is
    // unlocked. Returns [] when the vault is locked (data is unreadable).
    getDetectorLogs: async (key?: CryptoKey | null): Promise<any[]> => {
        const result = await chrome.storage.local.get('detectorLogs');
        const raw = result.detectorLogs;
        if (key && typeof raw === 'string') {
            const decrypted = await decryptDataStrict<any[]>(key, raw);
            if (decrypted === DECRYPT_FAILED) {
                captureError('storage', new Error('detectorLogs could not be decrypted'), 'detector_logs_read_failed');
                return [];
            }
            return decrypted || [];
        }
        if (typeof raw === 'string') return []; // locked, cannot decrypt
        return (raw || []) as any[];
    },

    // Removes detector logs matching a predicate, re-encrypting on write.
    removeDetectorLogs: async (
        predicate: (log: any) => boolean,
        key?: CryptoKey | null
    ): Promise<void> => {
        const result = await chrome.storage.local.get('detectorLogs');
        const raw = result.detectorLogs;
        let logs: any[];
        if (key && typeof raw === 'string') {
            const decrypted = await decryptDataStrict<any[]>(key, raw);
            if (decrypted === DECRYPT_FAILED) {
                captureError('storage', new Error('detectorLogs could not be decrypted'), 'detector_logs_remove_unreadable');
                return;
            }
            logs = decrypted || [];
        } else if (typeof raw === 'string') {
            return; // locked, cannot safely rewrite an encrypted journal
        } else {
            logs = (raw || []) as any[];
        }
        const filtered = logs.filter((log) => !predicate(log));
        if (key) {
            await storage.set({ detectorLogs: await encryptData(key, filtered) as any });
        } else {
            await storage.set({ detectorLogs: filtered });
        }
    },

    // Clean up old logs based on retention policy
    cleanupOldLogs: async (key?: CryptoKey | null): Promise<void> => {
        const settings = await storage.getSettings();
        const retentionDays = settings.logRetentionDays || 0;

        if (retentionDays === 0) return; // Keep forever

        const result = await chrome.storage.local.get('detectorLogs');
        const raw = result.detectorLogs;

        let logs: import('./types').DetectorLogEntry[];
        if (key && typeof raw === 'string') {
            const decrypted = await decryptDataStrict<import('./types').DetectorLogEntry[]>(key, raw);
            if (decrypted === DECRYPT_FAILED) {
                // Never treat an unreadable journal as an empty one: writing the
                // filtered result back would delete every stored log.
                captureError('storage', new Error('detectorLogs could not be decrypted'), 'log_cleanup_unreadable');
                return;
            }
            logs = decrypted || [];
        } else if (typeof raw === 'string') {
            return; // Can't clean up encrypted data without the key
        } else {
            logs = (raw || []) as import('./types').DetectorLogEntry[];
        }

        const now = Date.now();
        const retentionMs = retentionDays * 24 * 60 * 60 * 1000;
        const filteredLogs = logs.filter(l => (now - l.timestamp) < retentionMs);

        if (key) {
            await storage.set({ detectorLogs: await encryptData(key, filteredLogs) as any });
        } else {
            await storage.set({ detectorLogs: filteredLogs });
        }
    },

    // ==========================================================================
    // Canonical clear/reset paths. These REMOVE keys (rather than writing
    // plaintext sentinels over encrypted fields) so the store never ends up in
    // a mixed plaintext/encrypted state. Readers already default to []/{}
    // when a key is absent.
    // ==========================================================================

    // Removes activity logs (general logs, detector logs, the error log) and
    // their buffers. It deliberately keeps `piiDetections`: that journal is the
    // record the User Privacy Score and the Footprint ledger are derived from,
    // and the Clear Activity Logs dialog promises the score stays intact
    // (record 0013: the score must not move when records are edited). The PII
    // journal is cleared only by resetScore, which resets the score as well.
    clearActivityLogs: async (): Promise<void> => {
        await chrome.storage.local.remove([
            'logs',
            'detectorLogs',
            'errorLog',
            // Generated policy reports are part of the activity record the
            // dialog promises to delete.
            'localPolicyReports',
        ]);
        await chrome.storage.session.remove([
            'bufferedDetectorLogs',
        ]);
    },

    // Resets the privacy score and wipes browsing-history-derived data.
    resetScore: async (): Promise<void> => {
        // The derived score reads crossSiteExposure, the journal, and the PII
        // events, so all three are cleared together. Removing only some would
        // leave the score disagreeing with the ledger.
        await chrome.storage.local.remove([
            'scoreHistory',
            'crossSiteExposure',
            'piiDetections',
        ]);
        await removeSiteCache();
        await chrome.storage.session.remove([
            'bufferedScoreHistory',
            'bufferedSiteCache',
            'bufferedExposure',
            'bufferedPii',
        ]);
        await storage.updateState({
            ups: DEFAULT_STATE.ups,
            sitesAnalyzed: DEFAULT_STATE.sitesAnalyzed,
            trackersDetected: DEFAULT_STATE.trackersDetected,
            piiEventsCount: DEFAULT_STATE.piiEventsCount,
            currentSite: undefined,
        });
    },

    // Full factory reset: clears local + session storage.
    clearAll: async (): Promise<void> => {
        await chrome.storage.local.clear();
        await chrome.storage.session.clear();
    },

    // Get storage usage info
    getStorageUsage: async (): Promise<{ bytesInUse: number; quota: number }> => {
        const bytesInUse = await chrome.storage.local.getBytesInUse();
        // The manifest requests `unlimitedStorage`, so there is no practical cap.
        // Report quota 0 so the UI shows bytes used only. QUOTA_BYTES still
        // returns 10 MB even under unlimitedStorage, so it must not be shown.
        return { bytesInUse, quota: 0 };
    },

    // Cross-site exposure tracking methods

    /**
     * Record that a PII type was shared with a specific domain.
     * Pass `key` (the vault CryptoKey) to encrypt the exposure map on write.
     */
    addExposure: async (fieldType: string, domain: string, key?: CryptoKey | null): Promise<void> => {
        const result = await chrome.storage.local.get('crossSiteExposure');
        const raw = result.crossSiteExposure;

        // Decrypt existing exposure map if it is encrypted
        let exposure: import('./types').CrossSiteExposure;
        if (key && typeof raw === 'string') {
            const decrypted = await decryptDataStrict<import('./types').CrossSiteExposure>(key, raw);
            if (decrypted === DECRYPT_FAILED) {
                captureError('storage', new Error('crossSiteExposure could not be decrypted'), 'exposure_unreadable');
                return;
            }
            exposure = decrypted || {};
        } else if (typeof raw === 'string') {
            // Vault locked and data is encrypted, buffer instead of dropping.
            const buffered = (await readBuffer<import('./types').CrossSiteExposure>('bufferedExposure')) || {};
            if (!buffered[fieldType]) buffered[fieldType] = [];
            if (!buffered[fieldType].includes(domain)) {
                buffered[fieldType] = trimExposureDomains([...buffered[fieldType], domain]);
                await writeBuffer('bufferedExposure', buffered);
                logEvent('storage', 'debug', 'exposure_buffered', 'Cross-site exposure buffered while the vault is locked', {
                    fieldType,
                    sites: buffered[fieldType].length,
                });
            }
            return;
        } else {
            exposure = (raw || {}) as import('./types').CrossSiteExposure;
        }

        // Initialize array if needed
        if (!exposure[fieldType]) {
            exposure[fieldType] = [];
        }

        // Add domain if not already tracked
        if (!exposure[fieldType].includes(domain)) {
            const before = exposure[fieldType].length;
            exposure[fieldType] = trimExposureDomains([...exposure[fieldType], domain]);

            if (key) {
                await storage.set({ crossSiteExposure: await encryptData(key, exposure) as any });
            } else {
                await storage.set({ crossSiteExposure: exposure });
            }
            // Trimming silently would look like the ledger lost a site, so the
            // one case where an entry is ever dropped is stated in the log.
            logEvent('storage', 'debug', 'exposure_recorded', 'Cross-site exposure recorded', {
                fieldType,
                sites: exposure[fieldType].length,
                trimmed: before + 1 > MAX_EXPOSURE_DOMAINS_PER_TYPE,
            });
        }
    },

    /**
     * Get count of sites that have received a specific PII type.
     * Pass `key` to decrypt if the data is stored encrypted.
     */
    getExposureCount: async (fieldType: string, key?: CryptoKey | null): Promise<number> => {
        const result = await chrome.storage.local.get('crossSiteExposure');
        const raw = result.crossSiteExposure;
        let exposure: import('./types').CrossSiteExposure;
        if (key && typeof raw === 'string') {
            const decrypted = await decryptDataStrict<import('./types').CrossSiteExposure>(key, raw);
            if (decrypted === DECRYPT_FAILED) {
                captureError('storage', new Error('crossSiteExposure could not be decrypted'), 'exposure_count_unreadable');
                return 0;
            }
            exposure = decrypted || {};
        } else {
            exposure = (typeof raw === 'string' ? {} : raw || {}) as import('./types').CrossSiteExposure;
        }
        return exposure[fieldType]?.length || 0;
    },

    /**
     * Get list of sites that have received a specific PII type.
     * Pass `key` to decrypt if the data is stored encrypted.
     */
    getExposureSites: async (fieldType: string, key?: CryptoKey | null): Promise<string[]> => {
        const result = await chrome.storage.local.get('crossSiteExposure');
        const raw = result.crossSiteExposure;
        let exposure: import('./types').CrossSiteExposure;
        if (key && typeof raw === 'string') {
            const decrypted = await decryptDataStrict<import('./types').CrossSiteExposure>(key, raw);
            if (decrypted === DECRYPT_FAILED) {
                captureError('storage', new Error('crossSiteExposure could not be decrypted'), 'exposure_sites_unreadable');
                return [];
            }
            exposure = decrypted || {};
        } else {
            exposure = (typeof raw === 'string' ? {} : raw || {}) as import('./types').CrossSiteExposure;
        }
        return exposure[fieldType] || [];
    },

    /**
     * Get all cross-site exposure data.
     * Pass `key` to decrypt if the data is stored encrypted.
     */
    getAllExposure: async (key?: CryptoKey | null): Promise<import('./types').CrossSiteExposure | null> => {
        const result = await chrome.storage.local.get('crossSiteExposure');
        const raw = result.crossSiteExposure;
        if (key && typeof raw === 'string') {
            const decrypted = await decryptDataStrict<import('./types').CrossSiteExposure>(key, raw);
            if (decrypted === DECRYPT_FAILED) {
                captureError('storage', new Error('crossSiteExposure could not be decrypted'), 'exposure_read_unreadable');
                return null;
            }
            return decrypted || {};
        }
        return (typeof raw === 'string' ? null : raw || {}) as import('./types').CrossSiteExposure;
    },

    // ============================================
    // Notification Methods
    // ============================================

    /**
     * Add a new notification event.
     * Pass `key` (the vault CryptoKey) to encrypt notifications on write.
     */
    addNotification: async (
        notification: Omit<import('./types').NotificationEvent, 'id' | 'timestamp' | 'read'>,
        key?: CryptoKey | null
    ): Promise<string> => {
        // UI callers omit the key. Resolve it here, the same way markAsRead does,
        // so a notification written from the dashboard while the vault is
        // unlocked is encrypted and stored now instead of waiting in the
        // locked-vault buffer.
        const k = key === undefined ? await storage.getVaultKey() : key;
        const result = await chrome.storage.local.get('notifications');
        const raw = result.notifications;

        // Decrypt existing notifications if they are encrypted
        let notifications: import('./types').NotificationEvent[];
        if (k && typeof raw === 'string') {
            const decrypted = await decryptDataStrict<import('./types').NotificationEvent[]>(k, raw);
            if (decrypted === DECRYPT_FAILED) {
                // Writing an empty list would drop every stored notification.
                captureError('storage', new Error('notifications could not be decrypted'), 'notifications_unreadable');
                return '';
            }
            notifications = decrypted || [];
        } else if (typeof raw === 'string') {
            // Vault locked and data is encrypted, buffer instead of dropping.
            const buffered = (await readBuffer<import('./types').NotificationEvent[]>('bufferedNotifications')) || [];
            const id = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
            const newNotification: import('./types').NotificationEvent = {
                ...notification,
                id,
                timestamp: Date.now(),
                read: false
            };
            await writeBuffer('bufferedNotifications', [newNotification, ...buffered].slice(0, 100));
            return id;
        } else {
            notifications = (raw || []) as import('./types').NotificationEvent[];
        }

        const id = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        const newNotification: import('./types').NotificationEvent = {
            ...notification,
            id,
            timestamp: Date.now(),
            read: false
        };

        // Add to beginning (most recent first)
        notifications.unshift(newNotification);

        // Keep max 100 notifications
        const trimmedNotifications = notifications.slice(0, 100);

        if (k) {
            await storage.set({ notifications: await encryptData(k, trimmedNotifications) as any });
        } else {
            await storage.set({ notifications: trimmedNotifications });
        }
        return id;
    },

    /**
     * Get all notifications, optionally limited.
     * Pass `key` to decrypt if the data is stored encrypted.
     */
    getNotifications: async (limit?: number, key?: CryptoKey | null): Promise<import('./types').NotificationEvent[]> => {
        const result = await chrome.storage.local.get('notifications');
        const raw = result.notifications;
        let notifications: import('./types').NotificationEvent[];
        if (key && typeof raw === 'string') {
            const decrypted = await decryptDataStrict<import('./types').NotificationEvent[]>(key, raw);
            if (decrypted === DECRYPT_FAILED) {
                captureError('storage', new Error('notifications could not be decrypted'), 'notifications_read_unreadable');
                return [];
            }
            notifications = decrypted || [];
        } else {
            notifications = (typeof raw === 'string' ? [] : raw || []) as import('./types').NotificationEvent[];
        }
        return limit ? notifications.slice(0, limit) : notifications;
    },

    /**
     * Get count of unread notifications.
     * Pass `key` to decrypt if the data is stored encrypted.
     */
    getUnreadCount: async (key?: CryptoKey | null): Promise<number> => {
        const notifications = await storage.getNotifications(undefined, key);
        return notifications.filter(n => !n.read).length;
    },

    /**
     * Mark a notification as read.
     * Pass `key` to read and re-encrypt.
     */
    markAsRead: async (id: string, key?: CryptoKey | null): Promise<void> => {
        // Resolve the vault key when not supplied so callers without a direct
        // handle to it (the UI) never wipe encrypted notifications by writing
        // back an empty plaintext array.
        const k = key === undefined ? await storage.getVaultKey() : key;
        if (!(await notificationsWritable(k))) return;
        const notifications = await readNotificationsForWrite(k);
        if (!notifications) return;
        const updated = notifications.map(n => n.id === id ? { ...n, read: true } : n);
        if (k) {
            await storage.set({ notifications: await encryptData(k, updated) as any });
        } else {
            await storage.set({ notifications: updated });
        }
    },

    /**
     * Mark all notifications as read.
     * Pass `key` to read and re-encrypt.
     */
    markAllAsRead: async (key?: CryptoKey | null): Promise<void> => {
        const k = key === undefined ? await storage.getVaultKey() : key;
        if (!(await notificationsWritable(k))) return;
        const notifications = await readNotificationsForWrite(k);
        if (!notifications) return;
        const updated = notifications.map(n => ({ ...n, read: true }));
        if (k) {
            await storage.set({ notifications: await encryptData(k, updated) as any });
        } else {
            await storage.set({ notifications: updated });
        }
    },

    /**
     * Clear all notifications. Removes the key so the store never holds a
     * plaintext sentinel where encrypted data used to live.
     */
    clearNotifications: async (): Promise<void> => {
        await chrome.storage.local.remove('notifications');
    },

    /**
     * Remove a specific notification.
     * Pass `key` to read and re-encrypt.
     */
    removeNotification: async (id: string, key?: CryptoKey | null): Promise<void> => {
        const k = key === undefined ? await storage.getVaultKey() : key;
        if (!(await notificationsWritable(k))) return;
        const notifications = await readNotificationsForWrite(k);
        if (!notifications) return;
        const filtered = notifications.filter(n => n.id !== id);
        if (k) {
            await storage.set({ notifications: await encryptData(k, filtered) as any });
        } else {
            await storage.set({ notifications: filtered });
        }
    }
};
