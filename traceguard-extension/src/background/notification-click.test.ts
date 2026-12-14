/**
 * A notification click used to be lost while the vault was locked: the list is
 * encrypted, so the handler could not read the target and opened the dashboard
 * home page instead. The click is now kept in session storage and completed by
 * the next unlock.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./services/reputation', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./services/reputation')>()),
    loadBlacklist: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('./services/database-loader', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./services/database-loader')>()),
    preWarmDatabases: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('./services/migrations', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./services/migrations')>()),
    runDataMigrations: vi.fn().mockResolvedValue(undefined),
}));

import { encryptData, exportKey, generateAesKey } from '../lib/crypto';

const DASHBOARD = 'chrome-extension://test-id/src/dashboard/index.html';

function clickedListener(): (id: string) => Promise<void> {
    const addListener = chrome.notifications.onClicked.addListener as unknown as { mock: { calls: unknown[][] } };
    return addListener.mock.calls[0][0] as (id: string) => Promise<void>;
}

function messageListener(): (message: unknown, sender: unknown, respond: (response: unknown) => void) => boolean | undefined {
    const addListener = chrome.runtime.onMessage.addListener as unknown as { mock: { calls: unknown[][] } };
    return addListener.mock.calls[0][0] as (message: unknown, sender: unknown, respond: (response: unknown) => void) => boolean | undefined;
}

describe('notification clicks and the vault lock', () => {
    beforeEach(() => {
        vi.resetModules();
    });

    it('keeps a click made while locked and opens the lock screen', async () => {
        await chrome.storage.local.set({
            cryptoSalt: [1, 2, 3, 4],
            validator: 'validator',
            notifications: 'encrypted-blob',
        });

        await import('./index');
        await clickedListener()('n1');

        const session = await chrome.storage.session.get('pendingNotificationTarget') as {
            pendingNotificationTarget?: string;
        };
        expect(session.pendingNotificationTarget).toBe('n1');
        expect(chrome.tabs.create).toHaveBeenLastCalledWith({ url: DASHBOARD });
    });

    it('opens the kept target after the unlock', async () => {
        const key = await generateAesKey();
        await chrome.storage.local.set({
            cryptoSalt: [1, 2, 3, 4],
            validator: 'validator',
            notifications: await encryptData(key, [{ id: 'n1', actionUrl: '/exposure' }]),
        });
        await chrome.storage.session.set({
            cryptoKeyHex: await exportKey(key),
            pendingNotificationTarget: 'n1',
        });

        await import('./index');
        messageListener()({ type: 'UNLOCK_VAULT' }, { id: chrome.runtime.id }, vi.fn());

        await vi.waitFor(() => {
            expect(chrome.tabs.create).toHaveBeenCalledWith({ url: `${DASHBOARD}#/exposure` });
        });
        const session = await chrome.storage.session.get('pendingNotificationTarget') as {
            pendingNotificationTarget?: string;
        };
        expect(session.pendingNotificationTarget).toBeUndefined();
    });

    it('opens a plaintext notification when no vault exists', async () => {
        await chrome.storage.local.set({
            notifications: [{ id: 'n2', actionUrl: '/overview' }],
        });

        await import('./index');
        await clickedListener()('n2');

        expect(chrome.tabs.create).toHaveBeenCalledWith({ url: `${DASHBOARD}#/overview` });
    });
});
