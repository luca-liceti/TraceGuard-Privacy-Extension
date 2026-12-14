/**
 * Dev-only matcher for the request CRXJS makes for the public theme boot file.
 *
 * CRXJS turns every page script into a module import, so it asks the dev server
 * for `/theme-boot.js?import`. Vite refuses to import a public file, so the dev
 * middleware must answer this exact request itself. Kept here, away from
 * `vite.config.ts`, so the match can be tested without a running server.
 */
export function isThemeBootImport(url: string | undefined, method = 'GET'): boolean {
    if (method !== 'GET' || !url) return false
    try {
        const parsed = new URL(url, 'http://localhost')
        return parsed.pathname === '/theme-boot.js' && parsed.searchParams.has('import')
    } catch {
        return false
    }
}
