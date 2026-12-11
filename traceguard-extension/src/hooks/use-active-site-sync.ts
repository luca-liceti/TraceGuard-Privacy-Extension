import { useEffect, useRef, useState } from "react";
import { logEvent } from "@/lib/diagnostics";
import type { AppState, SiteRiskData } from "@/lib/types";

/** The worker's answer to the mount-time active-site sync. */
type SiteSyncState =
    | { status: "pending" }
    | { status: "done"; site: SiteRiskData | undefined; restrictedPage?: string }
    | { status: "failed" };

export interface ActiveSiteView {
    /** The site to show, after the mount reply and later state are reconciled. */
    site: SiteRiskData | undefined;
    /** Scheme of the active page when TraceGuard cannot read it. */
    restrictedPage: string | undefined;
    /** True while the site read or the mount sync is still in flight. */
    isPending: boolean;
    /** True when the worker did not answer the mount sync. */
    syncFailed: boolean;
    /** True while the mount reply is the newer source of the view. */
    replyIsAhead: boolean;
}

/**
 * Asks the worker for the active tab once, then keeps the view on whichever
 * source is newer.
 *
 * A side panel restored with its window and a popup opened on an already-active
 * tab receive no tab event, so the mount reply is the only way to learn the
 * site under them. `state.currentSite` may come from the last browser session,
 * so the reply leads until `state` changes. After that change the reply must
 * stop leading, or a later tab switch never replaces it.
 */
export function useActiveSiteSync(
    state: AppState | null,
    currentSite: SiteRiskData | undefined,
    isCurrentSiteLoading: boolean
): ActiveSiteView {
    const [sync, setSync] = useState<SiteSyncState>({ status: "pending" });
    const [replyState, setReplyState] = useState<{ domain: string | null; restricted: string | null } | null>(null);
    const requestedSync = useRef(false);

    useEffect(() => {
        if (!state || requestedSync.current) return;
        requestedSync.current = true;
        const snapshot = {
            domain: state.currentSite?.domain ?? null,
            restricted: state.restrictedPage ?? null,
        };
        chrome.runtime.sendMessage({ type: "SYNC_ACTIVE_SITE" })
            .then((response: { success?: boolean; currentSite?: SiteRiskData; restrictedPage?: string } | undefined) => {
                if (response?.success) {
                    setReplyState(snapshot);
                    setSync({ status: "done", site: response.currentSite, restrictedPage: response.restrictedPage });
                } else {
                    setSync({ status: "failed" });
                }
            })
            .catch((error) => {
                logEvent("ui", "warn", "active_site_sync_failed", "Could not ask the worker to sync the active site", { error: String(error) });
                setSync({ status: "failed" });
            });
    }, [state]);

    const storedDomain = state?.currentSite?.domain;
    // Compare the reply with the state it was sent for. Reading a ref during
    // render would make this depend on a mutable value instead of the render.
    const stateMovedAfterReply = replyState !== null
        && ((storedDomain ?? null) !== replyState.domain
            || (state?.restrictedPage ?? null) !== replyState.restricted);
    const replySite = sync.status === "done" ? sync.site : undefined;
    const replyRestrictedPage = sync.status === "done" ? sync.restrictedPage : undefined;
    const replyIsAhead = sync.status === "done"
        && !stateMovedAfterReply
        && ((replySite?.domain ?? null) !== (storedDomain ?? null)
            || (replyRestrictedPage ?? null) !== (state?.restrictedPage ?? null));

    return {
        site: replyIsAhead ? replySite : currentSite,
        restrictedPage: replyIsAhead ? replyRestrictedPage : state?.restrictedPage,
        isPending: sync.status === "pending" || isCurrentSiteLoading,
        syncFailed: sync.status === "failed",
        replyIsAhead,
    };
}
