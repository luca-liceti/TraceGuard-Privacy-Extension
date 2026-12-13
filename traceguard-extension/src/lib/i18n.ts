import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import { resources } from './translations';
import { logEvent } from './diagnostics';

// We will use chrome.storage.local to persist the selected language across all extension views,
// and localStorage as a synchronous fallback during initial load so the UI doesn't flicker.
const LANGUAGE_KEY = 'traceguard-language';

const savedLanguage = (typeof localStorage !== 'undefined' ? localStorage.getItem(LANGUAGE_KEY) : null) || 'en';

const i18nReady = i18n
  .use(initReactI18next)
  .init({
    resources,
    lng: savedLanguage,
    fallbackLng: 'en',
    keySeparator: false, // Allows using natural language with periods like "Language changed successfully."
    nsSeparator: false,
    interpolation: {
      escapeValue: false, // not needed for react as it escapes already
    }
  });

// The original bound method, before the write-through wrapper below. Storage
// events use it so applying a stored language does not write the same value
// back and trigger the listener again.
const originalChangeLanguage = i18n.changeLanguage.bind(i18n);

// Setup synchronization between different extension views (popup, sidepanel, dashboard)
if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
  // Listen for changes from other views. The value came from storage, so apply
  // it without writing it back.
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes[LANGUAGE_KEY]) {
      const newLang = changes[LANGUAGE_KEY].newValue as string | undefined;
      if (newLang && newLang !== i18n.language) {
        if (typeof localStorage !== 'undefined') localStorage.setItem(LANGUAGE_KEY, newLang);
        void originalChangeLanguage(newLang);
      }
    }
  });
}

// Keep the document's language tag in step with the selected language. The
// extension pages ship `<html lang="en">`, so without this a screen reader
// reads Spanish, French, or German text with an English voice, and the browser
// cannot pick the right hyphenation or font fallback. This covers every path
// that changes the language, because they all go through i18next.
function applyDocumentLanguage(lng: string) {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = lng;
  }
}

i18n.on('languageChanged', applyDocumentLanguage);
applyDocumentLanguage(savedLanguage);

// Intercept changeLanguage to also write to chrome.storage
i18n.changeLanguage = async (lng: string, ...args) => {
  if (typeof localStorage !== 'undefined') localStorage.setItem(LANGUAGE_KEY, lng);
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    await chrome.storage.local.set({ [LANGUAGE_KEY]: lng });
  }
  return originalChangeLanguage(lng, ...args);
};

/**
 * Resolves after the language saved in chrome.storage has been applied. A
 * worker can await this before it renders localized OS text. A read or change
 * failure keeps the current language, which is English on a fresh worker.
 */
export const languageReady: Promise<void> = i18nReady.then(
  () => new Promise<void>((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
      resolve();
      return;
    }
    try {
      chrome.storage.local.get(LANGUAGE_KEY, (result) => {
        const saved = result[LANGUAGE_KEY] as string | undefined;
        if (!saved || saved === i18n.language) {
          resolve();
          return;
        }
        if (typeof localStorage !== 'undefined') localStorage.setItem(LANGUAGE_KEY, saved);
        originalChangeLanguage(saved).then(
          () => resolve(),
          (error) => {
            logEvent('ui', 'warn', 'language_load_failed', 'Could not apply the saved language', { error: String(error) });
            resolve();
          },
        );
      });
    } catch (error) {
      logEvent('ui', 'warn', 'language_load_failed', 'Could not read the saved language', { error: String(error) });
      resolve();
    }
  }),
  (error) => {
    logEvent('ui', 'warn', 'language_init_failed', 'Could not start the translation layer', { error: String(error) });
  },
);

export default i18n;
