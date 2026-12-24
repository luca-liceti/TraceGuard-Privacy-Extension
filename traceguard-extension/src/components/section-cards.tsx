import { useTranslation } from "react-i18next"

import { StatCard } from "@/components/ui/stat-card"
import { useSiteCache, useExposureReport } from "@/lib/useStorage"
import { SiteRiskData } from "@/lib/types"

/**
 * The Overview stat row.
 *
 * Every card here reports a state, never a trend. A percentage against these
 * numbers implied a decision the reader could make about it, and there is none:
 * the count of trackers on the pages you happened to open is not something you
 * choose. The one card that can lead somewhere is the handover card, which names
 * the kinds of data involved and opens the page where the sites are listed.
 */
export function SectionCards() {
  const { t } = useTranslation()
  const { siteCache } = useSiteCache()
  // The footprint report is the mechanism behind the handover card. It names
  // what was handed over and where, which is actionable, instead of counting
  // risk events, which is not. Closed sites drop out of it.
  const { report } = useExposureReport()

  // Count each tracker script once across the sites currently in the cache, so
  // repeat visits and quiet pages do not inflate the total.
  const trackerDomains = new Set<string>()
  let trackerFallback = 0
  for (const site of Object.values(siteCache as Record<string, SiteRiskData>)) {
    const items = site.enrichedDetails?.trackers?.items
    if (items && items.length > 0) {
      for (const item of items) {
        const key = item.domain || item.url || item.organization
        if (key) trackerDomains.add(key)
      }
    } else {
      trackerFallback += site.enrichedDetails?.trackers?.summary?.total ?? 0
    }
  }
  const totalTrackers = trackerDomains.size + trackerFallback

  // Fingerprinting attempts, aggregated from the enriched per-site data.
  const totalFingerprinting = Object.values(siteCache as Record<string, SiteRiskData>).reduce(
    (sum, s) => sum + (s.enrichedDetails?.fingerprinting?.summary.totalAttempts ?? 0), 0
  )

  return (
    // Use the width the cards actually have, not the viewport. The sidebar can
    // leave room for three cards below the `lg` breakpoint, so fit as many
    // 220px cards as the row can hold and wrap only when a card would be
    // narrower than that.
    <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4 lg:gap-6">
      <StatCard
        title={t("Trackers Detected")}
        value={totalTrackers.toLocaleString()}
        subtitle={t("Tracking scripts detected")}
      />

      <StatCard
        title={t("Sites Holding Your Data")}
        value={report.totals.domains.toLocaleString()}
        subtitle={
          report.handedOver.length === 0
            ? t("No open handovers")
            : report.handedOver.map(group => t(group.fieldType)).join(", ")
        }
        href="/exposure"
      />

      <StatCard
        title={t("Fingerprinting Attempts")}
        value={totalFingerprinting.toLocaleString()}
        subtitle={t("Canvas, WebGL, audio & more")}
      />
    </div>
  )
}
