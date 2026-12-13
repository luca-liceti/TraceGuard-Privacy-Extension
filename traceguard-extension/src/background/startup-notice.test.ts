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

const EXPECTED_MESSAGE = 'Unlock TraceGuard to save the activity recorded since the browser started. If you close the browser first, it is lost.';

describe('browser-start reminder', () => {
    beforeEach(() => {
        vi.resetModules();
    });

    it('shows one notice when a vault exists but the session key is gone', async () => {
        await chrome.storage.local.set({ cryptoSalt: [1, 2, 3, 4] });

        const { showLockedVaultStartupNotice } = await import('./startup-notice');
        await showLockedVaultStartupNotice();

        expect(chrome.notifications.create).toHaveBeenCalledTimes(1);
        expect(chrome.notifications.create).toHaveBeenCalledWith(
            'vault-locked-startup',
            expect.objectContaining({
                type: 'basic',
                title: 'TraceGuard is locked',
                message: EXPECTED_MESSAGE,
                requireInteraction: true,
            }),
        );

        // A second call during the same browser start must stay quiet.
        await showLockedVaultStartupNotice();
        expect(chrome.notifications.create).toHaveBeenCalledTimes(1);
    });

    it('shows the reminder again at the next browser start', async () => {
        await chrome.storage.local.set({ cryptoSalt: [1, 2, 3, 4] });

        const { showLockedVaultStartupNotice } = await import('./startup-notice');
        await showLockedVaultStartupNotice();
        expect(chrome.notifications.create).toHaveBeenCalledTimes(1);

        // Closing the browser clears session storage, including the one-per-start cap.
        await chrome.storage.session.remove(['cryptoKeyHex', 'lockedVaultStartupNoticeShown']);
        await showLockedVaultStartupNotice();
        expect(chrome.notifications.create).toHaveBeenCalledTimes(2);
    });

    it('shows the reminder from the registered browser-start listener', async () => {
        await chrome.storage.local.set({ cryptoSalt: [1, 2, 3, 4] });
        await import('./index');
        const addListener = chrome.runtime.onStartup.addListener as unknown as {
            mock: { calls: unknown[][] };
        };
        const onStartup = addListener.mock.calls[0][0] as () => Promise<void>;

        await onStartup();

        expect(chrome.notifications.create).toHaveBeenCalledTimes(1);
        expect(chrome.notifications.create).toHaveBeenCalledWith(
            'vault-locked-startup',
            expect.objectContaining({ message: EXPECTED_MESSAGE }),
        );
    });

    it('clears the reminder after the vault unlocks', async () => {
        await chrome.storage.local.set({ cryptoSalt: [1, 2, 3, 4] });

        const { showLockedVaultStartupNotice } = await import('./startup-notice');
        await import('./index');
        await showLockedVaultStartupNotice();
        expect(chrome.notifications.clear).not.toHaveBeenCalled();

        await chrome.storage.session.set({ cryptoKeyHex: 'deadbeef' });
        await vi.waitFor(() => {
            expect(chrome.notifications.clear).toHaveBeenCalledWith('vault-locked-startup');
        });
    });

    it('clears a notice when the vault unlocks while it is being created', async () => {
        await chrome.storage.local.set({ cryptoSalt: [1, 2, 3, 4] });
        (chrome.notifications.create as unknown as {
            mockImplementationOnce: (implementation: () => Promise<string>) => void;
        }).mockImplementationOnce(async () => {
            await chrome.storage.session.set({ cryptoKeyHex: 'deadbeef' });
            return '';
        });

        const { showLockedVaultStartupNotice } = await import('./startup-notice');
        await showLockedVaultStartupNotice();

        expect(chrome.notifications.clear).toHaveBeenCalledWith('vault-locked-startup');
        const session = await chrome.storage.session.get('lockedVaultStartupNoticeShown') as {
            lockedVaultStartupNoticeShown?: boolean;
        };
        expect(session.lockedVaultStartupNoticeShown).toBeUndefined();
    });

    it('opens the dashboard when the reminder is clicked', async () => {
        await import('./index');
        const addListener = chrome.notifications.onClicked.addListener as unknown as {
            mock: { calls: unknown[][] };
        };
        const onClicked = addListener.mock.calls[0][0] as (id: string) => Promise<void>;

        await onClicked('vault-locked-startup');

        expect(chrome.tabs.create).toHaveBeenCalledWith({
            url: 'chrome-extension://test-id/src/dashboard/index.html',
        });
    });

    it('does not spend the one-per-start cap when the notice fails', async () => {
        await chrome.storage.local.set({ cryptoSalt: [1, 2, 3, 4] });
        (chrome.notifications.create as unknown as {
            mockRejectedValueOnce: (error: Error) => void;
        }).mockRejectedValueOnce(new Error('notifications unavailable'));

        const { showLockedVaultStartupNotice } = await import('./startup-notice');
        await showLockedVaultStartupNotice();
        expect(chrome.notifications.create).toHaveBeenCalledTimes(1);

        // The first attempt failed, so the next call must try again.
        await showLockedVaultStartupNotice();
        expect(chrome.notifications.create).toHaveBeenCalledTimes(2);
    });

    it('does not show a notice without a vault or with an unlocked session', async () => {
        const { showLockedVaultStartupNotice } = await import('./startup-notice');

        await showLockedVaultStartupNotice();
        expect(chrome.notifications.create).not.toHaveBeenCalled();

        await chrome.storage.local.set({ cryptoSalt: [1, 2, 3, 4] });
        await chrome.storage.session.set({ cryptoKeyHex: 'deadbeef' });
        await showLockedVaultStartupNotice();
        expect(chrome.notifications.create).not.toHaveBeenCalled();
    });
});
