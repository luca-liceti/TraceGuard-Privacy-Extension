/**
 * Regression test: after the active tab changes, the panel must not show the
 * previous site's details under the new site's score. The site entry is read
 * from encrypted storage after the plaintext state updates, so the hook needs
 * an explicit loading state and a domain check on the entry it holds.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { exportKey, generateAesKey } from './crypto';
import { writeSiteCacheEntry } from './site-cache';
import { useCurrentSite } from './useStorage';
import type { SiteRiskData } from './types';

const BREAKDOWN = {
    reputation: 100,
    tracking: 100,
    cookies: 100,
    fingerprinting: 100,
    input: 100,
    policy: 100,
};

function site(domain: string): SiteRiskData {
    return { domain, wss: 80, breakdown: BREAKDOWN, lastAnalyzed: 1000 };
}

async function showActiveSite(domain: string) {
    await chrome.storage.local.set({
        state: {
            ups: 100,
            sitesAnalyzed: 1,
            trackersDetected: 0,
            piiEventsCount: 0,
            currentSite: site(domain),
        },
    });
}

describe('useCurrentSite', () => {
    it('never shows the previous site while the new site is being read', async () => {
        const key = await generateAesKey();
        const keyHex = await exportKey(key);
        await chrome.storage.session.set({ cryptoKeyHex: keyHex });
        await writeSiteCacheEntry(site('first.example'), key);
        await showActiveSite('first.example');

        const { result } = renderHook(() => useCurrentSite());
        await waitFor(() => expect(result.current.site?.domain).toBe('first.example'));
        expect(result.current.isLoading).toBe(false);

        // Hold the next cache read open, so the moment between the domain
        // change and the new entry landing is observable.
        let releaseSessionKey = () => {};
        const sessionKeyGate = new Promise<{ cryptoKeyHex: string }>((resolve) => {
            releaseSessionKey = () => resolve({ cryptoKeyHex: keyHex });
        });
        (chrome.storage.session.get as unknown as {
            mockReturnValueOnce: (value: Promise<{ cryptoKeyHex: string }>) => void;
        }).mockReturnValueOnce(sessionKeyGate);

        await act(async () => {
            await showActiveSite('second.example');
        });

        // The new domain's entry is still being read. Showing the first
        // site's details here is the defect this test guards.
        expect(result.current.site).toBeUndefined();
        expect(result.current.isLoading).toBe(true);

        await act(async () => {
            await writeSiteCacheEntry(site('second.example'), key);
            releaseSessionKey();
        });

        await waitFor(() => expect(result.current.site?.domain).toBe('second.example'));
        expect(result.current.isLoading).toBe(false);
    });
});
