/**
 * Pure helpers for keeping the "current site" view (side panel / popup) in
 * sync with the active tab. Extracted from the background service worker so
 * the race-safe decision logic can be unit-tested without booting the
 * extension's Chrome runtime.
 */
import type { SiteRiskData } from './types';

/**
 * Reduces a SiteRiskData record to the non-sensitive fields that are safe to
 * persist in the plaintext `state` (chrome.storage.local). The full analysis
 * (detectionDetails + enrichedDetails) lives only in the encrypted siteCache.
 */
export function slimSiteData(site: SiteRiskData): SiteRiskData {
    return {
        domain: site.domain,
        wss: site.wss,
        breakdown: site.breakdown,
        lastAnalyzed: site.lastAnalyzed,
    };
}

export interface SyncResolution {
    /** True when `state.currentSite` should be written with `next`. */
    changed: boolean;
    /** The value to write for `state.currentSite` when `changed` is true. */
    next: SiteRiskData | undefined;
}

/**
 * Decides what `state.currentSite` should be after a tab-activation sync.
 *
 * The tab sync reads the (encrypted) siteCache at an arbitrary moment, so a
 * PAGE_ANALYSIS_RESULT for the same tab can land between that read and the
 * state write. Without care, the sync's stale "no cache entry yet" read
 * cleared the site that the analysis had just set, leaving the
 * sidebar/popup stuck in the "you're not on any website" empty state.
 *
 * The rules:
 * - A cached site is only written when it is missing or newer than the view
 *   (never downgrade a fresher analysis for the same domain).
 * - An absent cached entry only clears the view when it currently shows a
 *   DIFFERENT domain. If it already shows this domain, a fresh analysis just
 *   landed after our cache read and must be left alone.
 */
export function resolveSyncCurrentSite(
    domain: string,
    cached: SiteRiskData | undefined,
    current: SiteRiskData | undefined
): SyncResolution {
    if (cached) {
        const slim = slimSiteData(cached);
        // Never downgrade equal-or-newer data already on screen.
        if (current?.domain === slim.domain && Number(current.lastAnalyzed ?? 0) >= Number(slim.lastAnalyzed ?? 0)) {
            return { changed: false, next: undefined };
        }
        return { changed: true, next: slim };
    }

    // No cached analysis yet (fresh visit still being analyzed). Clearing is
    // only correct when the view shows a different site; if it already shows
    // this domain, an analysis write landed after our cache read.
    if (current?.domain === domain) {
        return { changed: false, next: undefined };
    }
    return { changed: true, next: undefined };
}

/**
 * Returns the URL scheme when TraceGuard cannot analyze the page, or undefined
 * for an http(s) page.
 *
 * Browser pages, local files, view-source, and developer tools have no content
 * script, so they have no analysis and no score. The panel uses this to say
 * "cannot analyze this page" instead of "navigate to a website", which reads as
 * if the user had not browsed anywhere.
 */
export function restrictedSchemeOf(url: string | undefined): string | undefined {
    if (!url) return undefined;
    let protocol: string;
    try {
        protocol = new URL(url).protocol;
    } catch {
        return 'invalid';
    }
    if (protocol === 'http:' || protocol === 'https:') return undefined;
    return protocol.replace(/:$/, '') || 'unknown';
}

/** What the popup or side panel should show for the active tab. */
export interface CurrentSiteView {
    /** The site whose details can be shown, or undefined when there is none. */
    site: SiteRiskData | undefined;
    /** True while the entry for the active domain is still being read. */
    isLoading: boolean;
}

/**
 * Decides what a panel shows while the site cache read is in flight.
 *
 * The read is async, so after a tab switch the hook still holds the previous
 * domain's entry for a moment. Rendering it under the new tab's score would
 * describe the wrong site, so the view holds a loading state instead of the
 * stale entry.
 */
export function resolveCurrentSiteView(
    domain: string | undefined,
    loadedDomain: string | null,
    loaded: SiteRiskData | undefined
): CurrentSiteView {
    if (!domain) return { site: undefined, isLoading: false };
    if (loadedDomain !== domain) return { site: undefined, isLoading: true };
    return { site: loaded, isLoading: false };
}
