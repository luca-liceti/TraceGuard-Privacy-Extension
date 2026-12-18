import * as React from "react"
import { useTranslation } from "react-i18next"
import type { LucideIcon } from "lucide-react"
import {
  AtSign,
  CalendarDays,
  CreditCard,
  FileText,
  IdCard,
  KeyRound,
  Lightbulb,
  Mail,
  MapPin,
  Phone,
  Search,
  ShieldCheck,
  TriangleAlert,
  UserRound,
} from "lucide-react"

import { Badge, badgeVariants } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Toggle } from "@/components/ui/toggle"
import { EmptyStateCard } from "@/components/traceguard/empty-state"
import { PageHeader } from "@/components/traceguard/page-header"
import { ScoreBadge, formatDisplayDate } from "@/components/traceguard/site-display"
import { LOW_TRUST_WSS } from "@/lib/exposure"
import type { ExposureReport, SiteLedgerEntry, SurpriseReason } from "@/lib/exposure"
import type { WeeklyDigest } from "@/lib/digest"
import type { PIIDetectionEvent } from "@/lib/types"
import { getSafetyConfig } from "@/lib/risk-utils"
import { getSafetyBarColor, getStatusBadgeClass } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"
import {
  filterLedgerSites,
  isLowScore,
  reasonLabelKey,
  siteAdviceText,
  siteNeedsAttention,
  sortLedgerSites,
  type LedgerSort,
  type SiteSortOption,
} from "./footprint-insights"

/**
 * Shared pieces for the Your Footprint design prototypes.
 *
 * Prototypes are preview-only and live outside the shipped dashboard routes.
 * Pure aggregation and advice rules live in `footprint-insights.ts`; company
 * presentation lives in `footprint-companies.tsx`. This file holds the base
 * props, site rows, filters, and page-level pieces.
 */
export interface FootprintPrototypeProps {
  report: ExposureReport
  ledger: SiteLedgerEntry[]
  digest: WeeklyDigest
  isAllowed: (domain: string) => boolean
  onToggleAllow: (domain: string) => void
  onOpenSite?: (domain: string) => void
  allowSaving?: boolean
  allowReady?: boolean
}

export interface FootprintExplorerProps extends FootprintPrototypeProps {
  piiEvents?: PIIDetectionEvent[]
}

const SITE_SORT_MAP: Record<SiteSortOption, LedgerSort> = {
  attention: { key: "attention", dir: "asc" },
  recent: { key: "lastSeen", dir: "desc" },
  lowScore: { key: "score", dir: "asc" },
  site: { key: "site", dir: "asc" },
  mostFields: { key: "fields", dir: "desc" },
}

const FIELD_ICONS: Record<string, LucideIcon> = {
  email: Mail,
  password: KeyRound,
  "credit card": CreditCard,
  creditcard: CreditCard,
  phone: Phone,
  address: MapPin,
  name: UserRound,
  username: AtSign,
  ssn: IdCard,
  "security code": ShieldCheck,
}

export function fieldIcon(fieldType: string): LucideIcon {
  return FIELD_ICONS[fieldType.toLowerCase()] ?? FileText
}

export function formatFieldLabel(fieldType: string, t: (key: string) => string): string {
  const label = t(fieldType)
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function FootprintPageHeader({
  report,
  ledgerCount,
}: {
  report: ExposureReport
  ledgerCount?: number
}) {
  const { t } = useTranslation()
  const sitesVisited = report.totals.sitesVisited
  const sitesWithData = ledgerCount ?? report.totals.domains
  let meta: string | undefined
  if (sitesVisited <= 0) {
    if (sitesWithData > 0) {
      meta =
        sitesWithData === 1
          ? t("1 site holds personal data.")
          : t("{{count}} sites hold personal data.", { count: sitesWithData })
    }
  } else if (ledgerCount !== undefined && sitesWithData !== sitesVisited) {
    const holding =
      sitesWithData === 1
        ? t("1 site holds personal data")
        : t("{{count}} sites hold personal data", { count: sitesWithData })
    const analyzed =
      sitesVisited === 1
        ? t("1 site was analyzed on this device")
        : t("{{count}} sites were analyzed on this device", { count: sitesVisited })
    meta = t("{{holding}}; {{analyzed}}.", { holding, analyzed })
  } else {
    meta =
      sitesVisited === 1
        ? t("Based on one site analyzed on this device.")
        : t("Based on {{count}} sites analyzed on this device.", { count: sitesVisited })
  }
  return (
    <PageHeader
      title={t("Your Footprint")}
      description={t("What you have handed over, and which tracker companies loaded on those sites. Built from your own browsing, stored only on this device.")}
      meta={meta}
    />
  )
}

export function FootprintEmptyState() {
  const { t } = useTranslation()
  return (
    <EmptyStateCard
      icon={ShieldCheck}
      title={t("Nothing to show yet")}
      description={t("This page fills in as you browse. It lists the personal data you enter, the sites that received it, and the companies whose trackers loaded alongside.")}
    />
  )
}

export function FieldChipList({
  fields,
  className,
}: {
  fields: string[]
  className?: string
}) {
  const { t } = useTranslation()
  if (fields.length === 0) return null
  return (
    <div className={cn("flex flex-wrap gap-1", className)}>
      {fields.map(fieldType => (
        <Badge key={fieldType} variant="outline" className="whitespace-nowrap font-medium shadow-none">
          {formatFieldLabel(fieldType, t)}
        </Badge>
      ))}
    </div>
  )
}

function ReasonBadge({ reason }: { reason: SurpriseReason }) {
  const { t } = useTranslation()
  return (
    <Badge
      variant="outline"
      className={cn("gap-1 whitespace-nowrap font-medium shadow-none", getStatusBadgeClass("warning"))}
    >
      <TriangleAlert className="h-3 w-3" aria-hidden="true" />
      {t(reasonLabelKey(reason))}
    </Badge>
  )
}

export function SiteFactorBadges({
  site,
  className,
}: {
  site: SiteLedgerEntry
  className?: string
}) {
  const { t } = useTranslation()
  const lowScoreWithoutReason = isLowScore(site) && !site.reasons.includes("low-trust")
  if (site.reasons.length === 0 && !lowScoreWithoutReason) return null
  return (
    <div className={cn("flex flex-wrap gap-1", className)}>
      {site.reasons.map(reason => (
        <ReasonBadge key={reason} reason={reason} />
      ))}
      {lowScoreWithoutReason && (
        <Badge
          variant="outline"
          className={cn("whitespace-nowrap font-medium shadow-none", getStatusBadgeClass("warning"))}
        >
          {t("Scored below {{threshold}}", { threshold: LOW_TRUST_WSS })}
        </Badge>
      )}
    </div>
  )
}

export function ScoreTrack({
  wss,
  className,
}: {
  wss: number | null
  className?: string
}) {
  const { t } = useTranslation()
  if (wss === null) return null
  const config = getSafetyConfig(wss)
  return (
    <span
      role="img"
      aria-label={t("Score {{score}} of 100 ({{label}}). The marker shows the low-trust threshold at {{threshold}}.", {
        score: wss,
        label: t(config.label),
        threshold: LOW_TRUST_WSS,
      })}
      className={cn("relative flex h-1.5 w-full max-w-48 overflow-hidden rounded-full bg-muted", className)}
    >
      <span
        className={cn("block h-full rounded-full", getSafetyBarColor(config.level))}
        style={{ width: `${Math.max(0, Math.min(100, wss))}%` }}
      />
      <span
        className="absolute inset-y-0 w-px bg-foreground/40"
        style={{ left: `${LOW_TRUST_WSS}%` }}
        aria-hidden="true"
      />
    </span>
  )
}

export function SiteAdvice({
  site,
  className,
}: {
  site: SiteLedgerEntry
  className?: string
}) {
  const { t } = useTranslation()
  return (
    <p className={cn("flex items-start gap-2 text-sm text-muted-foreground", className)}>
      <Lightbulb className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>
        <span className="font-medium text-foreground">{t("Next step:")}</span>{" "}
        {siteAdviceText(site, t)}
      </span>
    </p>
  )
}

export function SiteDomainButton({
  domain,
  onOpenSite,
  className,
}: {
  domain: string
  onOpenSite?: (domain: string) => void
  className?: string
}) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      onClick={() => onOpenSite?.(domain)}
      title={`${t("View details")}: ${domain}`}
      aria-label={`${t("Open site details")}: ${domain}`}
      className={cn(
        "-mx-1 inline-flex min-h-6 max-w-full items-center rounded-md px-1 text-left text-sm font-medium hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        className
      )}
    >
      <span className="truncate">{domain}</span>
    </button>
  )
}

export function SiteLastSeen({
  timestamp,
  className,
}: {
  timestamp: number | null
  className?: string
}) {
  const { t } = useTranslation()
  const date = formatDisplayDate(timestamp)
  return (
    <span className={className}>
      {date ? t("Last seen {{date}}", { date }) : t("Last seen unknown")}
    </span>
  )
}

export function SiteCountSummary({ site }: { site: SiteLedgerEntry }) {
  const { t } = useTranslation()
  return (
    <>
      {site.visitCount === 1
        ? t("{{count}} visit", { count: site.visitCount })
        : t("{{count}} visits", { count: site.visitCount })}
      {" · "}
      {site.trackerCount === 1
        ? t("{{count}} tracker company", { count: site.trackerCount })
        : t("{{count}} tracker companies", { count: site.trackerCount })}
    </>
  )
}

export function ShowingSites({ shown, total }: { shown: number; total: number }) {
  const { t } = useTranslation()
  return (
    <span>
      {total === 1
        ? t("Showing {{shown}} of 1 site", { shown })
        : t("Showing {{shown}} of {{total}} sites", { shown, total })}
    </span>
  )
}

export function ShowingCompanies({ shown, total }: { shown: number; total: number }) {
  const { t } = useTranslation()
  return (
    <span>
      {total === 1
        ? t("Showing {{shown}} of 1 tracker company", { shown })
        : t("Showing {{shown}} of {{total}} tracker companies", { shown, total })}
    </span>
  )
}

/** Compact weekly digest for the prototype that does not draw its own chart. */
export function FootprintDigestCard({
  digest,
  onOpenSite,
  className,
}: {
  digest: WeeklyDigest
  onOpenSite?: (domain: string) => void
  className?: string
}) {
  const { t } = useTranslation()
  if (!digest.hasActivity) return null
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarDays className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          {t("Last 7 days")}
        </CardTitle>
        <CardDescription>
          {t("From data stored on this device. The window is the last seven days.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-3 sm:gap-6">
        <div>
          <p className="text-xs text-muted-foreground">
            {t("Personal information you entered")}
          </p>
          {digest.handovers === 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">
              {t("No personal information entered this week.")}
            </p>
          ) : (
            <>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {digest.handovers}
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  {digest.handoverSites === 1
                    ? t("on 1 site")
                    : t("on {{count}} sites", { count: digest.handoverSites })}
                </span>
              </p>
              {digest.fields.length > 0 && (
                <FieldChipList fields={digest.fields} className="mt-2" />
              )}
            </>
          )}
        </div>
        <div>
          <p className="text-xs text-muted-foreground">
            {t("Sites below {{threshold}}", { threshold: digest.threshold })}
          </p>
          {digest.lowScoreSites === 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">
              {t("No site scored below {{threshold}} this week.", {
                threshold: digest.threshold,
              })}
            </p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {digest.lowScoreSiteList.map(site => (
                <Button
                  key={site.domain}
                  variant="outline"
                  size="sm"
                  className="h-8"
                  onClick={() => onOpenSite?.(site.domain)}
                  title={`${t("View details")}: ${site.domain} (${site.wss})`}
                >
                  {site.domain} ({site.wss})
                </Button>
              ))}
            </div>
          )}
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{t("Tracker companies seen")}</p>
          {digest.trackerOrganizations.length === 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">
              {t("No tracker companies were recorded this week.")}
            </p>
          ) : (
            <>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {digest.trackerOrganizations.length}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {digest.trackerOrganizations.slice(0, 6).map(organization => (
                  <Badge
                    key={organization}
                    variant="outline"
                    className="font-normal text-muted-foreground shadow-none"
                  >
                    {organization}
                  </Badge>
                ))}
                {digest.trackerOrganizations.length > 6 && (
                  <span className="self-center text-xs text-muted-foreground">
                    {t("+{{count}} more", { count: digest.trackerOrganizations.length - 6 })}
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export function AllowControl({
  domain,
  allowed,
  saving,
  ready,
  onToggle,
  className,
}: {
  domain: string
  allowed: boolean
  saving?: boolean
  ready?: boolean
  onToggle: (domain: string) => void
  className?: string
}) {
  const { t } = useTranslation()
  return (
    <Toggle
      variant="outline"
      size="sm"
      pressed={allowed}
      onPressedChange={() => onToggle(domain)}
      disabled={saving || ready === false}
      aria-label={`${allowed ? t("Remove from allow list") : t("Allow")}: ${domain}`}
      title={
        allowed
          ? t("Remove this site from the allow list. Past entries stay in the list.")
          : t("Mark this site as allowed so new personal-info entries there get no penalty. Past entries stay in the list.")
      }
      className={cn(
        "min-w-0 shrink-0 px-3",
        allowed
          ? "text-foreground data-[state=on]:hover:text-destructive"
          : "text-muted-foreground",
        className
      )}
    >
      {allowed ? t("Allowed") : t("Allow")}
    </Toggle>
  )
}

export function AllowNote({ className }: { className?: string }) {
  const { t } = useTranslation()
  return (
    <p className={cn("text-xs text-muted-foreground", className)}>
      {t("Allow marks a site you trust. New personal-info entries there get no penalty. Nothing is deleted, and past entries stay in this list.")}
    </p>
  )
}

export function SiteRow({
  site,
  onOpenSite,
  allowed,
  allowSaving,
  allowReady,
  onToggleAllow,
  showDetailsButton = false,
}: {
  site: SiteLedgerEntry
  onOpenSite?: (domain: string) => void
  allowed: boolean
  allowSaving?: boolean
  allowReady?: boolean
  onToggleAllow: (domain: string) => void
  showDetailsButton?: boolean
}) {
  const { t } = useTranslation()
  const needsAttention = siteNeedsAttention(site)
  return (
    <div className="flex flex-col gap-4 rounded-lg border bg-card p-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <SiteDomainButton domain={site.domain} onOpenSite={onOpenSite} />
          <ScoreBadge wss={site.wss} />
        </div>
        <FieldChipList fields={site.fields} />
        <SiteFactorBadges site={site} />
        {needsAttention && <SiteAdvice site={site} />}
        <p className="text-xs text-muted-foreground">
          <SiteLastSeen timestamp={site.lastSeen} />
          {" · "}
          <SiteCountSummary site={site} />
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
        <AllowControl
          domain={site.domain}
          allowed={allowed}
          saving={allowSaving}
          ready={allowReady}
          onToggle={onToggleAllow}
        />
        {showDetailsButton && (
          <Button
            variant="outline"
            size="sm"
            className="h-8"
            onClick={() => onOpenSite?.(site.domain)}
            title={`${t("View details")}: ${site.domain}`}
            aria-label={`${t("View details")}: ${site.domain}`}
          >
            {t("View details")}
          </Button>
        )}
      </div>
    </div>
  )
}

export function useLedgerFilters({
  ledger,
  isAllowed,
  fieldTypes,
}: {
  ledger: SiteLedgerEntry[]
  isAllowed: (domain: string) => boolean
  fieldTypes?: string[]
}) {
  const [query, setQuery] = React.useState("")
  const [fieldFilterState, setFieldFilter] = React.useState("all")
  const [reviewOnly, setReviewOnly] = React.useState(false)
  const [allowedOnly, setAllowedOnly] = React.useState(false)
  const [sortOption, setSortOption] = React.useState<SiteSortOption>("attention")

  // A filter can point at a data type that is no longer present. Fall back to
  // every site so a stale filter never hides the whole list.
  const fieldFilter =
    fieldFilterState === "all" || !fieldTypes || fieldTypes.includes(fieldFilterState)
      ? fieldFilterState
      : "all"

  const filteredSites = React.useMemo(
    () =>
      filterLedgerSites({
        ledger,
        query,
        fieldType: fieldFilter,
        reviewOnly,
        allowedOnly,
        isAllowed,
      }),
    [ledger, query, fieldFilter, reviewOnly, allowedOnly, isAllowed]
  )

  const sortedSites = React.useMemo(
    () => sortLedgerSites(filteredSites, SITE_SORT_MAP[sortOption]),
    [filteredSites, sortOption]
  )

  const reviewCount = React.useMemo(
    () => ledger.filter(site => site.surprising).length,
    [ledger]
  )

  const matchingReviewCount = React.useMemo(
    () =>
      filterLedgerSites({
        ledger,
        query,
        fieldType: fieldFilter,
        reviewOnly: false,
        allowedOnly,
        isAllowed,
      }).filter(site => site.surprising).length,
    [ledger, query, fieldFilter, allowedOnly, isAllowed]
  )

  const hasFilters =
    query.trim() !== "" || fieldFilter !== "all" || reviewOnly || allowedOnly

  const clearFilters = React.useCallback(() => {
    setQuery("")
    setFieldFilter("all")
    setReviewOnly(false)
    setAllowedOnly(false)
  }, [])

  return {
    query,
    setQuery,
    fieldFilter,
    setFieldFilter,
    reviewOnly,
    setReviewOnly,
    allowedOnly,
    setAllowedOnly,
    sortOption,
    setSortOption,
    sortedSites,
    reviewCount,
    matchingReviewCount,
    hasFilters,
    clearFilters,
  }
}

export type LedgerFilters = ReturnType<typeof useLedgerFilters>

function SiteSortSelect({
  value,
  onChange,
}: {
  value: SiteSortOption
  onChange: (value: SiteSortOption) => void
}) {
  const { t } = useTranslation()
  return (
    <Select value={value} onValueChange={next => onChange(next as SiteSortOption)}>
      <SelectTrigger className="h-9 w-full sm:w-48" aria-label={t("Sort sites")}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="attention">{t("Needs attention first")}</SelectItem>
        <SelectItem value="recent">{t("Most recent first")}</SelectItem>
        <SelectItem value="lowScore">{t("Lowest score first")}</SelectItem>
        <SelectItem value="site">{t("Site name (A to Z)")}</SelectItem>
        <SelectItem value="mostFields">{t("Most data types")}</SelectItem>
      </SelectContent>
    </Select>
  )
}

export function SiteListToolbar({ filters }: { filters: LedgerFilters }) {
  const { t } = useTranslation()
  const {
    query,
    setQuery,
    sortOption,
    setSortOption,
    reviewOnly,
    setReviewOnly,
    allowedOnly,
    setAllowedOnly,
    matchingReviewCount,
    hasFilters,
    clearFilters,
  } = filters

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <div className="relative w-full sm:w-52">
        <Search
          className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder={t("Search sites...")}
          aria-label={t("Search sites")}
          className="h-9 pl-8"
        />
      </div>
      <SiteSortSelect value={sortOption} onChange={setSortOption} />
      <Toggle
        variant="outline"
        size="sm"
        pressed={reviewOnly}
        onPressedChange={setReviewOnly}
        aria-label={`${t("Show only sites flagged to review")} (${matchingReviewCount})`}
        className="h-9 px-3 text-sm font-medium"
      >
        {t("Flagged to review")}
        <span className={cn(badgeVariants({ variant: "secondary" }), "px-1.5 py-0 text-xs")}>
          {matchingReviewCount}
        </span>
      </Toggle>
      <Toggle
        variant="outline"
        size="sm"
        pressed={allowedOnly}
        onPressedChange={setAllowedOnly}
        aria-label={t("Show only allowed sites")}
        className="h-9 px-3 text-sm font-medium"
      >
        {t("Allowed")}
      </Toggle>
      {hasFilters && (
        <Button variant="ghost" size="sm" className="h-9" onClick={clearFilters}>
          {t("Clear filters")}
        </Button>
      )}
    </div>
  )
}
