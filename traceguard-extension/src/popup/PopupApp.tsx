import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Globe, LayoutGrid, Lock, ShieldUser } from "lucide-react";
import { useAppState, useCurrentSite, useLocalPolicyGrades, useSettings } from "@/lib/useStorage";
import { useActiveSiteSync } from "@/hooks/use-active-site-sync";
import { useAuth } from "@/components/traceguard/auth-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { LoadingSpinner } from "@/components/ui/pending";
import { Toaster } from "@/components/ui/toast";
import { getSafetyConfig } from "@/lib/risk-utils";
import { buildSiteSummaryRequest } from "@/lib/ai/facts";
import { PopupSummary } from "./PopupSummary";

const DETECTOR_LABELS: Record<string, string> = {
    reputation: "Reputation",
    tracking: "Tracking",
    cookies: "Cookies",
    fingerprinting: "Fingerprinting",
    input: "Input Fields",
    policy: "Privacy Policy",
};

/** The card shared by the restricted, failed and no-site states. */
function SafetyStatusCard({ children }: { children: ReactNode }) {
    const { t } = useTranslation();

    return (
        <Card>
            <CardContent className="p-4">
                <div className="flex items-center gap-2">
                    <Globe className="h-4 w-4 text-muted-foreground" />
                    <h2 className="text-sm font-medium">{t("Website Safety")}</h2>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{children}</p>
            </CardContent>
        </Card>
    );
}

/**
 * The action popup: the current site's score and one way out.
 *
 * The popup used to render the side panel app, which includes the detector
 * accordion, the policy report and the AI summary. None of that fits 360px or
 * belongs in a surface the user closes after a glance. The full report lives in
 * the dashboard, and the button below is the only action here.
 */
export function PopupApp() {
    const { t } = useTranslation();
    const { lock } = useAuth();
    const state = useAppState();
    const settings = useSettings();
    const { site: currentSite, isLoading } = useCurrentSite();
    const localPolicyGrades = useLocalPolicyGrades();
    const view = useActiveSiteSync(state, currentSite, isLoading);

    // A cached site is not proof of the active tab. Do not show it or link to
    // it until the worker confirms the tab, or a failed sync resurrects the
    // previous site under the new tab.
    const confirmedSite = !view.isPending && !view.syncFailed && !view.restrictedPage
        ? view.site
        : undefined;

    const openDashboard = () => {
        const url = confirmedSite
            ? chrome.runtime.getURL(`src/dashboard/index.html#/overview?viewSite=${encodeURIComponent(confirmedSite.domain)}`)
            : chrome.runtime.getURL("src/dashboard/index.html");
        chrome.tabs.create({ url });
        window.close();
    };

    // Prefer the full cached site for the summary facts. The worker's reply can
    // be slim, and a different fact list would hide the stored summary.
    const summarySite = confirmedSite && currentSite?.domain === confirmedSite.domain
        ? currentSite
        : confirmedSite;

    const safety = confirmedSite ? getSafetyConfig(confirmedSite.wss) : null;
    const weakest = confirmedSite
        ? (Object.entries(confirmedSite.breakdown) as [string, number][]).sort((a, b) => a[1] - b[1])[0]
        : undefined;
    const weakestLabel = weakest ? t(DETECTOR_LABELS[weakest[0]] ?? weakest[0]) : "";
    const localPolicyGrade = confirmedSite ? localPolicyGrades[confirmedSite.domain] : undefined;

    return (
        <div className="flex h-full flex-col bg-background p-4 text-foreground">
            <Toaster />
            <header className="mb-4 flex items-center justify-between">
                <div className="flex min-w-0 items-center gap-1">
                    <ShieldUser className="size-6 shrink-0 text-foreground" />
                    <h1 className="truncate text-lg font-semibold text-foreground">TraceGuard</h1>
                </div>
                <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:bg-primary/10 hover:text-primary"
                    onClick={() => lock()}
                    aria-label={t("Lock Vault")}
                    title={t("Lock Vault")}
                >
                    <Lock className="h-4 w-4" />
                </Button>
            </header>

            <main className="min-h-0 flex-1 space-y-3 overflow-y-auto">
                {view.isPending ? (
                    <Card>
                        <CardContent className="p-4">
                            <LoadingSpinner label={t("Loading this site...")} className="text-sm text-muted-foreground" />
                        </CardContent>
                    </Card>
                ) : view.syncFailed ? (
                    <SafetyStatusCard>
                        {t("Could not check this site. Open the dashboard to try again.")}
                    </SafetyStatusCard>
                ) : view.restrictedPage ? (
                    <SafetyStatusCard>
                        {t("TraceGuard cannot analyze this page. It only reads http and https pages.")}
                    </SafetyStatusCard>
                ) : confirmedSite && safety ? (
                    <Card>
                        <CardContent className="p-4">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-medium text-muted-foreground">{t("Website Safety")}</span>
                                <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${safety.bgColor} ${safety.borderColor} ${safety.color}`}>
                                    {t(safety.label)}
                                </span>
                            </div>
                            <div className="mt-2 flex items-baseline gap-2">
                                <span className={`text-4xl font-bold ${safety.color}`}>{confirmedSite.wss}</span>
                                <span className="text-sm text-muted-foreground">/ 100</span>
                            </div>
                            <p className="mt-1 break-words text-sm font-medium" title={confirmedSite.domain}>{confirmedSite.domain}</p>
                            <p className="mt-2 text-xs text-muted-foreground">{t(safety.description)}</p>
                            {weakest && weakest[1] < 80 && (
                                <div className="mt-3 flex items-center justify-between gap-2 border-t pt-2 text-xs">
                                    <span className="text-muted-foreground">{t("Weakest area")}</span>
                                    <span className={`font-medium ${getSafetyConfig(weakest[1]).color}`}>
                                        {weakestLabel} {weakest[1]}
                                    </span>
                                </div>
                            )}
                            {localPolicyGrade && (
                                <div className="mt-3 flex items-center justify-between gap-2 border-t pt-2 text-xs">
                                    <span className="text-muted-foreground">{t("Policy grade on this device")}</span>
                                    <span className="font-medium">{localPolicyGrade}</span>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                ) : (
                    <SafetyStatusCard>
                        {t("Navigate to a website to see its safety score")}
                    </SafetyStatusCard>
                )}
                {summarySite && settings?.enableLocalSummaries && (
                    <PopupSummary request={buildSiteSummaryRequest(summarySite)} />
                )}
            </main>

            <div className="mt-4 border-t pt-3">
                <Button onClick={openDashboard} className="w-full">
                    <LayoutGrid className="h-4 w-4" />
                    {t("Open Dashboard")}
                </Button>
            </div>
        </div>
    );
}
