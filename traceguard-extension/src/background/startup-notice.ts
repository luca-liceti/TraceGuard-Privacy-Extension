import i18n, { languageReady } from '../lib/i18n';
import { captureError, logEvent } from '../lib/diagnostics';

const LOCKED_VAULT_NOTICE_ID = 'vault-locked-startup';
const LOCKED_VAULT_NOTICE_SHOWN = 'lockedVaultStartupNoticeShown';

/**
 * Shows one OS notification at browser start when a vault exists but the
 * session key is gone. The session flag caps it at one per browser start: a
 * worker reload during startup must not show it twice. The flag is cleared
 * when the browser closes, together with the rest of session storage.
 */
export async function showLockedVaultStartupNotice(): Promise<void> {
    try {
        const [local, session] = await Promise.all([
            chrome.storage.local.get('cryptoSalt'),
            chrome.storage.session.get(['cryptoKeyHex', LOCKED_VAULT_NOTICE_SHOWN]),
        ]);
        if (!local.cryptoSalt || session.cryptoKeyHex || session[LOCKED_VAULT_NOTICE_SHOWN]) return;
        await languageReady;
        await chrome.notifications.create(LOCKED_VAULT_NOTICE_ID, {
            type: 'basic',
            iconUrl: 'src/assets/icons/icon-128.png',
            title: i18n.t('TraceGuard is locked'),
            message: i18n.t('Unlock TraceGuard to save the activity recorded since the browser started. If you close the browser first, it is lost.'),
            priority: 1,
            requireInteraction: true,
        });
        // An unlock can land between the check above and the create. Clearing
        // the just-created notice keeps a persistent reminder off the screen.
        const after = await chrome.storage.session.get('cryptoKeyHex');
        if (after.cryptoKeyHex) {
            await clearLockedVaultStartupNotice();
            return;
        }
        // Only a created notice spends the one-per-start cap, so a failed
        // notification can be retried rather than silenced for the whole start.
        await chrome.storage.session.set({ [LOCKED_VAULT_NOTICE_SHOWN]: true });
        logEvent('startup', 'info', 'locked_vault_notice_shown', 'Showed the locked-vault notice at browser start');
    } catch (error) {
        captureError('startup', error, 'locked_vault_notice_failed');
    }
}

/**
 * Removes the browser-start reminder once the vault unlocks. A failed clear is
 * logged rather than thrown: the unlock itself must still succeed.
 */
export async function clearLockedVaultStartupNotice(): Promise<void> {
    try {
        await chrome.notifications.clear(LOCKED_VAULT_NOTICE_ID);
    } catch (error) {
        logEvent('startup', 'warn', 'locked_vault_notice_clear_failed', 'Could not clear the locked-vault notice', { error: String(error) });
    }
}
