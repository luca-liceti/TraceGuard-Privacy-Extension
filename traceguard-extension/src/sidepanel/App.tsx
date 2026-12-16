import { Globe, ShieldUser, Lock } from "lucide-react"
import { useAppState, useCurrentSite } from "@/lib/useStorage"
import { useAuth } from "@/components/traceguard/auth-provider"
import { Button } from "@/components/ui/button"
import { useTranslation } from "react-i18next"
import { Toaster } from "@/components/ui/toast"
import { LoadingSpinner } from "@/components/ui/pending"
import { Card, CardContent } from "@/components/ui/card"

import { ScoreRing } from "@/components/sidepanel/score-ring"
import { SiteDetails } from "@/components/sidepanel/site-details"
import { Actions } from "@/components/sidepanel/actions"
import { SummaryCard } from "@/components/sidepanel/summary-card"
import { buildSiteSummaryRequest } from "@/lib/ai/facts"
import { useActiveSiteSync } from "@/hooks/use-active-site-sync"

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
            aria-label={t("Lock Vault")}
            title={t("Lock Vault")}
        >
            <Lock className="h-4 w-4" />
        </Button>
    );
}

function App() {
    const { t } = useTranslation();
    const state = useAppState();
    const { site: currentSite, isLoading: isCurrentSiteLoading } = useCurrentSite();
    const view = useActiveSiteSync(state, currentSite, isCurrentSiteLoading);

    // A cached site is not proof of the active tab. Keep the previous site out
    // of both the summary and the safety card until the worker confirms the
    // tab, or a failed sync resurrects it under the new tab.
    const confirmedSite = !view.isPending && !view.syncFailed && !view.restrictedPage
        ? view.site
        : undefined;

    if (!state) {
        return <div className="p-4 text-foreground bg-background"><LoadingSpinner label={t("Loading TraceGuard...")} /></div>;
    }

    return (
        <div className="flex min-h-screen flex-col bg-background p-4 text-foreground">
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
                {!view.isPending && !view.replyIsAhead && confirmedSite && <SummaryCard request={buildSiteSummaryRequest(confirmedSite)} />}
                {view.isPending ? (
                    <Card>
                        <CardContent className="p-4">
                            <LoadingSpinner label={t("Loading this site...")} className="text-sm text-muted-foreground" />
                        </CardContent>
                    </Card>
                ) : view.syncFailed ? (
                    <Card>
                        <CardContent className="p-4">
                            <div className="flex items-center gap-2">
                                <Globe className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                <h2 className="text-sm font-medium">{t("Website Safety")}</h2>
                            </div>
                            <p className="mt-2 text-sm text-muted-foreground">
                                {t("Could not check this site. Open the dashboard to try again.")}
                            </p>
                        </CardContent>
                    </Card>
                ) : (
                    <SiteDetails
                        currentSite={confirmedSite}
                        restrictedPage={view.restrictedPage}
                    />
                )}
            </div>
            <Actions />
        </div>
    )
}

export default App
