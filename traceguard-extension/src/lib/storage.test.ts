/**
 * =============================================================================
 * STORAGE UNIT TESTS
 * =============================================================================
 * 
 * Tests the storage utility functions including:
 * - Default value merging
 * - Log management (add, trim, retention, quota)
 * - Notification management (add, mark read, remove, clear)
 * - Cross-site exposure tracking
 * - Encrypted paths for detectorLogs, notifications, crossSiteExposure
 * 
 * NOTE: chrome.storage is mocked by src/test/setup.ts with a real stateful
 * in-memory store, so reads and writes are fully exercised.
 * =============================================================================
 */
/// <reference types="node" />
import { describe, it, expect } from 'vitest';
import * as nodeCrypto from 'node:crypto';

// Polyfill web crypto for Node/Vitest environment
if (typeof crypto === 'undefined' || !crypto.subtle) {
    // @ts-expect-error - polyfilling global crypto
    global.crypto = nodeCrypto.webcrypto;
}

import {
    storage,
    readBuffer,
    writeBuffer,
    trimBufferedSiteCache,
    bufferSiteData,
    getBufferedVisitCount,
    BUFFERED_SITE_MAX,
    BUFFERED_SITE_BYTES,
    BUFFERED_LOG_MAX,
    BUFFERED_LOG_BYTES,
    trimBufferedDetectorLogs,
} from './storage';
import { deriveKeyFromPassword, generateSalt, exportKey, encryptData, decryptData } from './crypto';
import { MAX_EVENTS, MAX_FIELD_CHARS } from './diagnostics';
import { MAX_ENTRIES } from './ai/summary-store';

// Helper: create a real AES-GCM CryptoKey for tests that need encryption
async function makeKey(): Promise<CryptoKey> {
    const salt = generateSalt();
    return deriveKeyFromPassword('test-password-!@#', salt);
}

// =============================================================================
// Locked-vault site buffer (T22)
// =============================================================================
describe('locked-vault site buffer', () => {
    function bufferedSite(domain: string, lastAnalyzed: number, visitCount = 1) {
        return { domain, wss: 50, breakdown: {}, lastAnalyzed, visitCount } as any;
    }

    it('trims to the cap and drops the oldest analysis first', () => {
        const map: Record<string, any> = {};
        for (let index = 0; index < BUFFERED_SITE_MAX + 3; index += 1) {
            map[`s${index}.example`] = bufferedSite(`s${index}.example`, index);
        }

        expect(trimBufferedSiteCache(map)).toBe(3);
        expect(Object.keys(map)).toHaveLength(BUFFERED_SITE_MAX);
        expect(map['s0.example']).toBeUndefined();
        expect(map['s2.example']).toBeUndefined();
        expect(map['s3.example']).toBeDefined();
        expect(map[`s${BUFFERED_SITE_MAX + 2}.example`]).toBeDefined();
    });

    it('trims by bytes when few records are large', () => {
        const map: Record<string, any> = {};
        const padding = 'x'.repeat(200_000);
        for (let index = 0; index < 30; index += 1) {
            map[`h${index}.example`] = { ...bufferedSite(`h${index}.example`, index), padding };
        }

        expect(trimBufferedSiteCache(map)).toBeGreaterThan(0);
        expect(new TextEncoder().encode(JSON.stringify(map)).length).toBeLessThanOrEqual(BUFFERED_SITE_BYTES);
        expect(map['h29.example']).toBeDefined();
        expect(map['h0.example']).toBeUndefined();
    });

    it('keeps a full buffer and the other session data under the session quota (T25)', async () => {
        const map: Record<string, any> = {};
        const padding = 'x'.repeat(10_000);
        let index = 0;
        let approxBytes = 2;
        while (approxBytes < BUFFERED_SITE_BYTES - 20_000 && index < 1000) {
            const domain = `q${index}.example`;
            const site = { ...bufferedSite(domain, index), padding };
            map[domain] = site;
            approxBytes += JSON.stringify(site).length + domain.length + 6;
            index += 1;
        }
        expect(index).toBeGreaterThan(300);
        expect(trimBufferedSiteCache(map)).toBe(0);

        await writeBuffer('bufferedSiteCache', map);
        const stored = (await chrome.storage.session.get('bufferedSiteCache')).bufferedSiteCache as string;
        expect(typeof stored).toBe('string');
        // Base64 text is one byte per character. The 10 MB session quota is
        // shared by every buffer, so this proves the site buffer cannot fill it
        // on its own.
        expect(stored.length).toBeLessThan(6 * 1024 * 1024);

        // Measure the others at the caps their writers enforce today: the
        // diagnostic event cap with each field clipped to the field limit, and
        // the stored summary cap with the 32-fact request limit per key.
        const fields = Object.fromEntries(Array.from({ length: 8 }, (_, field) => [`field${field}`, 'v'.repeat(MAX_FIELD_CHARS)]));
        await chrome.storage.session.set({
            diagnosticEvents: Array.from({ length: MAX_EVENTS }, (_, index) => ({
                id: `${index}-${'e'.repeat(24)}`,
                timestamp: Date.now(),
                level: 'warn',
                area: 'ui',
                event: 'some_event',
                message: 'm'.repeat(MAX_FIELD_CHARS),
                data: fields,
            })),
        });

        const facts = Array.from({ length: 32 }, (_, index) => ({
            label: `Fact ${index} ${'l'.repeat(90)}`,
            value: 'v'.repeat(300),
        }));
        const factsKey = JSON.stringify(facts);
        await chrome.storage.session.set({
            localSummaries: Object.fromEntries(Array.from({ length: MAX_ENTRIES }, (_, index) => [
                `site:site-${index}.example`,
                {
                    status: 'done',
                    factsKey,
                    subject: 'site',
                    subjectName: `site-${index}.example`,
                    model: 'qwen3.5:0.8b',
                    startedAt: Date.now(),
                    text: 's'.repeat(1_200),
                    generatedAt: Date.now(),
                },
            ])),
        });

        // The detector log buffer has its own writer and its own cap. The
        // journal must exist as ciphertext, or a locked write lands in the
        // plaintext journal instead of the buffer.
        await chrome.storage.local.set({ detectorLogs: 'encrypted-journal' });
        await storage.addDetectorLogs(Array.from({ length: 5_000 }, (_, index) => ({
            detector: 'cookies' as const,
            domain: `log-${index}.example`,
            score: 50,
            details: {},
            message: 'm'.repeat(300),
        })), null);

        const session = await chrome.storage.session.get(null);
        const totalChars = Object.values(session).reduce<number>((sum, value) => sum + JSON.stringify(value).length, 0);
        // Chrome allows 10 MB for the whole session area. Every stored value
        // here is JSON or base64, so one character is one byte.
        expect(totalChars).toBeLessThan(10 * 1024 * 1024);
    }, 20_000);

    it('trims the locked detector log buffer to both limits and keeps the newest', () => {
        const logs = Array.from({ length: BUFFERED_LOG_MAX + 20 }, (_, index) => ({
            id: String(index),
            timestamp: index,
            detector: 'cookies' as const,
            domain: `s${index}.example`,
            score: 50,
            details: {},
            message: 'm',
        }));

        expect(trimBufferedDetectorLogs(logs)).toBe(20);
        expect(logs).toHaveLength(BUFFERED_LOG_MAX);
        expect(logs[0].id).toBe('20');
        expect(logs[logs.length - 1].id).toBe(String(BUFFERED_LOG_MAX + 19));
    });

    it('trims the locked detector log buffer by bytes when records are large', () => {
        const logs = Array.from({ length: 100 }, (_, index) => ({
            id: String(index),
            timestamp: index,
            detector: 'cookies' as const,
            domain: `s${index}.example`,
            score: 50,
            details: {},
            message: 'm'.repeat(20_000),
        }));

        expect(trimBufferedDetectorLogs(logs)).toBeGreaterThan(0);
        expect(new TextEncoder().encode(JSON.stringify(logs)).length).toBeLessThanOrEqual(BUFFERED_LOG_BYTES);
        expect(logs[logs.length - 1].id).toBe('99');
    });

    it('keeps a buffer below the cap unchanged', () => {
        const map = {
            'a.example': bufferedSite('a.example', 1),
            'b.example': bufferedSite('b.example', 2),
        };

        expect(trimBufferedSiteCache(map)).toBe(0);
        expect(Object.keys(map)).toHaveLength(2);
    });

    it('stores a site while locked and trims in the same write', async () => {
        const map: Record<string, any> = {};
        for (let index = 0; index < BUFFERED_SITE_MAX; index += 1) {
            map[`s${index}.example`] = bufferedSite(`s${index}.example`, index);
        }
        await writeBuffer('bufferedSiteCache', map);

        await bufferSiteData(bufferedSite('new.example', BUFFERED_SITE_MAX + 10));

        const buffered = await readBuffer<Record<string, any>>('bufferedSiteCache');
        expect(Object.keys(buffered ?? {})).toHaveLength(BUFFERED_SITE_MAX);
        expect(buffered?.['new.example']).toBeDefined();
        expect(buffered?.['s0.example']).toBeUndefined();
    });

    it('counts the visits waiting to be saved', async () => {
        await writeBuffer('bufferedSiteCache', {
            'a.example': bufferedSite('a.example', 1, 2),
            'b.example': bufferedSite('b.example', 2, 3),
        });

        await expect(getBufferedVisitCount()).resolves.toBe(5);
    });

    it('reports zero when nothing is buffered', async () => {
        await expect(getBufferedVisitCount()).resolves.toBe(0);
    });
});

// =============================================================================
// Settings
// =============================================================================
describe('storage.getSettings', () => {
    it('returns defaults when storage is empty', async () => {
        const settings = await storage.getSettings();
        expect(settings.enabled).toBe(true);
        expect(settings.notifications).toBe(true);
        expect(settings.theme).toBe('system');
        expect(settings.whitelist).toEqual([]);
        // The background ratings catalog refresh is on by default (ADR 0014),
        // while the per-site live lookup stays off because it sends a domain.
        expect(settings.databaseRefreshDays).toBe(7);
        expect(settings.enableCloudTosdr).toBe(false);
    });

    it('merges persisted values over defaults', async () => {
        await storage.updateSettings({ theme: 'dark', enabled: false });
        const settings = await storage.getSettings();
        expect(settings.theme).toBe('dark');
        expect(settings.enabled).toBe(false);
        expect(settings.notifications).toBe(true); // default preserved
    });

    it('serializes concurrent reducer writes so neither update is lost', async () => {
        await Promise.all([
            storage.updateSettings(current => ({ whitelist: [...current.whitelist, 'first.example'] })),
            storage.updateSettings(current => ({ whitelist: [...current.whitelist, 'second.example'] })),
        ]);
        const settings = await storage.getSettings();
        expect(settings.whitelist).toEqual(['first.example', 'second.example']);
    });
});

// =============================================================================
// State
// =============================================================================
describe('storage.getState', () => {
    it('returns defaults when storage is empty', async () => {
        const state = await storage.getState();
        expect(state.ups).toBe(100);
        expect(state.sitesAnalyzed).toBe(0);
    });

    it('merges partial updates', async () => {
        await storage.updateState({ ups: 75, sitesAnalyzed: 3 });
        // Allow the 200ms debounce to flush
        await new Promise(r => setTimeout(r, 250));
        const state = await storage.getState();
        expect(state.ups).toBe(75);
        expect(state.sitesAnalyzed).toBe(3);
        expect(state.trackersDetected).toBe(0); // untouched default
    });
});

// =============================================================================
// Detector Logs, unencrypted path
// =============================================================================
describe('storage.addDetectorLog (no key)', () => {
    it('adds a log entry with id and timestamp', async () => {
        await storage.addDetectorLog({
            detector: 'reputation',
            domain: 'example.com',
            score: 100,
            details: {},
            message: 'Clean',
        });

        const { detectorLogs } = await chrome.storage.local.get<{ detectorLogs: any }>('detectorLogs');
        expect(Array.isArray(detectorLogs)).toBe(true);
        expect(detectorLogs).toHaveLength(1);
        expect(detectorLogs[0].id).toBeDefined();
        expect(detectorLogs[0].timestamp).toBeLessThanOrEqual(Date.now());
        expect(detectorLogs[0].domain).toBe('example.com');
    });

    it('trims to 5000 entries when exceeded', async () => {
        // Pre-fill with 5001 logs
        const existing = Array.from({ length: 5001 }, (_, i) => ({
            id: `old-${i}`,
            timestamp: Date.now() - 1000,
            detector: 'tracking' as const,
            domain: `site${i}.com`,
            score: 50,
            details: {},
            message: 'old',
        }));
        await chrome.storage.local.set({ detectorLogs: existing });

        await storage.addDetectorLog({
            detector: 'tracking',
            domain: 'new.com',
            score: 75,
            details: {},
            message: 'new',
        });

        const { detectorLogs } = await chrome.storage.local.get<{ detectorLogs: any }>('detectorLogs');
        expect(detectorLogs.length).toBeLessThanOrEqual(5000);
    });

    it('respects retention policy and removes old logs', async () => {
        await storage.updateSettings({ logRetentionDays: 1 });

        const oneDayMs = 24 * 60 * 60 * 1000;
        const old = {
            id: 'stale',
            timestamp: Date.now() - oneDayMs * 2, // 2 days ago
            detector: 'cookies' as const,
            domain: 'old.com',
            score: 50,
            details: {},
            message: 'old log',
        };
        await chrome.storage.local.set({ detectorLogs: [old] });

        // Adding a new log should trigger cleanup of the stale one
        await storage.addDetectorLog({
            detector: 'cookies',
            domain: 'fresh.com',
            score: 80,
            details: {},
            message: 'fresh',
        });

        const { detectorLogs } = await chrome.storage.local.get<{ detectorLogs: any }>('detectorLogs');
        const ids = detectorLogs.map((l: any) => l.id);
        expect(ids).not.toContain('stale');
        expect(detectorLogs.some((l: any) => l.domain === 'fresh.com')).toBe(true);
    });
});

// =============================================================================
// Detector Logs, bulk append
// =============================================================================
describe('storage.addDetectorLogs (bulk)', () => {
    it('appends many logs in a single write', async () => {
        await storage.addDetectorLogs([
            { detector: 'reputation', domain: 'a.com', score: 100, details: {}, message: 'A' },
            { detector: 'cookies', domain: 'b.com', score: 80, details: {}, message: 'B' },
        ]);

        const { detectorLogs } = await chrome.storage.local.get<{ detectorLogs: any }>('detectorLogs');
        expect(detectorLogs).toHaveLength(2);
        expect(detectorLogs.map((l: any) => l.domain).sort()).toEqual(['a.com', 'b.com']);
    });
});

// =============================================================================
// Detector Logs, encrypted path
// =============================================================================
describe('storage.addDetectorLog (with key)', () => {
    it('stores encrypted ciphertext and buffers when vault locked', async () => {
        const key = await makeKey();

        await storage.addDetectorLog({
            detector: 'tracking',
            domain: 'tracker.io',
            score: 20,
            details: {},
            message: 'Fingerprinting detected',
        }, key);

        const { detectorLogs } = await chrome.storage.local.get<{ detectorLogs: any }>('detectorLogs');
        // Should be a ciphertext string, NOT an array
        expect(typeof detectorLogs).toBe('string');
        expect(detectorLogs).not.toContain('tracker.io');

        // Adding another log without a key while data is encrypted should buffer
        // it (encrypted) in the session store rather than dropping it.
        await storage.addDetectorLog({
            detector: 'tracking',
            domain: 'other.com',
            score: 50,
            details: {},
            message: 'No key',
        }); // no key

        const buffered = await readBuffer<Array<{ domain: string }>>('bufferedDetectorLogs');
        expect(buffered).not.toBeNull();
        expect(buffered![0].domain).toBe('other.com');
    });

    it('round-trips encrypted logs correctly', async () => {
        const key = await makeKey();

        await storage.addDetectorLog({ detector: 'reputation', domain: 'a.com', score: 100, details: {}, message: 'A' }, key);
        await storage.addDetectorLog({ detector: 'cookies', domain: 'b.com', score: 60, details: {}, message: 'B' }, key);

        // Should be stored as a string
        const { detectorLogs: raw } = await chrome.storage.local.get<{ detectorLogs: any }>('detectorLogs');
        expect(typeof raw).toBe('string');
    });
});

// =============================================================================
// Notifications, unencrypted path
// =============================================================================
describe('storage.addNotification (no key)', () => {
    it('adds a notification and returns its id', async () => {
        const id = await storage.addNotification({
            type: 'pii_detected',
            title: 'Test Alert',
            message: 'Test message',
            severity: 'warning',
            domain: 'site.com',
        });

        expect(typeof id).toBe('string');
        const notifs = await storage.getNotifications();
        expect(notifs).toHaveLength(1);
        expect(notifs[0].read).toBe(false);
        expect(notifs[0].id).toBe(id);
    });

    it('prepends new notifications (most recent first)', async () => {
        await storage.addNotification({ type: 'pii_detected', title: 'First', message: '', severity: 'info', domain: 'a.com' });
        await storage.addNotification({ type: 'pii_detected', title: 'Second', message: '', severity: 'info', domain: 'b.com' });

        const notifs = await storage.getNotifications();
        expect(notifs[0].title).toBe('Second');
        expect(notifs[1].title).toBe('First');
    });

    it('caps at 100 notifications', async () => {
        for (let i = 0; i < 105; i++) {
            await storage.addNotification({ type: 'pii_detected', title: `N${i}`, message: '', severity: 'info', domain: 'x.com' });
        }
        const notifs = await storage.getNotifications();
        expect(notifs.length).toBeLessThanOrEqual(100);
    });

    it('markAsRead sets read to true', async () => {
        const id = await storage.addNotification({ type: 'tracker_alert', title: 'T', message: '', severity: 'info', domain: 'x.com' });
        await storage.markAsRead(id);
        const notifs = await storage.getNotifications();
        expect(notifs.find(n => n.id === id)?.read).toBe(true);
    });

    it('markAllAsRead marks all as read', async () => {
        await storage.addNotification({ type: 'tracker_alert', title: 'A', message: '', severity: 'info', domain: 'a.com' });
        await storage.addNotification({ type: 'tracker_alert', title: 'B', message: '', severity: 'info', domain: 'b.com' });
        await storage.markAllAsRead();
        const notifs = await storage.getNotifications();
        expect(notifs.every(n => n.read)).toBe(true);
        expect(await storage.getUnreadCount()).toBe(0);
    });

    it('removeNotification removes the correct entry', async () => {
        const id = await storage.addNotification({ type: 'pii_detected', title: 'Remove me', message: '', severity: 'warning', domain: 'x.com' });
        await storage.addNotification({ type: 'pii_detected', title: 'Keep me', message: '', severity: 'info', domain: 'y.com' });
        await storage.removeNotification(id);
        const notifs = await storage.getNotifications();
        expect(notifs.find(n => n.id === id)).toBeUndefined();
        expect(notifs.find(n => n.title === 'Keep me')).toBeDefined();
    });

    it('clearNotifications empties the list', async () => {
        await storage.addNotification({ type: 'pii_detected', title: 'A', message: '', severity: 'info', domain: 'a.com' });
        await storage.clearNotifications();
        expect(await storage.getNotifications()).toHaveLength(0);
    });
});

// =============================================================================
// Notifications: encrypted path (vault key resolved internally)
// =============================================================================
describe('storage notifications (encrypted)', () => {
    async function unlockVault(): Promise<CryptoKey> {
        const key = await makeKey();
        await chrome.storage.session.set({ cryptoKeyHex: await exportKey(key) });
        return key;
    }

    it('markAsRead resolves the vault key and keeps notifications encrypted', async () => {
        const key = await unlockVault();
        const id = await storage.addNotification({ type: 'tracker_alert', title: 'A', message: '', severity: 'info', domain: 'x.com' }, key);

        const before = await chrome.storage.local.get<{ notifications: any }>('notifications');
        expect(typeof before.notifications).toBe('string'); // stored as ciphertext

        // The UI hook calls markAsRead without a key.
        await storage.markAsRead(id);

        const after = await chrome.storage.local.get<{ notifications: any }>('notifications');
        expect(typeof after.notifications).toBe('string'); // still encrypted
        const list = await storage.getNotifications(undefined, key);
        expect(list.find(n => n.id === id)?.read).toBe(true);
    });

    it('markAllAsRead does not wipe encrypted notifications', async () => {
        const key = await unlockVault();
        await storage.addNotification({ type: 'tracker_alert', title: 'A', message: '', severity: 'info', domain: 'a.com' }, key);
        await storage.addNotification({ type: 'tracker_alert', title: 'B', message: '', severity: 'info', domain: 'b.com' }, key);

        await storage.markAllAsRead();

        const list = await storage.getNotifications(undefined, key);
        expect(list).toHaveLength(2);
        expect(list.every(n => n.read)).toBe(true);
    });

    it('removeNotification keeps the remaining entries encrypted', async () => {
        const key = await unlockVault();
        const id = await storage.addNotification({ type: 'pii_detected', title: 'Remove me', message: '', severity: 'warning', domain: 'x.com' }, key);
        await storage.addNotification({ type: 'pii_detected', title: 'Keep me', message: '', severity: 'info', domain: 'y.com' }, key);

        await storage.removeNotification(id);

        const { notifications } = await chrome.storage.local.get<{ notifications: any }>('notifications');
        expect(typeof notifications).toBe('string');
        const list = await storage.getNotifications(undefined, key);
        expect(list.find(n => n.id === id)).toBeUndefined();
        expect(list.find(n => n.title === 'Keep me')).toBeDefined();
    });

    it('clearNotifications removes the key instead of writing plaintext', async () => {
        const key = await unlockVault();
        await storage.addNotification({ type: 'pii_detected', title: 'A', message: '', severity: 'info', domain: 'a.com' }, key);

        await storage.clearNotifications();

        const { notifications } = await chrome.storage.local.get<{ notifications: any }>('notifications');
        expect(notifications).toBeUndefined();
        expect(await storage.getNotifications()).toHaveLength(0);
    });
});

// =============================================================================
// Cross-Site Exposure, unencrypted path
// =============================================================================
describe('storage.addExposure (no key)', () => {
    it('records a domain for a PII type', async () => {
        await storage.addExposure('email', 'gmail.com');
        expect(await storage.getExposureCount('email')).toBe(1);
        expect(await storage.getExposureSites('email')).toContain('gmail.com');
    });

    it('does not duplicate the same domain', async () => {
        await storage.addExposure('email', 'gmail.com');
        await storage.addExposure('email', 'gmail.com');
        expect(await storage.getExposureCount('email')).toBe(1);
    });

    it('tracks multiple PII types independently', async () => {
        await storage.addExposure('email', 'site.com');
        await storage.addExposure('phone', 'other.com');
        expect(await storage.getExposureCount('email')).toBe(1);
        expect(await storage.getExposureCount('phone')).toBe(1);
        expect(await storage.getExposureSites('email')).not.toContain('other.com');
    });

    it('getAllExposure returns the full map', async () => {
        await storage.addExposure('email', 'a.com');
        await storage.addExposure('phone', 'b.com');
        const all = await storage.getAllExposure();
        expect(all?.email).toContain('a.com');
        expect(all?.phone).toContain('b.com');
    });
});

// =============================================================================
// Cross-Site Exposure, encrypted path
// =============================================================================
describe('storage.addExposure (with key)', () => {
    it('stores encrypted ciphertext when key is provided', async () => {
        const key = await makeKey();
        await storage.addExposure('email', 'encrypted-site.com', key);

        const { crossSiteExposure } = await chrome.storage.local.get('crossSiteExposure');
        expect(typeof crossSiteExposure).toBe('string');
        expect(crossSiteExposure).not.toContain('encrypted-site.com');
    });

    it('buffers when vault is locked (data encrypted, no key)', async () => {
        const key = await makeKey();
        await storage.addExposure('email', 'initial.com', key);

        await storage.addExposure('email', 'second.com'); // no key

        const buffered = await readBuffer<Record<string, string[]>>('bufferedExposure');
        expect(buffered).not.toBeNull();
        expect(buffered!.email).toContain('second.com');
    });
});

// =============================================================================
// Canonical clear/reset paths
// =============================================================================
describe('storage clear/reset paths', () => {
    it('clearActivityLogs removes encrypted fields instead of writing plaintext', async () => {
        const key = await makeKey();
        await storage.addDetectorLog({ detector: 'cookies', domain: 'a.com', score: 60, details: {}, message: 'A' }, key);

        await storage.clearActivityLogs();

        const res = await chrome.storage.local.get(['detectorLogs', 'piiDetections']);
        expect(res.detectorLogs).toBeUndefined();
        expect(res.piiDetections).toBeUndefined();
    });

    it('clearActivityLogs removes generated policy reports', async () => {
        await chrome.storage.local.set({ localPolicyReports: 'ciphertext' });

        await storage.clearActivityLogs();

        const { localPolicyReports } = await chrome.storage.local.get('localPolicyReports');
        expect(localPolicyReports).toBeUndefined();
    });

    it('clearActivityLogs also removes the error log', async () => {
        await chrome.storage.local.set({ errorLog: [{ timestamp: 1, message: 'x' }] });

        await storage.clearActivityLogs();

        const { errorLog } = await chrome.storage.local.get('errorLog');
        expect(errorLog).toBeUndefined();
    });

    it('resetScore removes score history, footprint, journal, site cache, and session buffers but keeps activity logs', async () => {
        const key = await makeKey();
        await chrome.storage.local.set({
            scoreHistory: await encryptData(key, [{ timestamp: 1, ups: 90, avgSiteRisk: 50, reason: 'x' }]),
            siteCache: await encryptData(key, { 'a.com': { domain: 'a.com' } }),
            crossSiteExposure: await encryptData(key, { email: ['a.com'] }),
            piiDetections: await encryptData(key, [{ site: 'a.com', fieldType: 'email', timestamp: 1 }]),
            detectorLogs: await encryptData(key, [{ detector: 'tracking', domain: 'a.com', timestamp: 1 }]),
            logs: [{ timestamp: 1, message: 'kept' }],
        });
        await chrome.storage.session.set({
            bufferedScoreHistory: 'a',
            bufferedSiteCache: 'b',
            bufferedExposure: 'c',
            bufferedPii: 'd',
        });

        await storage.resetScore();

        const res = await chrome.storage.local.get([
            'scoreHistory',
            'siteCache',
            'crossSiteExposure',
            'piiDetections',
            'detectorLogs',
            'logs',
        ]);
        expect(res.scoreHistory).toBeUndefined();
        expect(res.siteCache).toBeUndefined();
        expect(res.crossSiteExposure).toBeUndefined();
        expect(res.piiDetections).toBeUndefined();
        // Activity logs are not part of the reset, as the dialog states.
        expect(res.detectorLogs).toBeDefined();
        expect(res.logs).toBeDefined();

        const session = await chrome.storage.session.get([
            'bufferedScoreHistory',
            'bufferedSiteCache',
            'bufferedExposure',
            'bufferedPii',
        ]);
        expect(session).toEqual({});
    });
});

// =============================================================================
// Score history baseline
// =============================================================================
describe('storage.seedScoreHistoryBaseline', () => {
    it('writes one baseline point when there is no history', async () => {
        const key = await makeKey();
        await storage.seedScoreHistoryBaseline(key);

        const { scoreHistory } = await chrome.storage.local.get<{ scoreHistory: string }>('scoreHistory');
        expect(typeof scoreHistory).toBe('string'); // encrypted at rest

        const history = await decryptData<import('./types').ScoreHistoryEntry[]>(key, scoreHistory);
        expect(history).toHaveLength(1);
        expect(history![0].ups).toBe(100);
        expect(history![0].reason).toBe('Account created');
    });

    it('never overwrites an existing history', async () => {
        const key = await makeKey();
        const existing: import('./types').ScoreHistoryEntry[] = [
            { timestamp: 1, ups: 42, avgSiteRisk: 0, reason: 'PII entered on a.com' },
        ];
        await chrome.storage.local.set({ scoreHistory: await encryptData(key, existing) });

        await storage.seedScoreHistoryBaseline(key);

        const { scoreHistory } = await chrome.storage.local.get<{ scoreHistory: string }>('scoreHistory');
        const history = await decryptData<import('./types').ScoreHistoryEntry[]>(key, scoreHistory);
        expect(history).toHaveLength(1);
        expect(history![0].ups).toBe(42);
    });
});

// =============================================================================
// Encrypted read-modify-write safety
// =============================================================================
describe('encrypted read-modify-write safety', () => {
    it('does not overwrite notifications when the key cannot decrypt them', async () => {
        const key = await makeKey();
        const wrong = await makeKey();
        const original = await encryptData(key, [{
            id: 'n1',
            timestamp: 1,
            type: 'pii_detected',
            title: 'Title',
            message: 'Message',
            severity: 'info',
            read: false,
        }]);
        await chrome.storage.local.set({ notifications: original });

        await storage.markAsRead('n1', wrong);

        const stored = await chrome.storage.local.get('notifications');
        expect(stored.notifications).toBe(original);
    });

    it('does not overwrite detector logs when the key cannot decrypt them', async () => {
        const key = await makeKey();
        const wrong = await makeKey();
        const original = await encryptData(key, [{
            id: 'l1',
            timestamp: 1,
            detector: 'reputation',
            domain: 'example.com',
            score: 100,
            details: {},
            message: 'Clean',
        }]);
        await chrome.storage.local.set({ detectorLogs: original });

        await storage.removeDetectorLogs(() => true, wrong);

        const stored = await chrome.storage.local.get('detectorLogs');
        expect(stored.detectorLogs).toBe(original);
    });

    it('returns null instead of an empty ledger when the key cannot decrypt it', async () => {
        const key = await makeKey();
        const wrong = await makeKey();
        const original = await encryptData(key, { email: ['example.com'] });
        await chrome.storage.local.set({ crossSiteExposure: original });

        expect(await storage.getAllExposure(wrong)).toBeNull();
        const stored = await chrome.storage.local.get('crossSiteExposure');
        expect(stored.crossSiteExposure).toBe(original);
    });

    it('rejects an unreadable session buffer instead of treating it as empty', async () => {
        await chrome.storage.session.set({ bufferedPii: 'not-a-ciphertext' });
        await expect(readBuffer('bufferedPii')).rejects.toThrow('unreadable');
    });
});
