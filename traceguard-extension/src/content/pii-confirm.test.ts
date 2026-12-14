import { afterEach, describe, expect, it, vi } from 'vitest';
import { hidePIIConfirmCard, showPIIConfirmCard, type PIIConfirmData } from './pii-confirm';

const CARD: PIIConfirmData = {
    domain: 'alpha-site.example.com',
    fieldType: 'email',
    reason: 'risky',
    message: '',
    siteWSS: 45,
};

function captureClosedShadow() {
    const original = Element.prototype.attachShadow;
    let captured: ShadowRoot | null = null;
    const spy = vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init: ShadowRootInit) {
        const root = original.call(this, init);
        captured = root;
        return root;
    });
    return { root: () => captured, restore: () => spy.mockRestore() };
}

async function show(overrides: Partial<PIIConfirmData> = {}) {
    const capture = captureClosedShadow();
    await showPIIConfirmCard({ ...CARD, ...overrides });
    const host = document.getElementById('traceguard-pii-confirm-host');
    const shadow = capture.root();
    capture.restore();
    return {
        host: host as HTMLElement,
        shadow: shadow as ShadowRoot,
        dialog: shadow?.querySelector('.tg-dialog') as HTMLDialogElement,
    };
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

afterEach(() => {
    hidePIIConfirmCard();
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('style');
    document.body.innerHTML = '';
    document.head.querySelectorAll('style[data-test]').forEach((node) => node.remove());
});

describe('PII confirmation card', () => {
    it('shows the ledger context and makes keeping the warning primary', async () => {
        const { host, shadow } = await show({
            ledgerNote: 'This site already has your email. It is held by 3 sites in total.',
        });

        // Closed: the page can neither inspect the card nor click for the user.
        expect(host.shadowRoot).toBeNull();
        expect(shadow.querySelector('.tg-ledger')?.textContent)
            .toBe('This site already has your email. It is held by 3 sites in total.');

        const primary = shadow.querySelector('.tg-btn-primary') as HTMLButtonElement | null;
        const secondary = shadow.querySelector('.tg-btn-secondary') as HTMLButtonElement | null;
        expect(primary?.textContent).toBe('Keep warning me');
        expect(secondary?.textContent).toBe('Trust this site');
    });

    it('opens in a modal dialog, so the page cannot paint above it', async () => {
        const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
        const { dialog } = await show();

        expect(showModal).toHaveBeenCalledTimes(1);
        expect(dialog.open).toBe(true);
        expect(dialog.getAttribute('role')).toBe('alertdialog');
        expect(dialog.querySelector('.tg-card')).not.toBeNull();
    });

    it('restores protected styles a page hides with inline or stylesheet !important', async () => {
        const { host, dialog } = await show();

        const pageStyle = document.createElement('style');
        pageStyle.setAttribute('data-test', 'hostile');
        pageStyle.textContent = `
            #traceguard-pii-confirm-host {
                display: none !important;
                visibility: hidden !important;
                opacity: 0 !important;
                z-index: 0 !important;
            }
        `;
        document.head.append(pageStyle);

        host.style.setProperty('display', 'none', 'important');
        host.style.setProperty('visibility', 'hidden', 'important');
        host.style.setProperty('z-index', '0', 'important');
        await settle();

        expect(host.style.getPropertyValue('display')).toBe('block');
        expect(host.style.getPropertyPriority('display')).toBe('important');
        expect(host.style.getPropertyValue('visibility')).toBe('visible');
        expect(host.style.getPropertyValue('z-index')).toBe('2147483647');
        expect(getComputedStyle(host).display).toBe('block');
        // The card was never closed while its host was tampered with.
        expect(dialog.open).toBe(true);
    });

    it('puts the host back beside body when a page moves it into a hidden wrapper', async () => {
        const { host } = await show();

        const wrapper = document.createElement('div');
        wrapper.style.setProperty('display', 'none');
        document.body.append(wrapper);
        wrapper.append(host);
        await settle();

        // Beside <body>, so a page hiding body cannot hide the card either.
        expect(host.parentElement).toBe(document.documentElement);
        // A move is recoverable, so it must not trigger the outside warning.
        expect(chrome.runtime.sendMessage).not.toHaveBeenCalledWith(
            expect.objectContaining({ type: 'PII_CONFIRM_BLOCKED' }),
        );
    });

    it('fails safe when a page hides the document root', async () => {
        await show();

        // <html> cannot be hidden from inside the same document. The card cannot
        // show, so the warning must move outside the page instead of vanishing.
        document.documentElement.style.setProperty('display', 'none', 'important');

        await vi.waitFor(() => {
            expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
                type: 'PII_CONFIRM_BLOCKED',
                domain: CARD.domain,
            });
        }, { timeout: 3000 });
    });

    it('re-opens on top when a page modal opens after the card', async () => {
        const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
        const { dialog } = await show();
        expect(showModal).toHaveBeenCalledTimes(1);

        const pageDialog = document.createElement('dialog');
        document.body.append(pageDialog);
        pageDialog.setAttribute('open', '');
        await settle();

        expect(showModal).toHaveBeenCalledTimes(2);
        expect(dialog.open).toBe(true);
    });

    it('reports a deleted host so the worker fails safe outside the page', async () => {
        const { host } = await show();

        host.remove();
        await settle();

        expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
            type: 'PII_CONFIRM_BLOCKED',
            domain: CARD.domain,
        });
    });

    it('treats Escape as a dismissal, not a chance to skip the decision', async () => {
        const { dialog } = await show();

        const cancel = new Event('cancel', { cancelable: true });
        dialog.dispatchEvent(cancel);
        await settle();

        expect(cancel.defaultPrevented).toBe(true);
        expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
            type: 'PII_CONFIRM_RESULT',
            domain: CARD.domain,
            safe: false,
        });
    });
});
