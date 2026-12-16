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
import { SiteRiskData, ScoreHistoryEntry, PIIDetectionEvent, CrossSiteExposure, AppState } from '../lib/types';
import { resolveSyncCurrentSite, restrictedSchemeOf } from '../lib/site-sync';
import { checkTosDR, refreshTosdrCatalog } from './tosdr-api';
import { capturePolicyText, type PolicyCaptureDeps, type PolicyPageReply } from './policy-capture';
import { startPolicyReportJob, startSummaryJob } from './ai-jobs';
import { startPolicyReportMessageSchema, startSummaryMessageSchema } from '../lib/ai/job-messages';
import { extractPolicyDocument } from '../lib/ai/policy-text';
import { isAllowedPolicyUrl, policyCandidates } from '../lib/policy-links';
import { evaluateNotificationBudget, readShownNotifications } from '../lib/notification-budget';
import { buildPIILedgerContext, calculatePIIPenalty, evaluatePIIEntry, PIIEntryDecision, type PIILedgerContext } from '../lib/pii';
import { scoreUps, buildHandovers, handoverBaseWeight } from '../lib/ups';
import { applyVerdict, findRecordIndex, isDuplicate, isPending, settleAbandonedRecords, stageHandover, type PIIJournalRecord } from '../lib/pii-journal';
import { trimExposureDomains } from '../lib/exposure';
import { encryptData, decryptData, decryptDataStrict, importKey, DECRYPT_FAILED } from '../lib/crypto';
import { preWarmDatabases } from './services/database-loader';
import { handlePageAnalysis as runPageAnalysis } from './handlers/page-analysis';
import { initNetworkMonitor, setNetworkMonitorEnabled } from './services/network-monitor';
import { isLocalUrl } from '../lib/utils';
import { runDataMigrations } from './services/migrations';
import i18n from '../lib/i18n';
import { clearTabBadge, reapplyTabBadge, evictTabBadge, setToolbarLocked } from './badge-icon';
import { clearLockedVaultStartupNotice, showLockedVaultStartupNotice } from './startup-notice';

// The User Privacy Score chart offers Today / 7-day / 30-day views, so the
// rolling score history must cover at least a month of visits (one entry is
// written per page load + per PII event). A 100-entry cap silently truncated
// the 7/30-day views to a few days of real data.
const SCORE_HISTORY_LIMIT = 5000;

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
    await storage.addNotification(notification, key);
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
        await chrome.notifications.create(`notif-${Date.now()}`, {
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

const PENDING_NOTIFICATION_TARGET = 'pendingNotificationTarget';
const DASHBOARD_URL = 'src/dashboard/index.html';

/**
 * Opens what a notification click points at. Returns 'locked' when the list is
 * encrypted and the vault is closed, so the caller can keep the click for the
 * unlock instead of losing it to the dashboard home page.
 */
async function openNotificationTarget(notificationId: string): Promise<'opened' | 'not-found' | 'locked'> {
    // Notifications are stored encrypted whenever the vault has been set up,
    // so decrypt before looking up the clicked id.
    const key = await getCryptoKey();
    const result = await chrome.storage.local.get('notifications');
    const raw = result.notifications;
    let notifications: any[] = [];
    if (typeof raw === 'string') {
        if (!key) return 'locked';
        notifications = (await decryptData<any[]>(key, raw)) || [];
    } else {
        notifications = Array.isArray(raw) ? raw : [];
    }
    const notification = notifications.find((n: any) => n.id === notificationId);
    if (!notification) return 'not-found';
    const path = notification.actionUrl;
    chrome.tabs.create({ url: chrome.runtime.getURL(path ? `${DASHBOARD_URL}#${path}` : DASHBOARD_URL) });
    return 'opened';
}

chrome.notifications.onClicked.addListener(async (notificationId) => {
    try {
        const result = await openNotificationTarget(notificationId);
        if (result === 'opened') return;
        if (result === 'locked') {
            // The click cannot be resolved until the list is readable. Keep the
            // id, and show the lock screen now so the click has a visible result.
            await chrome.storage.session.set({ [PENDING_NOTIFICATION_TARGET]: notificationId });
        }
        chrome.tabs.create({ url: chrome.runtime.getURL(DASHBOARD_URL) });
    } catch (error) {
        logEvent('background', 'warn', 'notification_click_failed', 'Could not open the clicked notification', {
            error: String(error),
        });
        chrome.tabs.create({ url: chrome.runtime.getURL(DASHBOARD_URL) });
    }
});

/**
 * The card's last line of defence. A page can delete any DOM node, so when it
 * deletes the card's host, the warning moves to a system notification the page
 * cannot reach. The entry itself is already penalized by the blocked handler.
 */
async function notifyBlockedPiiCard(domain: string): Promise<void> {
    try {
        await chrome.notifications.create('pii-card-blocked', {
            type: 'basic',
            iconUrl: 'src/assets/icons/icon-128.png',
            title: i18n.t('TraceGuard warning blocked'),
            message: i18n.t('A page hid a warning about personal info on {{domain}}. Treat the site as unsafe and open the dashboard.', { domain }),
            priority: 2,
            requireInteraction: true,
        });
    } catch (error) {
        captureError('pii', error, 'pii_card_blocked_notice_failed');
    }
}

/**
 * Completes a click that happened while the vault was locked. The unlock has
 * just flushed the buffer, so the notification list can be decrypted now.
 */
async function openPendingNotificationTarget(): Promise<void> {
    const stored = await chrome.storage.session.get(PENDING_NOTIFICATION_TARGET);
    const id = stored[PENDING_NOTIFICATION_TARGET];
    if (typeof id !== 'string' || !id) return;
    const result = await openNotificationTarget(id);
    // 'locked' keeps the target for the next unlock. 'not-found' clears it:
    // the lock screen already opened for this click, so a second tab is noise.
    if (result !== 'locked') await chrome.storage.session.remove(PENDING_NOTIFICATION_TARGET);
}

const DATABASE_REFRESH_ALARM = 'databaseRefresh';
const CLEANUP_ALARM = 'cleanupLogs';
const DATABASE_REFRESH_OPTIONS = new Set([0, 1, 3, 7, 14, 30]);
// The phishing feed is security, not a preference, so its alarm always runs.
// With the ratings refresh off, it still fires daily to refresh only the feed.
const THREAT_FEED_REFRESH_MINUTES = 24 * 60;

async function configureDatabaseRefresh(days: number | undefined) {
    // An unknown value falls back to off rather than to a network fetch.
    const refreshDays = DATABASE_REFRESH_OPTIONS.has(days ?? 0) ? days ?? 0 : 0;
    const periodInMinutes = refreshDays === 0 ? THREAT_FEED_REFRESH_MINUTES : refreshDays * 24 * 60;
    await chrome.alarms.create(DATABASE_REFRESH_ALARM, { periodInMinutes });
}

// =============================================================================
// TAB TRACKING
// Keeps the global state in sync with the active tab for the UI (Sidebar/Popup)
// =============================================================================
async function syncActiveTabSiteData(tabUrl: string | undefined) {
    // Any page the content script cannot run on has no analysis. Record the
    // scheme, so the panel can say "cannot analyze" instead of "navigate to a
    // website", which is what an empty currentSite otherwise means.
    const restrictedPage = restrictedSchemeOf(tabUrl);
    if (!tabUrl || restrictedPage) {
        const currentState = await storage.getState();
        const patch: Partial<AppState> = {};
        if (currentState.currentSite) patch.currentSite = undefined;
        if (currentState.restrictedPage !== restrictedPage) patch.restrictedPage = restrictedPage;
        if (Object.keys(patch).length > 0) {
            // Pass only the changed fields so concurrent counter writes are never clobbered.
            await storage.updateState(patch);
        }
        return;
    }
    try {
        const domain = new URL(tabUrl).hostname;
        const key = await getCryptoKey();
        let siteData: SiteRiskData | undefined;
        if (key) {
            siteData = await readSiteEntry(domain, key);
        } else {
            const buffered = (await readBuffer<Record<string, SiteRiskData>>('bufferedSiteCache')) || {};
            siteData = buffered[domain];
        }
        const currentState = await storage.getState();

        // Only update if it actually changed to avoid unnecessary re-renders.
        // Persist only non-sensitive fields to plaintext state, the full
        // analysis lives in the encrypted siteCache.
        //
        // This sync's cache read may predate a PAGE_ANALYSIS_RESULT that just
        // landed for the same tab. resolveSyncCurrentSite never downgrades a
        // fresher currentSite, so a fresh analysis is never clobbered back to
        // the "not on any website" empty state.
        const resolution = resolveSyncCurrentSite(domain, siteData, currentState.currentSite);
        const patch: Partial<AppState> = {};
        if (resolution.changed) patch.currentSite = resolution.next;
        if (currentState.restrictedPage) patch.restrictedPage = undefined;
        if (Object.keys(patch).length > 0) {
            await storage.updateState(patch);
        }
    } catch (error) {
        captureError('background', error, 'tab_tracking_sync_failed');
    }
}

chrome.tabs.onActivated.addListener(async (activeInfo) => {
    try {
        const tab = await chrome.tabs.get(activeInfo.tabId);
        await syncActiveTabSiteData(tab.url);
    } catch (error) {
        logEvent('background', 'warn', 'tab_activation_read_failed', 'Could not read the activated tab', { error: String(error) });
    }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.active) {
        await syncActiveTabSiteData(tab.url);
    }
});

/**
 * Reads the active tab in the focused window and re-syncs `state.currentSite`.
 *
 * A side panel restored with its window, and a popup opened on a tab that was
 * already active, receive no tab event for the site under them. The same read
 * runs after an unlock, because that is the first moment the entries buffered
 * while locked can be read.
 */
async function syncActiveTabFromFocusedWindow(): Promise<Pick<AppState, 'currentSite' | 'restrictedPage'>> {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    await syncActiveTabSiteData(tab?.url);
    const state = await storage.getState();
    return { currentSite: state.currentSite, restrictedPage: state.restrictedPage };
}

// Chrome fires tabs.onActivated only for a tab change inside one window. Moving
// to another browser window changes the active tab without that event, so the
// panel kept showing the site from the window it was opened in.
chrome.windows.onFocusChanged.addListener(async (windowId) => {
    // WINDOW_ID_NONE means no browser window is focused (another app is in
    // front), so there is no active tab to read.
    if (windowId === chrome.windows.WINDOW_ID_NONE) return;
    try {
        const [tab] = await chrome.tabs.query({ active: true, windowId });
        // A devtools window has no tabs. Focusing it must not clear the site
        // the panel is showing from the browser window.
        if (!tab) return;
        await syncActiveTabSiteData(tab.url);
    } catch (error) {
        logEvent('background', 'warn', 'window_focus_sync_failed', 'Could not sync the site of the focused window', { error: String(error) });
    }
});

async function refreshPrivacyDatabases() {
    try {
        await preWarmDatabases();
    } catch (error) {
        // Bundled/last-known snapshots remain available when an update is offline.
        logEvent('background', 'warn', 'database_refresh_failed', 'Scheduled database refresh failed; keeping current data', { error: String(error) });
    }

    // Best-effort signed threat-feed refresh; bundled snapshot remains on failure.
    try {
        await refreshBlacklistFromRemote();
    } catch (error) {
        logEvent('background', 'warn', 'threat_feed_refresh_failed', 'Threat-feed refresh failed; keeping bundled snapshot', { error: String(error) });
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
    const derived = await deriveUps(key);
    if (derived !== null) await storage.updateState({ ups: derived });
}

/**
 * Derives the User Privacy Score from the stored handover record.
 *
 * UPS is not a running total; it is a function of what the user handed over
 * (see lib/ups.ts). Every path that changes the record derives it again, so the
 * score and the Footprint ledger cannot disagree. Returns null while the vault
 * is locked: the encrypted history is unreadable then, so a score built from
 * the session buffer alone would be wrong, and the unlock path recomputes it.
 */
async function deriveUps(key: CryptoKey | null): Promise<number | null> {
    if (!key) return null;
    try {
        const exposure = await storage.getAllExposure(key);
        if (exposure === null) return null;
        const stored = await chrome.storage.local.get<Record<string, any>>('piiDetections');
        const decrypted = await readEncryptedArray<PIIDetectionEvent>(key, stored.piiDetections);
        const events = decrypted === READ_FAILED ? [] : (decrypted ?? []);
        const breakdown = scoreUps(buildHandovers(exposure, events), Date.now());
        logEvent('pii', 'debug', 'ups_derived', 'User Privacy Score derived from handovers', {
            score: breakdown.score,
            total: breakdown.total,
            handovers: breakdown.contributions.length,
            undated: breakdown.undated,
            // Provisional entries are recorded but not priced until the card is
            // answered. Showing the count makes a wrong score traceable.
            pending: events.filter(event => (event as { penaltyPending?: boolean }).penaltyPending === true).length,
        });
        return breakdown.score;
    } catch (error) {
        captureError('pii', error, 'ups_derive_failed');
        return null;
    }
}

/**
 * Applies the derived score and records a history point, so the chart shows the
 * slow rise from decay even when nothing new was handed over. Runs on the daily
 * cleanup alarm.
 */
async function recordUpsSnapshot(key: CryptoKey | null): Promise<void> {
    if (!key) return;
    const derived = await deriveUps(key);
    if (derived === null) return;
    const stored = await chrome.storage.local.get<Record<string, any>>('scoreHistory');
    const decrypted = await readEncryptedArray<ScoreHistoryEntry>(key, stored.scoreHistory);
    if (decrypted === READ_FAILED) return;
    const history = decrypted ?? [];
    history.push({
        timestamp: Date.now(),
        ups: derived,
        avgSiteRisk: 0,
        reason: 'Score recalculated as older handovers decayed',
    });
    if (history.length > SCORE_HISTORY_LIMIT) history.splice(0, history.length - SCORE_HISTORY_LIMIT);
    await chrome.storage.local.set({ scoreHistory: await encryptData(key, history) });
    await storage.updateState({ ups: derived });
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
    // worker never resolved. No-ops when the vault is locked; the unlock path
    // runs it again once the key exists.
    queueTelemetryWrite(() => settleAbandonedPIIConfirmations()).catch(error => {
        captureError('pii', error, 'abandoned_settle_failed');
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
    const next = changes.settings.newValue as { devMode?: boolean; enabled?: boolean } | undefined;
    // Apply the flag first so this confirmation event is actually captured.
    setDevMode(next?.devMode === true);
    setNetworkMonitorEnabled(next?.enabled !== false);
    logEvent('startup', 'debug', 'settings_synced', 'Settings changed while the worker was running', {
        devMode: next?.devMode === true,
        enabled: next?.enabled !== false,
    });
});

// The vault key is the one locked/unlocked signal every context shares. The
// lock screen removes it and an unlock writes it, so the toolbar follows both,
// including an auto-lock while no UI is open.
chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'session' || !changes.cryptoKeyHex) return;
    void setToolbarLocked(!changes.cryptoKeyHex.newValue);
    if (changes.cryptoKeyHex.newValue) void clearLockedVaultStartupNotice();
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

    // A browser start has no session key, so the toolbar must say it is locked
    // even before the first tab is analyzed.
    await setToolbarLocked(!(await getCryptoKey()));
});

/**
 * This runs every time you open the browser (not just when the extension is installed).
 * It makes sure the extension is ready to work with fresh data.
 */
chrome.runtime.onStartup.addListener(async () => {
    // A browser start has no session key, so the toolbar must say it is locked
    // even before the first tab is analyzed. This runs first so a later startup
    // step that fails cannot leave a score on the toolbar.
    await setToolbarLocked(!(await getCryptoKey()));

    // One notice per browser start when a vault exists but the session key is
    // gone. This runs before the rest of the startup work, so a failure there
    // cannot suppress the only warning the user gets while the vault is locked.
    await showLockedVaultStartupNotice();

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
let lastAutoLockArm = 0;
const AUTO_LOCK_ARM_THROTTLE_MS = 10_000;

async function armAutoLock(force = false): Promise<void> {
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
        // Throttle so bursts of re-analysis messages don't churn the alarm.
        const now = Date.now();
        if (!force && now - lastAutoLockArm < AUTO_LOCK_ARM_THROTTLE_MS) return;
        lastAutoLockArm = now;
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
 * Fetch static policy HTML only. The background fetch uses the existing host
 * permission, omits cookies, and does not execute page scripts. A page-supplied
 * link is never opened in a normal tab, because that would load it in the
 * user's session with cookies attached.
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
        if (!isAllowedPolicyUrl(url)) {
            return { ok: false, reason: 'invalid-candidate' };
        }
        const target = new URL(url);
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
            if (!isAllowedPolicyUrl(pageUrl)) {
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
};

/**
 * Find and read the active site's policy. The standalone capture message and a
 * policy job use the same rules, so the job owns the whole report.
 */
async function capturePolicyForActiveSite(expectedDomain: string, documents: unknown[]): Promise<PolicyPageReply> {
    try {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const activeTab = tabs[0];
        if (!activeTab?.id || !activeTab.url) return { ok: false, reason: 'page-unavailable' };
        let activeUrl: URL;
        try {
            activeUrl = new URL(activeTab.url);
        } catch {
            return { ok: false, reason: 'page-unavailable' };
        }
        if (activeUrl.protocol !== 'https:' && activeUrl.protocol !== 'http:') {
            return { ok: false, reason: 'page-unavailable' };
        }
        if (activeUrl.hostname.toLowerCase() !== expectedDomain.toLowerCase()) {
            return { ok: false, reason: 'active-site-changed' };
        }

        // Already on a policy page: read it where it is, no extra tab.
        try {
            const current = await chrome.tabs.sendMessage(activeTab.id, { type: 'GET_PRIVACY_POLICY_TEXT' }) as PolicyPageReply;
            if (current?.ok && current.url && current.title && current.text) return current;
        } catch {
            // No content script on this page yet; discovery still works.
        }

        let links: { href: string; text: string }[] = [];
        try {
            const found = await chrome.tabs.sendMessage(activeTab.id, { type: 'FIND_POLICY_LINKS' }) as { links?: { href: string; text: string }[] };
            if (Array.isArray(found?.links)) links = found.links;
        } catch (error) {
            logEvent('background', 'warn', 'policy_links_scan_failed', 'Could not scan the page for policy links', {
                host: activeUrl.hostname,
                error: error instanceof Error ? error.message : String(error),
            });
        }

        const safeDocuments = documents
            .filter((document: unknown) => Boolean(document) && typeof document === 'object')
            .slice(0, 10) as Parameters<typeof policyCandidates>[0]['documents'];
        const candidates = policyCandidates({ pageUrl: activeUrl.href, documents: safeDocuments, links });
        if (candidates.length === 0) {
            logEvent('background', 'info', 'policy_capture_no_candidates', 'No policy link or common path was available to capture', {
                host: activeUrl.hostname,
            });
            return { ok: false, reason: 'no-candidates' };
        }

        const result = await capturePolicyText(candidates, policyCaptureDeps);
        logEvent('background', result.ok ? 'info' : 'warn', 'policy_capture_finished', 'Policy capture finished', {
            host: activeUrl.hostname,
            ok: result.ok,
            attempted: result.attempted,
            reason: result.ok ? null : result.reason,
        });
        return result;
    } catch (error) {
        logEvent('background', 'warn', 'policy_capture_failed', 'Policy capture failed before reading a page', {
            error: error instanceof Error ? error.message : String(error),
        });
        return { ok: false, reason: 'unavailable' };
    }
}

/**
 * This is the main "message center" of the extension.
 * Other parts of the extension (content scripts, popup, dashboard) send messages here,
 * and this function decides what to do with each type of message.
 * 
 * Think of it like a receptionist who directs calls to the right department.
 */
const EXTENSION_PAGE_PREFIX = chrome.runtime.getURL('');
/**
 * A content script sender is a page tab. The dashboard can also live in a tab,
 * but its URL starts with the extension origin and it keeps full privileges.
 */
function isPageTabSender(sender: chrome.runtime.MessageSender): boolean {
    if (!sender.tab) return false;
    return !(sender.url ?? '').startsWith(EXTENSION_PAGE_PREFIX);
}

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

    // Privileged settings and vault messages belong to extension views. A
    // content script runs with the extension id, but it must not change the
    // allow list, the vault state, or the settings.
    if (isPageTabSender(_sender) && new Set(['UNLOCK_VAULT', 'SETTINGS_CHANGED', 'ADD_TO_ALLOWLIST']).has(message.type)) {
        logEvent('background', 'warn', 'message_rejected_content_script', 'Rejected a privileged message from a page tab', {
            type: String(message.type),
        });
        sendResponse({ success: false, error: 'extension-view-required' });
        return false;
    }

    // Any message from the extension counts as activity, reset the idle timer.
    armAutoLock();

    // Long local AI jobs start here so closing the popup or panel does not
    // cancel them. The worker holds the message event open until the job ends.
    if (message.type === 'START_SUMMARY' || message.type === 'START_POLICY_REPORT') {
        if (isPageTabSender(_sender)) {
            sendResponse({ ok: false, error: 'extension-view-required' });
            return false;
        }
        if (message.type === 'START_SUMMARY') {
            const parsed = startSummaryMessageSchema.safeParse(message);
            if (!parsed.success) {
                sendResponse({ ok: false, error: 'invalid-request' });
                return false;
            }
            startSummaryJob(parsed.data.request, parsed.data.model)
                .then((entry) => {
                    if (entry.status === 'error') {
                        sendResponse({ ok: false, error: entry.error, entry });
                    } else {
                        sendResponse({ ok: true, entry });
                    }
                })
                .catch((error) => {
                    const errorMessage = error instanceof Error ? error.message : String(error);
                    logEvent('background', 'warn', 'ai_summary_message_failed', 'The local summary message failed', {
                        error: errorMessage,
                    });
                    sendResponse({ ok: false, error: errorMessage });
                });
            return true;
        }

        const parsed = startPolicyReportMessageSchema.safeParse(message);
        if (!parsed.success) {
            sendResponse({ ok: false, error: 'invalid-request' });
            return false;
        }
        storage.getSettings().then(async (settings) => {
            if (!settings.enableLocalPolicyReports) {
                sendResponse({ ok: false, reason: 'not-enabled' });
                return;
            }
            const page = await capturePolicyForActiveSite(parsed.data.domain, parsed.data.documents);
            if (!page.ok || !page.url || !page.title || !page.text) {
                sendResponse({ ok: false, reason: page.reason ?? 'unreadable' });
                return;
            }
            const report = await startPolicyReportJob({
                domain: parsed.data.domain,
                page: { url: page.url, title: page.title, text: page.text },
                model: parsed.data.model,
            });
            sendResponse({ ok: true, report });
        }).catch((error) => {
            const errorMessage = error instanceof Error ? error.message : String(error);
            logEvent('background', 'warn', 'policy_report_message_failed', 'The local policy report message failed', {
                error: errorMessage,
            });
            sendResponse({ ok: false, error: errorMessage });
        });
        return true;
    }

    // -------------------------------------------------------------------------
    // POLICY CAPTURE: find and read a policy the user did not navigate to
    // -------------------------------------------------------------------------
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
        queueTelemetryWrite(() => handlePageAnalysis(message, _sender)).then(() => {
            sendResponse({ success: true });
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
        queueTelemetryWrite(() => handlePIIDetection(message, _sender.tab?.id)).then(() => {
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
        storage.updateSettings(current => {
            const whitelist = current.whitelist || [];
            if (whitelist.some(w => w.toLowerCase() === domain)) return {};
            return { whitelist: [...whitelist, domain] };
        }).then(() => {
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
        if (pending && pending.tabId !== undefined && _sender.tab?.id !== pending.tabId) {
            logEvent('pii', 'warn', 'pii_confirm_wrong_tab', 'Ignored a PII answer from a tab that did not show the card', { domain });
            sendResponse({ success: false, error: 'tab-mismatch' });
            return true;
        }
        if (pending) {
            pendingPIIConfirms.delete(domain);
            if (pending.timer) clearTimeout(pending.timer);
            void forgetPiiCardTab(domain);
            pending.resolve(safe);
            sendResponse({ success: true });
            return true;
        }
        // Nothing is waiting, which means the worker was replaced while the card
        // was on screen and the in-memory promise died with it. The handover is
        // already in the journal, so the answer is applied to that record
        // instead of being silently discarded. The tab that received the card
        // is remembered in session storage, so another tab cannot answer it.
        void (async () => {
            const stored = await chrome.storage.session.get('piiCardTabs');
            const cardTabId = (stored.piiCardTabs as Record<string, number> | undefined)?.[domain];
            if (cardTabId !== undefined && _sender.tab?.id !== cardTabId) {
                logEvent('pii', 'warn', 'pii_confirm_wrong_tab_after_restart', 'Ignored a PII answer from a tab that did not show the card', { domain });
                sendResponse({ success: false, error: 'tab-mismatch' });
                return;
            }
            await queueTelemetryWrite(() => answerAbandonedPIIConfirmation(domain, safe));
            await forgetPiiCardTab(domain);
            sendResponse({ success: true });
        })().catch(error => {
            recordError('PII confirmation answer failed', String(error));
            sendResponse({ success: false, error: String(error) });
        });
        return true;
    }

    // -------------------------------------------------------------------------
    // PII_CONFIRM_BLOCKED: The page removed or hid the confirmation card
    // -------------------------------------------------------------------------
    if (message.type === 'PII_CONFIRM_BLOCKED') {
        const domain = String(message.domain || '').toLowerCase();
        const pending = domain ? pendingPIIConfirms.get(domain) : undefined;
        if (pending && pending.tabId !== undefined && _sender.tab?.id !== pending.tabId) {
            logEvent('pii', 'warn', 'pii_confirm_blocked_wrong_tab', 'Ignored a blocked-card report from another tab', { domain });
            sendResponse({ success: false, error: 'tab-mismatch' });
            return true;
        }
        // Only a live card has a pending answer. Without one there is nothing to
        // fail safe, and a page could otherwise trigger notices by guessing names.
        if (!pending) {
            sendResponse({ success: true });
            return true;
        }
        pendingPIIConfirms.delete(domain);
        if (pending.timer) clearTimeout(pending.timer);
        void forgetPiiCardTab(domain);
        // Fail safe: a card the user could not see never vouched for the site.
        pending.resolve(false);
        logEvent('pii', 'warn', 'pii_confirm_blocked', 'The page removed the PII confirmation card; the entry is penalized', { domain });
        void notifyBlockedPiiCard(domain);
        sendResponse({ success: true });
        return true;
    }

    // -------------------------------------------------------------------------
    // SYNC ACTIVE SITE: The popup or side panel just opened
    // -------------------------------------------------------------------------
    if (message.type === 'SYNC_ACTIVE_SITE') {
        syncActiveTabFromFocusedWindow()
            .then((page) => sendResponse({ success: true, ...page }))
            .catch((error) => {
                captureError('background', error, 'opened_ui_site_sync_failed');
                sendResponse({ success: false, error: String(error) });
            });
        return true;
    }

    // -------------------------------------------------------------------------
    // UNLOCK VAULT: Flushes buffered telemetry to disk
    // -------------------------------------------------------------------------
    if (message.type === 'UNLOCK_VAULT') {
        armAutoLock(true);
        flushBufferedTelemetry()
            // The vault key is only available now, so a handover left waiting on
            // a card the previous worker took with it is settled from here.
            .then(() => settleAbandonedPIIConfirmations().catch(error => {
                captureError('pii', error, 'abandoned_settle_failed');
            }))
            // The flush just wrote the site entries buffered while locked, so
            // this is the first moment the active site can be read. A failure
            // is reported and must not fail the unlock itself.
            .then(() => syncActiveTabFromFocusedWindow().catch(error => {
                logEvent('background', 'warn', 'unlock_site_sync_failed', 'Could not refresh the active site after unlock', { error: String(error) });
            }))
            .then(() => setToolbarLocked(false))
            // A notification clicked while locked was kept for this moment, when
            // the list is readable again. A failure is reported and must not
            // fail the unlock itself.
            .then(() => openPendingNotificationTarget().catch(error => {
                logEvent('background', 'warn', 'pending_notification_open_failed', 'Could not open the notification target after unlock', { error: String(error) });
            }))
            .then(() => sendResponse({ success: true }))
            .catch(error => {
                // A failed flush must not leave the unlock request unanswered.
                captureError('storage', error, 'unlock_flush_failed');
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

        armAutoLock(true);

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
): Promise<{ wss: number; reputation: number | undefined; hasVerifiedPolicy: boolean }> {
    try {
        const site = key
            ? await readSiteEntry(domain, key)
            : ((await readBuffer<Record<string, SiteRiskData>>('bufferedSiteCache')) || {})[domain];
        // Only a ToS;DR grade is evidence a policy was read and rated. A policy
        // link on the page is not: a phishing page can include one.
        const policy = (site?.detectionDetails as any)?.policy as { grade?: unknown; source?: unknown } | undefined;
        return {
            wss: site?.wss ?? 50,
            reputation: site?.breakdown?.reputation,
            hasVerifiedPolicy: policy?.source === 'tosdr' && typeof policy.grade === 'string' && policy.grade.length > 0,
        };
    } catch (error) {
        captureError('pii', error, 'site_score_resolve_failed');
        return { wss: 50, reputation: undefined, hasVerifiedPolicy: false };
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
    try {
        const local = await chrome.storage.local.get<Record<string, any>>('crossSiteExposure');
        if (local.crossSiteExposure === undefined) return null;
        // A plaintext ledger is readable with no key: it is what a fresh install
        // has before a vault exists. Only an encrypted ledger needs the key.
        if (typeof local.crossSiteExposure !== 'string') {
            return buildPIILedgerContext((local.crossSiteExposure ?? {}) as CrossSiteExposure, site, fieldType);
        }
        if (!key) return null;
        const exposure = await decryptDataStrict<CrossSiteExposure>(key, local.crossSiteExposure);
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

/**
 * Turns the prior-exposure counts into the one line shown on the card. While
 * the vault is locked the ledger cannot be read, so the card says so instead
 * of dropping the line: a missing line reads as "nothing is known", which is
 * not the same as "not available".
 */
export function formatPIILedgerNote(
    context: PIILedgerContext | null | undefined,
    fieldType: string,
    vaultLocked = false,
): string | undefined {
    if (vaultLocked) {
        return i18n.t('History is unavailable while the vault is locked. Unlock to see who else holds this.');
    }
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

/** True only when a vault exists and its key is not in memory. */
async function isVaultLocked(): Promise<boolean> {
    const local = await chrome.storage.local.get(['cryptoSalt', 'validator']);
    if (!local.cryptoSalt || !local.validator) return false;
    const session = await chrome.storage.session.get('cryptoKeyHex');
    return !session.cryptoKeyHex;
}

/**
 * The card's history line for this handover. Reads the ledger, then decides
 * between the real line and the locked fallback. A fresh install with no vault
 * still has a readable plaintext ledger, so it must not claim to be locked.
 */
export async function piiLedgerNote(
    key: CryptoKey | null,
    site: string,
    fieldType: string,
): Promise<string | undefined> {
    const context = await readPIILedgerContext(key, site, fieldType);
    const vaultLocked = !key && await isVaultLocked();
    return formatPIILedgerNote(context, fieldType, vaultLocked);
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
    /** The tab that received the card. An answer from another tab is ignored. */
    tabId?: number;
}
const pendingPIIConfirms = new Map<string, PendingPIIConfirm>();

/**
 * The tab that received each open card, kept in session storage so a worker
 * restart does not lose the binding. It is not vault data and contains no page
 * content, only the domain and a tab id.
 */
async function rememberPiiCardTab(domain: string, tabId: number): Promise<void> {
    try {
        const stored = await chrome.storage.session.get('piiCardTabs');
        const tabs = { ...(stored.piiCardTabs as Record<string, number> | undefined), [domain]: tabId };
        await chrome.storage.session.set({ piiCardTabs: tabs });
    } catch (error) {
        logEvent('pii', 'warn', 'pii_card_tab_save_failed', 'Could not remember the tab that showed a PII card', {
            error: error instanceof Error ? error.message : String(error),
        });
    }
}

async function forgetPiiCardTab(domain: string): Promise<void> {
    try {
        const stored = await chrome.storage.session.get('piiCardTabs');
        const tabs = { ...(stored.piiCardTabs as Record<string, number> | undefined) };
        if (!(domain in tabs)) return;
        delete tabs[domain];
        await chrome.storage.session.set({ piiCardTabs: tabs });
    } catch (error) {
        logEvent('pii', 'warn', 'pii_card_tab_clear_failed', 'Could not clear a remembered PII card tab', {
            error: error instanceof Error ? error.message : String(error),
        });
    }
}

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
    ledgerNote?: string,
): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
        const finish = (safe: boolean) => {
            const pending = pendingPIIConfirms.get(event.site);
            if (pending) {
                pendingPIIConfirms.delete(event.site);
                if (pending.timer) clearTimeout(pending.timer);
            }
            void forgetPiiCardTab(event.site);
            resolve(safe);
        };

        // Fail-safe: an unanswered card (closed tab, missed card) falls back to
        // penalizing the entry on a risky site.
        const timer = setTimeout(() => finish(false), PII_CONFIRM_TIMEOUT_MS);
        pendingPIIConfirms.set(event.site, { resolve: finish, timer, tabId });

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
            note: i18n.t('Trusting this site adds it to your allow list and skips the penalty here. Keeping the warning means TraceGuard keeps warning you and the penalty applies.'),
            added: i18n.t('Added to allow list'),
            addedNote: i18n.t('{{domain}} was added to your allow list. TraceGuard won\u2019t penalize personal info here anymore.', { domain: event.site }),
        };
        // Name the price of this handover against the price on a site we could
        // vouch for, so the lower cost of safer browsing is visible where the
        // decision is made rather than only on a dashboard.
        const cost = Math.round(handoverBaseWeight(event.fieldType, siteWSS));
        const safeCost = Math.round(handoverBaseWeight(event.fieldType, 100));
        const deliver = (id: number) => {
            void rememberPiiCardTab(event.site, id);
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
                    costNote: i18n.t('Here it costs {{cost}} points. On a site we could vouch for, {{safeCost}}.', { cost, safeCost }),
                    ledgerNote,
                    texts,
                }
            }).catch((error) => {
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

    if (isDuplicate(records, event.site, event.fieldType)) {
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
    const derived = await deriveUps(key);
    if (derived !== null) await storage.updateState({ ups: derived });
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
    const derived = await deriveUps(key);
    await storage.updateState((current) => ({
        piiEventsCount: current.piiEventsCount + settlement.count,
        ...(derived !== null ? { ups: derived } : {}),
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
}

async function handlePIIDetection(message: any, tabId?: number) {
    const parsed = PiiDetectionSchema.safeParse(message);
    if (!parsed.success) {
        logEvent('pii', 'warn', 'pii_payload_invalid', 'Rejected a malformed PII detection payload', {
            issues: parsed.error.issues.map(issue => issue.path.join('.')).join(', '),
        });
        return;
    }
    const event = parsed.data.data;
    const settings = await storage.getSettings();
    // The master switch covers the whole extension, including this path. The
    // content script can still emit a PII event while paused, so the worker must
    // refuse it here rather than record and score a paused browsing session.
    if (!settings.enabled) return;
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
    const { wss: siteWSS, reputation: siteReputation, hasVerifiedPolicy } = await resolveSiteScore(event.site, key);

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
        const ledgerNote = await piiLedgerNote(key, event.site, event.fieldType);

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
        askForSiteConfirmation(event, decision, siteWSS, tabId, ledgerNote)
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
    // Read existing PII detections and score history first so we can dedupe
    // repeated events for the same field type on the same site.
    const key = await getCryptoKey();
    let piiDetections: any[] = [];
    let scoreHistory: any[] = [];

    if (key) {
        const storageData = await chrome.storage.local.get<Record<string, any>>(['piiDetections', 'scoreHistory']);
        const storedPii = await readEncryptedArray<any>(key, storageData.piiDetections);
        const storedHistory = await readEncryptedArray<any>(key, storageData.scoreHistory);
        if (storedPii === READ_FAILED || storedHistory === READ_FAILED) {
            // Rewriting an unreadable journal as empty would discard every
            // recorded exposure, so leave storage untouched and report it.
            captureError('storage', new Error('PII journal could not be decrypted'), 'pii_journal_unreadable');
            return;
        }
        piiDetections = storedPii ?? [];
        scoreHistory = storedHistory ?? [];
    } else {
        const [piiBuffer, historyBuffer] = await Promise.all([
            readBuffer<any[]>('bufferedPii'),
            readBuffer<any[]>('bufferedScoreHistory'),
        ]);
        piiDetections = piiBuffer || [];
        scoreHistory = historyBuffer || [];
    }

    // Entering the same PII type on the same site is one exposure, not many, so
    // a settled record ends the event here (e.g. a form re-rendering mid-typing)
    // and it cannot re-apply penalties or spam notifications.
    //
    // A record still waiting on its verdict is the one written by
    // recordPIIDetection before the card was shown. It is settled in place
    // rather than skipped: the handover is already a fact, and only its penalty
    // was deferred.
    const existingIndex = findRecordIndex(piiDetections, event.site, event.fieldType);
    if (existingIndex !== -1 && !isPending(piiDetections[existingIndex])) {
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
        await storage.updateSettings(current => {
            const whitelist = current.whitelist || [];
            if (whitelist.some(w => domainMatches(event.site.toLowerCase(), w.toLowerCase()))) return {};
            return { whitelist: [...whitelist, event.site] };
        });
        decision = {
            penalize: false,
            reason: 'whitelisted',
            message: i18n.t('You confirmed this site is safe - no penalty.'),
        };
    }
    const isExempt = !decision.penalize;

    // Only count/penalize avoidable exposures; expected use is logged but free.
    const newPiiCount = isExempt ? state.piiEventsCount : state.piiEventsCount + 1;

    // Calculate the penalty based on:
    // - What type of info you entered (password = bigger penalty than name)
    // - How safe the current website is (risky site = bigger penalty)
    // `??` (not `||`): a genuine UPS of 0 must stay 0, never flip back to 100.
    const { newUPS, penalty } = isExempt
        ? { newUPS: state.ups ?? 100, penalty: 0 }
        : calculatePIIPenalty(state.ups ?? 100, event.fieldType, siteWSS);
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

    // The score is a function of the handover record, so derive it now that the
    // record is written. While the vault is locked the encrypted history cannot
    // be read, so fall back to the running estimate; the unlock path recomputes
    // it exactly. This also means an exempted entry costs nothing, as its
    // handover is recorded with `exempt: true`.
    const derived = await deriveUps(key);
    const finalUps = derived ?? newUPS;

    // Add this event to your score history (for the dashboard graph)
    scoreHistory.push({
        timestamp: Date.now(),
        ups: finalUps,
        avgSiteRisk: state.currentSite?.wss || 0,
        reason: isExempt
            ? `${event.fieldType} entered on ${event.site} (expected use, no penalty)`
            : `PII entered on ${event.site} (${event.sensitivity} sensitivity)`
    });

    // Keep a score-history window large enough for the 30-day chart view. The
    // journal cap is applied by applyVerdict and stageHandover.
    if (scoreHistory.length > SCORE_HISTORY_LIMIT) scoreHistory.splice(0, scoreHistory.length - SCORE_HISTORY_LIMIT);

    if (key) {
        await chrome.storage.local.set({ scoreHistory: await encryptData(key, scoreHistory) });
    } else {
        await writeBuffer('bufferedScoreHistory', scoreHistory);
    }

    // Update your privacy state. The reducer form increments piiEventsCount
    // against the freshest state so concurrent events never lose a count.
    await storage.updateState((current) => ({
        piiEventsCount: current.piiEventsCount + (isExempt ? 0 : 1),  // Total times you've shared PII
        ups: finalUps,                                                // Your derived privacy score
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
        newUPS,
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
        message: `${i18n.t(event.fieldType)} entered on ${event.site} (${scoreImpact} pts). ${i18n.t(decision.message)}`,
        messageKey: '{{fieldType}} entered on {{site}} ({{scoreImpact}} pts). {{reason}}',
        params: { fieldType: event.fieldType, site: event.site, scoreImpact, reason: i18n.t(decision.message) },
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
            chrome.tabs.sendMessage(id, payload).catch(error => {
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
        await refreshPrivacyDatabases();
    } else if (alarm.name === CLEANUP_ALARM) {
        const key = await getCryptoKey();
        await storage.cleanupOldLogs(key);
        if (key) await enforceSiteCacheCap(key);
        await recordUpsSnapshot(key);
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

// Chrome can wake the worker without an install or browser-start event, so the
// toolbar cue must not depend on those listeners. On every boot, mark the lock
// state from the session key. This is also what a real browser restart shows:
// the session key is gone, so the toolbar reads locked before any tab does.
void getCryptoKey()
    .then((key) => setToolbarLocked(!key))
    .catch((error) => captureError('badge', error, 'toolbar_lock_boot_failed'));

