/**
 * Regression test: the popup entry script must mount the app into #root without
 * throwing. The entry runs on import, so the test supplies the root element the
 * popup HTML normally provides, then waits for React to render into it.
 *
 * It also guards the first paint: `state.currentSite` can be a site from the
 * last browser session, so the popup must wait for the worker's active-tab
 * reply instead of showing it.
 */
import { act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { exportKey, generateAesKey } from '@/lib/crypto';
import { writeSiteCacheEntry } from '@/lib/site-cache';
import type { SiteRiskData } from '@/lib/types';

const BREAKDOWN = {
    reputation: 100,
    tracking: 100,
    cookies: 100,
    fingerprinting: 100,
    input: 100,
    policy: 100,
};

const staleSite: SiteRiskData = {
    domain: 'stale.example',
    wss: 50,
    breakdown: BREAKDOWN,
    lastAnalyzed: 1000,
};

let unmount: (() => void) | undefined;

describe('popup entry', () => {
    beforeEach(async () => {
        vi.resetModules();
        document.body.innerHTML = '<div id="root"></div>';
        // A vault exists and is unlocked, so the popup renders instead of
        // sending a first-run user to the dashboard tab and closing.
        await chrome.storage.local.set({
            cryptoSalt: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
            validator: 'validator',
        });
        await chrome.storage.session.set({ cryptoKeyHex: 'deadbeef' });
    });

    afterEach(() => {
        // The entry owns its root. Unmount before the environment is torn down,
        // or a pending storage promise schedules React work with no window.
        unmount?.();
        unmount = undefined;
        document.body.innerHTML = '';
    });

    it('shows the worker\'s active site, never the stored one, on open', async () => {
        const key = await generateAesKey();
        await chrome.storage.session.set({ cryptoKeyHex: await exportKey(key) });
        await writeSiteCacheEntry(staleSite, key);
        await chrome.storage.local.set({
            state: {
                ups: 100,
                sitesAnalyzed: 1,
                trackersDetected: 0,
                piiEventsCount: 0,
                currentSite: staleSite,
            },
        });

        let releaseSync = () => {};
        const syncReply = new Promise((resolve) => {
            releaseSync = () => resolve({
                success: true,
                currentSite: {
                    domain: 'active.example',
                    wss: 88,
                    breakdown: BREAKDOWN,
                    lastAnalyzed: 2000,
                },
            });
        });
        (chrome.runtime.sendMessage as unknown as {
            mockImplementation: (fn: (message: { type?: string }) => Promise<unknown>) => void;
        }).mockImplementation((message) =>
            message?.type === 'SYNC_ACTIVE_SITE' ? syncReply : Promise.resolve({})
        );

        const entry = await import('./main');
        unmount = () => act(() => entry.root?.unmount());
        await waitFor(() => {
            expect(document.getElementById('root')!.childElementCount).toBeGreaterThan(0);
        });
        // The popup asks the worker for the active tab once, because opening
        // it on an already-active tab fires no tab event.
        await waitFor(() => {
            expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ type: 'SYNC_ACTIVE_SITE' });
        });

        // The stored site is from an earlier session. It must not paint while
        // the worker's answer is pending.
        expect(document.body.textContent).not.toContain('stale.example');
        expect(document.body.textContent).toContain('Loading this site');

        await act(async () => { releaseSync(); });

        await waitFor(() => expect(document.body.textContent).toContain('active.example'));
        expect(document.body.textContent).not.toContain('stale.example');

        // A later tab change must replace the mount-time reply. Leaving the
        // reply in front kept the panel on active.example forever.
        const thirdSite: SiteRiskData = {
            domain: 'third.example',
            wss: 77,
            breakdown: BREAKDOWN,
            lastAnalyzed: 3000,
        };
        await act(async () => {
            await writeSiteCacheEntry(thirdSite, key);
            await chrome.storage.local.set({
                state: {
                    ups: 100,
                    sitesAnalyzed: 3,
                    trackersDetected: 0,
                    piiEventsCount: 0,
                    currentSite: thirdSite,
                },
            });
        });

        await waitFor(() => expect(document.body.textContent).toContain('third.example'));
        expect(document.body.textContent).not.toContain('active.example');
    });

    it('shows the cannot-analyze message for a restricted page', async () => {
        // The worker answers with a scheme and no site.
        (chrome.runtime.sendMessage as unknown as {
            mockImplementation: (fn: (message: { type?: string }) => Promise<unknown>) => void;
        }).mockImplementation((message) =>
            message?.type === 'SYNC_ACTIVE_SITE'
                ? Promise.resolve({ success: true, currentSite: undefined, restrictedPage: 'file' })
                : Promise.resolve({})
        );

        const entry = await import('./main');
        unmount = () => act(() => entry.root?.unmount());

        await waitFor(() => {
            expect(document.body.textContent).toContain('TraceGuard cannot analyze this page');
        });
        expect(document.body.textContent).not.toContain('Navigate to a website to see its safety score');
    });

    it('shows the current score and one action that opens its report', async () => {
        const site: SiteRiskData = {
            domain: 'action.example',
            wss: 72,
            breakdown: { ...BREAKDOWN, tracking: 60 },
            lastAnalyzed: 2000,
        };
        (chrome.runtime.sendMessage as unknown as {
            mockImplementation: (fn: (message: { type?: string }) => Promise<unknown>) => void;
        }).mockImplementation((message) =>
            message?.type === 'SYNC_ACTIVE_SITE'
                ? Promise.resolve({ success: true, currentSite: site })
                : Promise.resolve({})
        );
        const close = vi.spyOn(window, 'close').mockImplementation(() => {});

        try {
            const entry = await import('./main');
            unmount = () => act(() => entry.root?.unmount());

            await waitFor(() => expect(document.body.textContent).toContain('action.example'));
            expect(document.body.textContent).toContain('72');
            // The weakest detector explains why the score is not 100.
            expect(document.body.textContent).toContain('Weakest area');
            expect(document.body.textContent).toContain('Tracking 60');

            // The popup has one clear action: the full report lives behind it.
            const textButtons = Array.from(document.querySelectorAll('button'))
                .filter((button) => (button.textContent ?? '').trim().length > 0);
            expect(textButtons).toHaveLength(1);
            expect(textButtons[0].textContent).toContain('Open Dashboard');

            await act(async () => { textButtons[0].click(); });
            expect(chrome.tabs.create).toHaveBeenCalledWith({
                url: 'chrome-extension://test-id/src/dashboard/index.html#/overview?viewSite=action.example',
            });
            expect(close).toHaveBeenCalled();
        } finally {
            close.mockRestore();
        }
    });
});
