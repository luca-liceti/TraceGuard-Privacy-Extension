import * as React from "react"
import { useTranslation } from "react-i18next"
import { Lightbulb, TriangleAlert } from "lucide-react"

import { badgeVariants } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { categoryLabelKey, LOW_TRUST_WSS } from "@/lib/exposure"
import { getStatusBadgeClass } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"
import {
  companyAdviceText,
  warningSiteCount,
  type CompanyInsight,
  type CompanyOrder,
} from "./footprint-insights"

/**
 * Shared company presentation for the Your Footprint prototypes.
 *
 * Badges and coverage bars render as spans so the same pieces stay valid inside
 * the Advisor accordion trigger (a button) and in the Explorer cards.
 */

export function CompanyOrderSelect({
  value,
  onChange,
  labelledBy,
}: {
  value: CompanyOrder
  onChange: (value: CompanyOrder) => void
  labelledBy?: string
}) {
  const { t } = useTranslation()
  return (
    <Select value={value} onValueChange={next => onChange(next as CompanyOrder)}>
      <SelectTrigger
        className="h-9 min-w-0 flex-1 sm:w-52 sm:flex-none"
        aria-label={labelledBy ? undefined : t("Order companies")}
        aria-labelledby={labelledBy}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="warnings">{t("Most warning signs first")}</SelectItem>
        <SelectItem value="sites">{t("Most sites first")}</SelectItem>
      </SelectContent>
    </Select>
  )
}

export function CompanyCoverage({
  insight,
  sitesVisited,
  className,
}: {
  insight: CompanyInsight
  sitesVisited: number
  className?: string
}) {
  const { t } = useTranslation()
  return (
    <span className={cn("flex w-full flex-col gap-1.5", className)}>
      <span className="flex items-center justify-between gap-2 text-xs font-normal tabular-nums text-muted-foreground">
        <span>
          {sitesVisited === 1
            ? t("{{count}} of 1 site", { count: insight.watcher.siteCount })
            : t("{{count}} of {{total}} sites", {
                count: insight.watcher.siteCount,
                total: sitesVisited,
              })}
        </span>
        <span>{insight.share}%</span>
      </span>
      <span className="flex h-1.5 w-full overflow-hidden rounded-full bg-secondary" aria-hidden="true">
        <span
          className="block h-full rounded-full bg-primary"
          style={{ width: `${insight.share}%` }}
        />
      </span>
    </span>
  )
}

export function CompanyCategories({
  insight,
  className,
}: {
  insight: CompanyInsight
  className?: string
}) {
  const { t } = useTranslation()
  if (insight.watcher.categories.length === 0) return null
  return (
    <span className={cn("flex flex-wrap gap-1", className)}>
      {insight.watcher.categories.map(category => (
        <span
          key={category}
          className={cn(
            badgeVariants({ variant: "outline" }),
            "font-normal text-muted-foreground shadow-none"
          )}
        >
          {t(categoryLabelKey(category))}
        </span>
      ))}
    </span>
  )
}

export function CompanyFactorBadges({
  insight,
  includeSensitive = true,
  className,
}: {
  insight: CompanyInsight
  includeSensitive?: boolean
  className?: string
}) {
  const { t } = useTranslation()
  const flagged = insight.flaggedSites.length
  const lowScore = insight.lowScoreSites.length
  const sensitive = insight.sensitiveSites.length
  if (flagged === 0 && lowScore === 0 && (!includeSensitive || sensitive === 0)) return null

  return (
    <span className={cn("flex flex-wrap gap-1", className)}>
      {flagged > 0 && (
        <span
          className={cn(
            badgeVariants({ variant: "outline" }),
            "gap-1 whitespace-nowrap font-medium shadow-none",
            getStatusBadgeClass("warning")
          )}
        >
          <TriangleAlert className="h-3 w-3" aria-hidden="true" />
          {flagged === 1
            ? t("{{count}} flagged site", { count: flagged })
            : t("{{count}} flagged sites", { count: flagged })}
        </span>
      )}
      {lowScore > 0 && (
        <span
          className={cn(
            badgeVariants({ variant: "outline" }),
            "whitespace-nowrap font-medium shadow-none",
            getStatusBadgeClass("warning")
          )}
        >
          {lowScore === 1
            ? t("{{count}} site scoring below {{threshold}}", {
                count: lowScore,
                threshold: LOW_TRUST_WSS,
              })
            : t("{{count}} sites scoring below {{threshold}}", {
                count: lowScore,
                threshold: LOW_TRUST_WSS,
              })}
        </span>
      )}
      {includeSensitive && sensitive > 0 && (
        <span
          className={cn(
            badgeVariants({ variant: "outline" }),
            "max-w-full whitespace-normal text-left font-medium shadow-none"
          )}
        >
          {sensitive === 1
            ? t("{{count}} site with password, card, or ID data", { count: sensitive })
            : t("{{count}} sites with password, card, or ID data", { count: sensitive })}
        </span>
      )}
    </span>
  )
}

function FactorTile({ label, value, title }: { label: string; value: number; title?: string }) {
  return (
    <div className="rounded-md border bg-background p-2.5" title={title}>
      <p className="text-xs leading-tight text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </div>
  )
}

export function CompanyFactorTiles({
  insight,
  className,
}: {
  insight: CompanyInsight
  className?: string
}) {
  const { t } = useTranslation()
  return (
    <div className={cn("grid grid-cols-3 gap-2", className)}>
      <FactorTile label={t("Flagged sites")} value={insight.flaggedSites.length} />
      <FactorTile
        label={t("Below {{threshold}}", { threshold: LOW_TRUST_WSS })}
        value={insight.lowScoreSites.length}
        title={t("Sites scoring below {{threshold}} where you entered personal data", {
          threshold: LOW_TRUST_WSS,
        })}
      />
      <FactorTile
        label={t("Sensitive sites")}
        value={insight.sensitiveSites.length}
        title={t("Sites with a password, card, or ID number")}
      />
    </div>
  )
}

export function CompanyHighlightBadge({
  order,
  insight,
}: {
  order: CompanyOrder
  insight: CompanyInsight
}) {
  const { t } = useTranslation()
  const label =
    order === "warnings" && warningSiteCount(insight) > 0
      ? t("Most warning signs")
      : t("Seen on the most sites")
  return (
    <span className={cn(badgeVariants({ variant: "secondary" }), "font-normal")}>{label}</span>
  )
}

export function CompanySites({
  insight,
  onOpenSite,
}: {
  insight: CompanyInsight
  onOpenSite?: (domain: string) => void
}) {
  const { t } = useTranslation()
  if (insight.watcher.domains.length === 0) return null
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground">{t("Sites it was seen on")}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {insight.watcher.domains.map(domain => (
          <button
            key={domain}
            type="button"
            onClick={() => onOpenSite?.(domain)}
            title={t("View details")}
            aria-label={`${t("View details")}: ${domain}`}
            className="min-h-6 rounded-md border border-border bg-background px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            {domain}
          </button>
        ))}
      </div>
    </div>
  )
}

export function CompanyAdvice({
  insight,
  plain = false,
  className,
}: {
  insight: CompanyInsight
  plain?: boolean
  className?: string
}) {
  const { t } = useTranslation()
  const content = (
    <>
      <p className="flex items-center gap-2 text-sm font-medium">
        <Lightbulb className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        {t("What you can do")}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">{companyAdviceText(insight, t)}</p>
    </>
  )
  if (plain) return <div className={className}>{content}</div>
  return <div className={cn("rounded-md border bg-muted/30 p-4", className)}>{content}</div>
}

export function CompanySpotlight({
  insight,
  sitesVisited,
  onShowSites,
  className,
}: {
  insight: CompanyInsight
  sitesVisited: number
  onShowSites: () => void
  className?: string
}) {
  const { t } = useTranslation()
  const warnings = warningSiteCount(insight)
  const coverageText =
    sitesVisited === 1
      ? t("It loaded on your only visited site.")
      : t("It loaded on {{sites}} of {{total}} sites you visited.", {
          sites: insight.watcher.siteCount,
          total: sitesVisited,
        })
  const warningText =
    warnings === 0
      ? ""
      : warnings === 1
        ? t("1 of them shows a warning sign.")
        : t("{{count}} of them show a warning sign.", { count: warnings })
  return (
    <div className={cn("flex flex-col gap-4 rounded-lg border bg-muted/30 p-4", className)}>
      <div className="space-y-1">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {t("Company to look into")}
        </p>
        <p className="text-lg font-semibold leading-tight tracking-tight">
          {insight.watcher.organization}
        </p>
        <p className="text-sm text-muted-foreground">
          {warningText ? `${coverageText} ${warningText}` : coverageText}
        </p>
      </div>
      <CompanyCoverage insight={insight} sitesVisited={sitesVisited} />
      <CompanyFactorTiles insight={insight} />
      <p className="-mt-1 text-xs text-muted-foreground">
        {t("Counts cover sites where you entered personal data. Sensitive means a password, card, or ID number.")}
      </p>
      <CompanyCategories insight={insight} />
      <CompanyAdvice insight={insight} plain />
      <Button variant="outline" size="sm" className="w-fit" onClick={onShowSites}>
        {t("Show its sites")}
      </Button>
    </div>
  )
}

export function CompanyBoundaryNote({ className }: { className?: string }) {
  const { t } = useTranslation()
  return (
    <p className={cn("text-xs text-muted-foreground", className)}>
      {t("TraceGuard records the companies that loaded on your sites. It cannot remove them from those sites. Each company's advice lists actions you take in your browser and on the sites themselves.")}
    </p>
  )
}
