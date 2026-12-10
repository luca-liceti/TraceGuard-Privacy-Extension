/**
 * =============================================================================
 * URL SANITIZER - Keeping Links Safe
 * =============================================================================
 *
 * Page-provided links reach the UI as data. Before the UI uses one, it must be
 * a plain http or https URL. Anything else (javascript:, data:, file:, and
 * malformed text) is rejected, because a link is not safe just because the
 * browser accepted it.
 * =============================================================================
 */

/** Returns a safe http(s) URL or null. Never pass page-provided URLs through raw. */
export function sanitizeURL(url: string | null | undefined): string | null {
    if (!url) return null;
    try {
        const parsed = new URL(url);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
    } catch {
        return null;
    }
}
