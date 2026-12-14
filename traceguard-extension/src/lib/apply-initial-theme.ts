import { logEvent } from './diagnostics';

type ThemeArea = 'dashboard' | 'popup' | 'sidepanel';

/**
 * Apply the saved theme before React mounts. The extension CSP blocks an inline
 * HTML script, so each entry calls this first. The system preference is
 * synchronous; the stored choice corrects it as soon as storage returns.
 */
export function applyInitialTheme(area: ThemeArea): void {
    try {
        const systemDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
        document.documentElement.classList.toggle('dark', systemDark);
        chrome.storage.local.get('settings', (stored) => {
            const theme = (stored.settings as { theme?: string } | undefined)?.theme ?? 'system';
            const dark = theme === 'dark' || (theme === 'system' && systemDark);
            document.documentElement.classList.toggle('dark', dark);
            // theme-boot.js reads this before the next paint. Without the
            // mirror, a saved theme that differs from the OS would flash the
            // wrong background for one frame.
            try {
                localStorage.setItem('theme', theme);
            } catch (error) {
                logEvent(area, 'warn', 'theme_mirror_failed', 'Could not mirror the theme for the pre-paint script', {
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        });
    } catch (error) {
        logEvent(area, 'warn', 'theme_boot_failed', 'Could not apply the saved theme before mount', {
            error: error instanceof Error ? error.message : String(error),
        });
    }
}
