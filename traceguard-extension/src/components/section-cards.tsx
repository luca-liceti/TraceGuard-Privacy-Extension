import { useTranslation } from "react-i18next"
import { Building2, Globe, ShieldAlert } from "lucide-react"

import { StatCard } from "@/components/ui/stat-card"
import type { ExposureReport } from "@/lib/exposure"
import type { SiteRiskData } from "@/lib/types"

/**
 * The Overview metric row.
 *
 * Three tiles, each a fact the reader can act on: how many sites have recorded
 * form entries, how many tracker companies were seen, and how many sites score
 * below the threshold. The page passes the data it already decrypted, so the
 * tiles cannot briefly disagree with the charts above them.
 */
export function SectionCards({
    report,
    siteCache,
    threshold,
}: {
    report: ExposureReport
    siteCache: Record<string, SiteRiskData>
    threshold: number
}) {
    const { t, i18n } = useTranslation()
    const sitesBelow = Object.values(siteCache).filter(
        site => typeof site.wss === "number" && site.wss < threshold
    ).length
    const fieldTypes = report.handedOver.slice(0, 3).map(group => t(group.fieldType))
    const extraTypes = Math.max(0, report.handedOver.length - fieldTypes.length)
    const typedSubtitle = report.handedOver.length === 0
        ? t("No form entries recorded yet")
        : `${fieldTypes.join(", ")}${extraTypes > 0 ? ` ${t("+{{count}} more", { count: extraTypes })}` : ""}`

    return (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
                title={t("Sites where you typed data")}
                value={report.totals.domains.toLocaleString(i18n.language)}
                subtitle={typedSubtitle}
                icon={Globe}
                href="/exposure#typed-data"
            />
            <StatCard
                title={t("Tracker companies")}
                value={report.totals.organizations.toLocaleString(i18n.language)}
                subtitle={t("Companies whose trackers loaded")}
                icon={Building2}
                href="/exposure#tracker-companies"
            />
            <StatCard
                title={t("Sites below {{threshold}}", { threshold })}
                value={sitesBelow.toLocaleString(i18n.language)}
                subtitle={t("Current sites below your threshold")}
                icon={ShieldAlert}
                iconColor="text-warning-text"
                href="/sites?below=1"
            />
        </div>
    )
}
