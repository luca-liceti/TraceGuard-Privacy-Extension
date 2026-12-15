import { useTranslation } from "react-i18next"
import { Building2, Globe, ShieldAlert } from "lucide-react"

import { StatCard } from "@/components/ui/stat-card"
import { useExposureReport, useSettings } from "@/lib/useStorage"

/**
 * The Overview metric row.
 *
 * Three tiles, each a fact the reader can act on: how many sites hold data,
 * how many tracker companies were seen, and how many sites score below the
 * threshold. The lifetime counters that used to sit here (trackers detected and
 * fingerprinting attempts) only grew, named no site, and led nowhere, so they
 * stay gone. Every tile opens the page that lists the sites behind it.
 */
export function SectionCards() {
  const { t } = useTranslation()
  const { report, siteCache } = useExposureReport()
  const settings = useSettings()
  const threshold = settings?.wssThreshold ?? 60
  const sitesBelow = Object.values(siteCache).filter(
    site => typeof site.wss === "number" && site.wss < threshold
  ).length

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <StatCard
        title={t("Sites holding your data")}
        value={report.totals.domains.toLocaleString()}
        subtitle={
          report.handedOver.length === 0
            ? t("Nothing handed over yet")
            : report.handedOver.map(group => t(group.fieldType)).join(", ")
        }
        icon={Globe}
        href="/exposure"
      />
      <StatCard
        title={t("Tracker companies")}
        value={report.totals.organizations.toLocaleString()}
        subtitle={t("Companies whose trackers loaded")}
        icon={Building2}
        href="/exposure"
      />
      <StatCard
        title={t("Sites below {{threshold}}", { threshold })}
        value={sitesBelow.toLocaleString()}
        subtitle={t("Current sites below your threshold")}
        icon={ShieldAlert}
        iconColor="text-warning-text"
        href="/rankings"
      />
    </div>
  )
}
