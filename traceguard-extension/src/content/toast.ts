/**
 * =============================================================================
 * IN-PAGE TOAST, Lightweight notification rendered in a shadow root
 * =============================================================================
 *
 * The background worker sends SHOW_TOAST messages when it wants to surface a
 * warning on the page (e.g. "Sensitive input detected"). Rendering inside a
 * shadow root keeps the host page's CSS from restyling the toast, and the
 * colors mirror the dashboard theme tokens (light/dark/system) so it looks
 * native in either mode.
 *
 * The toast only displays the domain and field type - never any typed value.
 * =============================================================================
 */

import { CONTENT_THEME_PALETTES, resolveContentTheme, type ContentThemeName, type ContentThemePalette } from './theme';

export type ToastVariant = 'info' | 'warning' | 'error';

export interface ToastData {
    title: string;
    message: string;
    variant?: ToastVariant;
}

const HOST_ID = 'traceguard-toast-host';

const TOAST_SHADOWS: Record<ContentThemeName, string> = {
    light: '0 6px 24px rgba(0, 0, 0, 0.18)',
    dark: '0 6px 24px rgba(0, 0, 0, 0.5)',
};

function accentFor(variant: ToastVariant | undefined, p: ContentThemePalette): string {
    switch (variant) {
        case 'error':
            return p.destructive;
        case 'info':
            return p.info;
        case 'warning':
        default:
            return p.warning;
    }
}

function buildToast(data: ToastData, theme: ContentThemeName): HTMLElement {
    const p = CONTENT_THEME_PALETTES[theme];
    const accent = accentFor(data.variant, p);
    const toastShadow = TOAST_SHADOWS[theme];

    const host = document.createElement('div');
    host.id = HOST_ID;
    const shadow = host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = `
        :host { all: initial; }
        .tg-toast {
            position: fixed;
            bottom: 20px;
            right: 20px;
            z-index: 2147483647;
            max-width: min(360px, calc(100vw - 40px));
            box-sizing: border-box;
            overflow-wrap: break-word;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            background: ${p.card};
            color: ${p.cardForeground};
            border: 1px solid ${p.border};
            border-left: 4px solid ${accent};
            border-radius: 0.625rem;
            box-shadow: ${toastShadow};
            padding: 12px 16px;
            animation: tg-fade-in 0.18s ease-out;
        }
        @keyframes tg-fade-in {
            from { transform: translateY(8px); opacity: 0; }
            to { transform: translateY(0); opacity: 1; }
        }
        .tg-title {
            font-size: 13.5px;
            font-weight: 600;
            margin: 0 0 4px;
            line-height: 1.3;
        }
        .tg-message {
            font-size: 12.5px;
            line-height: 1.45;
            margin: 0;
            color: ${p.cardForeground};
            opacity: 0.82;
        }
    `;

    const toast = document.createElement('div');
    toast.className = 'tg-toast';
    toast.setAttribute('role', 'status');

    const title = document.createElement('p');
    title.className = 'tg-title';
    title.textContent = data.title;

    const message = document.createElement('p');
    message.className = 'tg-message';
    message.textContent = data.message;

    toast.append(title, message);
    shadow.append(style, toast);
    return host;
}

/** Shows a toast, replacing any existing one and auto-dismissing after 6s. */
export async function showToast(data: ToastData): Promise<void> {
    hideToast();
    const theme = await resolveContentTheme();
    const host = buildToast(data, theme);
    document.body.appendChild(host);
    setTimeout(() => {
        host.remove();
    }, 6000);
}

/** Removes the toast if it is visible. */
export function hideToast(): void {
    document.getElementById(HOST_ID)?.remove();
}
