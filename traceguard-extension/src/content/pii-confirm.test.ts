import { afterEach, describe, expect, it, vi } from 'vitest';
import { hidePIIConfirmCard, showPIIConfirmCard } from './pii-confirm';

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

afterEach(() => {
    hidePIIConfirmCard();
    vi.restoreAllMocks();
});

describe('PII confirmation card', () => {
    it('shows the ledger context and makes keeping the warning primary', async () => {
        await showPIIConfirmCard({
            domain: 'alpha-site.com',
            fieldType: 'email',
            reason: 'risky',
            message: '',
            siteWSS: 45,
            ledgerNote: 'This site already has your email. It is held by 3 sites in total.',
        });

        const capture = captureClosedShadow();
        try {
            await showPIIConfirmCard({
                domain: 'alpha-site.com',
                fieldType: 'email',
                reason: 'risky',
                message: '',
                siteWSS: 45,
                ledgerNote: 'This site already has your email. It is held by 3 sites in total.',
            });

            const host = document.getElementById('traceguard-pii-confirm-host');
            expect(host?.shadowRoot).toBeNull();
            const shadow = capture.root();
            expect(shadow).not.toBeNull();
            expect(shadow?.querySelector('.tg-ledger')?.textContent)
                .toBe('This site already has your email. It is held by 3 sites in total.');

            const primary = shadow?.querySelector('.tg-btn-primary') as HTMLButtonElement | null;
            const secondary = shadow?.querySelector('.tg-btn-secondary') as HTMLButtonElement | null;
            expect(primary?.textContent).toBe('Keep warning me');
            expect(secondary?.textContent).toBe('Trust this site');

            const domain = shadow?.querySelector('.tg-domain') as HTMLElement | null;
            expect(domain?.textContent).toBe('alpha-site.com');
            expect(domain?.title).toBe('alpha-site.com');
            const css = shadow?.querySelector('style')?.textContent ?? '';
            expect(css).toContain('white-space: nowrap');
            expect(css).not.toContain('word-break: break-all');
            expect(css).not.toContain('overflow-wrap: anywhere');
        } finally {
            capture.restore();
        }
    });

    it('keeps the domain in the allow-list note on one line', async () => {
        const capture = captureClosedShadow();
        try {
            await showPIIConfirmCard({
                domain: 'alpha-site.com',
                fieldType: 'email',
                reason: 'risky',
                message: '',
                siteWSS: 45,
                texts: {
                    title: 'Is this website safe?',
                    dismissLabel: 'Dismiss',
                    bodyPrefix: 'TraceGuard detected personal info (email) on',
                    bodySuffix: 'and this site does not meet our security checks.',
                    confirm: 'Trust this site',
                    notSure: 'Keep warning me',
                    note: 'Trusting this site adds it to your allow list for safety only.',
                    added: 'Added',
                    addedNote: 'alpha-site.com was added to your allow list. It is trusted for safety only.',
                },
            });

            const shadow = capture.root();
            const confirm = shadow?.querySelector('.tg-btn-secondary') as HTMLButtonElement | null;
            confirm?.click();

            const noteDomain = shadow?.querySelector('.tg-domain-note') as HTMLElement | null;
            expect(noteDomain?.textContent).toBe('alpha-site.com');
            expect(noteDomain?.title).toBe('alpha-site.com');
            expect(noteDomain?.parentElement?.textContent)
                .toBe('alpha-site.com was added to your allow list. It is trusted for safety only.');
        } finally {
            capture.restore();
        }
    });
});
