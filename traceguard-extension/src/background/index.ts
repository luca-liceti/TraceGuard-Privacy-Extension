/**
 * =============================================================================
 * BACKGROUND SERVICE WORKER - The "Brain" of TraceGuard
 * =============================================================================
 * 
 * WHAT THIS FILE DOES:
 * This is the main background script that runs behind the scenes in the browser.
 * Think of it as the "brain" of the TraceGuard extension - it doesn't have a 
 * visible interface, but it's always running and managing everything.
 * 
 * KEY RESPONSIBILITIES:
 * 1. Listens for when the extension is installed or the browser starts up
 * 2. Injects the content script (privacy analyzer) into every webpage you visit
 * 3. Receives messages from other parts of the extension and responds to them
 * 4. Calculates and stores privacy scores for websites
 * 5. Tracks when you enter personal information (PII) on websites
 * 6. Sends notifications when something important happens
 * 
 * HOW IT WORKS:
 * - When you visit a website, this script receives analysis data from the content script
 * - It calculates a "Website Safety Score" (WSS) based on various privacy factors
 * - It updates your "User Privacy Score" (UPS) based on your browsing behavior
 * - It stores all this data so you can view it in the dashboard
 * 
 * IMPORTANT CONCEPTS:
 * - WSS (Website Safety Score): How safe a website is (0-100, higher = safer)
 * - UPS (User Privacy Score): Your overall privacy health (0-100, higher = better)
 * - PII: Personally Identifiable Information (like your email, password, phone number)
 * =============================================================================
 */

import { storage, readBuffer, writeBuffer } from '../lib/storage';
import { clearErrorLog, recordError } from '../lib/error-log';
import { enforceSiteCacheCap, ensureSiteCacheMigrated, mergeSiteCacheEntries, readSiteCache, readSiteEntry } from '../lib/site-cache';
import { appendRelayedEvents, captureError, installGlobalErrorHandlers, logEvent, setDevMode, setDiagnosticContext } from '../lib/diagnostics';
import { z } from 'zod';
import { loadBlacklist, checkReputation, refreshBlacklistFromRemote } from './services/reputation';
import { SiteRiskData, ScoreHistoryEntry, PIIDetectionEvent, CrossSiteExposure } from '../lib/types';
import { resolveSyncCurrentSite } from '../lib/site-sync';
import { checkTosDR, clearTosDRCache, refreshTosdrCatalog } from './tosdr-api';
import { capturePolicyText, type PolicyCaptureDeps, type PolicyPageReply } from './policy-capture';
import { extractPolicyDocument } from '../lib/ai/policy-text';
import { policyCandidates } from '../lib/policy-links';
import { evaluateNotificationBudget, readShownNotifications } from '../lib/notification-budget';
import { buildPIILedgerContext, calculatePIIPenalty, evaluatePIIEntry, PIIEntryDecision, type PIILedgerContext } from '../lib/pii';
import { scoreUps, buildHandovers, handoverBaseWeight, type SiteGradeSnapshot } from '../lib/ups';
import { appendScoreHistoryPoint, SCORE_HISTORY_LIMIT } from '../lib/score-history';
import { siteGradesFor } from '../lib/scoring';
import { applyVerdict, findRecordIndex, isActiveDuplicate, isPending, settleAbandonedRecords, stageHandover, type PIIJournalRecord } from '../lib/pii-journal';
import { trimExposureDomains } from '../lib/exposure';
import { encryptData, decryptData, decryptDataStrict, importKey, DECRYPT_FAILED } from '../lib/crypto';
import { preWarmDatabases } from './services/database-loader';
import { handlePageAnalysis as runPageAnalysis } from './handlers/page-analysis';
import { refreshDomainRegistration } from './domain-registration';
import { initNetworkMonitor, setNetworkMonitorEnabled } from './services/network-monitor';
import { isLocalUrl } from '../lib/utils';
import { runDataMigrations } from './services/migrations';
import i18n from '../lib/i18n';
import { clearTabBadge, reapplyTabBadge, evictTabBadge } from './badge-icon';

// Serializes read-modify-write workflows. MV3 can handle messages concurrently;
// without this queue, two visits can overwrite each other's encrypted cache/history.
let telemetryWriteQueue: Promise<void> = Promise.resolve();
function queueTelemetryWrite(task: () => Promise<void>): Promise<void> {
    const next = telemetryWriteQueue.then(task, task);
    telemetryWriteQueue = next.catch(error => captureError('storage', error, 'telemetry_write_failed'));
    return next;
}

async function createNotification(
    notification: Parameters<typeof storage.addNotification>[0],
    key?: CryptoKey | null
) {
    // The record is always written. The budget below decides only whether the
    // user is interrupted, so a rationed notification still appears in the
    // in-app list and the history stays complete.
    const recordId = await storage.addNotification(notification, key);
    const settings = await storage.getSettings();
    try {
        const session = await chrome.storage.session.get('notificationBudget');
        const decision = evaluateNotificationBudget({
            domain: notification.domain ?? null,
            severity: notification.severity,
            shown: readShownNotifications(session.notificationBudget),
            now: Date.now(),
            settings,
        });

        if (!decision.show) {
            logEvent('background', 'debug', 'os_notification_skipped', 'Notification recorded without interrupting the user', {
                reason: decision.reason,
                domain: notification.domain ?? null,
                severity: notification.severity,
            });
            return;
        }

        const params = notification.params ? { ...notification.params } : undefined;
        if (params && typeof params.fieldType === 'string') {
            params.fieldType = i18n.t(params.fieldType);
        }
        const title = notification.titleKey ? i18n.t(notification.titleKey, params) : notification.title;
        const message = notification.messageKey ? i18n.t(notification.messageKey, params) : notification.message;
        // Reuse the stored record id so clicking the OS notification finds its
        // actionUrl instead of always opening the dashboard home.
        await chrome.notifications.create(recordId || `notif-${Date.now()}`, {
            type: 'basic', iconUrl: 'src/assets/icons/icon-128.png', title,
            message, priority: notification.severity === 'critical' ? 2 : 1,
        });

        // Only a shown notification spends the budget, so a failed create does
        // not silently consume an interruption the user never received.
        await chrome.storage.session.set({ notificationBudget: decision.next });
    } catch (error) {
        // An OS notification must never prevent the local event from being saved.
        logEvent('background', 'warn', 'os_notification_failed', 'Unable to create OS notification', { error: String(error) });
    }
}

chrome.notifications.onClicked.addListener(async (notificationId) => {
    // Notifications are stored encrypted whenever the vault has been set up,
    // so decrypt before looking up the clicked id. Without this, every click
    // would fall through to the generic dashboard.
    const key = await getCryptoKey();
    const result = await chrome.storage.local.get('notifications');
    const raw = result.notifications;
    let notifications: any[] = [];
    if (typeof raw === 'string') {
        if (key) notifications = (await decryptData<any[]>(key, raw)) || [];
    } else {
        notifications = Array.isArray(raw) ? raw : [];
    }
    let notification = notifications.find((n: any) => n.id === notificationId);
    if (!notification) {
        // A notification created while the vault was locked lives in the
        // session buffer until the next unlock; its OS notification can still
        // be clicked before that flush.
        try {
            const buffered = (await readBuffer<any[]>('bufferedNotifications')) || [];
            notification = buffered.find((n: any) => n.id === notificationId);
        } catch (error) {
            logEvent('background', 'warn', 'notification_click_buffer_read_failed', 'Could not read buffered notifications for a click', {
                error: String(error),
            });
        }
    }
    
    if (notification && notification.actionUrl) {
        chrome.tabs.create({ url: chrome.runtime.getURL(`src/dashboard/index.html#${notification.actionUrl}`) });
    } else {
        chrome.tabs.create({ url: chrome.runtime.getURL('src/dashboard/index.html') });
    }
});

const DATABASE_REFRESH_ALARM = 'databaseRefresh';
const THREAT_FEED_REFRESH_ALARM = 'threatFeedRefresh';
const CLEANUP_ALARM = 'cleanupLogs';
const DATABASE_REFRESH_OPTIONS = new Set([0, 1, 3, 7, 14, 30]);
// The phishing feed is security, not a preference, so its alarm always runs
// daily. The ratings refresh schedule applies only to preWarmDatabases and the
// ToS;DR catalog, never to the threat feed.
const THREAT_FEED_REFRESH_MINUTES = 24 * 60;

async function configureDatabaseRefresh(days: number | undefined) {
    // An unknown value falls back to off rather than to a network fetch.
    const refreshDays = DATABASE_REFRESH_OPTIONS.has(days ?? 0) ? days ?? 0 : 0;
    await chrome.alarms.create(THREAT_FEED_REFRESH_ALARM, { periodInMinutes: THREAT_FEED_REFRESH_MINUTES });
    if (refreshDays === 0) {
        await chrome.alarms.clear(DATABASE_REFRESH_ALARM);
        return;
    }
    await chrome.alarms.create(DATABASE_REFRESH_ALARM, { periodInMinutes: refreshDays * 24 * 60 });
}

// =============================================================================
// TAB TRACKING
// Keeps the global state in sync with the active tab for the UI (Sidebar/Popup)
// =============================================================================
function siteDomainFromUrl(tabUrl: string | undefined): string | null {
    if (!tabUrl) return null;
    try {
        const url = new URL(tabUrl);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
        return url.hostname;
    } catch {
        return null;
    }
}

// Each sync starts a new generation. A slow shard read from an older tab must
// not write after a newer tab switch has already resolved the active site.
let activeTabSyncVersion = 0;

async function syncActiveTabSiteData(tabUrl: string | undefined) {
    const syncVersion = ++activeTabSyncVersion;
    const domain = siteDomainFromUrl(tabUrl);
    if (!domain) {
        const currentState = await storage.getState();
        if (syncVersion !== activeTabSyncVersion) return;
        if (currentState.currentSite) {
            // Pass only the changed field so concurrent counter writes are never clobbered.
            await storage.updateState({ currentSite: undefined });
        }
        return;
    }
    try {
        const key = await getCryptoKey();
        let siteData: SiteRiskData | undefined;
        if (key) {
            siteData = await readSiteEntry(domain, key);
        } else {
            const buffered = (await readBuffer<Record<string, SiteRiskData>>('bufferedSiteCache')) || {};
            siteData = buffered[domain];
        }
        // A newer tab sync started while this shard was being read.
        if (syncVersion !== activeTabSyncVersion) return;
        const currentState = await storage.getState();
        if (syncVersion !== activeTabSyncVersion) return;

        // Only update if it actually changed to avoid unnecessary re-renders.
        // Persist only non-sensitive fields to plaintext state, the full
        // analysis lives in the encrypted siteCache.
        //
        // This sync's cache read may predate a PAGE_ANALYSIS_RESULT that just
        // landed for the same tab. resolveSyncCurrentSite never downgrades a
        // fresher currentSite, so a fresh analysis is never clobbered back to
        // the "not on any website" empty state.
        const resolution = resolveSyncCurrentSite(domain, siteData, currentState.currentSite);
        if (resolution.changed) {
            if (syncVersion !== activeTabSyncVersion) return;
            await storage.updateState({ currentSite: resolution.next });
        }
    } catch (error) {
        captureError('background', error, 'tab_tracking_sync_failed');
    }
}

async function syncActiveTabFromWindow(windowId: number, requireFocus = false): Promise<void> {
    try {
        if (requireFocus) {
            const win = await chrome.windows.get(windowId);
            if (win && win.focused === false) return;
        }
        const tabs = await chrome.tabs.query({ active: true, windowId });
        if (tabs[0]) await syncActiveTabSiteData(tabs[0].url);
    } catch (error) {
        logEvent('background', 'warn', 'tab_window_sync_failed', 'Could not sync the active tab for a window', {
            windowId, error: String(error),
        });
    }
}

async function syncActiveTabFromLastFocusedWindow(): Promise<void> {
    try {
        const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (tabs[0]) await syncActiveTabSiteData(tabs[0].url);
    } catch (error) {
        logEvent('background', 'warn', 'tab_focus_sync_failed', 'Could not sync the active tab for the focused window', {
            error: String(error),
        });
    }
}

chrome.tabs.onActivated.addListener((activeInfo) => {
    // Only the focused window decides what the side panel shows. A background
    // window opening an extension page must not clear the focused window's site.
    void syncActiveTabFromWindow(activeInfo.windowId, true);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.active) {
        void syncActiveTabFromWindow(tab.windowId, true);
    }
});

chrome.windows.onFocusChanged.addListener((windowId) => {
    if (windowId === chrome.windows.WINDOW_ID_NONE) return;
    void syncActiveTabFromWindow(windowId);
});

async function refreshThreatFeedScheduled() {
    // Best-effort signed threat-feed refresh; bundled snapshot remains on failure.
    try {
        await refreshBlacklistFromRemote();
    } catch (error) {
        logEvent('background', 'warn', 'threat_feed_refresh_failed', 'Threat-feed refresh failed; keeping bundled snapshot', { error: String(error) });
    }
}

async function refreshRatingsScheduled() {
    try {
        await preWarmDatabases();
    } catch (error) {
        // Bundled/last-known snapshots remain available when an update is offline.
        logEvent('background', 'warn', 'database_refresh_failed', 'Scheduled database refresh failed; keeping current data', { error: String(error) });
    }

    // Pull ToS;DR ratings that changed since the bundled catalog shipped. This
    // only runs while live updates are on (it reveals nothing about the user,
    // but it is still a network call the toggle gates). Best-effort: a failure
    // leaves the bundled ratings in place.
    try {
        await refreshTosdrCatalog();
    } catch (error) {
        logEvent('background', 'warn', 'tosdr_catalog_sync_failed', 'Catalog sync failed; keeping bundled ratings', { error: String(error) });
    }
}

async function refreshPrivacyDatabases() {
    await refreshRatingsScheduled();
    await refreshThreatFeedScheduled();
}

async function getCryptoKey(): Promise<CryptoKey | null> {
    const session = await chrome.storage.session.get<Record<string, any>>('cryptoKeyHex');
    if (session.cryptoKeyHex) {
        return importKey(session.cryptoKeyHex);
    }
    return null;
}

/** Returned by `readEncryptedArray` when stored data exists but is unreadable. */
const READ_FAILED = Symbol('read-failed');

/**
 * Reads an encrypted array field for a read-modify-write cycle.
 *
 * `decryptData` reports `null` both when a key is absent and when decryption
 * fails, so a transient failure used to rewrite the collection as empty. This
 * keeps the two apart: `undefined` means absent, `READ_FAILED` means present but
 * unreadable, and the caller must not write in that case.
 */
async function readEncryptedArray<T>(key: CryptoKey, raw: unknown): Promise<T[] | typeof READ_FAILED | undefined> {
    if (raw === undefined || raw === null) return undefined;
    if (typeof raw !== 'string') return Array.isArray(raw) ? (raw as T[]) : [];
    const decrypted = await decryptDataStrict<T[]>(key, raw);
    return decrypted === DECRYPT_FAILED ? READ_FAILED : (decrypted ?? []);
}

async function flushBufferedTelemetry() {
    const key = await getCryptoKey();
    if (!key) return; // Should not happen since UI just set it

    // Buffers are encrypted with the session buffer key, so decrypt each here.
    const [bufferedPii, bufferedScoreHistory, bufferedSiteCache, bufferedDetectorLogs, bufferedNotifications, bufferedExposure] = await Promise.all([
        readBuffer<any[]>('bufferedPii'),
        readBuffer<any[]>('bufferedScoreHistory'),
        readBuffer<Record<string, SiteRiskData>>('bufferedSiteCache'),
        readBuffer<any[]>('bufferedDetectorLogs'),
        readBuffer<any[]>('bufferedNotifications'),
        readBuffer<Record<string, string[]>>('bufferedExposure'),
    ]);
    const local = await chrome.storage.local.get<Record<string, any>>(['piiDetections', 'scoreHistory', 'detectorLogs', 'notifications', 'crossSiteExposure']);

    // Buffers whose target could not be decrypted stay in place: clearing them
    // would drop the buffered entries on top of an unreadable collection.
    const unflushed: string[] = [];

    const mergeArray = async (storageKey: string, bufferName: string, buffered: any[] | null, cap: number) => {
        if (!buffered || buffered.length === 0) return;
        let existing: any[];
        if (typeof local[storageKey] === 'string') {
            const decrypted = await decryptDataStrict<any[]>(key, local[storageKey]);
            if (decrypted === DECRYPT_FAILED) {
                unflushed.push(bufferName);
                captureError('storage', new Error(`${storageKey} could not be decrypted`), 'telemetry_flush_decrypt_failed');
                return;
            }
            existing = decrypted || [];
        } else {
            existing = local[storageKey] || [];
        }
        existing = [...existing, ...buffered];
        if (existing.length > cap) existing = existing.slice(-cap);
        await chrome.storage.local.set({ [storageKey]: await encryptData(key, existing) });
    };

    await mergeArray('piiDetections', 'bufferedPii', bufferedPii, 100);
    await mergeArray('scoreHistory', 'bufferedScoreHistory', bufferedScoreHistory, SCORE_HISTORY_LIMIT);
    await mergeArray('detectorLogs', 'bufferedDetectorLogs', bufferedDetectorLogs, 5000);
    await mergeArray('notifications', 'bufferedNotifications', bufferedNotifications, 100);

    // Flush Site Cache. The sharded writer touches only the shards it needs.
    if (bufferedSiteCache && Object.keys(bufferedSiteCache).length > 0) {
        const merged = await mergeSiteCacheEntries(bufferedSiteCache, key);
        if (!merged) {
            unflushed.push('bufferedSiteCache');
            captureError('storage', new Error('siteCache shards could not be written'), 'telemetry_flush_decrypt_failed');
        }
    }

    // Flush Cross-Site Exposure
    if (bufferedExposure && Object.keys(bufferedExposure).length > 0) {
        const current = typeof local.crossSiteExposure === 'string'
            ? await decryptDataStrict<Record<string, string[]>>(key, local.crossSiteExposure)
            : (local.crossSiteExposure || {});
        if (current === DECRYPT_FAILED) {
            unflushed.push('bufferedExposure');
            captureError('storage', new Error('crossSiteExposure could not be decrypted'), 'telemetry_flush_decrypt_failed');
        } else {
            const exposure = current || {};
            for (const [fieldType, domains] of Object.entries(bufferedExposure)) {
                // Trimmed here too: this union is the other place a type's domain
                // list can grow past the cap.
                exposure[fieldType] = trimExposureDomains(
                    Array.from(new Set([...(exposure[fieldType] || []), ...(domains || [])]))
                );
            }
            await chrome.storage.local.set({ crossSiteExposure: await encryptData(key, exposure) });
        }
    }

    // Clear only the buffers that were merged. An unreadable collection keeps its
    // buffer so nothing is lost while the failure is investigated.
    const bufferNames = ['bufferedPii', 'bufferedScoreHistory', 'bufferedSiteCache', 'bufferedDetectorLogs', 'bufferedNotifications', 'bufferedExposure'];
    const cleared = bufferNames.filter(name => !unflushed.includes(name));
    if (cleared.length > 0) await chrome.storage.session.remove(cleared);
    logEvent('storage', 'debug', 'telemetry_flushed', 'Buffered telemetry merged into encrypted storage', {
        flushed: cleared.length,
        deferred: unflushed.length,
    });

    // Merging the handovers changes the derived score, so recompute it now.
    // Unlock is also a reconcile point: if the last history point differs from
    // the derived score, repair it even when state.ups already agrees.
    await deriveUps(key, { reason: 'Score recalculated after unlock', reconcile: true });
}

interface ScoreHistoryOptions {
    reason?: string;
    avgSiteRisk?: number;
    /** Append even when the score equals the last recorded point (daily snapshot). */
    force?: boolean;
    /** Check and repair history even when this derive did not change the score. */
    reconcile?: boolean;
}

const DEFAULT_SCORE_HISTORY_REASON = 'Score recalculated from open weak-site handovers';

/**
 * Appends one score history point when the derived score differs from the last
 * recorded point, or always when forced. Unreadable history is left untouched
 * so a transient decrypt failure never erases the chart. Returns true when a
 * point was written.
 */
async function recordScoreHistoryPoint(
    key: CryptoKey,
    score: number,
    options: ScoreHistoryOptions = {},
): Promise<boolean> {
    try {
        const stored = await chrome.storage.local.get<Record<string, any>>('scoreHistory');
        const decrypted = await readEncryptedArray<ScoreHistoryEntry>(key, stored.scoreHistory);
        if (decrypted === READ_FAILED) {
            captureError('storage', new Error('scoreHistory could not be decrypted'), 'score_history_unreadable');
            return false;
        }
        const state = await storage.getState();
        const entry: ScoreHistoryEntry = {
            timestamp: Date.now(),
            ups: score,
            avgSiteRisk: options.avgSiteRisk ?? state.currentSite?.wss ?? 0,
            reason: options.reason ?? DEFAULT_SCORE_HISTORY_REASON,
        };
        const { entries, appended } = appendScoreHistoryPoint(decrypted ?? [], entry, { force: options.force });
        if (!appended) return false;
        await chrome.storage.local.set({ scoreHistory: await encryptData(key, entries) });
        logEvent('pii', 'debug', 'score_history_recorded', 'Recorded a privacy score history point', {
            ups: score,
            reason: entry.reason,
            entries: entries.length,
        });
        return true;
    } catch (error) {
        captureError('storage', error, 'score_history_record_failed');
        return false;
    }
}

/**
 * Derives the User Privacy Score from the stored handover record.
 *
 * UPS is not a running total; it is a function of what the user handed over
 * (see lib/ups.ts). Every path that changes the record derives it again, so the
 * score and the Footprint ledger cannot disagree, and a history point is
 * recorded whenever the derived score differs from the last recorded one.
 * Returns null while the vault is locked: the encrypted history is unreadable
 * then, so a score built from the session buffer alone would be wrong, and the
 * unlock path recomputes it and records the point.
 */
async function deriveUps(
    key: CryptoKey | null,
    historyOptions?: ScoreHistoryOptions,
): Promise<number | null> {
    if (!key) return null;
    try {
        const exposure = await storage.getAllExposure(key);
        if (exposure === null) return null;
        const stored = await chrome.storage.local.get<Record<string, any>>('piiDetections');
        const [decrypted, siteCache, closures, settings] = await Promise.all([
            readEncryptedArray<PIIDetectionEvent>(key, stored.piiDetections),
            readSiteCache(key),
            storage.getSiteClosures(key),
            storage.getSettings(),
        ]);
        // An unreadable journal must not read as "nothing was handed over": that
        // would raise the score and record a guessed history point. Leave the
        // stored score untouched until the journal is readable again.
        if (decrypted === READ_FAILED) {
            captureError('storage', new Error('PII journal could not be decrypted'), 'pii_journal_unreadable');
            return null;
        }
        const events = decrypted ?? [];
        // Unreadable closure marks must not read as "nothing was closed": that
        // would silently raise the score. getSiteClosures already recorded the
        // failure; leave the stored score untouched until the data is readable.
        if (closures === null) return null;

        // Price every handover with the site's current grades. The allow list
        // vouches for safety only, never for a weak data grade.
        const whitelist = (settings.whitelist || []).map(w => w.toLowerCase());
        const snapshots: Record<string, SiteGradeSnapshot> = {};
        for (const [domain, site] of Object.entries(siteCache)) {
            const host = domain.toLowerCase();
            const grades = siteGradesFor(site);
            snapshots[domain] = {
                safety: grades.safety,
                data: grades.data,
                trustedForSafety: whitelist.some(w => host === w || host.endsWith('.' + w)),
            };
        }

        const breakdown = scoreUps(buildHandovers(exposure, events, snapshots, closures));
        const previousScore = (await storage.getState()).ups;
        await storage.updateState({
            ups: breakdown.score,
            upsOpenSites: breakdown.openSites,
            upsOpenHandovers: breakdown.openHandovers,
        });
        logEvent('pii', 'debug', 'ups_derived', 'User Privacy Score derived from open weak-site handovers', {
            score: breakdown.score,
            total: breakdown.total,
            openSites: breakdown.openSites,
            openHandovers: breakdown.openHandovers,
            closedSites: Object.keys(closures).length,
            // Provisional entries are recorded but not priced until the card is
            // answered. Showing the count makes a wrong score traceable.
            pending: events.filter(event => (event as { penaltyPending?: boolean }).penaltyPending === true).length,
        });
        // Recording needs a history decrypt, so skip it when this derive did not
        // move the score (page loads derive on every visit). Unlock and startup
        // pass reconcile to catch a stale history even when the score matches.
        if (historyOptions?.force || historyOptions?.reconcile || previousScore !== breakdown.score) {
            await recordScoreHistoryPoint(key, breakdown.score, historyOptions);
        }
        return breakdown.score;
    } catch (error) {
        captureError('pii', error, 'ups_derive_failed');
        return null;
    }
}

/**
 * Applies the derived score and forces a history point, so the chart shows the
 * current open cost even when nothing changed that day. Runs on the daily
 * cleanup alarm.
 */
async function recordUpsSnapshot(key: CryptoKey | null): Promise<void> {
    if (!key) return;
    await deriveUps(key, { reason: 'Daily score snapshot', force: true });
}

// Capture uncaught errors and unhandled rejections from the moment the worker
// starts. Without this, a throw in any async path here disappears silently.
installGlobalErrorHandlers();
setDiagnosticContext('background');
// The session area is never opened to page contexts, because it holds the vault
// key. A content script relays its developer-mode events instead, and the
// DIAGNOSTIC_EVENTS handler below appends them to the shared session log.

// Initialize the network monitor right away to start observing web requests
initNetworkMonitor();

// Honor the master on/off toggle for the network monitor as soon as settings
// are available (and whenever they change below), and sync developer mode so
// verbose diagnostics start flowing as soon as the worker wakes up.
storage.getSettings().then((settings) => {
    setNetworkMonitorEnabled(settings.enabled !== false);
    setDevMode(settings.devMode === true);
    logEvent('startup', 'debug', 'service_worker_started', 'Service worker started', {
        enabled: settings.enabled !== false,
        devMode: settings.devMode === true,
    });
    // Reconcile handovers left waiting on a confirmation card that a terminated
    // worker never resolved, then derive the score so a history point missed by
    // an older worker is repaired. No-ops when the vault is locked; the unlock
    // path runs both once the key exists.
    queueTelemetryWrite(async () => {
        try {
            await settleAbandonedPIIConfirmations();
        } catch (error) {
            captureError('pii', error, 'abandoned_settle_failed');
        }
        const key = await getCryptoKey();
        if (key) await deriveUps(key, { reconcile: true });
    }).catch(error => {
        captureError('pii', error, 'score_history_reconcile_failed');
    });
}).catch(error => {
    captureError('startup', error, 'settings_load_failed');
});

// Settings can change while this worker is already running, most importantly the
// developer mode toggle. Without this listener the worker keeps whatever it read
// at startup, so the background half of the pipeline (page scores, reputation
// checks, enrichment, PII decisions) stays silent until Chrome happens to
// restart it, which looks exactly like "nothing is happening".
chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes.settings) return;
    const next = changes.settings.newValue as { devMode?: boolean; enabled?: boolean; whitelist?: string[] } | undefined;
    const previous = changes.settings.oldValue as { whitelist?: string[] } | undefined;
    // Apply the flag first so this confirmation event is actually captured.
    setDevMode(next?.devMode === true);
    setNetworkMonitorEnabled(next?.enabled !== false);
    logEvent('startup', 'debug', 'settings_synced', 'Settings changed while the worker was running', {
        devMode: next?.devMode === true,
        enabled: next?.enabled !== false,
    });
    // The allow list vouches for a site's safety, so a change there can reprice
    // open handovers at sites that were weak on safety only.
    if (JSON.stringify(previous?.whitelist ?? []) !== JSON.stringify(next?.whitelist ?? [])) {
        queueTelemetryWrite(async () => {
            const key = await getCryptoKey();
            if (key) await deriveUps(key, { reason: 'Allow list changed' });
        }).catch((error) => {
            captureError('pii', error, 'ups_derive_after_allowlist_failed');
        });
    }
});

// =============================================================================
// EXTENSION LIFECYCLE EVENTS
// These functions run when the extension is installed or the browser opens
// =============================================================================

/**
 * This runs ONCE when you first install the extension, or when the extension is updated.
 * It sets up all the initial data the extension needs to work properly.
 */
chrome.runtime.onInstalled.addListener(async () => {
    // Run data migrations before initializing anything else. Migrations fail
    // loudly on a bad step; log and continue so a transient storage error never
    // bricks the extension's startup path.
    try {
        await runDataMigrations();
    } catch (error) {
        captureError('background', error, 'migration_failed_on_install');
    }

    // Load user settings from storage (or use defaults if this is a fresh install)
    const settings = await storage.getSettings();
    await storage.updateSettings(settings);

    // Pre-warm local databases for fast enrichment
    await configureDatabaseRefresh(settings.databaseRefreshDays);
    await chrome.alarms.create(CLEANUP_ALARM, { periodInMinutes: 24 * 60 });
    await refreshPrivacyDatabases();
    await preWarmDatabases();

    // Load the app's current state (privacy score, sites analyzed count, etc.)
    const state = await storage.getState();
    await storage.updateState(state);

    // Load the list of known dangerous websites (the "blacklist")
    await loadBlacklist();

    // Set up how the extension opens (popup window vs sidebar)
    await configureDisplayMode(settings.displayMode || 'sidebar');

    // Sync corrupted/missing state from cache
    await syncStateWithCache();
    await syncActiveTabFromLastFocusedWindow();
});

/**
 * This runs every time you open the browser (not just when the extension is installed).
 * It makes sure the extension is ready to work with fresh data.
 */
chrome.runtime.onStartup.addListener(async () => {
    // Diagnostics are session-scoped. Clear the error list at the stable
    // "browser started" boundary: the service worker restarts far more often,
    // and clearing on every wake would erase errors before they are read.
    await clearErrorLog();

    // Run data migrations before initializing anything else
    try {
        await runDataMigrations();
    } catch (error) {
        captureError('background', error, 'migration_failed_on_startup');
    }

    // Reload the blacklist in case it was updated
    await loadBlacklist();

    // Pre-warm local databases
    await preWarmDatabases();

    // Make sure the display mode matches user preferences
    const settings = await storage.getSettings();
    await configureDatabaseRefresh(settings.databaseRefreshDays);
    await chrome.alarms.create(CLEANUP_ALARM, { periodInMinutes: 24 * 60 });
    await configureDisplayMode(settings.displayMode || 'sidebar');

    // Sync corrupted/missing state from cache
    await syncStateWithCache();
    await syncActiveTabFromLastFocusedWindow();
});

// =============================================================================
// DISPLAY MODE CONFIGURATION
// Lets users choose between popup (small window) or sidebar (panel on the side)
// =============================================================================

/**
 * Configures whether clicking the extension icon opens a popup or a sidebar.
 * 
 * @param mode - Either 'popup' (small floating window) or 'sidebar' (panel on the side)
 */
async function configureDisplayMode(mode: 'popup' | 'sidebar') {
    if (mode === 'sidebar') {
        // Sidebar mode: Disable the popup and make the sidebar open when you click the icon
        await chrome.action.setPopup({ popup: '' });  // Empty string = no popup
        await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
        logEvent('background', 'debug', 'display_mode_set', 'Display mode set to sidebar');
    } else {
        // Popup mode: Enable the popup and disable automatic sidebar opening
        await chrome.action.setPopup({ popup: 'src/popup/index.html' });
        await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
        logEvent('background', 'debug', 'display_mode_set', 'Display mode set to popup');
    }
}

// =============================================================================
// STATE RECOVERY / SYNC
// =============================================================================

/**
 * Heals state and scoreHistory if previous dynamic import crashes left them at 0
 * while siteCache correctly accumulated data.
 */
async function syncStateWithCache() {
    try {
        const key = await getCryptoKey();
        if (!key) {
            logEvent('background', 'debug', 'state_sync_skipped', 'State sync skipped: vault locked');
            return;
        }

        const state = await storage.getState();
        const ready = await ensureSiteCacheMigrated(key);
        if (!ready) {
            logEvent('storage', 'warn', 'state_sync_cache_unreadable', 'State sync skipped: the site cache could not be read');
            return;
        }

        const sites = Object.values(await readSiteCache(key));
        let updated = false;

        // Sync sitesAnalyzed
        if (sites.length > 0 && state.sitesAnalyzed === 0) {
            logEvent('background', 'debug', 'state_sync_started', 'Syncing sitesAnalyzed from siteCache');
            const totalVisits = sites.reduce((sum, site) => sum + (site.visitCount || 1), 0);
            state.sitesAnalyzed = totalVisits;
            
            await storage.updateState(state);
            updated = true;
        }
        
        if (updated) {
            logEvent('background', 'debug', 'state_sync_complete', 'State sync complete');
        }
    } catch (err) {
        captureError('storage', err, 'state_sync_failed');
    }
}

// =============================================================================
// CONTENT SCRIPT INJECTION (REMOVED)
// Now using static content_scripts in manifest.json for performance and compliance.
// =============================================================================

// =============================================================================
// VAULT AUTO-LOCK (idle)
// The vault locks after `autoLockTimeout` minutes of *inactivity*. Activity is
// any message the background worker receives (page analyses while browsing, or
// dashboard/sidepanel/popup messages). `armAutoLock` resets the countdown; the
// one-shot alarm fires only if no activity occurs before it expires.
// =============================================================================
async function armAutoLock(): Promise<void> {
    try {
        const settings = await storage.getSettings();
        const timeout = settings.autoLockTimeout ?? 0;
        if (!(timeout > 0)) {
            await chrome.alarms.clear('autoLockTimer');
            return;
        }
        // Only arm while the vault is actually unlocked (session key present).
        const session = await chrome.storage.session.get('cryptoKeyHex');
        if (!session.cryptoKeyHex) {
            await chrome.alarms.clear('autoLockTimer');
            return;
        }
        // Every activity message resets the full timeout. Throttling resets made
        // the timer fire up to the throttle window early relative to activity.
        await chrome.alarms.create('autoLockTimer', { delayInMinutes: timeout });
    } catch (err) {
        captureError('background', err, 'auto_lock_arm_failed');
    }
}

// =============================================================================
// MESSAGE HANDLING
// Receives and responds to messages from other parts of the extension
// =============================================================================

/**
 * Browser wiring for policy capture.
 *
 * Fetch static policy HTML first, then use an inactive tab only when no fetched
 * candidate yields enough valid text. The background fetch uses the existing
 * host permission, omits cookies, and does not execute page scripts. The fallback
 * uses the browser session and may send applicable cookies.
 */
async function readLimitedResponseText(response: Response, maxChars: number): Promise<string | null> {
    if (!response.body) return null;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) return text + decoder.decode();
            text += decoder.decode(value, { stream: true });
            if (text.length > maxChars) {
                await reader.cancel();
                return null;
            }
        }
    } finally {
        reader.releaseLock();
    }
}

const policyCaptureDeps: PolicyCaptureDeps = {
    async fetchPage(url, timeoutMs) {
        const target = new URL(url);
        if ((target.protocol !== 'https:' && target.protocol !== 'http:') || isLocalUrl(url)) {
            return { ok: false, reason: 'invalid-candidate' };
        }
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetch(url, {
                method: 'GET',
                credentials: 'omit',
                redirect: 'error',
                signal: controller.signal,
                headers: { Accept: 'text/html,application/xhtml+xml' },
            });
            if (!response.ok) return { ok: false, reason: `http-${response.status}` };
            const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
            if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
                return { ok: false, reason: 'not-html' };
            }
            const rawLength = response.headers.get('content-length');
            const declaredLength = rawLength === null ? null : Number(rawLength);
            if (declaredLength !== null && (!Number.isFinite(declaredLength) || declaredLength < 0 || declaredLength > 1_000_000)) {
                return { ok: false, reason: 'response-too-large' };
            }
            const html = await readLimitedResponseText(response, 1_000_000);
            if (html === null) return { ok: false, reason: 'response-too-large' };
            const pageUrl = response.url || url;
            let page: URL;
            try {
                page = new URL(pageUrl);
            } catch {
                return { ok: false, reason: 'invalid-response-url' };
            }
            if ((page.protocol !== 'https:' && page.protocol !== 'http:') || isLocalUrl(pageUrl)) {
                return { ok: false, reason: 'invalid-response-url' };
            }
            const document = extractPolicyDocument(html);
            if (!document || !document.title) {
                return { ok: false, reason: 'unreadable-html' };
            }
            return { ok: true, url: pageUrl, title: document.title, text: document.text };
        } catch (error) {
            logEvent('background', 'warn', 'policy_fetch_failed', 'Could not fetch a static policy document', {
                host: target.hostname,
                error: error instanceof Error ? error.message : String(error),
            });
            return { ok: false, reason: 'fetch-failed' };
        } finally {
            clearTimeout(timeout);
        }
    },
    async openTab(url) {
        try {
            // The fragment makes the content script skip analysis, so reading a
            // policy does not record its domain as a visited site.
            // Mark the tab in the query string so hash-routed policy pages keep
            // their route. The content script skips analysis when this marker is
            // present, so the capture tab never records a visited site.
            let marked = url;
            try {
                const target = new URL(url);
                target.searchParams.set('tg-policy-capture', '1');
                marked = target.toString();
            } catch {
                marked = url.includes('#') ? url : `${url}#tg-policy-capture`;
            }
            const tab = await chrome.tabs.create({ url: marked, active: false });
            return typeof tab?.id === 'number' ? tab.id : null;
        } catch (error) {
            logEvent('background', 'warn', 'policy_fallback_tab_open_failed', 'Could not open a rendered policy fallback tab', {
                error: error instanceof Error ? error.message : String(error),
            });
            return null;
        }
    },
    async readPage(tabId, timeoutMs) {
        const deadline = Date.now() + timeoutMs;
        let last: PolicyPageReply = { ok: false, reason: 'timeout' };
        while (Date.now() < deadline) {
            try {
                const reply = await chrome.tabs.sendMessage(tabId, { type: 'GET_PRIVACY_POLICY_TEXT' }, { frameId: 0 }) as PolicyPageReply;
                if (reply) {
                    last = reply;
                    if (reply.ok) return reply;
                    // These will not change while the page stays open.
                    if (reply.reason === 'invalid-page-url' || reply.reason === 'untrusted-sender') return reply;
                }
            } catch {
                // The content script has not been injected yet; keep waiting.
            }
            await new Promise(resolve => setTimeout(resolve, 400));
        }
        return last;
    },
    async closeTab(tabId) {
        try {
            await chrome.tabs.remove(tabId);
        } catch (error) {
            logEvent('background', 'warn', 'policy_fallback_tab_close_failed', 'Could not close a rendered policy fallback tab', {
                error: error instanceof Error ? error.message : String(error),
            });
        }
    },
};

/**
 * This is the main "message center" of the extension.
 * Other parts of the extension (content scripts, popup, dashboard) send messages here,
 * and this function decides what to do with each type of message.
 * 
 * Think of it like a receptionist who directs calls to the right department.
 */
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (_sender.id !== chrome.runtime.id) {
        logEvent('background', 'warn', 'message_rejected_unknown_sender', 'Rejected message from unknown sender', { senderId: _sender.id });
        return;
    }

    // Verbose only: gives the exported log the message sequence around a
    // failure, which is usually what makes one reproducible.
    logEvent('background', 'debug', 'message_received', String(message?.type ?? 'unknown'), {
        tabId: _sender.tab?.id,
    });

    // Any message from the extension counts as activity, reset the idle timer.
    armAutoLock();

    // The side panel and popup ask for this when they open so they never rely
    // only on tab events that may have fired before the worker existed.
    if (message.type === 'SYNC_ACTIVE_SITE') {
        (async () => {
            const requestedWindowId = typeof message.windowId === 'number' ? message.windowId : undefined;
            let tab: chrome.tabs.Tab | undefined;
            if (requestedWindowId !== undefined) {
                try {
                    const tabs = await chrome.tabs.query({ active: true, windowId: requestedWindowId });
                    tab = tabs[0];
                } catch (error) {
                    logEvent('background', 'warn', 'active_site_window_query_failed', 'Could not query the panel window', {
                        windowId: requestedWindowId, error: String(error),
                    });
                }
            }
            if (!tab) {
                const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
                tab = tabs[0];
            }
            await syncActiveTabSiteData(tab?.url);
            sendResponse({ success: true });
        })().catch((error) => {
            captureError('background', error, 'active_site_sync_failed');
            sendResponse({ success: false, error: String(error) });
        });
        return true;
    }

    if (message.type === 'GET_PRIVACY_POLICY_TEXT') {
        if (_sender.tab || typeof message.expectedDomain !== 'string') {
            sendResponse({ ok: false, reason: 'extension-view-required' });
            return false;
        }
        storage.getSettings().then(async (settings) => {
            if (!settings.enableLocalPolicyReports) {
                sendResponse({ ok: false, reason: 'not-enabled' });
                return;
            }
            const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
            const activeTab = tabs[0];
            if (!activeTab?.id || !activeTab.url) {
                sendResponse({ ok: false, reason: 'page-unavailable' });
                return;
            }
            let activeDomain: string;
            try {
                const activeUrl = new URL(activeTab.url);
                if (activeUrl.protocol !== 'https:' && activeUrl.protocol !== 'http:') {
                    sendResponse({ ok: false, reason: 'page-unavailable' });
                    return;
                }
                activeDomain = activeUrl.hostname.toLowerCase();
            } catch {
                sendResponse({ ok: false, reason: 'page-unavailable' });
                return;
            }
            if (activeDomain !== message.expectedDomain.toLowerCase()) {
                sendResponse({ ok: false, reason: 'active-site-changed' });
                return;
            }
            try {
                const data = await chrome.tabs.sendMessage(activeTab.id, { type: 'GET_PRIVACY_POLICY_TEXT' }, { frameId: 0 });
                sendResponse(data);
            } catch (error) {
                logEvent('background', 'warn', 'policy_text_request_failed', 'Could not read policy text from the active tab', {
                    host: activeDomain,
                    error: error instanceof Error ? error.message : String(error),
                });
                sendResponse({ ok: false, reason: 'page-unavailable' });
            }
        }).catch((error) => {
            logEvent('background', 'warn', 'policy_text_settings_read_failed', 'Could not read local policy report setting', {
                error: error instanceof Error ? error.message : String(error),
            });
            sendResponse({ ok: false, reason: 'settings-unavailable' });
        });
        return true;
    }

    // -------------------------------------------------------------------------
    // POLICY CAPTURE: find and read a policy the user did not navigate to
    // -------------------------------------------------------------------------
    if (message.type === 'CAPTURE_PRIVACY_POLICY') {
        if (_sender.tab || typeof message.expectedDomain !== 'string') {
            sendResponse({ ok: false, reason: 'extension-view-required' });
            return false;
        }
        storage.getSettings().then(async (settings) => {
            if (!settings.enableLocalPolicyReports) {
                sendResponse({ ok: false, reason: 'not-enabled' });
                return;
            }
            const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
            const activeTab = tabs[0];
            if (!activeTab?.id || !activeTab.url) {
                sendResponse({ ok: false, reason: 'page-unavailable' });
                return;
            }
            let activeUrl: URL;
            try {
                activeUrl = new URL(activeTab.url);
            } catch {
                sendResponse({ ok: false, reason: 'page-unavailable' });
                return;
            }
            if (activeUrl.protocol !== 'https:' && activeUrl.protocol !== 'http:') {
                sendResponse({ ok: false, reason: 'page-unavailable' });
                return;
            }
            if (activeUrl.hostname.toLowerCase() !== message.expectedDomain.toLowerCase()) {
                sendResponse({ ok: false, reason: 'active-site-changed' });
                return;
            }

            // Already on a policy page: read it where it is, no extra tab.
            try {
                const current = await chrome.tabs.sendMessage(activeTab.id, { type: 'GET_PRIVACY_POLICY_TEXT' }, { frameId: 0 }) as PolicyPageReply;
                if (current?.ok && current.url && current.title && current.text) {
                    sendResponse(current);
                    return;
                }
            } catch {
                // No content script on this page yet; discovery still works.
            }

            let links: { href: string; text: string }[] = [];
            try {
                const found = await chrome.tabs.sendMessage(activeTab.id, { type: 'FIND_POLICY_LINKS' }, { frameId: 0 }) as { links?: { href: string; text: string }[] };
                if (Array.isArray(found?.links)) links = found.links;
            } catch (error) {
                logEvent('background', 'warn', 'policy_links_scan_failed', 'Could not scan the page for policy links', {
                    host: activeUrl.hostname,
                    error: error instanceof Error ? error.message : String(error),
                });
            }

            const documents = Array.isArray(message.documents)
                ? message.documents
                    .filter((document: unknown) => Boolean(document) && typeof document === 'object')
                    .slice(0, 10)
                : [];
            const candidates = policyCandidates({ pageUrl: activeUrl.href, documents, links });
            if (candidates.length === 0) {
                logEvent('background', 'info', 'policy_capture_no_candidates', 'No policy link or common path was available to capture', {
                    host: activeUrl.hostname,
                });
                sendResponse({ ok: false, reason: 'no-candidates' });
                return;
            }

            const result = await capturePolicyText(candidates, policyCaptureDeps);
            logEvent('background', result.ok ? 'info' : 'warn', 'policy_capture_finished', 'Policy capture finished', {
                host: activeUrl.hostname,
                ok: result.ok,
                attempted: result.attempted,
                reason: result.ok ? null : result.reason,
            });
            sendResponse(result);
        }).catch((error) => {
            logEvent('background', 'warn', 'policy_capture_failed', 'Policy capture failed before reading a page', {
                error: error instanceof Error ? error.message : String(error),
            });
            sendResponse({ ok: false, reason: 'unavailable' });
        });
        return true;
    }

    // -------------------------------------------------------------------------
    // REPUTATION CHECK: Is this website known to be dangerous?

    // -------------------------------------------------------------------------
    // REPUTATION CHECK: Is this website known to be dangerous?
    // -------------------------------------------------------------------------
    if (message.type === 'CHECK_REPUTATION') {
        // Get the URL to check (supports both formats for backward compatibility)
        const url = message.url || (message.domain ? `https://${message.domain}` : undefined);

        if (!url || isLocalUrl(url)) {
            logEvent('background', 'warn', 'reputation_check_no_url', 'Reputation check requested without a valid URL');
            sendResponse({ isBlacklisted: false, score: 100 });  // Assume safe if no URL given
            return true;
        }

        // Check the website's reputation asynchronously
        checkReputation(url).then(reputationResult => {
            const score = typeof reputationResult === 'number' ? reputationResult : reputationResult.score;
            const checks = typeof reputationResult === 'number' ? [] : reputationResult.checks;
            // A score of 0 means the site is blacklisted (dangerous)
            const isBlacklisted = score === 0;
            sendResponse({ isBlacklisted, score, checks });
        }).catch(error => {
            // Fail CLOSED on uncertainty: match checkReputation's own error
            // contract (50 = uncertain), never report a domain as safe (100).
            logEvent('background', 'warn', 'reputation_check_failed', 'Reputation check failed', { error: String(error) });
            sendResponse({ isBlacklisted: false, score: 50, checks: ['Reputation check failed — score uncertain'] });
        });

        return true;  // This tells Chrome to wait for our async response
    }

    // -------------------------------------------------------------------------
    // TOSDR CHECK: What's this website's privacy policy rating?
    // ToS;DR stands for "Terms of Service; Didn't Read" - a database of policy ratings
    // -------------------------------------------------------------------------
    if (message.type === 'CHECK_TOSDR') {
        const url = message.url;

        if (!url) {
            logEvent('background', 'warn', 'tosdr_check_no_url', 'ToS;DR check requested without a URL');
            sendResponse({ found: false, score: 0, source: 'fallback' });
            return true;
        }

        // Check the ToS;DR database for this website's privacy policy rating
        checkTosDR(url).then(result => {
            sendResponse(result);
        }).catch(error => {
            logEvent('background', 'warn', 'tosdr_check_failed', 'ToS;DR check failed', { error: String(error) });
            sendResponse({ found: false, score: 0, source: 'fallback' });
        });

        return true;  // Keep the message channel open for the async response
    }

    // -------------------------------------------------------------------------
    // PAGE ANALYSIS RESULT: Process privacy analysis from a webpage
    // This is the main analysis data that comes from the content script
    // -------------------------------------------------------------------------
    if (message.type === 'PAGE_ANALYSIS_RESULT') {
        // Process the analysis in a separate function (it's complex, so we keep it organized)
        queueTelemetryWrite(async () => {
            await handlePageAnalysis(message, _sender);
            // New grades can reprice the handovers already held at this site.
            const key = await getCryptoKey();
            if (key) {
                const host = siteDomainFromUrl(message.url);
                await deriveUps(key, { reason: host ? `Site grades updated for ${host}` : undefined });
            }
        }).then(() => {
            sendResponse({ success: true });
            // Look up domain age after the analysis is saved, so a registry
            // request never delays page scoring. Only document loads trigger it.
            if (message.isInitialLoad !== false) scheduleDomainRegistrationRefresh(message.url);
        }).catch(error => {
            recordError('Page analysis failed', String(error));
            sendResponse({ success: false, error: String(error) });
        });
        return true;  // Keep channel open for async response
    }

    // -------------------------------------------------------------------------
    // PII DETECTED: User entered personal information on a website
    // This helps us track potential privacy exposure
    // -------------------------------------------------------------------------
    if (message.type === 'PII_DETECTED') {
        // Remember which tab emitted the event so the confirmation card and
        // toast appear there, not on whatever page happens to be foreground.
        let topSite: string | undefined;
        try {
            if (_sender.tab?.url) topSite = new URL(_sender.tab.url).hostname;
        } catch {
            topSite = undefined;
        }
        queueTelemetryWrite(() => handlePIIDetection(message, _sender.tab?.id, topSite)).then(() => {
            sendResponse({ success: true });
        }).catch(error => {
            recordError('PII detection failed', String(error));
            sendResponse({ success: false, error: String(error) });
        });
        return true;  // Keep channel open for async response
    }

    // -------------------------------------------------------------------------
    // ADD_TO_ALLOWLIST: User vouched for a site in the PII confirmation popup
    // -------------------------------------------------------------------------
    if (message.type === 'ADD_TO_ALLOWLIST') {
        const domain = String(message.domain || '').toLowerCase();
        if (!domain) {
            sendResponse({ success: false, error: 'No domain provided' });
            return true;
        }
        storage.getSettings().then(async (settings) => {
            const whitelist = settings.whitelist || [];
            if (!whitelist.some(w => w.toLowerCase() === domain)) {
                await storage.updateSettings({ whitelist: [...whitelist, domain] });
            }
            sendResponse({ success: true, domain });
        }).catch(error => {
            recordError('Add to allow list failed', String(error));
            sendResponse({ success: false, error: String(error) });
        });
        return true;
    }

    // -------------------------------------------------------------------------
    // PII_CONFIRM_RESULT: User answered the "Is this website safe?" card
    // -------------------------------------------------------------------------
    if (message.type === 'PII_CONFIRM_RESULT') {
        const domain = String(message.domain || '').toLowerCase();
        const safe = message.safe === true;
        const pending = pendingPIIConfirms.get(domain);
        if (pending) {
            pendingPIIConfirms.delete(domain);
            if (pending.timer) clearTimeout(pending.timer);
            pending.resolve(safe);
            sendResponse({ success: true });
            return true;
        }
        // Nothing is waiting, which means the worker was replaced while the card
        // was on screen and the in-memory promise died with it. The handover is
        // already in the journal, so the answer is applied to that record
        // instead of being silently discarded.
        queueTelemetryWrite(() => answerAbandonedPIIConfirmation(domain, safe)).then(() => {
            sendResponse({ success: true });
        }).catch(error => {
            recordError('PII confirmation answer failed', String(error));
            sendResponse({ success: false, error: String(error) });
        });
        return true;
    }

    // -------------------------------------------------------------------------
    // UNLOCK VAULT: Flushes buffered telemetry to disk
    // -------------------------------------------------------------------------
    if (message.type === 'UNLOCK_VAULT') {
        armAutoLock();
        // Queue behind any page analysis or PII write still in flight, so a
        // buffered visit cannot be flushed twice or missed while the vault
        // unlocks. The UI waits for this response before showing the dashboard.
        queueTelemetryWrite(async () => {
            await flushBufferedTelemetry();
            // The vault key is only available now, so a handover left waiting on
            // a card the previous worker took with it is settled from here.
            try {
                await settleAbandonedPIIConfirmations();
            } catch (error) {
                captureError('pii', error, 'abandoned_settle_failed');
            }
        })
            .then(() => sendResponse({ success: true }))
            .catch(error => {
                // A failed flush must not leave the unlock request unanswered.
                captureError('storage', error, 'unlock_flush_failed');
                sendResponse({ success: false, error: String(error) });
            });
        return true;
    }

    // -------------------------------------------------------------------------
    // SET_SITE_CLOSURE: User marked a request sent, closed the account, or
    // cleared the mark. A closure clears open handovers at that site, so the
    // score is derived again immediately.
    // -------------------------------------------------------------------------
    if (message.type === 'SET_SITE_CLOSURE') {
        const domain = String(message.domain || '').toLowerCase();
        const action = message.action === 'request' || message.action === 'done' || message.action === 'clear'
            ? message.action : null;
        if (!domain || !action) {
            sendResponse({ success: false, error: 'Invalid closure mark' });
            return true;
        }
        queueTelemetryWrite(async () => {
            const key = await getCryptoKey();
            await storage.setSiteClosure(domain, action, key);
            const reason = action === 'done'
                ? `Account marked done on ${domain}`
                : action === 'clear'
                    ? `Closure mark cleared on ${domain}`
                    : undefined;
            await deriveUps(key, reason ? { reason } : undefined);
        }).then(() => {
            sendResponse({ success: true, domain, action });
        }).catch((error) => {
            captureError('storage', error, 'site_closure_mark_failed');
            sendResponse({ success: false, error: String(error) });
        });
        return true;
    }

    // -------------------------------------------------------------------------
    // DIAGNOSTIC EVENTS: verbose events relayed by a content script
    // A page context cannot reach the session area, which also holds the vault
    // key, so it hands its developer-mode events to the worker instead.
    // -------------------------------------------------------------------------
    if (message.type === 'DIAGNOSTIC_EVENTS') {
        appendRelayedEvents(message.events)
            .then(() => sendResponse({ success: true }))
            .catch((error) => {
                recordError('Diagnostics relay failed', String(error));
                sendResponse({ success: false, error: String(error) });
            });
        return true;
    }

    // -------------------------------------------------------------------------
    // CLEAR RUNTIME CACHES: full data deletion must also clear worker memory
    // -------------------------------------------------------------------------
    if (message.type === 'CLEAR_RUNTIME_CACHES') {
        clearTosDRCache()
            .then(() => sendResponse({ success: true }))
            .catch((error) => {
                captureError('background', error, 'runtime_cache_clear_failed');
                sendResponse({ success: false, error: String(error) });
            });
        return true;
    }

    // -------------------------------------------------------------------------
    // SETTINGS CHANGED: User updated their settings in the dashboard
    // We need to apply the new settings right away
    // -------------------------------------------------------------------------
    if (message.type === 'SETTINGS_CHANGED') {
        const parsedSettings = SettingsChangedSchema.safeParse(message);
        if (!parsedSettings.success) {
            // A payload without `settings` used to throw inside this listener,
            // which left the sender waiting for a response that never arrived.
            logEvent('ui', 'warn', 'settings_changed_invalid', 'Rejected a malformed settings update', {
                issues: parsedSettings.error.issues.map(issue => issue.path.join('.')).join(', '),
            });
            sendResponse({ success: false, error: 'Invalid settings payload' });
            return true;
        }
        const newSettings = parsedSettings.data.settings;

        armAutoLock();

        // Update the display mode and refresh schedule immediately.
        setNetworkMonitorEnabled(newSettings.enabled !== false);
        Promise.all([
            configureDisplayMode(newSettings.displayMode || 'sidebar'),
            configureDatabaseRefresh(newSettings.databaseRefreshDays),
        ])
            .then(() => sendResponse({ success: true }))
            .catch((error) => {
                captureError('background', error, 'display_mode_update_failed');
                sendResponse({ success: false, error: error.message });
            });
        return true;
    }
});

// =============================================================================
// PAGE ANALYSIS HANDLER
// Processes the privacy analysis data received from web pages
// =============================================================================

/**
 * Starts the optional domain registration lookup for a page that was just
 * analyzed. Failures are recorded and never affect the analysis response.
 */
function scheduleDomainRegistrationRefresh(url: unknown) {
    if (typeof url !== 'string') return;
    let hostname: string;
    try {
        hostname = new URL(url).hostname;
    } catch {
        logEvent('background', 'warn', 'rdap_invalid_page_url', 'Skipped a domain registration lookup for an invalid page URL');
        return;
    }
    void refreshDomainRegistration(hostname, {
        getCryptoKey,
        queueWrite: queueTelemetryWrite,
        afterGradeChange: async (key) => {
            if (key) await deriveUps(key, { reason: `Domain registration updated for ${hostname}` });
        },
    }).catch(error => captureError('enrich', error, 'domain_registration_update_failed'));
}

/**
 * Supplies the worker-scoped helpers to the extracted page-analysis handler.
 * Keeping this wrapper preserves the message-listener and test entry point.
 */
export async function handlePageAnalysis(message: any, sender: chrome.runtime.MessageSender) {
    return runPageAnalysis(message, sender, {
        getCryptoKey,
        createNotification,
        resolveSiteScore,
    });
}
const PiiDetectionSchema = z.object({
    data: z.object({
        timestamp: z.number().finite().optional(),
        site: z.string().min(1).max(255),
        fieldType: z.string().min(1).max(64),
        sensitivity: z.enum(['HIGH', 'MEDIUM', 'LOW']),
        pageContext: z.object({
            isLoginPage: z.boolean(),
            isCheckoutPage: z.boolean(),
        }).default({ isLoginPage: false, isCheckoutPage: false }),
    }),
});

// Only the fields the worker acts on are validated; the dashboard persists the
// full settings object itself, so extra keys are allowed through.
const SettingsChangedSchema = z.object({
    settings: z.object({
        enabled: z.boolean().optional(),
        displayMode: z.enum(['popup', 'sidebar']).optional(),
        databaseRefreshDays: z.number().finite().optional(),
        devMode: z.boolean().optional(),
    }).passthrough(),
});

async function resolveSiteScore(
    domain: string,
    key: CryptoKey | null,
): Promise<{ wss: number; reputation: number | undefined; hasVerifiedPolicy: boolean; safetyGrade: number | null; dataGrade: number | null }> {
    try {
        const site = key
            ? await readSiteEntry(domain, key)
            : ((await readBuffer<Record<string, SiteRiskData>>('bufferedSiteCache')) || {})[domain];
        // Only a ToS;DR grade is evidence a policy was read and rated. A policy
        // link on the page is not: a phishing page can include one.
        const policy = (site?.detectionDetails as any)?.policy as { grade?: unknown; source?: unknown } | undefined;
        const grades = siteGradesFor(site);
        return {
            wss: site?.wss ?? 50,
            reputation: site?.breakdown?.reputation,
            hasVerifiedPolicy: policy?.source === 'tosdr' && typeof policy.grade === 'string' && policy.grade.length > 0,
            safetyGrade: grades.safety,
            dataGrade: grades.data,
        };
    } catch (error) {
        captureError('pii', error, 'site_score_resolve_failed');
        return { wss: 50, reputation: undefined, hasVerifiedPolicy: false, safetyGrade: null, dataGrade: null };
    }
}

/**
 * Reads the exposure ledger for the PII card. This must happen before the new
 * handover is recorded, otherwise every card would claim the site already has
 * the data because the current entry had just been written.
 */
async function readPIILedgerContext(
    key: CryptoKey | null,
    site: string,
    fieldType: string,
): Promise<PIILedgerContext | null> {
    if (!key) return null;
    try {
        const local = await chrome.storage.local.get<Record<string, any>>('crossSiteExposure');
        if (local.crossSiteExposure === undefined) return null;
        const exposure = typeof local.crossSiteExposure === 'string'
            ? await decryptDataStrict<CrossSiteExposure>(key, local.crossSiteExposure)
            : (local.crossSiteExposure as CrossSiteExposure);
        if (exposure === DECRYPT_FAILED) return null;
        return buildPIILedgerContext(exposure ?? {}, site, fieldType);
    } catch (error) {
        logEvent('pii', 'warn', 'pii_ledger_context_failed', 'Could not read the ledger context for the PII card', {
            error: error instanceof Error ? error.message : String(error),
        });
        return null;
    }
}

function siteCountLabel(count: number): string {
    return count === 1 ? i18n.t('1 site') : i18n.t('{{count}} sites', { count });
}

/** Turns the prior-exposure counts into the one line shown on the card. */
function formatPIILedgerNote(
    context: PIILedgerContext | null | undefined,
    fieldType: string,
): string | undefined {
    if (!context) return undefined;
    const field = i18n.t(fieldType);

    if (context.siteHasField) {
        if (context.otherHolders === 0) {
            return i18n.t('This site already has your {{field}}.', { field });
        }
        return i18n.t('This site already has your {{field}}. It is held by {{count}} in total.', {
            field,
            count: siteCountLabel(context.otherHolders + 1),
        });
    }

    if (context.otherHolders > 0) {
        return i18n.t('Your {{field}} is already held by {{count}} besides this one.', {
            field,
            count: siteCountLabel(context.otherHolders),
        });
    }

    if (context.otherFields.length > 0) {
        return i18n.t('This site already has other data from you: {{fields}}.', {
            fields: context.otherFields.map((other) => i18n.t(other)).join(', '),
        });
    }

    return i18n.t('This is the first {{field}} TraceGuard has seen you enter.', { field });
}

/**
 * Pending "Is this website safe?" confirmations, keyed by domain. The card is
 * shown BEFORE the UPS penalty is applied, so the user can vouch for a site
 * they trust and avoid an unfair penalty; only a dismiss (or a timeout)
 * actually penalizes.
 */
interface PendingPIIConfirm {
    resolve: (safe: boolean) => void;
    timer: ReturnType<typeof setTimeout> | null;
}
const pendingPIIConfirms = new Map<string, PendingPIIConfirm>();

/**
 * Handovers recorded while a card is open for the same site. The card answers
 * whether the site is safe, so its verdict covers every field typed on that
 * site while it is open. These entries are settled with that answer instead of
 * being dropped while the user reads the card.
 */
const pendingPIIEvents = new Map<string, Array<{ event: any; tabId?: number }>>();

const PII_CONFIRM_TIMEOUT_MS = 120_000; // 2 minutes

/**
 * Shows the confirmation card for an outlier site and waits for the user's
 * answer. Resolves `true` only when the user confirms the site is safe; a
 * "Keep warning me", dismissal, missing content script, or timeout resolves
 * `false` so the entry is still penalized (fail-safe for risky sites).
 */
async function askForSiteConfirmation(
    event: { site: string; fieldType: string },
    decision: PIIEntryDecision,
    siteWSS: number,
    tabId?: number,
    ledgerContext?: PIILedgerContext | null,
    handoverGrades?: { dataGrade: number | null; safetyGrade: number | null; trustedForSafety: boolean },
): Promise<boolean> {
    const currentUps = (await storage.getState())?.ups ?? 100;
    return new Promise<boolean>((resolve) => {
        const finish = (safe: boolean) => {
            const pending = pendingPIIConfirms.get(event.site);
            if (pending) {
                pendingPIIConfirms.delete(event.site);
                if (pending.timer) clearTimeout(pending.timer);
            }
            resolve(safe);
        };

        // Fail-safe: an unanswered card (closed tab, missed card) falls back to
        // penalizing the entry on a risky site.
        const timer = setTimeout(() => finish(false), PII_CONFIRM_TIMEOUT_MS);
        pendingPIIConfirms.set(event.site, { resolve: finish, timer });

        // Show the card on the tab that actually emitted the PII event, so a
        // background tab can't produce a confusing prompt on an unrelated page.
        // Translate the card here (i18n is already loaded in this worker) and
        // ship the strings with the message, keeping the content script slim.
        const fieldLabel = i18n.t(event.fieldType);
        const texts = {
            title: i18n.t('Is this website safe?'),
            dismissLabel: i18n.t('Dismiss'),
            bodyPrefix: i18n.t('TraceGuard detected personal info ({{fieldType}}) on', { fieldType: fieldLabel }),
            bodySuffix: i18n.t('and this site doesn\u2019t meet our security checks. Make sure it\u2019s the real site before entering anything.'),
            confirm: i18n.t('Trust this site'),
            notSure: i18n.t('Keep warning me'),
            note: i18n.t('Trusting this site adds it to your allow list for safety only. A weak data grade still costs. Mark it done in Your Footprint.'),
            added: i18n.t('Added to allow list'),
            addedNote: i18n.t('{{domain}} was added to your allow list. It is trusted for safety only.', { domain: event.site }),
        };
        // Name the open cost this handover adds, using the site's current
        // grades. A site good on both grades adds nothing.
        const grades = handoverGrades ?? { dataGrade: null, safetyGrade: null, trustedForSafety: false };
        const cost = Math.round(handoverBaseWeight(event.fieldType, grades.dataGrade, grades.safetyGrade, grades.trustedForSafety) * 10) / 10;
        // Turn the handover weight into the score drop the user will see, using
        // the same curve as lib/ups.ts. The raw weight is an internal unit and
        // looked unrelated to the UPS change (6 weight was an 11 point drop).
        const oldCost = currentUps > 0 ? 50 * (100 / currentUps - 1) : 0;
        const newScore = 5000 / (50 + oldCost + cost);
        const pointsDrop = cost > 0 ? Math.max(1, Math.round(currentUps - newScore)) : 0;
        const costNote = cost > 0
            ? i18n.t('This handover may lower your Privacy Score by about {{points}} points. A site good on both grades costs 0.', { points: pointsDrop })
            : i18n.t('This site is good on both grades, so this handover adds no cost.');
        const deliver = (id: number) => {
            chrome.tabs.sendMessage(id, {
                type: 'SHOW_PII_CONFIRM',
                data: {
                    domain: event.site,
                    fieldType: event.fieldType,
                    reason: decision.reason,
                    // The decision message is an English lookup key; translate it
                    // here so the in-page card matches the chosen language.
                    message: i18n.t(decision.message),
                    siteWSS,
                    costNote,
                    ledgerNote: formatPIILedgerNote(ledgerContext, event.fieldType),
                    texts,
                }
            }, { frameId: 0 }).catch((error) => {
                // The page may not have the content script (yet) - penalize.
                // Expected-absent, so this is a session warning, not a bug.
                logEvent('pii', 'warn', 'pii_confirm_undeliverable', 'Could not show the PII confirmation card', {
                    error: String(error),
                    domain: event.site,
                });
                finish(false);
            });
        };
        const fallbackToActiveTab = () => {
            chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                if (tabs[0]?.id) deliver(tabs[0].id);
                else finish(false);
            });
        };
        if (tabId !== undefined) {
            chrome.tabs.get(tabId).then(() => deliver(tabId)).catch(fallbackToActiveTab);
        } else {
            fallbackToActiveTab();
        }
    });
}

/**
 * Writes the handover itself, at the moment it happens.
 *
 * The confirmation card decides whether an entry is penalized. It must not
 * decide whether the entry exists, and it previously did: the journal write sat
 * behind a 120-second in-memory timer, so a worker terminated while the card was
 * on screen took the record down with it and the site never appeared in the
 * ledger. The handover is durable before the card is shown, and
 * `finalizePIIDetection` settles only its penalty afterwards.
 *
 * Returns 'duplicate' when this site already handed over this field type, so the
 * one-exposure-per-site-and-type rule lives in one place.
 */
async function recordPIIDetection(
    event: { timestamp?: number; site: string; fieldType: string; sensitivity: 'HIGH' | 'MEDIUM' | 'LOW' },
    siteWSS: number,
): Promise<'recorded' | 'duplicate' | 'unreadable'> {
    const key = await getCryptoKey();
    let records: PIIJournalRecord[] = [];

    if (key) {
        const storageData = await chrome.storage.local.get<{ piiDetections?: unknown }>('piiDetections');
        const storedPii = await readEncryptedArray<PIIJournalRecord>(key, storageData.piiDetections);
        if (storedPii === READ_FAILED) {
            captureError('storage', new Error('PII journal could not be decrypted'), 'pii_journal_unreadable');
            return 'unreadable';
        }
        records = storedPii ?? [];
    } else {
        records = (await readBuffer<PIIJournalRecord[]>('bufferedPii')) || [];
    }

    const closures = await storage.getSiteClosures(key);
    // While the vault is locked the encrypted closure marks cannot be read.
    // Continue without closure clearing instead of dropping the buffered
    // handover; a missing key is not corrupt data. A decrypt failure with a
    // key aborts so an unreadable map never counts as empty.
    if (closures === null && key) {
        captureError('storage', new Error('siteClosures could not be decrypted'), 'site_closures_unreadable');
        return 'unreadable';
    }
    if (isActiveDuplicate(records, event.site, event.fieldType, closures?.[event.site]?.closedAt)) {
        logEvent('pii', 'debug', 'pii_duplicate_skipped', 'Duplicate PII event skipped in the journal', {
            host: event.site,
            fieldType: event.fieldType,
        });
        return 'duplicate';
    }

    const staged = stageHandover(records, {
        timestamp: event.timestamp ?? Date.now(),
        site: event.site,
        fieldType: event.fieldType,
        sensitivity: event.sensitivity,
        siteWSS,
    });
    if (key) {
        await chrome.storage.local.set({ piiDetections: await encryptData(key, staged) });
    } else {
        await writeBuffer('bufferedPii', staged);
    }

    // Your Footprint reads the exposure map, not the journal, so it is written
    // here too. Otherwise a pending card would keep the site off that page.
    await storage.addExposure(event.fieldType, event.site, key);

    // The handover is durable now, so derive the score from it. The card that
    // follows can only raise it back, by vouching for the site.
    await deriveUps(key);
    return 'recorded';
}

/**
 * Settles handovers whose confirmation card was never answered because the
 * worker was terminated while the card was on screen.
 *
 * The record is already durable; what is missing is only its penalty. An
 * unanswered card means penalize, which is the fail-safe the in-memory timeout
 * applies, so these entries are not silently forgiven once the worker is gone.
 */
async function settleAbandonedPIIConfirmations(): Promise<void> {
    const key = await getCryptoKey();
    if (!key) return;

    const storageData = await chrome.storage.local.get<{ piiDetections?: unknown }>('piiDetections');
    const storedPii = await readEncryptedArray<PIIJournalRecord>(key, storageData.piiDetections);
    if (storedPii === READ_FAILED) return;

    const settlement = settleAbandonedRecords(
        storedPii ?? [],
        (await storage.getState()).ups ?? 100,
        Date.now(),
        PII_CONFIRM_TIMEOUT_MS,
    );
    if (settlement.count === 0) return;

    await chrome.storage.local.set({ piiDetections: await encryptData(key, settlement.records) });
    // Settling prices the previously pending handovers, so this updates the
    // score and records the change on the history chart.
    await deriveUps(key, { reason: 'Unanswered handover settled after the confirmation card closed' });
    await storage.updateState((current) => ({
        piiEventsCount: current.piiEventsCount + settlement.count,
    }));
    logEvent('pii', 'debug', 'pii_abandoned_settled', 'Settled handovers whose confirmation was never answered', {
        settled: settlement.count,
    });
}

/**
 * Applies a card answer to a handover whose in-memory confirmation was lost when
 * the worker was replaced. Normally the awaiting handlePIIDetection call applies
 * the verdict; there is no such call to resume here, so the stored record is
 * settled with the answer the user actually gave, rather than dropped.
 */
async function answerAbandonedPIIConfirmation(domain: string, safe: boolean): Promise<void> {
    // A late "Trust this site" answer must still add the domain to the allow
    // list, even when its record already settled or the vault is locked.
    if (safe) {
        const settings = await storage.getSettings();
        const whitelist = settings.whitelist || [];
        const matches = whitelist.some(w => domain === w.toLowerCase() || domain.endsWith('.' + w.toLowerCase()));
        if (!matches) await storage.updateSettings({ whitelist: [...whitelist, domain] });
    }

    const key = await getCryptoKey();
    if (!key) return;

    const storageData = await chrome.storage.local.get<{ piiDetections?: unknown }>('piiDetections');
    const storedPii = await readEncryptedArray<PIIJournalRecord>(key, storageData.piiDetections);
    if (storedPii === READ_FAILED) return;

    const abandoned = (storedPii ?? []).filter(
        (record) => record.site === domain && isPending(record)
    );
    for (const record of abandoned) {
        // A neutral page context on purpose: the card is only shown for entries
        // already judged avoidable, so nothing here should re-earn an exemption.
        await finalizePIIDetection({
            timestamp: record.timestamp,
            site: record.site,
            fieldType: record.fieldType,
            sensitivity: record.sensitivity,
            pageContext: { isLoginPage: false, isCheckoutPage: false },
        }, safe);
    }
    if (safe) {
        await deriveUps(key, { reason: 'Allow list changed' });
    }
}

async function handlePIIDetection(message: any, tabId?: number, topSite?: string) {
    const parsed = PiiDetectionSchema.safeParse(message);
    if (!parsed.success) {
        logEvent('pii', 'warn', 'pii_payload_invalid', 'Rejected a malformed PII detection payload', {
            issues: parsed.error.issues.map(issue => issue.path.join('.')).join(', '),
        });
        return;
    }
    // A detection can come from a payment or login frame embedded in the page.
    // Record the handover against the top-level site the user is on, not the
    // frame's host, so the ledger and the score match what the user saw.
    const event = topSite ? { ...parsed.data.data, site: topSite } : parsed.data.data;
    const settings = await storage.getSettings();
    // The master switch covers the whole extension, including this path. The
    // content script can still emit a PII event while paused or after personal
    // info detection is turned off, so the worker must refuse it here rather
    // than record and score a paused browsing session.
    if (!settings.enabled || settings.enablePIIDetection === false) return;
    logEvent('pii', 'debug', 'pii_detected', 'PII entry detected', {
        host: event.site,
        fieldType: event.fieldType,
        sensitivity: event.sensitivity,
        pageContext: event.pageContext,
    });

    // Get the settings and site score needed to decide whether this entry
    // should be gated on the confirmation card. The final UPS decision is made
    // in finalizePIIDetection against freshly-read state.
    const key = await getCryptoKey();

    // Resolve the emitting site's safety score from the site cache - the active
    // tab's state may point at a different site. Use ?? so a genuine WSS of 0
    // (blacklisted) is never collapsed into the neutral 50 fallback.
    const { wss: siteWSS, reputation: siteReputation, hasVerifiedPolicy, safetyGrade, dataGrade } = await resolveSiteScore(event.site, key);

    // A card is already open for this site. Record the handover and settle it
    // with the same verdict when the card closes, rather than dropping it: an
    // entry must never disappear because another one is waiting on a decision.
    if (pendingPIIConfirms.has(event.site)) {
        const recorded = await recordPIIDetection(event, siteWSS);
        if (recorded === 'recorded') {
            if (pendingPIIConfirms.has(event.site)) {
                const queued = pendingPIIEvents.get(event.site) ?? [];
                queued.push({ event, tabId });
                pendingPIIEvents.set(event.site, queued);
            } else {
                // The card closed while this entry was being written, so its
                // verdict is already applied. Settle this one fail-safe now
                // instead of leaving it provisional with no card to answer it.
                await finalizePIIDetection(event, false, tabId);
            }
        }
        logEvent('pii', 'debug', 'pii_queued_behind_confirmation', 'PII entry settled with the open confirmation card', {
            host: event.site,
            fieldType: event.fieldType,
            recorded,
        });
        return;
    }

    // Does the user's allow list already vouch for this domain?
    const domainMatches = (dom: string, pattern: string) => dom === pattern || dom.endsWith('.' + pattern);
    const isWhitelisted = (settings.whitelist || []).some(w => domainMatches(event.site.toLowerCase(), w.toLowerCase()));

    // Decide whether this entry is expected use (exempt) or avoidable risk.
    // Exemptions are earned by evidence of legitimacy (verified domains, safe
    // sites, user allow list) - never by page structure alone, because we
    // cannot verify where a 2FA code or credit card actually goes.
    const decision = evaluatePIIEntry({
        fieldType: event.fieldType,
        domain: event.site,
        siteWSS,
        isBlacklisted: siteReputation === 0,
        isWhitelisted,
        pageContext: event.pageContext,
        hasVerifiedPolicy,
    });

    // The gate decision, recorded before anything is applied. Previously the only
    // trace of this logic was the resulting score change, so a gate that never
    // fired and a gate that always fired looked identical in the log.
    logEvent('pii', 'debug', 'pii_gate_decision', 'PII risk gate evaluated', {
        host: event.site,
        fieldType: event.fieldType,
        siteWSS,
        siteReputation,
        isWhitelisted,
        hasVerifiedPolicy,
        penalize: decision.penalize,
        reason: decision.reason,
        willAskForConfirmation: decision.penalize && siteReputation !== 0
            && (decision.reason === 'risky' || decision.reason === 'unnecessary' || decision.reason === 'unverified'),
    });

    // Outlier sites (risky WSS or an unnecessary data ask, not blacklisted):
    // ask the user to vouch for the site BEFORE penalizing. The card is the
    // risk gate - confirming adds the site to the allow list and exempts this
    // entry; dismissing (or no answer) applies the penalty. Blacklisted sites
    // are never offered - they're dangerous, not debatable.
    if (decision.penalize && siteReputation !== 0
        && (decision.reason === 'risky' || decision.reason === 'unnecessary' || decision.reason === 'unverified')) {
        // Read the ledger before writing the handover. The card is asking about
        // prior exposure, so the entry it is gating must not count itself.
        const ledgerContext = await readPIILedgerContext(key, event.site, event.fieldType);

        // Write the handover before the card, not after. The card decides the
        // penalty; it must never decide whether the entry exists.
        const recorded = await recordPIIDetection(event, siteWSS);
        if (recorded !== 'recorded') return;
        // Don't block the telemetry queue while the user reads the card;
        // finalize the event when they answer (or the timeout fires). The
        // finalize queue is handled separately so a storage failure there can
        // never re-trigger a second finalize with a different decision.
        const finalizeQueued = (safe: boolean) => {
            queueTelemetryWrite(async () => {
                await finalizePIIDetection(event, safe, tabId);
                // Settle every handover recorded while the card was open with
                // the answer the user gave for this site.
                const queued = pendingPIIEvents.get(event.site) ?? [];
                pendingPIIEvents.delete(event.site);
                for (const entry of queued) {
                    await finalizePIIDetection(entry.event, safe, entry.tabId);
                }
            }).catch((error) => {
                recordError('PII finalize failed', String(error));
            });
        };
        askForSiteConfirmation(event, decision, siteWSS, tabId, ledgerContext, { dataGrade, safetyGrade, trustedForSafety: isWhitelisted })
            .then(finalizeQueued)
            .catch((error) => {
                recordError('PII confirmation failed', String(error));
                finalizeQueued(false);
            });
        return;
    }

    await finalizePIIDetection(event, false, tabId);
}

/**
 * Records a PII entry and applies (or waives) the UPS penalty.
 *
 * @param confirmedSafe - true when the user vouched for the site via the
 * confirmation card: the domain is added to the allow list and the entry is
 * treated as expected use (no penalty).
 */
async function finalizePIIDetection(event: any, confirmedSafe: boolean, tabId?: number) {
    // Read existing PII detections first so we can dedupe repeated events for
    // the same field type on the same site.
    const key = await getCryptoKey();
    let piiDetections: any[] = [];

    if (key) {
        const storageData = await chrome.storage.local.get<Record<string, any>>('piiDetections');
        const storedPii = await readEncryptedArray<any>(key, storageData.piiDetections);
        if (storedPii === READ_FAILED) {
            // Rewriting an unreadable journal as empty would discard every
            // recorded exposure, so leave storage untouched and report it.
            captureError('storage', new Error('PII journal could not be decrypted'), 'pii_journal_unreadable');
            return;
        }
        piiDetections = storedPii ?? [];
    } else {
        piiDetections = (await readBuffer<any[]>('bufferedPii')) || [];
    }

    const closures = await storage.getSiteClosures(key);
    if (closures === null && key) {
        captureError('storage', new Error('siteClosures could not be decrypted'), 'site_closures_unreadable');
        return;
    }

    // Entering the same PII type on the same site is one exposure, not many, so
    // a settled record ends the event here (e.g. a form re-rendering mid-typing)
    // and it cannot re-apply penalties or spam notifications. A closure mark
    // older than this handover clears the old entry instead of rejecting the
    // new one.
    //
    // A record still waiting on its verdict is the one written by
    // recordPIIDetection before the card was shown. It is settled in place
    // rather than skipped: the handover is already a fact, and only its penalty
    // was deferred.
    const existingIndex = findRecordIndex(piiDetections, event.site, event.fieldType);
    if (existingIndex !== -1 && !isPending(piiDetections[existingIndex])
        && isActiveDuplicate(piiDetections, event.site, event.fieldType, closures?.[event.site]?.closedAt)) {
        logEvent('pii', 'debug', 'pii_duplicate_skipped', 'Duplicate PII event skipped in the journal', {
            host: event.site,
            fieldType: event.fieldType,
        });
        return;
    }

    // Get the current app state (privacy score, etc.)
    const state = await storage.getState();
    const settings = await storage.getSettings();

    // Resolve the emitting site's safety score from the site cache - the active
    // tab's state may point at a different site. Use ?? so a genuine WSS of 0
    // (blacklisted) is never collapsed into the neutral 50 fallback.
    const { wss: siteWSS, reputation: siteReputation, hasVerifiedPolicy } = await resolveSiteScore(event.site, key);

    // Does the user's allow list already vouch for this domain?
    const domainMatches = (dom: string, pattern: string) => dom === pattern || dom.endsWith('.' + pattern);
    const isWhitelisted = (settings.whitelist || []).some(w => domainMatches(event.site.toLowerCase(), w.toLowerCase()));

    // Decide whether this entry is expected use (exempt) or avoidable risk.
    // Exemptions are earned by evidence of legitimacy (verified domains, safe
    // sites, user allow list) - never by page structure alone, because we
    // cannot verify where a 2FA code or credit card actually goes.
    let decision = evaluatePIIEntry({
        fieldType: event.fieldType,
        domain: event.site,
        siteWSS,
        isBlacklisted: siteReputation === 0,
        isWhitelisted,
        pageContext: event.pageContext,
        hasVerifiedPolicy,
    });

    // The user vouched for the site from the confirmation card: add it to the
    // allow list and treat this entry as expected use (no penalty).
    if (confirmedSafe) {
        const whitelist = settings.whitelist || [];
        if (!whitelist.some(w => domainMatches(event.site.toLowerCase(), w.toLowerCase()))) {
            await storage.updateSettings({ whitelist: [...whitelist, event.site] });
        }
        decision = {
            penalize: false,
            reason: 'whitelisted',
            message: i18n.t('You confirmed this site is safe - no penalty.'),
        };
    }
    const isExempt = !decision.penalize;

    // Only count/penalize avoidable exposures; expected use is logged but free.
    const newPiiCount = isExempt ? state.piiEventsCount : state.piiEventsCount + 1;

    // Journal the legacy per-entry cost for the ledger and notification copy.
    // The privacy score itself is derived from all open handovers below.
    // `??` (not `||`): a genuine UPS of 0 must stay 0, never flip back to 100.
    const penalty = isExempt
        ? 0
        : calculatePIIPenalty(state.ups ?? 100, event.fieldType, siteWSS).penalty;
    const scoreImpact = -penalty;  // Negative because it's a penalty

    // Record this PII detection event
    // Note: We only store metadata (field TYPE, site, timestamp) - NOT the actual value you typed!
    // When the handover was already staged (the card path), this settles that
    // entry in place instead of appending a second one for the same exposure.
    piiDetections = applyVerdict(piiDetections, {
        timestamp: event.timestamp ?? Date.now(),
        site: event.site,                  // Which website
        fieldType: event.fieldType,        // What type of field (password, email, etc.)
        sensitivity: event.sensitivity,   // How sensitive (HIGH, MEDIUM, LOW)
        siteWSS: siteWSS,                 // The site's safety score at the time
    }, {
        exempt: isExempt,                 // True when this was expected use (no penalty)
        reason: decision.reason,
        scoreImpact: scoreImpact,         // How much this affected your privacy score (0 = expected use)
    });

    // Write the settled journal entry first: the derived score reads it back.
    if (key) {
        await chrome.storage.local.set({ piiDetections: await encryptData(key, piiDetections) });
    } else {
        await writeBuffer('bufferedPii', piiDetections);
    }

    // Track which sites have received each type of your personal information
    // This enables the "Your email is known to X sites" feature in the dashboard
    await storage.addExposure(event.fieldType, event.site, key);

    // The score is a function of the open handovers, so derive it now that the
    // record is written. This records the history point through the same path
    // as every other score change. While the vault is locked the encrypted
    // history cannot be read, so no guessed value is written; unlock derives it
    // exactly and records the point then. The cost now depends on the site's
    // current grades, not on the expected-use flag, which only controls warnings.
    const derived = await deriveUps(key, {
        reason: isExempt
            ? `${event.fieldType} entered on ${event.site} (expected use)`
            : `PII entered on ${event.site} (${event.sensitivity} sensitivity)`,
        avgSiteRisk: state.currentSite?.wss || 0,
    });

    // Update your privacy state. The reducer form increments piiEventsCount
    // against the freshest state so concurrent events never lose a count. The
    // score is only written when derivation succeeded; a locked vault keeps the
    // last derived value until unlock.
    await storage.updateState((current) => ({
        piiEventsCount: current.piiEventsCount + (isExempt ? 0 : 1),  // Total times you've shared PII
        ...(derived !== null ? { ups: derived } : {}),
    }));

    // The outcome of the whole PII path, including the penalty arithmetic, so an
    // unexpected score drop can be traced to the entry that caused it.
    logEvent('pii', 'debug', 'pii_finalized', isExempt ? 'PII entry exempted from penalty' : 'PII penalty applied', {
        host: event.site,
        fieldType: event.fieldType,
        sensitivity: event.sensitivity,
        isExempt,
        reason: decision.reason,
        confirmedSafe,
        siteWSS,
        scoreImpact,
        previousUPS: state.ups,
        newUPS: derived ?? state.ups ?? 100,
        piiEventsCount: newPiiCount,
    });

    // Expected-use entries (login, 2FA codes, gov sites, verified sectors, or
    // sites the user vouched for via the confirmation card) are logged and
    // exposed but silent: the user already knows they logged in.
    if (isExempt) return;

    // Create a notification to alert you about the PII detection
    // Severity depends on how sensitive the information was
    const notificationSeverity = event.sensitivity === 'HIGH' ? 'critical'
        : event.sensitivity === 'MEDIUM' ? 'warning'
            : 'info';

    await createNotification({
        type: 'pii_detected',
        title: event.sensitivity === 'HIGH' ? 'Sensitive Data Detected!' : 'Personal Data Entered',
        titleKey: event.sensitivity === 'HIGH' ? 'Sensitive Data Detected!' : 'Personal Data Entered',
        message: `${i18n.t(event.fieldType)} entered on ${event.site}. ${i18n.t(decision.message)}`,
        messageKey: '{{fieldType}} entered on {{site}}. {{reason}}',
        params: { fieldType: event.fieldType, site: event.site, reason: i18n.t(decision.message) },
        domain: event.site,
        severity: notificationSeverity,
        actionUrl: `/overview?viewSite=${encodeURIComponent(event.site)}&section=inputs`
    }, key);

    // Send a toast notification to the webpage (the little popup message in the corner)
    // We only do this if the user has notifications enabled in their settings.
    // Target the tab that emitted the event so a background tab can't trigger
    // a toast on an unrelated page; fall back to the active tab if it's gone.
    if (settings.notifications) {
        const payload = {
            type: 'SHOW_TOAST',
            data: {
                title: i18n.t('TraceGuard Alert'),
                message: i18n.t('Sensitive input detected on {{site}}', { site: event.site }),
                variant: 'warning'
            }
        };
        const emit = (id: number) => {
            chrome.tabs.sendMessage(id, payload, { frameId: 0 }).catch(error => {
                // If the toast fails to show, it's not critical - just log it
                logEvent('pii', 'warn', 'pii_toast_undeliverable', 'Could not show the PII toast', {
                    host: event.site,
                    error: String(error),
                });
            });
        };
        const fallbackToActiveTab = () => {
            chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                if (tabs[0]?.id) emit(tabs[0].id);
            });
        };
        if (tabId !== undefined) {
            chrome.tabs.get(tabId).then(() => emit(tabId)).catch(fallbackToActiveTab);
        } else {
            fallbackToActiveTab();
        }
    }
}

// Auto-lock timer listener
chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === 'autoLockTimer') {
        logEvent('background', 'debug', 'auto_lock_fired', 'Auto-lock timer expired; locking vault');
        await chrome.storage.session.remove('cryptoKeyHex');
    } else if (alarm.name === DATABASE_REFRESH_ALARM) {
        await refreshRatingsScheduled();
    } else if (alarm.name === THREAT_FEED_REFRESH_ALARM) {
        await refreshThreatFeedScheduled();
    } else if (alarm.name === CLEANUP_ALARM) {
        await queueTelemetryWrite(async () => {
            const key = await getCryptoKey();
            await storage.cleanupOldLogs(key);
            if (key) await enforceSiteCacheCap(key);
            await recordUpsSnapshot(key);
        }).catch(error => {
            captureError('storage', error, 'cleanup_alarm_failed');
        });
    }
});

// =============================================================================
// TAB LIFECYCLE LISTENERS - Keep the badge in sync across tab switches
// =============================================================================

// Reset the badge to an empty state the moment a tab starts loading a new URL.
// This prevents the previous page's score from lingering during navigation.
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status === 'loading') {
        clearTabBadge(tabId).catch((error) => {
            logEvent('badge', 'warn', 'badge_clear_on_navigate_failed', 'Could not clear badge on navigation', {
                tabId, error: String(error),
            });
        });
    }
});

// Re-apply the badge for whichever tab the user just switched to.
chrome.tabs.onActivated.addListener(({ tabId }) => {
    reapplyTabBadge(tabId).catch((error) => {
        logEvent('badge', 'warn', 'badge_reapply_on_activate_failed', 'Could not reapply badge on tab activation', {
            tabId, error: String(error),
        });
    });
});

// Drop the cached WSS entry when a tab is closed to prevent memory leaks.
chrome.tabs.onRemoved.addListener((tabId) => {
    evictTabBadge(tabId);
});


