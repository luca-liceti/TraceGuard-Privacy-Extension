/**
 * One-time settings suggestions.
 *
 * Users learn which optional settings exist when the extension can show that a
 * setting would help right now, and once after setup. Each suggestion is
 * written to the in-app notification list once and never repeated. The flags
 * are plaintext ids with no browsing data.
 *
 * Classification: the welcome notification is Context. It names the optional
 * features that exist and opens Settings, without a claim on browsing. The
 * benefit-triggered notifications are Persuasion aimed at one settings choice:
 * they appear once when the extension can show the setting would help, name
 * the setting and what it does, and deep-link to the Privacy tab where the
 * choice is made.
 */
import i18n from './i18n';
import { logEvent } from './diagnostics';
import { storage } from './storage';

export type SettingSuggestionId = 'welcome' | 'liveRatingLookup' | 'localPolicyReports';

export interface SettingSuggestion {
    id: SettingSuggestionId;
    title: string;
    message: string;
    titleKey: string;
    messageKey: string;
    actionUrl: string;
}

const STORAGE_KEY = 'settingSuggestionsShown';

// The cloud lookup prompt shipped before this module and kept its own flag.
// Honour it so an upgrade never shows that notification a second time.
const LEGACY_KEYS: Partial<Record<SettingSuggestionId, string>> = {
    liveRatingLookup: 'cloudTosdrPrompted',
};

export const SETTING_SUGGESTIONS: Record<SettingSuggestionId, SettingSuggestion> = {
    welcome: {
        id: 'welcome',
        title: i18n.t('Choose the settings you want'),
        message: i18n.t('TraceGuard works with the defaults. Open Settings to turn on optional features you want, like Live Rating Lookup, domain age lookup, or Local AI Summaries.'),
        titleKey: 'Choose the settings you want',
        messageKey: 'TraceGuard works with the defaults. Open Settings to turn on optional features you want, like Live Rating Lookup, domain age lookup, or Local AI Summaries.',
        actionUrl: '/overview?openSettings=privacy',
    },
    liveRatingLookup: {
        id: 'liveRatingLookup',
        title: i18n.t('Live Rating Lookup is off'),
        message: i18n.t('Turn it on to fetch a current rating from tosdr.org when our local data is missing or old. Sends the domain of the site you visit.'),
        titleKey: 'Live Rating Lookup is off',
        messageKey: 'Turn it on to fetch a current rating from tosdr.org when our local data is missing or old. Sends the domain of the site you visit.',
        actionUrl: '/overview?openSettings=privacy',
    },
    localPolicyReports: {
        id: 'localPolicyReports',
        title: i18n.t('Local Policy Reports is off'),
        message: i18n.t('This site has an unrated privacy policy. Turn on Local Policy Reports to check it with a 9B+ Ollama model on this device. Fetches policy pages; a fallback tab may use your session.'),
        titleKey: 'Local Policy Reports is off',
        messageKey: 'This site has an unrated privacy policy. Turn on Local Policy Reports to check it with a 9B+ Ollama model on this device. Fetches policy pages; a fallback tab may use your session.',
        actionUrl: '/overview?openSettings=privacy',
    },
};

function readShown(raw: unknown): string[] {
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : [];
}

// One queue owns the read-modify-write of the flags and the notification list
// from this context, so two suggestions that land together cannot drop each
// other's id or notification.
let pending: Promise<void> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = pending.then(task, task);
    pending = result.then(() => undefined, () => undefined);
    return result;
}

/** Records that the user already knows about this setting. */
export function markSettingSuggestionSeen(id: SettingSuggestionId): Promise<void> {
    return enqueue(async () => {
        const stored = await chrome.storage.local.get(STORAGE_KEY);
        const shown = readShown(stored[STORAGE_KEY]);
        if (shown.includes(id)) return;
        await chrome.storage.local.set({ [STORAGE_KEY]: [...shown, id] });
    });
}

/**
 * Adds the suggestion as an info notification the first time it applies.
 * Returns true when a notification was written.
 */
export function showSettingSuggestionOnce(
    suggestion: SettingSuggestion,
    key?: CryptoKey | null,
): Promise<boolean> {
    return enqueue(async () => {
        const legacyKey = LEGACY_KEYS[suggestion.id];
        const keys = legacyKey ? [STORAGE_KEY, legacyKey] : [STORAGE_KEY];
        const stored = await chrome.storage.local.get(keys);
        const shown = readShown(stored[STORAGE_KEY]);
        if (shown.includes(suggestion.id) || (legacyKey && stored[legacyKey])) return false;

        const vaultKey = key === undefined ? await storage.getVaultKey() : key;
        const notificationId = await storage.addNotification({
            type: 'info',
            title: suggestion.title,
            message: suggestion.message,
            titleKey: suggestion.titleKey,
            messageKey: suggestion.messageKey,
            severity: 'info',
            actionUrl: suggestion.actionUrl,
        }, vaultKey);
        if (!notificationId) return false;

        await chrome.storage.local.set({
            [STORAGE_KEY]: [...shown, suggestion.id],
            ...(legacyKey ? { [legacyKey]: true } : {}),
        });
        logEvent('storage', 'debug', 'setting_suggestion_shown', 'A settings suggestion was added to the notification list', {
            suggestion: suggestion.id,
        });
        return true;
    });
}
