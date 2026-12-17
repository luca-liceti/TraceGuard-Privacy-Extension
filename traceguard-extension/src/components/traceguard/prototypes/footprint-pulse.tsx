import * as React from "react"
import { useTranslation } from "react-i18next"
import {
  Building2,
  CalendarDays,
  CircleCheck,
  FileText,
  Search,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Toggle } from "@/components/ui/toggle"
import { EmptyFilterState, EmptyStateCard } from "@/components/traceguard/empty-state"
import { PageHeader } from "@/components/traceguard/page-header"
import { ScoreBadge, formatDisplayDate } from "@/components/traceguard/site-display"
import type { HandoverGroup, SiteLedgerEntry } from "@/lib/exposure"
import type { WeeklyDigest } from "@/lib/digest"
import { SAFE_WSS_THRESHOLD } from "@/lib/pii"
import { cn } from "@/lib/utils"
import {
  AllowControl,
  AllowNote,
  FieldBadge,
  ReasonBadge,
  TrackerCompaniesCard,
  chartToken,
  fieldIcon,
  formatFieldLabel,
  sortLedgerSites,
  totalHandovers,
  useLedgerFilters,
  type FootprintPrototypeProps,
  type LedgerSort,
} from "./footprint-shared"

type SortOption = "recent" | "lowScore" | "site" | "mostFields"

const SORT_MAP: Record<SortOption, LedgerSort> = {
  recent: { key: "lastSeen", dir: "desc" },
  lowScore: { key: "score", dir: "asc" },
  site: { key: "site", dir: "asc" },
  mostFields: { key: "fields", dir: "desc" },
}

export function FootprintPulse({
  report,
  ledger,
  digest,
  isAllowed,
  onToggleAllow,
  onOpenSite,
  allowSaving,
  allowReady,
}: FootprintPrototypeProps) {
  const { t } = useTranslation()

  const sitesCardRef = React.useRef<HTMLDivElement>(null)
  const [sortOption, setSortOption] = React.useState<SortOption>("recent")
  const {
    query,
    setQuery,
    fieldFilter,
    setFieldFilter,
    reviewOnly,
    setReviewOnly,
    allowedOnly,
    setAllowedOnly,
    filteredSites,
    hasFilters,
    clearFilters,
  } = useLedgerFilters({ ledger, isAllowed })

  const reviewCount = React.useMemo(
    () => ledger.filter(site => site.surprising).length,
    [ledger]
  )
  const reviewSites = React.useMemo(
    () => ledger.filter(site => site.surprising),
    [ledger]
  )
  const sortedSites = React.useMemo(
    () => sortLedgerSites(filteredSites, SORT_MAP[sortOption]),
    [filteredSites, sortOption]
  )

  const selectField = (fieldType: string) => {
    const next = fieldFilter === fieldType ? "all" : fieldType
    setFieldFilter(next)
    if (next !== "all") {
      window.setTimeout(
        () => sitesCardRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }),
        0
      )
    }
  }

  const toggleReviewQueue = () => {
    if (reviewOnly) {
      clearFilters()
      return
    }
    clearFilters()
    setReviewOnly(true)
    window.setTimeout(
      () => sitesCardRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }),
      0
    )
  }

  const meta =
    report.totals.sitesVisited === 1
      ? t("Based on one site analyzed on this device.")
      : t("Based on {{count}} sites analyzed on this device.", {
          count: report.totals.sitesVisited,
        })

  const header = (
    <PageHeader
      title={t("Your Footprint")}
      description={t("What you have handed over, and which tracker companies loaded on those sites. Built from your own browsing, stored only on this device.")}
      meta={meta}
    />
  )

  if (!report.hasData) {
    return (
      <>
        {header}
        <EmptyStateCard
          icon={ShieldCheck}
          title={t("Nothing to show yet")}
          description={t("This page fills in as you browse. It lists the personal data you enter, the sites that received it, and the companies whose trackers loaded alongside.")}
        />
      </>
    )
  }

  return (
    <>
      {header}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-6">
        <HandoverVisualCard
          groups={report.handedOver}
          totalHandovers={totalHandovers(report)}
          totalSites={report.totals.domains}
          highTrustShare={report.totals.highTrustShare}
          activeField={fieldFilter}
          onSelect={selectField}
        />
        <WeeklyPulseCard digest={digest} onOpenSite={onOpenSite} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-6">
        <Card ref={sitesCardRef} className="min-w-0 lg:col-span-8">
          <CardHeader>
            <CardTitle>{t("Sites that hold your data")}</CardTitle>
            <CardDescription>
              {fieldFilter === "all"
                ? t("Every site where you entered personal data. Click a domain to open its details.")
                : t("Sites holding {{field}}. Click a domain to open its details.", {
                    field: formatFieldLabel(fieldFilter, t),
                  })}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {ledger.length > 0 && (
            <div className="flex flex-col gap-2 border-t p-4 sm:flex-row sm:flex-wrap sm:items-center sm:px-6">
              <div className="relative sm:w-56">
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
              <Select value={sortOption} onValueChange={value => setSortOption(value as SortOption)}>
                <SelectTrigger className="h-9 sm:w-44" aria-label={t("Sort sites")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="recent">{t("Most recent first")}</SelectItem>
                  <SelectItem value="lowScore">{t("Lowest score first")}</SelectItem>
                  <SelectItem value="site">{t("Site name (A to Z)")}</SelectItem>
                  <SelectItem value="mostFields">{t("Most data types")}</SelectItem>
                </SelectContent>
              </Select>
              <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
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
                {hasFilters && sortedSites.length > 0 && (
                  <Button variant="ghost" size="sm" className="h-9" onClick={clearFilters}>
                    {t("Clear filters")}
                  </Button>
                )}
              </div>
            </div>
            )}

            <div className="border-t">
              {ledger.length === 0 ? (
                <p className="px-4 py-10 text-center text-sm text-muted-foreground sm:px-6">
                  {t("No personal data recorded yet.")}
                </p>
              ) : sortedSites.length === 0 ? (
                <EmptyFilterState
                  title={t("No sites match these filters")}
                  description={t("Try a different search, data type, or clear the filters.")}
                  actionLabel={t("Clear filters")}
                  onAction={clearFilters}
                />
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 sm:px-6">
                    {sortedSites.map(site => (
                      <SitePulseCard
                        key={site.domain}
                        site={site}
                        isAllowed={isAllowed}
                        onToggleAllow={onToggleAllow}
                        onOpenSite={onOpenSite}
                        allowSaving={allowSaving}
                        allowReady={allowReady}
                      />
                    ))}
                  </div>
                  <div className="flex flex-col gap-1 border-t px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
                    <span>
                      {t("Showing {{shown}} of {{total}} sites", {
                        shown: sortedSites.length,
                        total: ledger.length,
                      })}
                    </span>
                    <AllowNote />
                  </div>
                </>
              )}
            </div>
          </CardContent>
        </Card>

        <div className="space-y-4 lg:col-span-4 lg:space-y-6">
          <TrackerCompaniesCard
            watchers={report.watchers}
            sitesVisited={report.totals.sitesVisited}
            totalCompanies={report.totals.organizations}
            onOpenSite={onOpenSite}
            title={t("Who follows you")}
            description={t("Tracker companies ranked by share of the sites you visited.")}
            initialLimit={6}
            ranked
          />
          <ReviewQueueCard
            sites={reviewSites}
            reviewOnly={reviewOnly}
            onOpenSite={onOpenSite}
            onToggleReview={toggleReviewQueue}
          />
        </div>
      </div>
    </>
  )
}

function HandoverVisualCard({
  groups,
  totalHandovers,
  totalSites,
  highTrustShare,
  activeField,
  onSelect,
}: {
  groups: HandoverGroup[]
  totalHandovers: number
  totalSites: number
  highTrustShare: number | null
  activeField: string
  onSelect: (fieldType: string) => void
}) {
  const { t } = useTranslation()
  const safeTotal = totalHandovers > 0 ? totalHandovers : 1

  return (
    <Card className="min-w-0 lg:col-span-8">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="min-w-0 space-y-1">
          <CardTitle>{t("What you handed over")}</CardTitle>
          <CardDescription>
            {t("Handovers by data type across your sites. Click one to filter the site cards.")}
          </CardDescription>
        </div>
        {highTrustShare !== null && (
          <div className="rounded-md border px-3 py-2 text-right">
            <p className="text-xs text-muted-foreground">{t("On trusted sites")}</p>
            <p className="text-lg font-semibold leading-tight tabular-nums">{highTrustShare}%</p>
          </div>
        )}
      </CardHeader>
      <CardContent>
        {groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("No personal data recorded yet.")}</p>
        ) : (
        <>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-3xl font-semibold tracking-tight tabular-nums">{totalHandovers}</p>
            <p className="text-xs text-muted-foreground">
              {t("handovers across {{count}} sites", { count: totalSites })}
            </p>
          </div>
          <Badge variant="secondary" className="font-normal">
            {t("{{count}} data types", { count: groups.length })}
          </Badge>
        </div>

        <div
          className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-muted"
          aria-hidden="true"
        >
          {groups.map((group, index) => (
            <span
              key={group.fieldType}
              className="h-full"
              style={{
                width: `${(group.siteCount / safeTotal) * 100}%`,
                backgroundColor: chartToken(index),
              }}
            />
          ))}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {groups.map((group, index) => {
            const Icon = fieldIcon(group.fieldType)
            const label = formatFieldLabel(group.fieldType, t)
            const active = activeField === group.fieldType
            const percent = totalHandovers > 0 ? Math.round((group.siteCount / totalHandovers) * 100) : 0
            return (
              <button
                key={group.fieldType}
                type="button"
                onClick={() => onSelect(group.fieldType)}
                aria-pressed={active}
                title={
                  active
                    ? t("Show every site")
                    : t("Show sites holding {{field}}", { field: label })
                }
                className={cn(
                  "flex items-center gap-3 rounded-md border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                  active ? "bg-muted ring-1 ring-ring/40" : "hover:bg-muted/40"
                )}
              >
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted"
                  style={{ color: chartToken(index) }}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{label}</span>
                  <span className="block text-xs tabular-nums text-muted-foreground">
                    {group.siteCount === 1
                      ? t("{{count}} site", { count: group.siteCount })
                      : t("{{count}} sites", { count: group.siteCount })}
                    {" · "}
                    {percent}% {t("of handovers")}
                  </span>
                </span>
                {group.surprisingCount > 0 && (
                  <span
                    className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-muted-foreground"
                    title={t("{{count}} handovers flagged to review", {
                      count: group.surprisingCount,
                    })}
                  >
                    <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
                    {group.surprisingCount}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        <p className="mt-4 border-t pt-3 text-xs text-muted-foreground">
          {t("A handover counts as trusted when the site scored {{threshold}} or above, or the entry was expected.", {
            threshold: SAFE_WSS_THRESHOLD,
          })}
        </p>
        </>
        )}
      </CardContent>
    </Card>
  )
}

function WeeklyPulseCard({
  digest,
  onOpenSite,
}: {
  digest: WeeklyDigest
  onOpenSite?: (domain: string) => void
}) {
  const { t } = useTranslation()

  return (
    <Card className="min-w-0 lg:col-span-4">
      <CardHeader>
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <CardTitle>{t("Last 7 days")}</CardTitle>
            <CardDescription>{t("from data stored on this device")}</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex gap-3 rounded-md border p-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <FileText className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted-foreground">{t("Personal information you entered")}</p>
            {digest.handovers === 0 ? (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t("No personal information entered this week.")}
              </p>
            ) : (
              <>
                <p className="mt-0.5 text-lg font-semibold tabular-nums">
                  {digest.handovers}{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    {digest.handoverSites === 1
                      ? t("on {{count}} site", { count: digest.handoverSites })
                      : t("on {{count}} sites", { count: digest.handoverSites })}
                  </span>
                </p>
                {digest.fields.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {digest.fields.map(fieldType => (
                      <FieldBadge key={fieldType} fieldType={fieldType} />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <div className="flex gap-3 rounded-md border p-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted-foreground">
              {t("Sites below {{threshold}}", { threshold: digest.threshold })}
            </p>
            {digest.lowScoreSites === 0 ? (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t("No site scored below {{threshold}} this week.", {
                  threshold: digest.threshold,
                })}
              </p>
            ) : (
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-lg font-semibold tabular-nums">
                {digest.lowScoreSites}
                <span className="flex flex-wrap gap-x-2 text-xs font-normal text-muted-foreground">
                  {digest.lowScoreSiteList.map(site => (
                    <button
                      key={site.domain}
                      type="button"
                      title={t("View details")}
                      aria-label={`${t("View details")}: ${site.domain} (${site.wss})`}
                      onClick={() => onOpenSite?.(site.domain)}
                      className="rounded-md hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      {site.domain} ({site.wss})
                    </button>
                  ))}
                </span>
              </p>
            )}
          </div>
        </div>

        <div className="flex gap-3 rounded-md border p-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Building2 className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted-foreground">{t("Tracker companies seen")}</p>
            {digest.trackerOrganizations.length === 0 ? (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t("No tracker companies were recorded this week.")}
              </p>
            ) : (
              <>
                <p className="mt-0.5 text-lg font-semibold tabular-nums">
                  {digest.trackerOrganizations.length}
                </p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {digest.trackerOrganizations.map(organization => (
                    <Badge
                      key={organization}
                      variant="outline"
                      className="font-normal text-muted-foreground shadow-none"
                    >
                      {organization}
                    </Badge>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

function SitePulseCard({
  site,
  isAllowed,
  onToggleAllow,
  onOpenSite,
  allowSaving,
  allowReady,
}: {
  site: SiteLedgerEntry
  isAllowed: (domain: string) => boolean
  onToggleAllow: (domain: string) => void
  onOpenSite?: (domain: string) => void
  allowSaving?: boolean
  allowReady?: boolean
}) {
  const { t } = useTranslation()
  const lastSeen = formatDisplayDate(site.lastSeen) ?? t("Unknown")

  return (
    <div className="flex h-full flex-col rounded-md border p-4 transition-colors hover:border-ring/40">
      <div className="flex-1">
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => onOpenSite?.(site.domain)}
            title={t("View details")}
            aria-label={`${t("View details")}: ${site.domain}`}
            className="min-w-0 truncate rounded-md text-left text-sm font-medium hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            {site.domain}
          </button>
          <ScoreBadge wss={site.wss} />
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {site.visitCount === 1
            ? t("{{count}} visit", { count: site.visitCount })
            : t("{{count}} visits", { count: site.visitCount })}
          {" · "}
          {site.trackerCount === 1
            ? t("{{count}} tracker company", { count: site.trackerCount })
            : t("{{count}} tracker companies", { count: site.trackerCount })}
        </p>
        <div className="mt-3 flex flex-wrap gap-1">
          {site.fields.map(fieldType => (
            <FieldBadge key={fieldType} fieldType={fieldType} />
          ))}
        </div>
        {site.reasons.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {site.reasons.map(reason => (
              <ReasonBadge key={reason} reason={reason} />
            ))}
          </div>
        )}
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 border-t pt-3">
        <span className="text-xs text-muted-foreground">
          {t("Last seen {{date}}", { date: lastSeen })}
        </span>
        <AllowControl
          domain={site.domain}
          allowed={isAllowed(site.domain)}
          saving={allowSaving}
          ready={allowReady}
          onToggle={onToggleAllow}
        />
      </div>
    </div>
  )
}

function ReviewQueueCard({
  sites,
  reviewOnly,
  onOpenSite,
  onToggleReview,
}: {
  sites: SiteLedgerEntry[]
  reviewOnly: boolean
  onOpenSite?: (domain: string) => void
  onToggleReview: () => void
}) {
  const { t } = useTranslation()
  const shown = sites.slice(0, 4)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <TriangleAlert className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          {t("Worth a second look")}
        </CardTitle>
        <CardDescription>
          {sites.length === 0
            ? t("No handovers look forgotten right now.")
            : t("{{count}} sites match a forgotten-data rule.", { count: sites.length })}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {sites.length === 0 ? (
          <div className="flex items-center gap-2 rounded-md border p-3 text-sm text-muted-foreground">
            <CircleCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("Nothing needs a second look.")}</span>
          </div>
        ) : (
          <>
            <div className="space-y-2">
              {shown.map(site => (
                <div key={site.domain} className="rounded-md border p-3">
                  <button
                    type="button"
                    onClick={() => onOpenSite?.(site.domain)}
                    title={t("View details")}
                    aria-label={`${t("View details")}: ${site.domain}`}
                    className="block max-w-full truncate rounded-md text-left text-sm font-medium hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    {site.domain}
                  </button>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {site.reasons.map(reason => (
                      <ReasonBadge key={reason} reason={reason} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {sites.length > shown.length && (
              <p className="text-xs text-muted-foreground">
                {t("+{{count}} more", { count: sites.length - shown.length })}
              </p>
            )}
            <Button
              variant={reviewOnly ? "secondary" : "outline"}
              size="sm"
              className="h-9 w-full"
              onClick={onToggleReview}
            >
              {reviewOnly ? t("Show all sites") : t("Show these sites")}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  )
}
