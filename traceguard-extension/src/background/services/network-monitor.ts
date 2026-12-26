/**
 * =============================================================================
 * NETWORK MONITOR, Observes web requests to detect stopped trackers & headers
 * =============================================================================
 *
 * WHAT THIS FILE DOES:
 * Uses chrome.webRequest to observe all network activity per tab.
 * - Records every attempted request (onBeforeRequest)
 * - Detects which requests the browser or another extension stopped (onErrorOccurred)
 * - Captures Set-Cookie and security headers (onHeadersReceived)
 * - Does NOT block anything (observational only)
 * =============================================================================
 */

import { NetworkRequestDetail } from '../../lib/types';
import { isLocalUrl } from '../../lib/utils';
import { isTrackerDomain, lookupTrackerDomain, getDisconnectEntity } from './database-loader';
import { parseSetCookie, SetCookieRecord } from '../../lib/set-cookie';

/** What callers receive. Full request URLs never leave this module. */
export interface NetworkSnapshot {
    url: string; // The URL of the main frame
    requests: Record<string, NetworkRequestDetail>; // Opaque key -> Detail
    responseHeaders: { name: string; value: string }[];
    setCookies: SetCookieRecord[];
}

interface TabNetworkData extends NetworkSnapshot {
    /**
     * Ephemeral lookup for onErrorOccurred: full URL -> opaque request key.
     * This map exists only in memory, is never returned, and is discarded on
     * navigation or tab close. It is what lets us update a request's status
     * without ever keying the stored data by its path, query, or fragment.
     */
    requestKeys: Record<string, string>;
    nextRequestId: number;
}

// Stores network data per tab
const tabData = new Map<number, TabNetworkData>();

// A page can return a Set-Cookie header on every request. Cap the snapshot so
// a hostile page cannot grow this list far beyond the request cap.
const MAX_SET_COOKIES_PER_TAB = 500;

// Mirror of the user's "Enabled" master toggle. When disabled, the monitor
// observes nothing: no requests, cookies, or headers are recorded.
let monitorEnabled = true;

/**
 * Turns the network monitor on/off. Called from the background worker whenever
 * the user toggles the extension's master switch.
 */
export function setNetworkMonitorEnabled(enabled: boolean): void {
    monitorEnabled = enabled;
}

/**
 * Initializes the network monitor listeners.
 */
export function initNetworkMonitor() {
    // 1. Log every attempted request
    chrome.webRequest.onBeforeRequest.addListener(
        (details): undefined => {
            if (!monitorEnabled) return; // Paused, observe nothing
            if (details.tabId < 0) return; // Ignore background requests
            
            // Initialize tab data on main_frame navigation
            if (details.type === 'main_frame') {
                if (isLocalUrl(details.url)) {
                    tabData.delete(details.tabId);
                    return; // Ignore local sites completely
                }

                tabData.set(details.tabId, {
                    url: details.url,
                    requests: {},
                    responseHeaders: [],
                    setCookies: [],
                    requestKeys: {},
                    nextRequestId: 0
                });
                return;
            }

            const data = tabData.get(details.tabId);
            if (!data) return;

            try {
                if (isLocalUrl(details.url)) return;

                // Hard cap: stop recording once we hit 2,000 requests per tab.
                // This prevents memory exhaustion from malicious pages that trigger
                // unlimited unique fetch requests.
                if (Object.keys(data.requests).length >= 2000) return;

                const reqUrl = new URL(details.url);
                const mainUrl = new URL(data.url);
                const isThirdParty = reqUrl.hostname !== mainUrl.hostname && !reqUrl.hostname.endsWith('.' + mainUrl.hostname);

                // Store under an opaque key. The full URL lives only in the
                // ephemeral requestKeys map so onErrorOccurred can find this
                // entry; the entry itself keeps the origin only.
                let requestKey = data.requestKeys[details.url];
                if (!requestKey) {
                    requestKey = `r${data.nextRequestId++}`;
                    data.requestKeys[details.url] = requestKey;
                    data.requests[requestKey] = {
                        url: reqUrl.origin, // Origin only, never store the request path
                        domain: reqUrl.hostname,
                        resourceType: details.type,
                        organization: null, // Populated during enrichment
                        isTracker: false,   // Populated during enrichment
                        isThirdParty,
                        status: 'completed', // Defaults to completed, updated by onErrorOccurred
                        blockedReason: null,
                        timestamp: details.timeStamp
                    };
                } else {
                    const existing = data.requests[requestKey];
                    if (existing) {
                        existing.status = 'completed';
                        existing.blockedReason = null;
                        existing.timestamp = details.timeStamp;
                    }
                }
            } catch {
                // Invalid URL, ignore
            }
        },
        { urls: ['*://*/*'] }
    );

    // 2. Detect requests the browser or another extension stopped. TraceGuard
    //    holds no blocking permission, so it can never be the one that did this.
    chrome.webRequest.onErrorOccurred.addListener(
        (details) => {
            if (!monitorEnabled) return;
            if (details.tabId < 0) return;
            const data = tabData.get(details.tabId);
            if (!data) return;

            const requestKey = data.requestKeys[details.url];
            const req = requestKey ? data.requests[requestKey] : undefined;
            if (req) {
                req.status = details.error === 'net::ERR_BLOCKED_BY_CLIENT' ? 'blockedByBrowser' : 'failed';
                req.blockedReason = details.error;
            }
        },
        { urls: ['*://*/*'] }
    );

    // 3. Capture response headers (security headers + Set-Cookie)
    chrome.webRequest.onHeadersReceived.addListener(
        (details): undefined => {
            if (!monitorEnabled) return;
            if (details.tabId < 0) return;
            const data = tabData.get(details.tabId);
            if (!data) return;

            // Only capture security headers for the main document
            if (details.type === 'main_frame' && details.responseHeaders) {
                data.responseHeaders = details.responseHeaders.map(h => ({
                    name: h.name.toLowerCase(),
                    value: h.value || ''
                }));
            }

            // Capture Set-Cookie headers from ANY request. The header carries the
            // full cookie metadata (name, domain, HttpOnly/Secure/SameSite flags,
            // expiry), so no `cookies` permission is needed.
            if (details.responseHeaders) {
                for (const header of details.responseHeaders) {
                    if (header.name.toLowerCase() === 'set-cookie' && header.value) {
                        try {
                            const reqUrl = new URL(details.url);
                            const parsed = parseSetCookie(header.value, reqUrl.hostname);
                            if (parsed && data.setCookies.length < MAX_SET_COOKIES_PER_TAB) data.setCookies.push(parsed);
                        } catch {
                            // Ignore invalid URLs/headers
                        }
                    }
                }
            }
        },
        { urls: ['*://*/*'] },
        ['responseHeaders', 'extraHeaders'] // extraHeaders required for Set-Cookie in MV3
    );

    // Clean up when tab is closed
    chrome.tabs.onRemoved.addListener((tabId) => {
        tabData.delete(tabId);
    });
}

/**
 * Retrieves the collected network data for a tab, and cleans it up.
 * Call this when page analysis is complete.
 */
export async function getAndClearNetworkData(tabId: number): Promise<NetworkSnapshot | null> {
    if (!monitorEnabled) return null;
    const data = tabData.get(tabId);
    if (!data) return null;
    
    // Quick enrichment of the network requests using our databases.
    // Parallelize: the database getters are memoized, so awaiting them serially
    // in a 2,000-request loop added up to thousands of sequential microtasks.
    await Promise.all(Object.values(data.requests).map(async (req) => {
        // A first-party request is never a tracker, even when a list names the
        // site's own domain (tracker-radar includes many site entries). This
        // matches enrichTrackers, which drops same-party requests, and keeps
        // the tracker count in the network summary consistent with the table.
        req.isTracker = req.isThirdParty && await isTrackerDomain(req.domain);
        const radar = await lookupTrackerDomain(req.domain);
        const disconnectEntity = await getDisconnectEntity(req.domain);
        req.organization = radar?.owner || radar?.displayName || disconnectEntity || null;
    }));
    
    // We don't delete it immediately in case multiple analysis events fire,
    // but the next main_frame navigation will reset it. Return only the
    // publishable fields: the ephemeral URL lookup must not leave this module.
    return {
        url: data.url,
        requests: data.requests,
        responseHeaders: data.responseHeaders,
        setCookies: data.setCookies,
    };
}
