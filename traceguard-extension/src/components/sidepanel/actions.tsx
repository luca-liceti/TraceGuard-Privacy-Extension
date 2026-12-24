import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Footprints, LayoutGrid } from "lucide-react"
import { useExposureReport } from "@/lib/useStorage"

export function Actions({ domain }: { domain?: string }) {
    const { t } = useTranslation();
    const { report } = useExposureReport();

    const hasOpenHandover = Boolean(domain) && report.handedOver.some(group =>
        group.sites.some(site => site.domain === domain)
    );

    const openDashboard = (hash = '') => {
        chrome.tabs.create({ url: chrome.runtime.getURL(`src/dashboard/index.html${hash}`) });
        window.close();
    };

    return (
        <div className="mt-4 pt-3 border-t grid gap-2">
            {hasOpenHandover && (
                <Button onClick={() => openDashboard('#/exposure')} className="w-full" size="sm">
                    <Footprints className="h-4 w-4" aria-hidden="true" />
                    {t("Review in Your Footprint")}
                </Button>
            )}
            <Button onClick={() => openDashboard()} className="w-full" variant="outline" size="sm">
                <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                {t("Open Dashboard")}
            </Button>
        </div>
    );
}
