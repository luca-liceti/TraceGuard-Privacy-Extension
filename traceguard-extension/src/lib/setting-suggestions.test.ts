import { describe, expect, it } from 'vitest';
import { SETTING_SUGGESTIONS, markSettingSuggestionSeen, showSettingSuggestionOnce } from './setting-suggestions';
import { storage } from './storage';

describe('setting suggestions', () => {
    it('adds the welcome notification once with a Settings deep link', async () => {
        expect(await showSettingSuggestionOnce(SETTING_SUGGESTIONS.welcome)).toBe(true);

        const notifications = await storage.getNotifications();
        expect(notifications).toHaveLength(1);
        expect(notifications[0]).toMatchObject({
            type: 'info',
            severity: 'info',
            title: 'Choose the settings you want',
            titleKey: 'Choose the settings you want',
            messageKey: expect.stringContaining('optional features'),
            actionUrl: '/overview?openSettings=privacy',
            read: false,
        });

        expect(await showSettingSuggestionOnce(SETTING_SUGGESTIONS.welcome)).toBe(false);
        expect(await storage.getNotifications()).toHaveLength(1);
    });

    it('keeps the legacy Live Rating Lookup prompt from showing again', async () => {
        await chrome.storage.local.set({ cloudTosdrPrompted: true });

        expect(await showSettingSuggestionOnce(SETTING_SUGGESTIONS.liveRatingLookup)).toBe(false);
        expect(await storage.getNotifications()).toHaveLength(0);
    });

    it('does not suggest a setting the user already turned on', async () => {
        await markSettingSuggestionSeen('localPolicyReports');

        expect(await showSettingSuggestionOnce(SETTING_SUGGESTIONS.localPolicyReports)).toBe(false);
        expect(await storage.getNotifications()).toHaveLength(0);
    });

    it('keeps both notifications and flags when two suggestions land together', async () => {
        const results = await Promise.all([
            showSettingSuggestionOnce(SETTING_SUGGESTIONS.welcome),
            showSettingSuggestionOnce(SETTING_SUGGESTIONS.localPolicyReports),
        ]);

        expect(results).toEqual([true, true]);
        const stored = await chrome.storage.local.get('settingSuggestionsShown');
        expect(stored.settingSuggestionsShown).toEqual(expect.arrayContaining(['welcome', 'localPolicyReports']));
        expect(await storage.getNotifications()).toHaveLength(2);
    });
});
