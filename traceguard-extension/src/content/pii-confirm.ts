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
import { CONTENT_THEME_PALETTES, resolveContentTheme, type ContentThemeName } from './theme';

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

let removeActiveResizeListener: (() => void) | null = null;

function detachActiveCard(): void {
    removeActiveResizeListener?.();
    removeActiveResizeListener = null;
    document.getElementById(HOST_ID)?.remove();
}

const CARD_SHADOWS: Record<ContentThemeName, string> = {
    light: '0 4px 16px rgba(0, 0, 0, 0.1)',
    dark: '0 4px 20px rgba(0, 0, 0, 0.5)',
};

// ---------------------------------------------------------------------------
// CARD
// ---------------------------------------------------------------------------

function buildCard(data: PIIConfirmData, theme: ContentThemeName): { host: HTMLElement; fitDomain: () => void } {
    const p = CONTENT_THEME_PALETTES[theme];
    const cardShadow = CARD_SHADOWS[theme];
    const host = document.createElement('div');
    host.id = HOST_ID;

    // Closed: the page can neither inspect the card's controls nor click
    // "Trust this site" on the user's behalf. The page can still remove the
    // host, but that leaves the background's fail-safe timeout in place.
    const shadow = host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = `
        :host { all: initial; }
        .tg-card {
            position: fixed;
            top: 16px;
            right: 16px;
            z-index: 2147483647;
            width: min(340px, calc(100vw - 32px));
            max-width: calc(100vw - 32px);
            box-sizing: border-box;
            overflow-wrap: break-word;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            background: ${p.card};
            color: ${p.cardForeground};
            border: 1px solid ${p.border};
            border-radius: 0.625rem;
            box-shadow: ${cardShadow};
            padding: 14px 16px;
            animation: tg-slide-in 0.18s ease-out;
        }
        @keyframes tg-slide-in {
            from { transform: translateX(16px); opacity: 0; }
            to { transform: translateX(0); opacity: 1; }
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
            color: ${p.mutedForeground};
            font-size: 16px;
            line-height: 1;
            cursor: pointer;
            padding: 2px 4px;
            border-radius: 0.375rem;
        }
        .tg-close:hover {
            color: ${p.cardForeground};
            background: ${p.muted};
        }
        .tg-body {
            font-size: 13px;
            line-height: 1.45;
            color: ${p.mutedForeground};
            margin: 8px 0 12px;
        }
        .tg-ledger {
            font-size: 12px;
            line-height: 1.4;
            color: ${p.cardForeground};
            background: ${p.muted};
            border-radius: 0.375rem;
            padding: 8px 10px;
            margin: 0 0 12px;
        }
        .tg-domain {
            font-weight: 600;
            color: ${p.cardForeground};
            white-space: nowrap;
        }
        .tg-domain-note {
            white-space: nowrap;
        }
        .tg-domain-clip {
            display: inline-block;
            max-width: 100%;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            vertical-align: bottom;
        }
        .tg-actions {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            justify-content: flex-end;
        }
        .tg-btn {
            max-width: 100%;
            font-size: 12.5px;
            font-weight: 500;
            white-space: normal;
            border: 1px solid transparent;
            border-radius: 0.5rem;
            padding: 7px 12px;
            cursor: pointer;
            transition: background-color 0.15s, border-color 0.15s, opacity 0.15s;
        }
        .tg-btn:disabled { opacity: 0.6; cursor: default; }
        .tg-btn-primary {
            background: ${p.primary};
            color: ${p.primaryForeground};
        }
        .tg-btn-primary:hover:not(:disabled) { opacity: 0.9; }
        .tg-btn-secondary {
            background: transparent;
            color: ${p.cardForeground};
            border-color: ${p.border};
        }
        .tg-btn-secondary:hover:not(:disabled) { background: ${p.muted}; }
        .tg-note {
            font-size: 11.5px;
            color: ${p.mutedForeground};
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
        note: 'Trusting this site adds it to your allow list for safety only. A weak data grade still costs. Mark it done in Your Footprint.',
        added: '\u2713 Added',
        addedNote: '{{domain}} was added to your allow list. It is trusted for safety only.',
    };

    const title = document.createElement('p');
    title.className = 'tg-title';
    title.textContent = text.title;

    titleRow.append(warningIcon, title);

    const closeBtn = document.createElement('button');
    closeBtn.className = 'tg-close';
    closeBtn.textContent = '✕';
    closeBtn.setAttribute('aria-label', text.dismissLabel);

    header.append(titleRow, closeBtn);

    const domainSpan = document.createElement('span');
    domainSpan.className = 'tg-domain';
    domainSpan.textContent = data.domain;
    domainSpan.title = data.domain;

    const body = document.createElement('p');
    body.className = 'tg-body';
    body.append(text.bodyPrefix, ' ', domainSpan, ' ', text.bodySuffix);

    const actions = document.createElement('div');
    actions.className = 'tg-actions';

    // The safe default is primary. Trusting the site is the exception, so it
    // stays secondary even though it is the action that clears the warning.
    const confirmBtn = document.createElement('button');
    confirmBtn.className = 'tg-btn tg-btn-secondary';
    confirmBtn.textContent = text.confirm;

    const dismissBtn = document.createElement('button');
    dismissBtn.className = 'tg-btn tg-btn-primary';
    dismissBtn.textContent = text.notSure;

    actions.append(dismissBtn, confirmBtn);

    const note = document.createElement('p');
    note.className = 'tg-note';
    note.textContent = text.note;

    card.append(header, body);

    if (data.ledgerNote) {
        const ledger = document.createElement('p');
        ledger.className = 'tg-ledger';
        ledger.textContent = data.ledgerNote;
        card.append(ledger);
    }

    card.append(actions, note);

    if (data.costNote) {
        const costNote = document.createElement('p');
        costNote.className = 'tg-note';
        costNote.textContent = data.costNote;
        card.append(costNote);
    }

    shadow.append(style, card);

    let noteDomainSpan: HTMLElement | null = null;

    // The address never wraps. Widen the card to fit a long address, shrink the
    // address text next, and only clip with an ellipsis when it is wider than
    // the screen even at the smallest size. Reset first so a window resize can
    // re-fit the card narrower or wider.
    const fitDomain = () => {
        card.style.width = '';
        domainSpan.style.fontSize = '';
        domainSpan.classList.remove('tg-domain-clip');
        const naturalWidth = domainSpan.getBoundingClientRect().width;
        if (naturalWidth > body.clientWidth) {
            const viewportMax = Math.max(window.innerWidth - 32, 0);
            const maxCardWidth = Math.min(viewportMax, 480);
            const padding = card.offsetWidth - body.clientWidth;
            if (maxCardWidth > card.offsetWidth) {
                const target = Math.min(maxCardWidth, Math.ceil(naturalWidth + padding) + 1);
                card.style.width = `${Math.max(target, card.offsetWidth)}px`;
            }
            let fontSize = 13;
            while (domainSpan.getBoundingClientRect().width > body.clientWidth && fontSize > 9) {
                fontSize -= 0.5;
                domainSpan.style.fontSize = `${fontSize}px`;
            }
            if (domainSpan.getBoundingClientRect().width > body.clientWidth) {
                domainSpan.style.fontSize = '';
                domainSpan.classList.add('tg-domain-clip');
            }
        }
        if (noteDomainSpan) {
            noteDomainSpan.classList.remove('tg-domain-clip');
            if (noteDomainSpan.getBoundingClientRect().width > note.clientWidth) {
                noteDomainSpan.classList.add('tg-domain-clip');
            }
        }
    };

    // --- Wire up the actions -------------------------------------------------

    // Tell the background worker how the user answered the card. The penalty
    // decision (exempt vs. penalize) is made once this response is received:
    // confirming vouches for the site, dismissing leaves the entry penalized.
    const notifyBackground = (safe: boolean) => {
        try {
            chrome.runtime.sendMessage({
                type: 'PII_CONFIRM_RESULT',
                domain: data.domain,
                safe,
            }).catch((error) => {
                // The background may be unavailable (e.g. during unload); its
                // confirmation timeout then falls back to penalizing. Expected,
                // so record it as a session warning rather than a bug.
                logEvent('pii', 'warn', 'pii_confirm_result_undeliverable', 'Could not deliver the PII confirmation answer', {
                    error: String(error),
                });
            });
        } catch (error) {
            // chrome.runtime may be missing (e.g. in unit tests) - ignore.
            logEvent('pii', 'debug', 'pii_confirm_runtime_missing', 'chrome.runtime unavailable while answering the card', {
                error: String(error),
            });
        }
    };

    const remove = () => {
        detachActiveCard();
    };

    // Dismissing or closing the card counts as "not sure": the site is NOT
    // vouched for, so the entry is penalized as usual.
    const decline = () => {
        notifyBackground(false);
        remove();
    };

    closeBtn.addEventListener('click', decline);
    dismissBtn.addEventListener('click', decline);

    confirmBtn.addEventListener('click', () => {
        confirmBtn.disabled = true;
        notifyBackground(true);
        confirmBtn.textContent = text.added;
        note.textContent = '';
        const noteDomain = document.createElement('span');
        noteDomain.className = 'tg-domain-note';
        noteDomain.textContent = data.domain;
        noteDomain.title = data.domain;
        const parts = text.addedNote.split('{{domain}}');
        if (parts.length === 2) {
            note.append(parts[0], noteDomain, parts[1]);
        } else {
            const at = text.addedNote.indexOf(data.domain);
            if (at !== -1) {
                note.append(
                    text.addedNote.slice(0, at),
                    noteDomain,
                    text.addedNote.slice(at + data.domain.length),
                );
            } else {
                note.textContent = text.addedNote;
            }
        }
        if (noteDomain.isConnected) {
            noteDomainSpan = noteDomain;
            if (noteDomain.getBoundingClientRect().width > note.clientWidth) {
                noteDomain.classList.add('tg-domain-clip');
            }
        }
        // Keep the confirmation visible briefly, then dismiss.
        setTimeout(remove, 2000);
    });

    return { host, fitDomain };
}

/** Shows the confirmation card, replacing any existing one. */
export async function showPIIConfirmCard(data: PIIConfirmData): Promise<void> {
    hidePIIConfirmCard();
    const theme = await resolveContentTheme();
    const { host, fitDomain } = buildCard(data, theme);
    document.body.appendChild(host);
    fitDomain();
    const onResize = () => fitDomain();
    window.addEventListener('resize', onResize);
    removeActiveResizeListener = () => window.removeEventListener('resize', onResize);
}

/** Removes the confirmation card if it's visible. */
export function hidePIIConfirmCard(): void {
    detachActiveCard();
}
