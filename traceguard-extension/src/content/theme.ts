/**
 * =============================================================================
 * IN-PAGE UI THEME - shared light and dark palette for content-script surfaces
 * =============================================================================
 *
 * The toast and personal-info card render inside closed shadow roots on
 * arbitrary web pages, where the extension's stylesheet does not exist. These
 * values mirror the tokens in src/styles/globals.css for both themes. Keep
 * this file in sync with globals.css when a token changes.
 * =============================================================================
 */
import { logEvent } from '../lib/diagnostics';

export type ContentThemeName = 'light' | 'dark';

export interface ContentThemePalette {
    card: string;
    cardForeground: string;
    border: string;
    muted: string;
    mutedForeground: string;
    primary: string;
    primaryForeground: string;
    warning: string;
    destructive: string;
    info: string;
}

export const CONTENT_THEME_PALETTES: Record<ContentThemeName, ContentThemePalette> = {
    // :root tokens (globals.css)
    light: {
        card: 'oklch(1 0 0)',
        cardForeground: 'oklch(0.145 0 0)',
        border: 'oklch(0.922 0 0)',
        muted: 'oklch(0.97 0 0)',
        mutedForeground: 'oklch(0.556 0 0)',
        primary: 'oklch(0.205 0 0)',
        primaryForeground: 'oklch(0.985 0 0)',
        warning: 'oklch(0.795 0.184 86.047)',
        destructive: 'oklch(0.637 0.237 25.331)',
        info: 'oklch(0.546 0.245 262.881)',
    },
    // .dark tokens (globals.css)
    dark: {
        card: 'oklch(0.205 0 0)',
        cardForeground: 'oklch(0.985 0 0)',
        border: 'oklch(1 0 0 / 10%)',
        muted: 'oklch(0.269 0 0)',
        mutedForeground: 'oklch(0.708 0 0)',
        primary: 'oklch(0.922 0 0)',
        primaryForeground: 'oklch(0.205 0 0)',
        warning: 'oklch(0.852 0.199 91.936)',
        destructive: 'oklch(0.712 0.214 25.331)',
        info: 'oklch(0.707 0.165 254.624)',
    },
};

/**
 * Resolves the active theme the same way the dashboard does: the user's
 * `settings.theme` (light | dark | system), with `system` following the OS
 * `prefers-color-scheme` preference. Falls back to the OS preference when
 * settings cannot be read.
 */
export async function resolveContentTheme(): Promise<ContentThemeName> {
    try {
        const { settings } = await chrome.storage.local.get('settings') as { settings?: { theme?: string } };
        const theme = settings?.theme || 'system';
        if (theme === 'light') return 'light';
        if (theme === 'dark') return 'dark';
    } catch (error) {
        logEvent('ui', 'warn', 'content_theme_read_failed', 'Could not read the saved theme for the in-page UI', {
            error: String(error),
        });
    }
    try {
        return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light';
    } catch (error) {
        logEvent('ui', 'warn', 'content_theme_media_failed', 'Could not read the system color scheme for the in-page UI', {
            error: String(error),
        });
        return 'light';
    }
}
