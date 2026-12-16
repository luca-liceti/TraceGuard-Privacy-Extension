/**
 * =============================================================================
 * PII CONFIRMATION CARD - "Is this website safe?" popup
 * =============================================================================
 *
 * When the background worker penalizes PII entry on an *outlier* site (risky
 * WSS, unnecessary data ask, not blacklisted), it asks the user to vouch for
 * the site: a small card in the top-right corner of the page asks whether the
 * site is safe and offers to add it to the allow list.
 *
 * If the user confirms, the domain is added to their whitelist via the
 * background worker, which exempts future PII entries there.
 *
 * PRIVACY: The card only displays the domain and field type - no typed values.
 *
 * STYLING:
 * The card is rendered in a shadow root so the host page's CSS cannot affect
 * it. The colors mirror the dashboard's shadcn theme tokens (globals.css) for
 * both light and dark, and the user's theme preference (light / dark / system)
 * is resolved from extension settings - so the popup looks like a native part
 * of the dashboard in either mode.
 * =============================================================================
 */

import { logEvent } from '../lib/diagnostics';
import { createProtectedHost, openModalDialog } from './protected-host';

export interface PIIConfirmData {
    domain: string;
    fieldType: string;
    reason: 'risky' | 'unnecessary' | string;
    message: string;
    siteWSS: number;
    /**
     * Pre-translated strings (localized in the background worker, which
     * already has i18n loaded). Falls back to English when absent so the
     * content script never needs the i18n bundle on every page.
     */
    texts?: {
        title: string;
        dismissLabel: string;
        bodyPrefix: string;
        bodySuffix: string;
        confirm: string;
        notSure: string;
        note: string;
        added: string;
        addedNote: string;
        /** Optional localized labels for the score line and async states. */
        siteScoreLabel?: string;
        adding?: string;
        addFailed?: string;
    };
    /**
     * What this handover costs here, and what it would cost on a site we could
     * vouch for, already interpolated by the worker. Shown so the lower cost of
     * safer browsing is visible at the moment of the decision.
     */
    costNote?: string;
    /**
     * What the ledger already knows, translated and interpolated by the worker:
     * whether this site or other sites already hold this data. Computed before
     * the new handover is recorded, so it reflects the decision, not its result.
     */
    ledgerNote?: string;
}

const HOST_ID = 'traceguard-pii-confirm-host';

// ---------------------------------------------------------------------------
// THEME - mirrors the shadcn tokens in src/styles/globals.css
// ---------------------------------------------------------------------------

type ThemeName = 'light' | 'dark';

interface ThemePalette {
    cardBg: string;
    cardFg: string;
    border: string;
    mutedBg: string;
    mutedFg: string;
    primaryBg: string;
    primaryFg: string;
    warning: string;
    danger: string;
    shadow: string;
}

const PALETTES: Record<ThemeName, ThemePalette> = {
    // :root tokens (globals.css)
    light: {
        cardBg: 'oklch(1 0 0)',
        cardFg: 'oklch(0.145 0 0)',
        border: 'oklch(0.922 0 0)',
        mutedBg: 'oklch(0.97 0 0)',
        mutedFg: 'oklch(0.556 0 0)',
        primaryBg: 'oklch(0.205 0 0)',
        primaryFg: 'oklch(0.985 0 0)',
        warning: 'oklch(0.795 0.184 86.047)', // --warning
        danger: 'oklch(0.50 0.20 25.331)', // --destructive-text
        shadow: '0 4px 16px rgba(0, 0, 0, 0.1)',
    },
    // .dark tokens (globals.css)
    dark: {
        cardBg: 'oklch(0.205 0 0)',
        cardFg: 'oklch(0.985 0 0)',
        border: 'oklch(1 0 0 / 10%)',
        mutedBg: 'oklch(0.269 0 0)',
        mutedFg: 'oklch(0.708 0 0)',
        primaryBg: 'oklch(0.922 0 0)',
        primaryFg: 'oklch(0.205 0 0)',
        warning: 'oklch(0.852 0.199 91.936)', // --warning
        danger: 'oklch(0.78 0.18 25.331)', // --destructive-text
        shadow: '0 4px 20px rgba(0, 0, 0, 0.5)',
    },
};

/**
 * Resolves the active theme the same way the dashboard does: the user's
 * `settings.theme` (light | dark | system), with `system` following the OS
 * `prefers-color-scheme` preference. Falls back to the OS preference when
 * settings can't be read.
 */
async function resolveTheme(): Promise<ThemeName> {
    const prefersDark = () => {
        try {
            return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
        } catch {
            return false;
        }
    };
    try {
        const { settings } = await chrome.storage.local.get('settings') as { settings?: { theme?: string } };
        const theme = settings?.theme || 'system';
        if (theme === 'light') return 'light';
        if (theme === 'dark') return 'dark';
    } catch {
        // fall through to OS preference
    }
    return prefersDark() ? 'dark' : 'light';
}

// ---------------------------------------------------------------------------
// CARD
// ---------------------------------------------------------------------------

type ConfirmWorkerMessage =
    | { type: 'PII_CONFIRM_RESULT'; domain: string; safe: boolean }
    | { type: 'PII_CONFIRM_BLOCKED'; domain: string };

/**
 * Sends an answer or a blocked report to the worker.
 *
 * The promise resolves only when the worker accepted the message (or when the
 * runtime is unavailable, which is logged). A rejected answer must not make
 * the card claim the change succeeded.
 */
async function sendToWorker(
    message: ConfirmWorkerMessage,
    code: string,
    description: string,
): Promise<{ ok: boolean; error?: string }> {
    try {
        const response = await Promise.resolve(chrome.runtime.sendMessage(message)) as
            | { success?: boolean; error?: string }
            | undefined;
        if (response && response.success === false) {
            logEvent('pii', 'warn', code, description, {
                domain: message.domain,
                error: String(response.error ?? 'rejected'),
            });
            return { ok: false, error: response.error };
        }
        return { ok: true };
    } catch (error) {
        // The background may be unavailable (e.g. during unload); its
        // confirmation timeout then falls back to penalizing. Expected,
        // so record it as a session warning rather than a bug.
        logEvent('pii', 'warn', code, description, {
            domain: message.domain,
            error: String(error),
        });
        return { ok: false, error: String(error) };
    }
}

function buildCard(
    data: PIIConfirmData,
    theme: ThemeName,
    onLost: () => void,
): { host: HTMLElement; dialog: HTMLDialogElement; destroy: () => void; focusSafeAction: () => void } {
    const p = PALETTES[theme];

    // The page owns this host. The guard keeps its styles protected, puts it
    // back on body if it is moved, and reports deletion once so the worker can
    // fail safe and warn outside the page. The shadow is closed, so the page
    // can neither inspect the controls nor click "Trust this site" itself.
    const { host, shadow, destroy } = createProtectedHost({
        id: HOST_ID,
        pointerEvents: 'none',
        onLost,
    });

    const style = document.createElement('style');
    style.textContent = `
        :host { all: initial; }
        /* The modal dialog is in the top layer, above ordinary page content.
           It blocks the page until the user answers, because this is the
           moment the risky action happens. A page can open its own modal
           later; the script re-opens this one on top when it does. */
        .tg-dialog {
            position: fixed;
            inset: 0;
            width: 100%;
            height: 100%;
            max-width: none;
            max-height: none;
            margin: 0;
            padding: 16px;
            border: 0;
            background: transparent;
            display: flex;
            align-items: flex-start;
            justify-content: flex-end;
            box-sizing: border-box;
            pointer-events: auto;
        }
        .tg-dialog::backdrop {
            background: rgba(0, 0, 0, 0.2);
        }
        .tg-card {
            position: relative;
            width: 340px;
            max-width: 100%;
            box-sizing: border-box;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            background: ${p.cardBg};
            color: ${p.cardFg};
            border: 1px solid ${p.border};
            border-radius: 0.625rem;
            box-shadow: ${p.shadow};
            padding: 14px 16px;
            animation: tg-slide-in 0.18s ease-out;
        }
        @keyframes tg-slide-in {
            from { transform: translateX(16px); opacity: 0; }
            to { transform: translateX(0); opacity: 1; }
        }
        @media (prefers-reduced-motion: reduce) {
            .tg-card { animation: none; }
            .tg-btn, .tg-close { transition: none; }
        }
        .tg-header {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 8px;
        }
        .tg-title-row {
            display: flex;
            align-items: center;
            gap: 8px;
        }
        .tg-title {
            font-size: 14px;
            font-weight: 600;
            margin: 0;
            line-height: 1.3;
        }
        .tg-close {
            background: none;
            border: none;
            color: ${p.mutedFg};
            font-size: 16px;
            line-height: 1;
            cursor: pointer;
            padding: 4px;
            min-width: 32px;
            min-height: 32px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            border-radius: 0.375rem;
        }
        .tg-close:hover:not(:disabled) {
            color: ${p.cardFg};
            background: ${p.mutedBg};
        }
        .tg-close:disabled { opacity: 0.6; cursor: default; }
        .tg-close:focus-visible,
        .tg-btn:focus-visible {
            outline: 2px solid ${p.primaryBg};
            outline-offset: 2px;
        }
        .tg-body {
            font-size: 13px;
            line-height: 1.45;
            color: ${p.mutedFg};
            margin: 8px 0 12px;
        }
        .tg-reason {
            font-size: 12.5px;
            line-height: 1.45;
            color: ${p.cardFg};
            margin: 0 0 8px;
        }
        .tg-score {
            font-size: 12px;
            line-height: 1.4;
            color: ${p.mutedFg};
            margin: 0 0 12px;
        }
        .tg-error {
            font-size: 12px;
            line-height: 1.4;
            color: ${p.danger};
            margin: 8px 0 0;
        }
        .tg-ledger {
            font-size: 12px;
            line-height: 1.4;
            color: ${p.cardFg};
            background: ${p.mutedBg};
            border-radius: 0.375rem;
            padding: 8px 10px;
            margin: 0 0 12px;
        }
        .tg-domain {
            font-weight: 600;
            color: ${p.cardFg};
            word-break: break-all;
        }
        .tg-actions {
            display: flex;
            gap: 8px;
            justify-content: flex-end;
        }
        .tg-btn {
            font-size: 12.5px;
            font-weight: 500;
            border: 1px solid transparent;
            border-radius: 0.5rem;
            padding: 8px 12px;
            min-height: 36px;
            cursor: pointer;
            transition: background-color 0.15s, border-color 0.15s, opacity 0.15s;
        }
        .tg-btn:disabled { opacity: 0.6; cursor: default; }
        .tg-btn-primary {
            background: ${p.primaryBg};
            color: ${p.primaryFg};
        }
        .tg-btn-primary:hover:not(:disabled) { opacity: 0.9; }
        .tg-btn-secondary {
            background: transparent;
            color: ${p.cardFg};
            border-color: ${p.border};
        }
        .tg-btn-secondary:hover:not(:disabled) { background: ${p.mutedBg}; }
        .tg-note {
            font-size: 11.5px;
            color: ${p.mutedFg};
            margin: 10px 0 0;
            line-height: 1.4;
        }
    `;

    // Inline warning icon (triangle), colored with the theme's --warning token.
    const NS = 'http://www.w3.org/2000/svg';
    const warningIcon = document.createElementNS(NS, 'svg');
    warningIcon.setAttribute('width', '16');
    warningIcon.setAttribute('height', '16');
    warningIcon.setAttribute('viewBox', '0 0 24 24');
    warningIcon.setAttribute('fill', 'none');
    warningIcon.setAttribute('stroke', p.warning);
    warningIcon.setAttribute('stroke-width', '2');
    warningIcon.setAttribute('stroke-linecap', 'round');
    warningIcon.setAttribute('stroke-linejoin', 'round');
    warningIcon.setAttribute('aria-hidden', 'true');
    warningIcon.style.flexShrink = '0';
    warningIcon.style.marginTop = '1px';
    const path1 = document.createElementNS(NS, 'path');
    path1.setAttribute('d', 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z');
    const path2 = document.createElementNS(NS, 'path');
    path2.setAttribute('d', 'M12 9v4');
    const path3 = document.createElementNS(NS, 'path');
    path3.setAttribute('d', 'M12 17h.01');
    warningIcon.append(path1, path2, path3);

    const card = document.createElement('div');
    card.className = 'tg-card';
    card.setAttribute('role', 'alert');

    const header = document.createElement('div');
    header.className = 'tg-header';

    const titleRow = document.createElement('div');
    titleRow.className = 'tg-title-row';

    const text = data.texts ?? {
        title: 'Is this website safe?',
        dismissLabel: 'Dismiss',
        bodyPrefix: `TraceGuard detected personal info (${data.fieldType}) on`,
        bodySuffix: 'and this site doesn\u2019t meet our security checks. Make sure it\u2019s the real site before entering anything.',
        confirm: 'Trust this site',
        notSure: 'Keep warning me',
        note: 'Trusting this site adds it to your allow list and skips the penalty here. Keeping the warning means TraceGuard keeps warning you and the penalty applies.',
        added: '\u2713 Added',
        addedNote: '{{domain}} was added to your allow list. TraceGuard won\u2019t penalize personal info here anymore.',
    };

    // Show the reason the worker actually chose, and the site score that fed
    // it. The message is already localized when the worker sends `texts`; the
    // English fallback only runs when no translated copy is present.
    const reasonFallback = (() => {
        switch (data.reason) {
            case 'blacklisted':
                return 'This site is on the dangerous-site list.';
            case 'unnecessary':
                return 'This type of site has no business asking for this data.';
            case 'unverified':
                return 'This site has no verified privacy policy.';
            case 'risky':
                return 'We cannot verify that this site is safe.';
            default:
                return '';
        }
    })();
    const reasonMessage = (data.message || '').trim() || reasonFallback;
    const score = typeof data.siteWSS === 'number' && Number.isFinite(data.siteWSS)
        ? Math.max(0, Math.min(100, Math.round(data.siteWSS)))
        : null;
    const describedByIds: string[] = [];

    const title = document.createElement('p');
    title.className = 'tg-title';
    title.id = 'tg-pii-title';
    title.textContent = text.title;

    titleRow.append(warningIcon, title);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'tg-close';
    closeBtn.textContent = '✕';
    closeBtn.setAttribute('aria-label', text.dismissLabel);

    header.append(titleRow, closeBtn);

    const body = document.createElement('p');
    body.className = 'tg-body';
    body.id = 'tg-pii-body';
    body.append(
        text.bodyPrefix,
        ' ',
        (() => { const s = document.createElement('span'); s.className = 'tg-domain'; s.textContent = data.domain; return s; })(),
        ' ',
        text.bodySuffix
    );
    describedByIds.push(body.id);

    card.append(header, body);

    if (reasonMessage) {
        const reason = document.createElement('p');
        reason.className = 'tg-reason';
        reason.id = 'tg-pii-reason';
        reason.textContent = reasonMessage;
        card.append(reason);
        describedByIds.push(reason.id);
    }

    if (score !== null) {
        const scoreLine = document.createElement('p');
        scoreLine.className = 'tg-score';
        scoreLine.id = 'tg-pii-score';
        scoreLine.textContent = `${text.siteScoreLabel ?? 'Site safety score'}: ${score}/100`;
        card.append(scoreLine);
        describedByIds.push(scoreLine.id);
    }

    if (data.ledgerNote) {
        const ledger = document.createElement('p');
        ledger.className = 'tg-ledger';
        ledger.id = 'tg-pii-ledger';
        ledger.textContent = data.ledgerNote;
        card.append(ledger);
        describedByIds.push(ledger.id);
    }

    const actions = document.createElement('div');
    actions.className = 'tg-actions';

    // The safe default is primary. Trusting the site is the exception, so it
    // stays secondary even though it is the action that clears the warning.
    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'tg-btn tg-btn-secondary';
    confirmBtn.textContent = text.confirm;

    const dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'tg-btn tg-btn-primary';
    dismissBtn.textContent = text.notSure;
    // Focus starts on the safe choice, not on the close control.
    dismissBtn.setAttribute('autofocus', '');

    actions.append(dismissBtn, confirmBtn);

    const note = document.createElement('p');
    note.className = 'tg-note';
    note.id = 'tg-pii-note';
    note.textContent = text.note;
    describedByIds.push(note.id);

    const errorNote = document.createElement('p');
    errorNote.className = 'tg-error';
    errorNote.setAttribute('role', 'alert');
    errorNote.hidden = true;

    card.append(actions, note, errorNote);

    if (data.costNote) {
        const costNote = document.createElement('p');
        costNote.className = 'tg-note';
        costNote.textContent = data.costNote;
        card.append(costNote);
    }

    const dialog = document.createElement('dialog');
    dialog.className = 'tg-dialog';
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'tg-pii-title');
    dialog.setAttribute('aria-describedby', describedByIds.join(' '));
    dialog.append(card);
    shadow.append(style, dialog);

    // A page that opens its own modal after this one would cover it: the top
    // layer draws the last opened surface on top. Re-open the card when that
    // happens. The throttle stops a busy page from making the card flicker.
    let lastTopLayerAssert = 0;
    const pageDialogObserver = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
            const target = mutation.target;
            if (!(target instanceof HTMLDialogElement) || target === dialog) continue;
            if (!target.hasAttribute('open')) continue;
            if (!dialog.isConnected || !dialog.open) return;
            const now = Date.now();
            if (now - lastTopLayerAssert < 500) return;
            lastTopLayerAssert = now;
            try {
                dialog.close();
            } catch {
                // Already closed; opening it again is still the right move.
            }
            try {
                dialog.showModal();
            } catch {
                dialog.setAttribute('open', '');
            }
            return;
        }
    });
    pageDialogObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['open'], subtree: true });
    const cleanup = () => {
        pageDialogObserver.disconnect();
        destroy();
    };

    // --- Wire up the actions -------------------------------------------------

    // Tell the background worker how the user answered the card. The penalty
    // decision (exempt vs. penalize) is made once this response is received:
    // confirming vouches for the site, dismissing leaves the entry penalized.
    const notifyBackground = (safe: boolean) => sendToWorker(
        { type: 'PII_CONFIRM_RESULT', domain: data.domain, safe },
        'pii_confirm_result_undeliverable',
        'Could not deliver the PII confirmation answer',
    );

    const remove = () => {
        cleanup();
    };

    // Dismissing or closing the card counts as "not sure": the site is NOT
    // vouched for, so the entry is penalized as usual.
    const decline = () => {
        void notifyBackground(false);
        remove();
    };

    closeBtn.addEventListener('click', decline);
    dismissBtn.addEventListener('click', decline);

    confirmBtn.addEventListener('click', async () => {
        if (confirmBtn.disabled) return;
        const originalLabel = confirmBtn.textContent ?? text.confirm;
        confirmBtn.disabled = true;
        dismissBtn.disabled = true;
        closeBtn.disabled = true;
        errorNote.hidden = true;
        errorNote.textContent = '';
        confirmBtn.textContent = text.adding ?? 'Adding...';

        const result = await notifyBackground(true);
        if (result.ok) {
            confirmBtn.textContent = text.added;
            note.textContent = text.addedNote.replace('{{domain}}', data.domain);
            // Keep the confirmation visible briefly, then dismiss.
            setTimeout(remove, 2000);
            return;
        }

        // The worker did not accept the change. Keep the card open and restore
        // the action so the user can try again; nothing was silently confirmed.
        confirmBtn.disabled = false;
        dismissBtn.disabled = false;
        closeBtn.disabled = false;
        confirmBtn.textContent = originalLabel;
        errorNote.textContent = text.addFailed
            ?? 'Could not add this site to your allow list. Nothing changed. Try again.';
        errorNote.hidden = false;
        confirmBtn.focus();
    });

    // Escape closes a modal dialog by default. Here that is a dismissal, not a
    // silent skip: the site is not vouched for, so the entry stays penalized.
    dialog.addEventListener('cancel', (event) => {
        event.preventDefault();
        decline();
    });

    return {
        host,
        dialog,
        destroy: cleanup,
        focusSafeAction: () => {
            try {
                dismissBtn.focus();
            } catch {
                // Focus can fail if the dialog closed between opening and this call.
            }
        },
    };
}

let activeCardCleanup: (() => void) | null = null;

/**
 * Tells the worker the page removed or moved the card. The worker resolves the
 * pending confirmation as unsafe and warns outside the page, which is the only
 * surface a page cannot delete.
 */
function reportBlockedCard(data: PIIConfirmData): void {
    logEvent('pii', 'warn', 'pii_confirm_host_lost', 'The page hid or removed the PII confirmation card', {
        domain: data.domain,
    });
    sendToWorker(
        { type: 'PII_CONFIRM_BLOCKED', domain: data.domain },
        'pii_confirm_blocked_undeliverable',
        'Could not report a hidden or removed PII confirmation card',
    );
}

/** Shows the confirmation card, replacing any existing one. */
export async function showPIIConfirmCard(data: PIIConfirmData): Promise<void> {
    hidePIIConfirmCard();
    const theme = await resolveTheme();
    let lost = false;
    const { dialog, destroy, focusSafeAction } = buildCard(data, theme, () => {
        if (lost) return;
        lost = true;
        activeCardCleanup = null;
        reportBlockedCard(data);
    });
    activeCardCleanup = destroy;
    openModalDialog(dialog);
    focusSafeAction();
}

/** Removes the confirmation card if it's visible. */
export function hidePIIConfirmCard(): void {
    activeCardCleanup?.();
    activeCardCleanup = null;
    document.getElementById(HOST_ID)?.remove();
}
