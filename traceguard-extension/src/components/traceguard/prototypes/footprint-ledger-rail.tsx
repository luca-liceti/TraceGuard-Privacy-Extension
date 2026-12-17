import * as React from "react"
import { useTranslation } from "react-i18next"
import { CalendarDays, ChevronRight, Search, ShieldCheck, TriangleAlert } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Toggle } from "@/components/ui/toggle"
import { EmptyFilterState, EmptyStateCard } from "@/components/traceguard/empty-state"
import { PageHeader } from "@/components/traceguard/page-header"
import { ScoreBadge, SortHeader, ariaSort, formatDisplayDate } from "@/components/traceguard/site-display"
import type { HandoverGroup } from "@/lib/exposure"
import type { WeeklyDigest } from "@/lib/digest"
import { SAFE_WSS_THRESHOLD } from "@/lib/pii"
import { getIndicatorTextColor } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"
import {
  AllowControl,
  AllowNote,
  FieldBadge,
  ReasonBadge,
  TrackerCompaniesCard,
  fieldColor,
  fieldIcon,
  formatFieldLabel,
  sortLedgerSites,
  totalHandovers,
  useLedgerFilters,
  type FootprintPrototypeProps,
  type LedgerSort,
  type LedgerSortKey,
} from "./footprint-shared"

export function FootprintLedgerRail({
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

  const tableCardRef = React.useRef<HTMLDivElement>(null)
  const [sort, setSort] = React.useState<LedgerSort>({ key: "lastSeen", dir: "desc" })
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

  const fieldTypes = React.useMemo(
    () => report.handedOver.map(group => group.fieldType),
    [report.handedOver]
  )
  const reviewCount = React.useMemo(
    () => ledger.filter(site => site.surprising).length,
    [ledger]
  )
  const handoverCount = React.useMemo(() => totalHandovers(report), [report])
  const sortedSites = React.useMemo(() => sortLedgerSites(filteredSites, sort), [filteredSites, sort])

  const handleSort = (key: LedgerSortKey) => {
    setSort(previous =>
      previous.key === key
        ? { key, dir: previous.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "site" ? "asc" : "desc" }
    )
  }

  const selectField = (fieldType: string) => {
    const next = fieldFilter === fieldType ? "all" : fieldType
    setFieldFilter(next)
    if (next !== "all" && window.matchMedia?.("(max-width: 1023px)").matches) {
      window.setTimeout(
        () => tableCardRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }),
        0
      )
    }
  }

  const summaryItems = [
    { label: t("Sites with your data"), value: report.totals.domains },
    { label: t("Data handovers"), value: handoverCount },
    { label: t("Data types"), value: report.totals.fieldTypes },
    { label: t("Tracker companies"), value: report.totals.organizations },
    { label: t("Sites to review"), value: reviewCount },
  ]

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

      <Card>
        <CardContent className="grid grid-cols-2 gap-4 p-6 sm:grid-cols-3 xl:grid-cols-5">
          {summaryItems.map(item => (
            <div key={item.label}>
              <p className="text-xs text-muted-foreground">{item.label}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {item.value.toLocaleString()}
              </p>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-6">
        <div className="min-w-0 space-y-4 lg:space-y-6">
        <Card ref={tableCardRef} className="min-w-0">
          <CardHeader>
            <CardTitle>{t("Sites that hold your data")}</CardTitle>
            <CardDescription>
              {fieldFilter === "all"
                ? t("Every site where you entered personal data. Search, filter, or sort the list.")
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
              <Select value={fieldFilter} onValueChange={setFieldFilter}>
                <SelectTrigger className="h-9 sm:w-44" aria-label={t("Filter by data type")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("All data types")}</SelectItem>
                  {fieldTypes.map(fieldType => (
                    <SelectItem key={fieldType} value={fieldType}>
                      {formatFieldLabel(fieldType, t)}
                    </SelectItem>
                  ))}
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
                  <Table className="min-w-[920px]">
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="pl-4 sm:pl-6" aria-sort={ariaSort(sort, "site")}>
                          <SortHeader
                            label={t("Site")}
                            sortKey="site"
                            sort={sort}
                            onSort={handleSort}
                          />
                        </TableHead>
                        <TableHead aria-sort={ariaSort(sort, "fields")}>
                          <SortHeader
                            label={t("Holds")}
                            sortKey="fields"
                            sort={sort}
                            onSort={handleSort}
                          />
                        </TableHead>
                        <TableHead>{t("Flags")}</TableHead>
                        <TableHead aria-sort={ariaSort(sort, "lastSeen")}>
                          <SortHeader
                            label={t("Last seen")}
                            sortKey="lastSeen"
                            sort={sort}
                            onSort={handleSort}
                          />
                        </TableHead>
                        <TableHead className="text-right" aria-sort={ariaSort(sort, "score")}>
                          <SortHeader
                            label={t("Score")}
                            sortKey="score"
                            sort={sort}
                            onSort={handleSort}
                          />
                        </TableHead>
                        <TableHead className="pr-4 text-right sm:pr-6">
                          {t("Allow")}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sortedSites.map(site => (
                        <TableRow key={site.domain}>
                          <TableCell className="py-3 pl-4 sm:pl-6">
                            <button
                              type="button"
                              onClick={() => onOpenSite?.(site.domain)}
                              title={t("View details")}
                              aria-label={`${t("View details")}: ${site.domain}`}
                              className="block max-w-[220px] truncate rounded-md text-left text-sm font-medium hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            >
                              {site.domain}
                            </button>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {site.visitCount === 1
                                ? t("{{count}} visit", { count: site.visitCount })
                                : t("{{count}} visits", { count: site.visitCount })}
                              {" · "}
                              {site.trackerCount === 1
                                ? t("{{count}} tracker company", { count: site.trackerCount })
                                : t("{{count}} tracker companies", { count: site.trackerCount })}
                            </p>
                          </TableCell>
                          <TableCell className="py-3">
                            <div className="flex max-w-[240px] flex-wrap gap-1">
                              {site.fields.map(fieldType => (
                                <FieldBadge key={fieldType} fieldType={fieldType} />
                              ))}
                            </div>
                          </TableCell>
                          <TableCell className="py-3">
                            {site.reasons.length === 0 ? (
                              <span className="text-xs text-muted-foreground">{t("None")}</span>
                            ) : (
                              <div className="flex max-w-[260px] flex-wrap gap-1">
                                {site.reasons.map(reason => (
                                  <ReasonBadge key={reason} reason={reason} />
                                ))}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap py-3 text-sm text-muted-foreground">
                            {formatDisplayDate(site.lastSeen) ?? t("Unknown")}
                          </TableCell>
                          <TableCell className="py-3 text-right">
                            <ScoreBadge wss={site.wss} />
                          </TableCell>
                          <TableCell className="py-3 pr-4 text-right sm:pr-6">
                            <AllowControl
                              domain={site.domain}
                              allowed={isAllowed(site.domain)}
                              saving={allowSaving}
                              ready={allowReady}
                              onToggle={onToggleAllow}
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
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
        <WeeklyCard digest={digest} onOpenSite={onOpenSite} />
        </div>

        <div className="space-y-4 lg:space-y-6">
          <HandedOverCard
            groups={report.handedOver}
            totalSites={report.totals.domains}
            activeField={fieldFilter}
            highTrustShare={report.totals.highTrustShare}
            onSelect={selectField}
          />
          <TrackerCompaniesCard
            watchers={report.watchers}
            sitesVisited={report.totals.sitesVisited}
            totalCompanies={report.totals.organizations}
            onOpenSite={onOpenSite}
            title={t("Tracker companies")}
            description={t("Share of the sites you visited that loaded each company.")}
            initialLimit={5}
          />
        </div>
      </div>
    </>
  )
}

function HandedOverCard({
  groups,
  totalSites,
  activeField,
  highTrustShare,
  onSelect,
}: {
  groups: HandoverGroup[]
  totalSites: number
  activeField: string
  highTrustShare: number | null
  onSelect: (fieldType: string) => void
}) {
  const { t } = useTranslation()

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("What you handed over")}</CardTitle>
        <CardDescription>
          {t("Data types across {{count}} sites. Click one to filter the site list.", {
            count: totalSites,
          })}
        </CardDescription>
        <p className="text-xs text-muted-foreground">
          {t("Click an active data type again to show every site.")}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {groups.length === 0 && (
          <p className="text-xs text-muted-foreground">{t("No personal data recorded yet.")}</p>
        )}
        {groups.map(group => {
          const Icon = fieldIcon(group.fieldType)
          const label = formatFieldLabel(group.fieldType, t)
          const active = activeField === group.fieldType
          const percent = totalSites > 0 ? Math.round((group.siteCount / totalSites) * 100) : 0
          return (
            <div
              key={group.fieldType}
              className={cn(
                "-mx-2 rounded-md px-2 py-1.5 transition-colors",
                active ? "bg-muted ring-1 ring-ring/40" : "hover:bg-muted/40"
              )}
            >
              <button
                type="button"
                onClick={() => onSelect(group.fieldType)}
                aria-pressed={active}
                title={
                  active
                    ? t("Show every site")
                    : t("Show sites holding {{field}}", { field: label })
                }
                className="block w-full rounded-md text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="truncate">{label}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-muted-foreground">
                    {group.siteCount === 1
                      ? t("{{count}} site", { count: group.siteCount })
                      : t("{{count}} sites", { count: group.siteCount })}
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </span>
                <span className="mt-1.5 flex items-center gap-2">
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                    <span
                      className="block h-full rounded-full"
                      style={{ width: `${percent}%`, backgroundColor: fieldColor(group.fieldType) }}
                    />
                  </span>
                  <span className="w-9 shrink-0 text-right text-xs font-semibold tabular-nums">
                    {percent}%
                  </span>
                </span>
                {group.surprisingCount > 0 && (
                  <span
                    className={cn(
                      "mt-1 block text-xs",
                      getIndicatorTextColor("warning")
                    )}
                  >
                    {t("{{count}} flagged to review", { count: group.surprisingCount })}
                  </span>
                )}
              </button>
            </div>
          )
        })}
        {groups.length > 0 && highTrustShare !== null && (
          <p className="border-t pt-3 text-xs text-muted-foreground">
            {t("{{percent}}% of handovers went to trusted sites (scoring {{threshold}} or above, or expected use).", {
              percent: highTrustShare,
              threshold: SAFE_WSS_THRESHOLD,
            })}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

function WeeklyCard({
  digest,
  onOpenSite,
}: {
  digest: WeeklyDigest
  onOpenSite?: (domain: string) => void
}) {
  const { t } = useTranslation()

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          {t("Last 7 days")}
        </CardTitle>
        <CardDescription>{t("from data stored on this device")}</CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-6">
        <div>
          <p className="text-xs text-muted-foreground">{t("Personal information you entered")}</p>
          {digest.handovers === 0 ? (
            <p className="mt-1 text-xs text-muted-foreground">
              {t("No personal information entered this week.")}
            </p>
          ) : (
            <>
              <p className="mt-0.5 text-sm font-semibold tabular-nums">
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

        <div className="border-t pt-4 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
          <p className="text-xs text-muted-foreground">
            {t("Sites below {{threshold}}", { threshold: digest.threshold })}
          </p>
          {digest.lowScoreSites === 0 ? (
            <p className="mt-1 text-xs text-muted-foreground">
              {t("No site scored below {{threshold}} this week.", { threshold: digest.threshold })}
            </p>
          ) : (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold tabular-nums">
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

        <div className="border-t pt-4 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
          <p className="text-xs text-muted-foreground">{t("Tracker companies seen")}</p>
          {digest.trackerOrganizations.length === 0 ? (
            <p className="mt-1 text-xs text-muted-foreground">
              {t("No tracker companies were recorded this week.")}
            </p>
          ) : (
            <>
              <p className="mt-0.5 text-sm font-semibold tabular-nums">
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
      </CardContent>
    </Card>
  )
}
