import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('browser-start reminder language', () => {
    beforeEach(() => {
        vi.resetModules();
    });

    it('uses the selected language for the reminder', async () => {
        await chrome.storage.local.set({
            cryptoSalt: [1, 2, 3, 4],
            'traceguard-language': 'es',
        });

        const { showLockedVaultStartupNotice } = await import('./startup-notice');
        await showLockedVaultStartupNotice();

        expect(chrome.notifications.create).toHaveBeenCalledWith(
            'vault-locked-startup',
            expect.objectContaining({
                message: 'Desbloquea TraceGuard para guardar la actividad registrada desde que se inició el navegador. Si cierras el navegador antes, se perderá.',
            }),
        );
    });
});
