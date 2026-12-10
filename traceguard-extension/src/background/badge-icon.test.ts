import { describe, expect, it } from 'vitest';
import { setToolbarLocked, updateTabBadge } from './badge-icon';

describe('setToolbarLocked', () => {
    it('marks every open tab with a lock cue, then restores the score badges', async () => {
        (chrome.tabs.query as unknown as {
            mockResolvedValue: (value: chrome.tabs.Tab[]) => void;
        }).mockResolvedValue([
            { id: 1 } as chrome.tabs.Tab,
            { id: 2 } as chrome.tabs.Tab,
        ]);

        await updateTabBadge(1, 85);
        await setToolbarLocked(true);

        expect(chrome.action.setTitle).toHaveBeenLastCalledWith({ title: 'TraceGuard is locked' });
        expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: 'LOCK', tabId: 1 });
        expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: 'LOCK', tabId: 2 });

        await setToolbarLocked(false);

        expect(chrome.action.setTitle).toHaveBeenLastCalledWith({ title: 'TraceGuard' });
        // The analyzed tab gets its score back; the other tab stays empty.
        expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '85', tabId: 1 });
        expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '', tabId: 2 });
    });
});
