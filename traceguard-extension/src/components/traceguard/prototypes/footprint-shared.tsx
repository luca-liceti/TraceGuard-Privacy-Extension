import * as React from "react"
import { useTranslation } from "react-i18next"
import type { LucideIcon } from "lucide-react"
import {
  AtSign,
  ChevronDown,
  CreditCard,
  FileText,
  IdCard,
  KeyRound,
  Mail,
  MapPin,
  Phone,
  Search,
  ShieldCheck,
  TriangleAlert,
  UserRound,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Toggle } from "@/components/ui/toggle"
import { EmptyStateCard } from "@/components/traceguard/empty-state"
import { PageHeader } from "@/components/traceguard/page-header"
import { formatDisplayDate } from "@/components/traceguard/site-display"
import { categoryLabelKey } from "@/lib/exposure"
import type { ExposureReport, HandoverGroup, SiteLedgerEntry, SurpriseReason, Watcher } from "@/lib/exposure"
import type { WeeklyDigest } from "@/lib/digest"
import type { PIIDetectionEvent } from "@/lib/types"
import { getIndicatorTextColor } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"

/**
 * Shared pieces for the Your Footprint design prototypes.
 *
 * Prototypes are preview-only and live outside the shipped dashboard routes.
 * They use the same pure aggregation output as the real page (`ExposureReport`,
 * `SiteLedgerEntry`, `WeeklyDigest`) so a prototype never invents a number the
 * shipped page could not produce.
 */
export interface FootprintPrototypeProps {
  report: ExposureReport
  ledger: SiteLedgerEntry[]
  digest: WeeklyDigest
  piiEvents?: PIIDetectionEvent[]
  isAllowed: (domain: string) => boolean
  onToggleAllow: (domain: string) => void
  onOpenSite?: (domain: string) => void
  allowSaving?: boolean
  allowReady?: boolean
}

export type LedgerSortKey = "site" | "fields" | "lastSeen" | "score"
export type LedgerSort = { key: LedgerSortKey; dir: "asc" | "desc" }
export type SiteSortOption = "recent" | "lowScore" | "site" | "mostFields"

const SITE_SORT_MAP: Record<SiteSortOption, LedgerSort> = {
  recent: { key: "lastSeen", dir: "desc" },
  lowScore: { key: "score", dir: "asc" },
  site: { key: "site", dir: "asc" },
  mostFields: { key: "fields", dir: "desc" },
}

const CHART_TOKENS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
] as const

function chartToken(index: number): string {
  return CHART_TOKENS[index % CHART_TOKENS.length]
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

const FIELD_COLORS: Record<string, string> = {
  email: "var(--chart-1)",
  password: "var(--chart-5)",
  "credit card": "var(--chart-3)",
  creditcard: "var(--chart-3)",
  phone: "var(--chart-2)",
  address: "var(--chart-4)",
  name: "var(--chart-2)",
  username: "var(--chart-3)",
  ssn: "var(--chart-5)",
  "security code": "var(--chart-1)",
}

export function fieldIcon(fieldType: string): LucideIcon {
  return FIELD_ICONS[fieldType.toLowerCase()] ?? FileText
}

export function fieldColor(fieldType: string): string {
  return FIELD_COLORS[fieldType.toLowerCase()] ?? "var(--chart-1)"
}

/** Stable color per data type, assigned in the report's group order. */
export function fieldColorMap(groups: HandoverGroup[]): Record<string, string> {
  const colors: Record<string, string> = {}
  groups.forEach((group, index) => {
    colors[group.fieldType] = chartToken(index)
  })
  return colors
}

/**
 * Text color for an icon or dot that carries a chart token: blends the token
 * toward the theme foreground so light and dark themes both stay readable.
 */
export function fieldInk(color: string): string {
  return `color-mix(in oklab, ${color} 62%, var(--foreground))`
}

/** Soft tinted background derived from the same chart token. */
export function fieldTint(color: string): string {
  return `color-mix(in oklab, ${color} 16%, transparent)`
}

export function formatFieldLabel(fieldType: string, t: (key: string) => string): string {
  const label = t(fieldType)
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function reasonLabelKey(reason: SurpriseReason): string {
  switch (reason) {
    case "single-visit":
      return "Visited once"
    case "dormant":
      return "Not visited in a long time"
    case "low-trust":
      return "Entered while the site scored low"
    case "not-recently-visited":
      return "Not in your recent sites"
  }
}

export function FootprintPageHeader({ report }: { report: ExposureReport }) {
  const { t } = useTranslation()
  const meta =
    report.totals.sitesVisited === 1
      ? t("Based on one site analyzed on this device.")
      : t("Based on {{count}} sites analyzed on this device.", {
          count: report.totals.sitesVisited,
        })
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

export function FieldChip({
  fieldType,
  color,
  className,
}: {
  fieldType: string
  color?: string
  className?: string
}) {
  const { t } = useTranslation()
  const Icon = FIELD_ICONS[fieldType.toLowerCase()] ?? FileText
  const resolved = color ?? fieldColor(fieldType)
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full bg-muted/70 px-2 py-0.5 text-[11px] font-medium leading-5 text-foreground/85",
        className
      )}
    >
      <Icon
        className="h-3 w-3 shrink-0"
        style={{ color: fieldInk(resolved) }}
        aria-hidden="true"
      />
      {formatFieldLabel(fieldType, t)}
    </span>
  )
}

export function FieldChipList({
  fields,
  fieldColors,
  className,
}: {
  fields: string[]
  fieldColors: Record<string, string>
  className?: string
}) {
  return (
    <div className={cn("flex flex-wrap gap-1", className)}>
      {fields.map(fieldType => (
        <FieldChip key={fieldType} fieldType={fieldType} color={fieldColors[fieldType]} />
      ))}
    </div>
  )
}

export function ReasonNote({
  reasons,
  className,
}: {
  reasons: SurpriseReason[]
  className?: string
}) {
  const { t } = useTranslation()
  if (reasons.length === 0) return null
  return (
    <p
      className={cn(
        "flex items-start gap-1.5 text-xs font-medium leading-5",
        getIndicatorTextColor("warning"),
        className
      )}
    >
      <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{reasons.map(reason => t(reasonLabelKey(reason))).join(" · ")}</span>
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
      aria-label={`${t("View details")}: ${domain}`}
      className={cn(
        "block max-w-full truncate rounded-md text-left text-sm font-semibold hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        className
      )}
    >
      {domain}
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
      {t("Allowing a site exempts it from the handover penalty. Nothing is deleted.")}
    </p>
  )
}

export function totalHandovers(report: ExposureReport): number {
  return report.handedOver.reduce((sum, group) => sum + group.siteCount, 0)
}

export function watcherShare(watcher: Watcher, sitesVisited: number): number {
  if (sitesVisited <= 0) return 0
  return Math.round((watcher.siteCount / sitesVisited) * 100)
}

export interface WeekBucket {
  start: number
  count: number
}

const WEEK_BUCKETS = 7
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Split personal-data events into seven day buckets that start at `since`.
 * The upper bound matches `buildWeeklyDigest`, which includes an event at
 * exactly `now` (the end of the seven-day window).
 */
export function buildWeekBuckets(since: number, events: PIIDetectionEvent[]): WeekBucket[] {
  const buckets: WeekBucket[] = Array.from({ length: WEEK_BUCKETS }, (_, index) => ({
    start: since + index * DAY_MS,
    count: 0,
  }))
  const windowEnd = since + WEEK_BUCKETS * DAY_MS
  for (const event of events) {
    if (!event || typeof event.timestamp !== "number" || !Number.isFinite(event.timestamp)) continue
    if (event.timestamp < since || event.timestamp > windowEnd) continue
    const index = Math.min(WEEK_BUCKETS - 1, Math.floor((event.timestamp - since) / DAY_MS))
    buckets[index].count += 1
  }
  return buckets
}

export function filterLedgerSites({
  ledger,
  query,
  fieldType,
  reviewOnly,
  allowedOnly,
  isAllowed,
}: {
  ledger: SiteLedgerEntry[]
  query: string
  fieldType: string
  reviewOnly: boolean
  allowedOnly: boolean
  isAllowed: (domain: string) => boolean
}): SiteLedgerEntry[] {
  const q = query.trim().toLowerCase()
  return ledger.filter(site => {
    if (reviewOnly && !site.surprising) return false
    if (allowedOnly && !isAllowed(site.domain)) return false
    if (fieldType !== "all" && !site.fields.includes(fieldType)) return false
    if (q && !site.domain.toLowerCase().includes(q)) return false
    return true
  })
}

export function sortLedgerSites(sites: SiteLedgerEntry[], sort: LedgerSort): SiteLedgerEntry[] {
  const direction = sort.dir === "asc" ? 1 : -1
  return [...sites].sort((a, b) => {
    switch (sort.key) {
      case "site":
        return a.domain.localeCompare(b.domain) * direction
      case "fields":
        return (a.fields.length - b.fields.length) * direction || a.domain.localeCompare(b.domain)
      case "lastSeen": {
        if (a.lastSeen === null && b.lastSeen === null) return a.domain.localeCompare(b.domain)
        if (a.lastSeen === null) return 1
        if (b.lastSeen === null) return -1
        return (a.lastSeen - b.lastSeen) * direction || a.domain.localeCompare(b.domain)
      }
      case "score": {
        if (a.wss === null && b.wss === null) return a.domain.localeCompare(b.domain)
        if (a.wss === null) return 1
        if (b.wss === null) return -1
        return (a.wss - b.wss) * direction || a.domain.localeCompare(b.domain)
      }
    }
  })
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
  const [sortOption, setSortOption] = React.useState<SiteSortOption>("recent")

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
      <SelectTrigger className="h-9 w-full sm:w-44" aria-label={t("Sort sites")}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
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
    reviewCount,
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
        aria-label={`${t("Show only sites that might be forgotten")} (${reviewCount})`}
        className="h-9 px-3 text-sm font-medium"
      >
        <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
        {t("Might be forgotten")}
        <Badge variant="secondary" className="px-1.5 py-0 text-xs">
          {reviewCount}
        </Badge>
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

export function TrackerCompaniesCard({
  watchers,
  sitesVisited,
  totalCompanies,
  onOpenSite,
  title,
  description,
  initialLimit = 8,
}: {
  watchers: Watcher[]
  sitesVisited: number
  totalCompanies: number
  onOpenSite?: (domain: string) => void
  title: string
  description: string
  initialLimit?: number
}) {
  const { t } = useTranslation()
  const idPrefix = React.useId().replace(/:/g, "")
  const [expanded, setExpanded] = React.useState<string | null>(null)
  const [showAll, setShowAll] = React.useState(false)
  const visibleWatchers = showAll ? watchers : watchers.slice(0, initialLimit)

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {watchers.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("No tracker organizations recorded yet.")}
          </p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {visibleWatchers.map((watcher, index) => {
                const share = watcherShare(watcher, sitesVisited)
                const isOpen = expanded === watcher.organization
                const hasDomains = watcher.domains.length > 0
                const panelId = `${idPrefix}-tracker-${index}`
                return (
                  <div
                    key={watcher.organization}
                    className={cn(
                      "rounded-lg border p-4 transition-colors",
                      isOpen ? "bg-muted/50" : "hover:bg-muted/30"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setExpanded(isOpen ? null : watcher.organization)}
                      aria-expanded={isOpen}
                      aria-controls={isOpen ? panelId : undefined}
                      disabled={!hasDomains}
                      title={
                        isOpen
                          ? t("Hide sites for {{company}}", { company: watcher.organization })
                          : t("Show sites for {{company}}", { company: watcher.organization })
                      }
                      className="block w-full rounded-md text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-default"
                    >
                      <span className="flex items-start justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">
                            {watcher.organization}
                          </span>
                          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                            {watcher.categories
                              .map(category => t(categoryLabelKey(category)))
                              .join(", ")}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-start gap-1">
                          <span className="text-2xl font-semibold leading-none tabular-nums">
                            {share}%
                          </span>
                          <ChevronDown
                            className={cn(
                              "mt-0.5 h-3.5 w-3.5 text-muted-foreground transition-transform",
                              isOpen && "rotate-180"
                            )}
                            aria-hidden="true"
                          />
                        </span>
                      </span>
                      <span className="mt-3 block h-1.5 overflow-hidden rounded-full bg-muted">
                        <span
                          className="block h-full rounded-full bg-primary"
                          style={{ width: `${share}%` }}
                        />
                      </span>
                      <span className="mt-2 block text-xs tabular-nums text-muted-foreground">
                        {sitesVisited === 1
                          ? t("{{count}} of 1 site", { count: watcher.siteCount })
                          : t("{{count}} of {{total}} sites", {
                              count: watcher.siteCount,
                              total: sitesVisited,
                            })}
                      </span>
                    </button>
                    {isOpen && hasDomains && (
                      <div id={panelId} className="mt-3 flex flex-wrap gap-1.5 border-t pt-3">
                        {watcher.domains.map(domain => (
                          <button
                            key={domain}
                            type="button"
                            onClick={() => onOpenSite?.(domain)}
                            title={t("View details")}
                            aria-label={`${t("View details")}: ${domain}`}
                            className="rounded-md border border-border bg-background px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          >
                            {domain}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-muted-foreground">
                {t("Showing {{shown}} of {{total}} tracker companies", {
                  shown: visibleWatchers.length,
                  total: totalCompanies,
                })}
              </p>
              {watchers.length > initialLimit && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 shrink-0"
                  onClick={() => setShowAll(previous => !previous)}
                >
                  {showAll
                    ? t("Show fewer")
                    : t("Show all {{count}}", { count: watchers.length })}
                </Button>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
