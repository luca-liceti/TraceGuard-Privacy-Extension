import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('showLockedVaultStartupNotice', () => {
    beforeEach(() => {
        vi.resetModules();
    });

    it('shows one notice when a vault exists but the session key is gone', async () => {
        await chrome.storage.local.set({ cryptoSalt: [1, 2, 3, 4] });

        const { showLockedVaultStartupNotice } = await import('./index');
        await showLockedVaultStartupNotice();

        expect(chrome.notifications.create).toHaveBeenCalledTimes(1);
        expect(chrome.notifications.create).toHaveBeenCalledWith(
            'vault-locked-startup',
            expect.objectContaining({
                type: 'basic',
                title: 'TraceGuard is locked',
            }),
        );

        // A second call during the same browser start must stay quiet.
        await showLockedVaultStartupNotice();
        expect(chrome.notifications.create).toHaveBeenCalledTimes(1);
    });

    it('does not spend the one-per-start cap when the notice fails', async () => {
        await chrome.storage.local.set({ cryptoSalt: [1, 2, 3, 4] });
        (chrome.notifications.create as unknown as {
            mockRejectedValueOnce: (error: Error) => void;
        }).mockRejectedValueOnce(new Error('notifications unavailable'));

        const { showLockedVaultStartupNotice } = await import('./index');
        await showLockedVaultStartupNotice();
        expect(chrome.notifications.create).toHaveBeenCalledTimes(1);

        // The first attempt failed, so the next call must try again.
        await showLockedVaultStartupNotice();
        expect(chrome.notifications.create).toHaveBeenCalledTimes(2);
    });

    it('does not show a notice without a vault or with an unlocked session', async () => {
        const { showLockedVaultStartupNotice } = await import('./index');

        await showLockedVaultStartupNotice();
        expect(chrome.notifications.create).not.toHaveBeenCalled();

        await chrome.storage.local.set({ cryptoSalt: [1, 2, 3, 4] });
        await chrome.storage.session.set({ cryptoKeyHex: 'deadbeef' });
        await showLockedVaultStartupNotice();
        expect(chrome.notifications.create).not.toHaveBeenCalled();
    });
});
