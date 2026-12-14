/**
 * =============================================================================
 * PROTECTED OVERLAY HOST
 * =============================================================================
 *
 * The card and the toast live in the page's DOM, so the page can hide the host
 * with CSS, restyle it, move it, or delete it. The shadow root already stops the
 * page from touching the contents. This module protects the box around them:
 *
 * - Every host style is set inline with `!important`, which beats a page rule
 *   that is also `!important`. A MutationObserver re-applies the style after a
 *   script writes to it, so inline tampering is undone.
 * - A closed top-layer surface (a modal dialog for the card, a popover for the
 *   toast) draws above everything the page can paint.
 * - If the page moves the host, it is put back on `document.body`. If it
 *   deletes the host, the caller is told once, so it can fail safe or use a
 *   surface the page cannot reach. We stop fighting after a few moves: an
 *   endless re-insert loop would freeze the tab.
 * =============================================================================
 */

import { logEvent } from '../lib/diagnostics';

export interface ProtectedHostOptions {
    id: string;
    /**
     * Called once when the page deletes the host, or keeps moving it. The
     * caller decides the fallback; this module does not guess.
     */
    onLost?: () => void;
    /** 'none' lets clicks reach the page except on the card itself. */
    pointerEvents?: 'none' | 'auto';
}

export interface ProtectedHost {
    host: HTMLElement;
    shadow: ShadowRoot;
    /** Disconnects the guards and removes the host. Safe to call twice. */
    destroy: () => void;
}

const MAX_MOVES = 3;

/**
 * Styles that keep the host above and independent of the page. Each is applied
 * with `!important`, so a page rule needs `!important` too, and an inline
 * `!important` still wins the cascade.
 */
const HOST_STYLES: Array<[string, string]> = [
    ['all', 'initial'],
    ['display', 'block'],
    ['position', 'fixed'],
    ['inset', '0'],
    ['width', '100%'],
    ['height', '100%'],
    ['margin', '0'],
    ['padding', '0'],
    ['border', '0'],
    ['background', 'transparent'],
    ['visibility', 'visible'],
    ['opacity', '1'],
    ['z-index', '2147483647'],
    ['transform', 'none'],
    ['filter', 'none'],
    ['clip', 'auto'],
    ['clip-path', 'none'],
];

export function createProtectedHost(options: ProtectedHostOptions): ProtectedHost {
    const pointerEvents = options.pointerEvents ?? 'none';
    const host = document.createElement('div');
    host.id = options.id;

    // Compare the serialized attribute, not single properties: shorthand
    // properties do not always read back from every DOM implementation, and an
    // isProtected() that is always false would loop forever on our own writes.
    let protectedStyleText = '';
    const applyStyles = () => {
        for (const [property, value] of HOST_STYLES) {
            host.style.setProperty(property, value, 'important');
        }
        host.style.setProperty('pointer-events', pointerEvents, 'important');
        protectedStyleText = host.getAttribute('style') ?? '';
    };

    const isProtected = () => (host.getAttribute('style') ?? '') === protectedStyleText;

    applyStyles();

    // Closed: the page can neither read the controls nor click one.
    const shadow = host.attachShadow({ mode: 'closed' });

    let active = true;
    let lost = false;
    let moves = 0;
    let visibilityPoll: ReturnType<typeof setInterval> | null = null;

    const lose = () => {
        if (!active || lost) return;
        lost = true;
        active = false;
        styleObserver.disconnect();
        treeObserver.disconnect();
        if (visibilityPoll) clearInterval(visibilityPoll);
        visibilityPoll = null;
        host.remove();
        options.onLost?.();
    };

    const styleObserver = new MutationObserver(() => {
        if (!active) return;
        // Our own writes make this true, so a re-apply cannot loop.
        if (!isProtected()) applyStyles();
    });

    const treeObserver = new MutationObserver(() => {
        if (!active) return;
        if (!host.isConnected) {
            // The page deleted the node. It can always do this, which is why the
            // caller must have a fallback outside the page.
            lose();
            return;
        }
        if (host.parentElement !== document.documentElement) {
            moves += 1;
            if (moves > MAX_MOVES) {
                host.remove();
                lose();
                return;
            }
            // A hidden wrapper is as good as a deleted host: put it back.
            document.documentElement.appendChild(host);
        }
    });

    // The host lives beside <body>, not inside it, so `body { display:none }`
    // cannot hide the card. Hiding <html> still can, and that cannot be worked
    // around from inside the same document: detect it and fail safe.
    document.documentElement.appendChild(host);
    styleObserver.observe(host, { attributes: true, attributeFilter: ['style'] });
    // Subtree: a page can wrap the host in a `display:none` container instead of
    // deleting it, and a shallow observer would never see that move.
    treeObserver.observe(document.documentElement, { childList: true, subtree: true });

    const rootIsHidden = () => {
        try {
            const rootStyle = getComputedStyle(document.documentElement);
            return rootStyle.display === 'none'
                || rootStyle.opacity === '0'
                || (rootStyle as CSSStyleDeclaration & { contentVisibility?: string }).contentVisibility === 'hidden';
        } catch {
            return false;
        }
    };
    // A stylesheet rule hides the root without touching an attribute we could
    // observe, so a short poll is the reliable check. It runs only while the
    // card or toast is on screen.
    visibilityPoll = setInterval(() => {
        if (active && rootIsHidden()) {
            host.remove();
            lose();
        }
    }, 250);

    return {
        host,
        shadow,
        destroy: () => {
            if (!active) return;
            active = false;
            styleObserver.disconnect();
            treeObserver.disconnect();
            if (visibilityPoll) clearInterval(visibilityPoll);
            visibilityPoll = null;
            host.remove();
        },
    };
}

/**
 * Puts a dialog in the browser's top layer, above every page stacking context.
 * Returns false when the browser cannot do it; the host guard still applies, so
 * the card stays visible, it just shares the page's paint order.
 */
export function openModalDialog(dialog: HTMLDialogElement): boolean {
    try {
        if (typeof dialog.showModal === 'function') {
            dialog.showModal();
            return true;
        }
    } catch (error) {
        logEvent('ui', 'warn', 'protected_dialog_modal_failed', 'Could not open the protected card in the top layer', {
            error: String(error),
        });
    }
    dialog.setAttribute('open', '');
    return false;
}

/**
 * Puts a host in the top layer without blocking the page. The popover API suits
 * a toast: it draws above the page, but it must not stop the user from working.
 * Returns false where the API is missing.
 */
export function openPopover(host: HTMLElement): boolean {
    const popover = host as HTMLElement & { showPopover?: () => void };
    if (typeof popover.showPopover !== 'function') return false;
    try {
        host.setAttribute('popover', 'manual');
        popover.showPopover();
        return true;
    } catch (error) {
        host.removeAttribute('popover');
        logEvent('ui', 'warn', 'protected_popover_failed', 'Could not open the toast in the top layer', {
            error: String(error),
        });
        return false;
    }
}
