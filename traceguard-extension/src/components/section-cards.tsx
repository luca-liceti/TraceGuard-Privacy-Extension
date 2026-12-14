import { useTranslation } from "react-i18next"

import { StatCard } from "@/components/ui/stat-card"
import { useExposureReport } from "@/lib/useStorage"

/**
 * The Overview stat row.
 *
 * The two lifetime counters that used to sit here (trackers detected and
 * fingerprinting attempts) only grew, named no site, and led nowhere. The
 * handover card is the one that can still change a decision: it names the
 * kinds of data involved and opens the page where the sites are listed.
 */
export function SectionCards() {
  const { t } = useTranslation()
  const { report } = useExposureReport()

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4 lg:gap-6">
      <StatCard
        title={t("Sites Holding Your Data")}
        value={report.totals.domains.toLocaleString()}
        subtitle={
          report.handedOver.length === 0
            ? t("Nothing handed over yet")
            : report.handedOver.map(group => t(group.fieldType)).join(", ")
        }
        href="/exposure"
      />
    </div>
  )
}
