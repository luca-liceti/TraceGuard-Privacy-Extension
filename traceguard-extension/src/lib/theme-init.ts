/**
 * Applies the saved theme class before React mounts.
 *
 * next-themes applies the class only after the provider mounts, so extension
 * pages used to paint the startup splash and the first loading screen with
 * the wrong theme when the saved theme differed from the operating system.
 * The extension CSP blocks inline scripts, so this bundled module runs from
 * the entry point instead and reads the same localStorage value next-themes
 * writes. The theme provider reconciles the class with chrome.storage once
 * settings load.
 */
import { logEvent } from '@/lib/diagnostics'

/** localStorage key shared by the early page script and next-themes. */
export const THEME_STORAGE_KEY = 'theme'

export function applySavedThemeClass(): void {
    let stored: string | null = null
    try {
        stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    } catch (error) {
        logEvent('ui', 'warn', 'theme_init_storage_failed', 'Could not read the saved theme before React mounted', {
            error: String(error),
        })
    }

    let prefersDark = false
    try {
        prefersDark = typeof window.matchMedia === 'function'
            && window.matchMedia('(prefers-color-scheme: dark)').matches
    } catch (error) {
        logEvent('ui', 'warn', 'theme_init_media_failed', 'Could not read the system color scheme before React mounted', {
            error: String(error),
        })
    }

    const isDark = stored === 'dark' || ((stored === 'system' || stored === null) && prefersDark)
    document.documentElement.classList.toggle('dark', isDark)
}
