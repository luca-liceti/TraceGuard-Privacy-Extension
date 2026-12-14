import { describe, expect, it } from 'vitest';
import { clearTabBadge, reapplyTabBadge, setToolbarLocked, updateTabBadge } from './badge-icon';

const DEFAULT_ICON = {
    16: 'src/assets/icons/icon-16.png',
    48: 'src/assets/icons/icon-48.png',
    128: 'src/assets/icons/icon-128.png',
};
const LOCKED_ICON = {
    16: 'src/assets/icons/lock-16.png',
    48: 'src/assets/icons/lock-48.png',
    128: 'src/assets/icons/lock-128.png',
};

function twoTabs() {
    (chrome.tabs.query as unknown as {
        mockResolvedValue: (value: chrome.tabs.Tab[]) => void;
    }).mockResolvedValue([
        { id: 1 } as chrome.tabs.Tab,
        { id: 2 } as chrome.tabs.Tab,
    ]);
}

describe('toolbar lock state', () => {
    it('swaps the icon to a lock and restores the score badges', async () => {
        twoTabs();
        await chrome.storage.session.set({ cryptoKeyHex: 'unlocked' });

        await updateTabBadge(1, 85);
        await chrome.storage.session.remove('cryptoKeyHex');
        await setToolbarLocked(true);

        expect(chrome.action.setTitle).toHaveBeenLastCalledWith({ title: 'TraceGuard is locked' });
        expect(chrome.action.setIcon).toHaveBeenCalledWith({ path: LOCKED_ICON });
        expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '', tabId: 1 });
        expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '', tabId: 2 });

        await chrome.storage.session.set({ cryptoKeyHex: 'unlocked' });
        await setToolbarLocked(false);

        expect(chrome.action.setTitle).toHaveBeenLastCalledWith({ title: 'TraceGuard' });
        expect(chrome.action.setIcon).toHaveBeenLastCalledWith({ path: DEFAULT_ICON });
        // The analyzed tab gets its score back; the other tab stays empty.
        expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '85', tabId: 1 });
        expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '', tabId: 2 });
    });

    it('keeps the locked icon through a navigation and a page analysis', async () => {
        twoTabs();
        await setToolbarLocked(true);

        // Opening a new page clears the tab badge, and the analysis that
        // follows sets it again. Neither may replace the locked icon.
        await clearTabBadge(1);
        expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '', tabId: 1 });

        await updateTabBadge(1, 90);
        expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '', tabId: 1 });

        await reapplyTabBadge(1);
        expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '', tabId: 1 });
        expect(chrome.action.setIcon).toHaveBeenCalledTimes(1);
        expect(chrome.action.setIcon).toHaveBeenCalledWith({ path: LOCKED_ICON });
    });
});
