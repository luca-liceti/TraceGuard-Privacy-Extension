import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decryptData, exportKey, generateAesKey } from '../lib/crypto';
import { isPending, type PIIJournalRecord } from '../lib/pii-journal';
import { writeSiteCacheEntry } from '../lib/site-cache';

const jobMocks = vi.hoisted(() => ({
    startSummary: vi.fn(),
    startPolicy: vi.fn(),
}));

vi.mock('./ai-jobs', () => ({
    startSummaryJob: jobMocks.startSummary,
    startPolicyReportJob: jobMocks.startPolicy,
}));

type MessageListener = (
    message: unknown,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response: unknown) => void,
) => boolean | undefined;

function registeredMessageListener(): MessageListener {
    const addListener = chrome.runtime.onMessage.addListener as unknown as { mock: { calls: unknown[][] } };
    return addListener.mock.calls[addListener.mock.calls.length - 1][0] as MessageListener;
}

const SCORES = {
    reputation: 40,
    tracking: 40,
    cookies: 40,
    fingerprinting: 40,
    input: 40,
    policy: 40,
};

const DOMAIN = 'blocked-card.example.com';

async function seedState() {
    const key = await generateAesKey();
    await chrome.storage.session.set({ cryptoKeyHex: await exportKey(key) });
    await chrome.storage.local.set({
        settings: {
            enabled: true,
            wssThreshold: 60,
            whitelist: [],
            blacklist: [],
            theme: 'system',
        },
        state: { ups: 100, sitesAnalyzed: 0, trackersDetected: 0, piiEventsCount: 0 },
    });
    await writeSiteCacheEntry({
        domain: DOMAIN,
        wss: 35,
        breakdown: SCORES,
        lastAnalyzed: 1_700_000_000_000,
    }, key);
    return key;
}

function sendFrom(listener: MessageListener, message: unknown, tabId: number): Promise<unknown> {
    return new Promise((resolve) => {
        listener(
            message,
            { id: chrome.runtime.id, tab: { id: tabId } } as chrome.runtime.MessageSender,
            resolve,
        );
    });
}

function send(listener: MessageListener, message: unknown): Promise<unknown> {
    return sendFrom(listener, message, 7);
}

describe('blocked PII confirmation card', () => {
    beforeEach(async () => {
        vi.resetModules();
        jobMocks.startSummary.mockReset();
        jobMocks.startPolicy.mockReset();
        await chrome.storage.local.clear();
    });

    it('ignores a blocked report when no card is waiting', async () => {
        await import('./index');
        await seedState();
        const listener = registeredMessageListener();

        const response = await send(listener, {
            type: 'PII_CONFIRM_BLOCKED',
            domain: 'no-card.example.com',
        });

        expect(response).toEqual({ success: true });
        expect(chrome.notifications.create).not.toHaveBeenCalled();
    });

    it('rejects a PII answer from a tab that did not show the card', async () => {
        await import('./index');
        const key = await seedState();
        const listener = registeredMessageListener();

        void send(listener, {
            type: 'PII_DETECTED',
            data: {
                site: DOMAIN,
                fieldType: 'password',
                sensitivity: 'HIGH',
                pageContext: { isLoginPage: false, isCheckoutPage: false },
            },
        });

        await vi.waitFor(() => {
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(7, expect.objectContaining({
                type: 'SHOW_PII_CONFIRM',
            }));
        });

        const wrongTab = await sendFrom(listener, {
            type: 'PII_CONFIRM_RESULT',
            domain: DOMAIN,
            safe: true,
        }, 8);
        expect(wrongTab).toEqual({ success: false, error: 'tab-mismatch' });

        const stored = await chrome.storage.local.get('piiDetections') as { piiDetections?: string };
        const records = await decryptData<PIIJournalRecord[]>(key, stored.piiDetections ?? '');
        const record = records?.find((entry) => entry.site === DOMAIN && entry.fieldType === 'password');
        expect(record).toBeDefined();
        expect(isPending(record)).toBe(true);

        const rightTab = await sendFrom(listener, {
            type: 'PII_CONFIRM_RESULT',
            domain: DOMAIN,
            safe: true,
        }, 7);
        expect(rightTab).toEqual({ success: true });

        // Let the answer finish writing before the next test resets storage.
        await vi.waitFor(async () => {
            const after = await chrome.storage.local.get('piiDetections') as { piiDetections?: string };
            const settled = await decryptData<PIIJournalRecord[]>(key, after.piiDetections ?? '');
            expect(isPending(settled?.find((entry) => entry.site === DOMAIN))).toBe(false);
        });
    });

    it('binds an answer to the card tab after a worker restart', async () => {
        await import('./index');
        await seedState();
        const firstListener = registeredMessageListener();

        void send(firstListener, {
            type: 'PII_DETECTED',
            data: {
                site: DOMAIN,
                fieldType: 'password',
                sensitivity: 'HIGH',
                pageContext: { isLoginPage: false, isCheckoutPage: false },
            },
        });

        await vi.waitFor(async () => {
            const stored = await chrome.storage.session.get('piiCardTabs');
            expect((stored.piiCardTabs as Record<string, number> | undefined)?.[DOMAIN]).toBe(7);
        });

        // A new worker has no in-memory promise. The session record must still
        // keep the answer tied to tab 7.
        vi.resetModules();
        await import('./index');
        const restartedListener = registeredMessageListener();

        const wrongTab = await sendFrom(restartedListener, {
            type: 'PII_CONFIRM_RESULT',
            domain: DOMAIN,
            safe: true,
        }, 8);
        expect(wrongTab).toEqual({ success: false, error: 'tab-mismatch' });

        const rightTab = await sendFrom(restartedListener, {
            type: 'PII_CONFIRM_RESULT',
            domain: DOMAIN,
            safe: true,
        }, 7);
        expect(rightTab).toEqual({ success: true });
    });

    it('fails safe and warns outside the page when the card is deleted', async () => {
        await import('./index');
        const key = await seedState();
        const listener = registeredMessageListener();

        void send(listener, {
            type: 'PII_DETECTED',
            data: {
                site: DOMAIN,
                fieldType: 'password',
                sensitivity: 'HIGH',
                pageContext: { isLoginPage: false, isCheckoutPage: false },
            },
        });

        // The card has to be on screen before a page can delete it.
        await vi.waitFor(() => {
            expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(7, expect.objectContaining({
                type: 'SHOW_PII_CONFIRM',
                data: expect.objectContaining({ domain: DOMAIN }),
            }));
        });

        const response = await send(listener, {
            type: 'PII_CONFIRM_BLOCKED',
            domain: DOMAIN,
        });

        expect(response).toEqual({ success: true });
        // The user never saw the card, so the answer is unsafe and the warning
        // moves to a surface the page cannot delete.
        await vi.waitFor(() => {
            expect(chrome.notifications.create).toHaveBeenCalledWith(
                'pii-card-blocked',
                expect.objectContaining({
                    type: 'basic',
                    title: expect.stringContaining('TraceGuard warning blocked'),
                    message: expect.stringContaining(DOMAIN),
                }),
            );
        });

        // The penalty itself must settle, not just the outside warning. If the
        // blocked report failed to resolve the card, the record would stay
        // provisional and the site would escape the penalty.
        await vi.waitFor(async () => {
            const stored = await chrome.storage.local.get('piiDetections') as { piiDetections?: string };
            const records = await decryptData<PIIJournalRecord[]>(key, stored.piiDetections ?? '');
            const record = records?.find((entry) => entry.site === DOMAIN && entry.fieldType === 'password');
            expect(record).toBeDefined();
            expect(isPending(record)).toBe(false);
            expect(record?.exempt).toBe(false);
            expect(record?.scoreImpact).toBeLessThan(0);
        }, { timeout: 3000 });
    });
});
