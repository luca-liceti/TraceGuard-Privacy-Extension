import { useEffect, useRef, useState } from "react"
import { ShieldUser, Lock } from "lucide-react"
import { useAppState, useCurrentSite } from "@/lib/useStorage"
import { useAuth } from "@/components/traceguard/auth-provider"
import { Button } from "@/components/ui/button"
import { useTranslation } from "react-i18next"
import { Toaster } from "@/components/ui/toast"
import { LoadingSpinner } from "@/components/ui/pending"
import { Card, CardContent } from "@/components/ui/card"
import { logEvent } from "@/lib/diagnostics"
import type { SiteRiskData } from "@/lib/types"
import { cn } from "@/lib/utils"

import { ScoreRing } from "@/components/sidepanel/score-ring"
import { SiteDetails } from "@/components/sidepanel/site-details"
import { Actions } from "@/components/sidepanel/actions"
import { SummaryCard } from "@/components/sidepanel/summary-card"
import { buildSiteSummaryRequest } from "@/lib/ai/facts"

/**
 * Small helper component for the header lock status. Children only render
 * while the vault is unlocked (AuthProvider shows the full-screen lock form
 * otherwise), so this is always the lock action.
 */
function HeaderAuthStatus({ t }: { t: any }) {
    const { lock } = useAuth();

    return (
        <Button 
            variant="ghost" 
            size="icon" 
            className="h-8 w-8 text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
            onClick={() => lock()}
            title={t("Lock Vault")}
        >
            <Lock className="h-4 w-4" />
        </Button>
    );
}

/** The worker's answer to the mount-time active-site sync. */
type SiteSyncState =
    | { status: 'pending' }
    | { status: 'done'; site: SiteRiskData | undefined; restrictedPage?: string }
    | { status: 'failed' };

interface AppProps {
    /**
     * The browser clamps an action popup to 800x600, and `min-h-screen` (100vh)
     * inside a popup is measured against the popup itself - so the content can
     * grow past the clamp and push the footer off screen. The popup therefore
     * needs a definite height with its own scroll region. The side panel is a
     * real viewport, where `min-h-screen` behaves as intended.
     */
    variant?: 'sidepanel' | 'popup';
}

function App({ variant = 'sidepanel' }: AppProps) {
    const { t } = useTranslation();
    const state = useAppState();
    const { site: currentSite, isLoading: isCurrentSiteLoading } = useCurrentSite();
    const [sync, setSync] = useState<SiteSyncState>({ status: 'pending' });
    const replyState = useRef<{ domain: string | null; restricted: string | null } | null>(null);
    const requestedSync = useRef(false);
    const isPopup = variant === 'popup';

    // A side panel restored with its window, and a popup opened on a tab that
    // was already active, receive no tab event for the site under them. Ask the
    // worker for the active tab once, so the first paint names the right site.
    //
    // The stored `state.currentSite` can be a site from the last browser
    // session. Until the reply says which site is active, show neither one.
    //
    // Wait for the stored state before asking: the reply is compared with the
    // site that was on screen when the request went out.
    useEffect(() => {
        if (!state || requestedSync.current) return;
        requestedSync.current = true;
        const snapshot = {
            domain: state.currentSite?.domain ?? null,
            restricted: state.restrictedPage ?? null,
        };
        chrome.runtime.sendMessage({ type: 'SYNC_ACTIVE_SITE' })
            .then((response: { success?: boolean; currentSite?: SiteRiskData; restrictedPage?: string } | undefined) => {
                if (response?.success) {
                    replyState.current = snapshot;
                    setSync({ status: 'done', site: response.currentSite, restrictedPage: response.restrictedPage });
                } else {
                    setSync({ status: 'failed' });
                }
            })
            .catch((error) => {
                logEvent('ui', 'warn', 'active_site_sync_failed', 'Could not ask the worker to sync the active site', { error: String(error) });
                setSync({ status: 'failed' });
            });
    }, [state]);


    if (!state) {
        return <div className="p-4 text-foreground bg-background"><LoadingSpinner label={t("Loading TraceGuard...")} /></div>;
    }

    // The reply is the worker's read of the active tab. Until `state` carries
    // that site, show the reply itself, never the stored site it replaced.
    const storedDomain = state.currentSite?.domain;
    // Once the stored state changes after the reply, the reply must stop
    // leading the view. The change is either the catch-up write or a later
    // navigation, and both describe the tab better than the mount-time answer.
    // Deriving this during render avoids one frame of the old reply.
    const stateMovedAfterReply = replyState.current !== null
        && ((storedDomain ?? null) !== replyState.current.domain
            || (state.restrictedPage ?? null) !== replyState.current.restricted);
    const replySite = sync.status === 'done' ? sync.site : undefined;
    const replyRestrictedPage = sync.status === 'done' ? sync.restrictedPage : undefined;
    const replyIsAhead = sync.status === 'done'
        && !stateMovedAfterReply
        && ((replySite?.domain ?? null) !== (storedDomain ?? null)
            || (replyRestrictedPage ?? null) !== (state.restrictedPage ?? null));
    const displaySite = replyIsAhead ? replySite : currentSite;
    const displayRestrictedPage = replyIsAhead ? replyRestrictedPage : state.restrictedPage;
    const isSitePending = sync.status === 'pending' || isCurrentSiteLoading;

    return (
        <div className={cn(
            "bg-background text-foreground p-4 flex flex-col",
            isPopup ? "h-full overflow-hidden" : "min-h-screen"
        )}>
                <Toaster />
                {/* Header */}
                <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-1">
                        <ShieldUser className="size-6 text-foreground shrink-0" />
                        <span className="truncate font-semibold text-lg text-foreground">
                            TraceGuard
                        </span>
                    </div>
                    
                    <HeaderAuthStatus t={t} />
                </div>

                <div className="space-y-3 flex-1 min-h-0 overflow-y-auto">
                    <ScoreRing ups={state.ups} />
                    {!isSitePending && !replyIsAhead && currentSite && <SummaryCard request={buildSiteSummaryRequest(currentSite)} />}
                    {isSitePending ? (
                        <Card>
                            <CardContent className="p-4">
                                <LoadingSpinner label={t("Loading this site...")} className="text-sm text-muted-foreground" />
                            </CardContent>
                        </Card>
                    ) : (
                        <SiteDetails
                            currentSite={displaySite}
                            restrictedPage={displayRestrictedPage}
                            variant={isPopup ? 'popup' : 'sidepanel'}
                        />
                    )}
                </div>
                <Actions />
            </div>
    )
}

export default App
