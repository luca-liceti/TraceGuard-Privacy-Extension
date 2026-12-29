/**
 * Regression tests for Privacy Score History recording.
 *
 * The score ring reads the live derived state, while the history chart reads
 * `scoreHistory`. These tests lock in that every path which changes the derived
 * score also records a history point, including paths that previously updated
 * the ring only: unlocked PII settlement, abandoned-card settlement on unlock,
 * unlock reconciliation, closure marks, page-analysis repricing, allow-list
 * changes, and the daily snapshot. A locked vault must not write a guessed
 * history score.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decryptData, encryptData, exportKey, generateAesKey } from '../lib/crypto';
import { readSiteEntry, writeSiteCacheEntry } from '../lib/site-cache';
import { storage } from '../lib/storage';
import type { ScoreBreakdown, ScoreHistoryEntry } from '../lib/types';

type MessageListener = (
    message: unknown,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response: unknown) => void,
) => boolean | undefined;

function registeredMessageListener(): MessageListener {
    const addListener = chrome.runtime.onMessage.addListener as unknown as { mock: { calls: unknown[][] } };
    return addListener.mock.calls[0][0] as MessageListener;
}

function registeredAlarmListener(): (alarm: { name: string }) => Promise<void> | void {
    const addListener = chrome.alarms.onAlarm.addListener as unknown as { mock: { calls: unknown[][] } };
    return addListener.mock.calls[addListener.mock.calls.length - 1][0] as (alarm: { name: string }) => Promise<void> | void;
}

const DOMAIN = 'weak-site.com';

const WEAK_SCORES: ScoreBreakdown = {
    reputation: 100,
    tracking: 20,
    cookies: 20,
    fingerprinting: 20,
    input: 100,
    policy: 20,
};

const SAFETY_WEAK_SCORES: ScoreBreakdown = {
    reputation: 20,
    tracking: 100,
    cookies: 100,
    fingerprinting: 100,
    input: 100,
    policy: 100,
};

const CLEAN_SCORES: ScoreBreakdown = {
    reputation: 100,
    tracking: 100,
    cookies: 100,
    fingerprinting: 100,
    input: 100,
    policy: 100,
};

const DAY_MS = 24 * 60 * 60 * 1000;

async function loadWorker(): Promise<void> {
    await import('./index');
    // Let the module-scope settings load run while the vault is still locked,
    // so startup reconciliation cannot race the per-test seed.
    await new Promise(resolve => setTimeout(resolve, 0));
}

function sendMessage(message: unknown, sender?: Partial<chrome.runtime.MessageSender>): Promise<any> {
    const listener = registeredMessageListener();
    return new Promise((resolve) => {
        const keepOpen = listener(
            message,
            { id: chrome.runtime.id, ...sender } as chrome.runtime.MessageSender,
            resolve,
        );
        expect(keepOpen).toBe(true);
    });
}

async function seedVault(key: CryptoKey, options: { whitelist?: string[] } = {}): Promise<void> {
    await chrome.storage.local.set({
        settings: {
            enabled: true,
            wssThreshold: 60,
            whitelist: options.whitelist ?? [],
            blacklist: [],
            theme: 'system',
        },
        state: { ups: 100, sitesAnalyzed: 0, trackersDetected: 0, piiEventsCount: 0 },
        scoreHistory: await encryptData(key, [
            { timestamp: Date.now() - DAY_MS, ups: 100, avgSiteRisk: 0, reason: 'Account created' },
        ]),
    });
}

async function seedSite(key: CryptoKey, domain: string, scores: ScoreBreakdown): Promise<void> {
    await writeSiteCacheEntry({
        domain,
        wss: 30,
        breakdown: scores,
        lastAnalyzed: Date.now(),
    }, key);
    expect(await readSiteEntry(domain, key)).toMatchObject({ domain });
}

async function seedHandover(
    key: CryptoKey,
    options: { pending?: boolean; domain?: string; fieldType?: string } = {},
): Promise<void> {
    const domain = options.domain ?? DOMAIN;
    const fieldType = options.fieldType ?? 'email';
    const timestamp = options.pending
        ? Date.now() - 10 * 60 * 1000
        : Date.now() - 60 * 1000;
    await chrome.storage.local.set({
        crossSiteExposure: await encryptData(key, { [fieldType]: [domain] }),
        piiDetections: await encryptData(key, [{
            timestamp,
            site: domain,
            fieldType,
            sensitivity: 'MEDIUM',
            siteWSS: 30,
            scoreImpact: 0,
            exempt: false,
            ...(options.pending ? { penaltyPending: true } : {}),
        }]),
    });
}

async function unlockWithKey(key: CryptoKey): Promise<void> {
    await chrome.storage.session.set({ cryptoKeyHex: await exportKey(key) });
}

async function readScoreHistory(key: CryptoKey): Promise<ScoreHistoryEntry[]> {
    const stored = await chrome.storage.local.get('scoreHistory') as { scoreHistory?: unknown };
    if (typeof stored.scoreHistory !== 'string') {
        return (stored.scoreHistory as ScoreHistoryEntry[] | undefined) ?? [];
    }
    return (await decryptData<ScoreHistoryEntry[]>(key, stored.scoreHistory)) ?? [];
}

async function readState(): Promise<{ ups: number; piiEventsCount: number }> {
    const stored = await chrome.storage.local.get('state') as { state: { ups: number; piiEventsCount: number } };
    return stored.state;
}

async function waitFor(check: () => Promise<boolean>, timeoutMs = 1000): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await check()) return;
        await new Promise(resolve => setTimeout(resolve, 5));
    }
    throw new Error('Timed out waiting for background score update');
}

describe('background score history recording', () => {
    beforeEach(() => {
        vi.resetModules();
    });

    it('keeps a locked PII handover out of history and records the derived score on unlock', async () => {
        await loadWorker();
        const key = await generateAesKey();
        await seedVault(key, { whitelist: [DOMAIN] });
        await seedSite(key, DOMAIN, WEAK_SCORES);

        // Locked: the card path is bypassed by the allow-list exemption, and
        // finalizePIIDetection has no vault key.
        const response = await sendMessage({
            type: 'PII_DETECTED',
            data: {
                site: DOMAIN,
                fieldType: 'email',
                sensitivity: 'MEDIUM',
                pageContext: { isLoginPage: false, isCheckoutPage: false },
            },
        }, { tab: { id: 7, url: `https://${DOMAIN}/login` } as chrome.tabs.Tab });
        expect(response).toEqual({ success: true });

        const sessionBefore = await chrome.storage.session.get('bufferedScoreHistory');
        expect(sessionBefore.bufferedScoreHistory).toBeUndefined();
        expect((await readScoreHistory(key)).map(entry => entry.ups)).toEqual([100]);
        expect((await readState()).ups).toBe(100);

        await unlockWithKey(key);
        expect(await sendMessage({ type: 'UNLOCK_VAULT' })).toEqual({ success: true });

        const state = await readState();
        const history = await readScoreHistory(key);
        expect(state.ups).toBeLessThan(100);
        expect(history).toHaveLength(2);
        expect(history[history.length - 1].ups).toBe(state.ups);
        expect(history[history.length - 1].reason).toBe('Score recalculated after unlock');
    });

    it('repairs a stale history point on unlock even when state.ups already matches', async () => {
        await loadWorker();
        const key = await generateAesKey();
        await seedVault(key);
        await seedSite(key, DOMAIN, WEAK_SCORES);
        await seedHandover(key);
        await unlockWithKey(key);

        expect(await sendMessage({ type: 'UNLOCK_VAULT' })).toEqual({ success: true });
        const derived = (await readState()).ups;
        expect(derived).toBeLessThan(100);

        // Simulate the legacy bug: state.ups is current while history still ends
        // at the stale baseline score.
        const now = Date.now();
        await chrome.storage.local.set({
            scoreHistory: await encryptData(key, [
                { timestamp: now - DAY_MS, ups: 100, avgSiteRisk: 0, reason: 'Account created' },
            ]),
        });

        expect(await sendMessage({ type: 'UNLOCK_VAULT' })).toEqual({ success: true });
        const state = await readState();
        const history = await readScoreHistory(key);
        expect(state.ups).toBe(derived);
        expect(history).toHaveLength(2);
        expect(history[history.length - 1]).toMatchObject({
            ups: derived,
            reason: 'Score recalculated after unlock',
        });
    });

    it('does not record a guessed history point when the PII journal cannot be decrypted', async () => {
        await loadWorker();
        const key = await generateAesKey();
        await seedVault(key);
        await unlockWithKey(key);

        await chrome.storage.local.set({ piiDetections: 'corrupted-ciphertext' });
        expect(await sendMessage({ type: 'UNLOCK_VAULT' })).toEqual({ success: true });

        const state = await readState();
        const history = await readScoreHistory(key);
        expect(state.ups).toBe(100);
        expect(history.map(entry => entry.ups)).toEqual([100]);
    });

    it('records a history point when an unanswered handover settles after worker restart', async () => {
        await loadWorker();
        const key = await generateAesKey();
        await seedVault(key);
        await seedSite(key, DOMAIN, WEAK_SCORES);
        await seedHandover(key, { pending: true });
        await unlockWithKey(key);

        expect(await sendMessage({ type: 'UNLOCK_VAULT' })).toEqual({ success: true });

        const state = await readState();
        const history = await readScoreHistory(key);
        expect(state.piiEventsCount).toBe(1);
        expect(state.ups).toBeLessThan(100);
        expect(history).toHaveLength(2);
        expect(history[history.length - 1].ups).toBe(state.ups);
        expect(history[history.length - 1].reason)
            .toBe('Unanswered handover settled after the confirmation card closed');
    });

    it('repairs a stale history point on unlock and records closure changes', async () => {
        await loadWorker();
        const key = await generateAesKey();
        await seedVault(key);
        await seedSite(key, DOMAIN, WEAK_SCORES);
        await seedHandover(key);
        await unlockWithKey(key);

        // Seed has state.ups and the last history point at 100 while a priced
        // handover exists: unlock must bring history in line with the live score.
        expect(await sendMessage({ type: 'UNLOCK_VAULT' })).toEqual({ success: true });
        let state = await readState();
        let history = await readScoreHistory(key);
        expect(history).toHaveLength(2);
        expect(history[history.length - 1].reason).toBe('Score recalculated after unlock');
        expect(history[history.length - 1].ups).toBe(state.ups);

        // Marking the account done clears the handover and raises the score.
        expect(await sendMessage({ type: 'SET_SITE_CLOSURE', domain: DOMAIN, action: 'done' }))
            .toEqual({ success: true, domain: DOMAIN, action: 'done' });
        state = await readState();
        history = await readScoreHistory(key);
        expect(state.ups).toBe(100);
        expect(history).toHaveLength(3);
        expect(history[history.length - 1]).toMatchObject({
            ups: 100,
            reason: `Account marked done on ${DOMAIN}`,
        });

        // Clearing the mark restores the open handover and its score.
        expect(await sendMessage({ type: 'SET_SITE_CLOSURE', domain: DOMAIN, action: 'clear' }))
            .toEqual({ success: true, domain: DOMAIN, action: 'clear' });
        state = await readState();
        history = await readScoreHistory(key);
        expect(state.ups).toBeLessThan(100);
        expect(history).toHaveLength(4);
        expect(history[history.length - 1].ups).toBe(state.ups);
        expect(history[history.length - 1].reason).toBe(`Closure mark cleared on ${DOMAIN}`);
    });

    it('records a history point when a page analysis reprices an existing handover', async () => {
        await loadWorker();
        const key = await generateAesKey();
        await seedVault(key);
        await seedSite(key, DOMAIN, CLEAN_SCORES);
        await seedHandover(key);
        await unlockWithKey(key);

        // First derive keeps the clean site at 100 with no history point.
        expect(await sendMessage({ type: 'UNLOCK_VAULT' })).toEqual({ success: true });
        expect((await readScoreHistory(key)).map(entry => entry.ups)).toEqual([100]);

        const response = await sendMessage({
            type: 'PAGE_ANALYSIS_RESULT',
            url: `https://${DOMAIN}/`,
            isInitialLoad: true,
            scores: WEAK_SCORES,
            detectionDetails: {},
        });
        expect(response).toEqual({ success: true });

        const state = await readState();
        const history = await readScoreHistory(key);
        expect(state.ups).toBeLessThan(100);
        expect(history).toHaveLength(2);
        expect(history[history.length - 1].ups).toBe(state.ups);
        expect(history[history.length - 1].reason).toBe(`Site grades updated for ${DOMAIN}`);
    });

    it('records a history point when an allow-list change reprices a handover', async () => {
        await loadWorker();
        const key = await generateAesKey();
        await seedVault(key);
        await seedSite(key, DOMAIN, SAFETY_WEAK_SCORES);
        await seedHandover(key);
        await unlockWithKey(key);

        expect(await sendMessage({ type: 'UNLOCK_VAULT' })).toEqual({ success: true });
        const before = await readState();
        expect(before.ups).toBeLessThan(100);

        await storage.updateSettings({ whitelist: [DOMAIN] });

        await waitFor(async () => {
            const history = await readScoreHistory(key);
            return history[history.length - 1]?.ups === 100;
        });
        const state = await readState();
        const history = await readScoreHistory(key);
        expect(state.ups).toBe(100);
        expect(history[history.length - 1]).toMatchObject({ ups: 100, reason: 'Allow list changed' });
    });

    it('appends a daily snapshot even when the score did not change', async () => {
        await loadWorker();
        const key = await generateAesKey();
        await seedVault(key);
        await unlockWithKey(key);

        await registeredAlarmListener()({ name: 'cleanupLogs' });

        const history = await readScoreHistory(key);
        expect(history).toHaveLength(2);
        expect(history[history.length - 1]).toMatchObject({
            ups: 100,
            reason: 'Daily score snapshot',
        });
    });
});
