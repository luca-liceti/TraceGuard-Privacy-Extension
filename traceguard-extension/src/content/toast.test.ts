import { afterEach, describe, expect, it, vi } from 'vitest';
import { hideToast, showToast } from './toast';

const TOAST = {
    title: 'Sensitive input detected',
    message: 'This page asks for a password on an unverified site.',
    variant: 'warning' as const,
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

async function show() {
    const capture = captureClosedShadow();
    await showToast(TOAST);
    const host = document.getElementById('traceguard-toast-host');
    const shadow = capture.root();
    capture.restore();
    return { host: host as HTMLElement, shadow: shadow as ShadowRoot };
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

afterEach(() => {
    hideToast();
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.body.innerHTML = '';
    document.head.querySelectorAll('style[data-test]').forEach((node) => node.remove());
});

describe('in-page toast', () => {
    it('renders the message in a closed shadow root', async () => {
        const { host, shadow } = await show();

        expect(host.shadowRoot).toBeNull();
        expect(shadow.textContent).toContain(TOAST.title);
        expect(shadow.textContent).toContain(TOAST.message);
    });

    it('restores protected styles when a page hides or restyles the host', async () => {
        const { host } = await show();

        const pageStyle = document.createElement('style');
        pageStyle.setAttribute('data-test', 'hostile');
        pageStyle.textContent = `
            #traceguard-toast-host {
                display: none !important;
                opacity: 0 !important;
                z-index: 1 !important;
            }
        `;
        document.head.append(pageStyle);

        host.style.setProperty('display', 'none', 'important');
        host.style.setProperty('opacity', '0', 'important');
        await settle();

        expect(host.style.getPropertyValue('display')).toBe('block');
        expect(host.style.getPropertyPriority('display')).toBe('important');
        expect(host.style.getPropertyValue('opacity')).toBe('1');
        expect(host.style.getPropertyValue('z-index')).toBe('2147483647');
        expect(getComputedStyle(host).display).toBe('block');
    });

    it('asks for the top layer when the popover API exists', async () => {
        const showPopover = vi.fn();
        Object.defineProperty(HTMLElement.prototype, 'showPopover', {
            configurable: true,
            value: showPopover,
        });

        try {
            const { host } = await show();
            expect(showPopover).toHaveBeenCalledTimes(1);
            expect(host.getAttribute('popover')).toBe('manual');
        } finally {
            delete (HTMLElement.prototype as { showPopover?: () => void }).showPopover;
        }
    });

    it('dismisses itself after six seconds', async () => {
        vi.useFakeTimers();
        const capture = captureClosedShadow();
        await showToast(TOAST);
        capture.restore();
        expect(document.getElementById('traceguard-toast-host')).not.toBeNull();

        vi.advanceTimersByTime(6000);

        expect(document.getElementById('traceguard-toast-host')).toBeNull();
    });
});
