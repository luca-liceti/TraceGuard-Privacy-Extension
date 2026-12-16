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

    it('shows the specific decision message and the site safety score', async () => {
        const { shadow } = await show({
            reason: 'unnecessary',
            message: 'This type of site has no business asking for this data.',
            siteWSS: 38,
        });

        expect(shadow.textContent).toContain('This type of site has no business asking for this data.');
        expect(shadow.textContent).toContain('Site safety score: 38/100');
    });

    it('falls back to reason-specific copy when the worker sends no message', async () => {
        const { shadow } = await show({ reason: 'unverified', message: '', siteWSS: 65 });

        expect(shadow.textContent).toContain('This site has no verified privacy policy.');
        expect(shadow.textContent).toContain('Site safety score: 65/100');
    });

    it('focuses the safe default action and describes the dialog with its body and notes', async () => {
        const { dialog, shadow } = await show();
        const safeAction = shadow.querySelector('.tg-btn-primary') as HTMLButtonElement;

        expect(safeAction).toHaveAttribute('autofocus');
        expect(shadow.activeElement).toBe(safeAction);

        const describedBy = (dialog.getAttribute('aria-describedby') ?? '').split(' ');
        expect(describedBy).toContain('tg-pii-body');
        expect(describedBy).toContain('tg-pii-note');
        expect(describedBy).toContain('tg-pii-score');
        expect(shadow.getElementById('tg-pii-body')).not.toBeNull();
        expect(shadow.getElementById('tg-pii-note')).not.toBeNull();
    });

    it('has focus-visible outlines, large targets, and reduced-motion styling', async () => {
        const { shadow } = await show();
        const css = shadow.querySelector('style')?.textContent ?? '';

        expect(css).toMatch(/prefers-reduced-motion:\s*reduce/);
        expect(css).toMatch(/:focus-visible/);
        expect(css).toMatch(/\.tg-btn\s*\{[^}]*min-height:\s*36px/);
        expect(css).toMatch(/\.tg-close\s*\{[^}]*min-height:\s*32px/);
    });

    it('waits for the worker before showing Added and dismissing', async () => {
        const sendMessage = chrome.runtime.sendMessage as unknown as ReturnType<typeof vi.fn>;
        let resolveSend!: (value: unknown) => void;
        sendMessage.mockImplementationOnce(() => new Promise((resolve) => { resolveSend = resolve; }));
        const { shadow } = await show();
        const confirmBtn = shadow.querySelector('.tg-btn-secondary') as HTMLButtonElement;

        confirmBtn.click();

        expect(sendMessage).toHaveBeenCalledWith({
            type: 'PII_CONFIRM_RESULT',
            domain: CARD.domain,
            safe: true,
        });
        expect(confirmBtn.disabled).toBe(true);
        expect(confirmBtn.textContent).toBe('Adding...');
        expect(confirmBtn.textContent).not.toContain('Added');

        resolveSend({ success: true });
        await vi.waitFor(() => expect(confirmBtn.textContent).toBe('✓ Added'));
        expect(shadow.querySelector('.tg-note')?.textContent).toContain('was added to your allow list');
    });

    it('keeps the card open and restores the action when the worker rejects it', async () => {
        const sendMessage = chrome.runtime.sendMessage as unknown as ReturnType<typeof vi.fn>;
        sendMessage.mockResolvedValueOnce({ success: false, error: 'tab-mismatch' });
        const { shadow } = await show();
        const confirmBtn = shadow.querySelector('.tg-btn-secondary') as HTMLButtonElement;

        confirmBtn.click();

        await vi.waitFor(() => expect(confirmBtn.textContent).toBe('Trust this site'));
        expect(confirmBtn.disabled).toBe(false);
        expect(shadow.querySelector('.tg-error')?.textContent).toContain('Could not add this site');
        expect(document.getElementById('traceguard-pii-confirm-host')).not.toBeNull();
    });
});
