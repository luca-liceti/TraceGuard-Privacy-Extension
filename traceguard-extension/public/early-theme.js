/*
 * Applies the saved theme class before first paint so the startup splash does
 * not flash the operating system theme. Entry HTML loads this as a classic
 * script in <head> because the CSP blocks inline scripts and module scripts
 * are deferred. CRXJS dev mode imports HTML scripts as modules through
 * earlyThemePublicDevPlugin in vite.config.ts, so dev runs this before React
 * mounts instead; src/lib/theme-init.ts repeats the check after load and
 * records failures. Keep the storage key in sync with THEME_STORAGE_KEY there.
 */
(function () {
  var stored = window.localStorage.getItem('theme');
  var prefersDark = typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-color-scheme: dark)').matches;
  var isDark = stored === 'dark' || ((stored === 'system' || stored === null) && prefersDark);
  document.documentElement.classList.toggle('dark', isDark);
})();
