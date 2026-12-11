import { describe, expect, it } from 'vitest';
import { clearTabBadge, reapplyTabBadge, setToolbarLocked, updateTabBadge } from './badge-icon';

function twoTabs() {
    (chrome.tabs.query as unknown as {
        mockResolvedValue: (value: chrome.tabs.Tab[]) => void;
    }).mockResolvedValue([
        { id: 1 } as chrome.tabs.Tab,
        { id: 2 } as chrome.tabs.Tab,
    ]);
}

describe('toolbar lock state', () => {
    it('marks every open tab with a lock cue, then restores the score badges', async () => {
        twoTabs();
        await chrome.storage.session.set({ cryptoKeyHex: 'unlocked' });

        await updateTabBadge(1, 85);
        await chrome.storage.session.remove('cryptoKeyHex');
        await setToolbarLocked(true);

        expect(chrome.action.setTitle).toHaveBeenLastCalledWith({ title: 'TraceGuard is locked' });
        expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: 'LOCK', tabId: 1 });
        expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: 'LOCK', tabId: 2 });

        await chrome.storage.session.set({ cryptoKeyHex: 'unlocked' });
        await setToolbarLocked(false);

        expect(chrome.action.setTitle).toHaveBeenLastCalledWith({ title: 'TraceGuard' });
        // The analyzed tab gets its score back; the other tab stays empty.
        expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '85', tabId: 1 });
        expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '', tabId: 2 });
    });

    it('keeps the lock cue through a navigation and a page analysis', async () => {
        twoTabs();
        await setToolbarLocked(true);

        // Opening a new page clears the tab badge, and the analysis that
        // follows sets it again. Neither may replace the lock cue.
        await clearTabBadge(1);
        expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: 'LOCK', tabId: 1 });

        await updateTabBadge(1, 90);
        expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: 'LOCK', tabId: 1 });

        await reapplyTabBadge(1);
        expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: 'LOCK', tabId: 1 });
    });
});
