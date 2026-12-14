/*
 * Applies the saved theme before the first paint.
 *
 * This is a classic external script because the extension CSP blocks inline
 * scripts and the HTML is painted before the module bundle runs. `applyInitialTheme`
 * (and next-themes) mirror the saved theme into localStorage, so this can read
 * it synchronously. With no mirror yet, the OS preference is the honest default.
 */
(function () {
    try {
        var saved = localStorage.getItem('theme');
        var dark = saved === 'dark' ||
            ((saved === 'system' || !saved) && window.matchMedia('(prefers-color-scheme: dark)').matches);
        document.documentElement.classList.toggle('dark', dark);
    } catch (error) {
        // localStorage can be unavailable; the media query still picks the OS theme.
    }
})();
