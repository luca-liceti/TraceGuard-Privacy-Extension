import React, { useCallback, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  Activity,
  BadgeCheck,
  Cookie,
  FileText,
  Fingerprint,
  Key,
  Search,
  ShieldCheck,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { LoadingSpinner } from "@/components/ui/pending"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useSiteDetails } from "@/components/traceguard/site-details-context"
import { ScoreBadge, SortHeader, ariaSort, formatDisplayDate } from "@/components/traceguard/site-display"
import { PageHeader } from "@/components/traceguard/page-header"
import { EmptyFilterState, EmptyStateCard } from "@/components/traceguard/empty-state"
import {
  SAFETY_BAND_ORDER,
  SAFETY_BAND_RANGES,
  bandFor,
  buildBandDistribution,
  buildDetectorStats,
  buildRankingSites,
  groupDataTypesByDomain,
  sortRankingSites,
  summarizeRankings,
} from "@/lib/rankings"
import type {
  RankingBandStat,
  RankingDetectorKey,
  RankingDetectorStat,
  RankingSite,
  RankingSummary,
  SafetyBand,
  SiteSortKey,
  SiteSortState,
} from "@/lib/rankings"
import { getSafetyConfig } from "@/lib/risk-utils"
import { getSafetyBarColor } from "@/lib/theme-utils"
import { useDetectorLogs, useExposureReport, useSettings } from "@/lib/useStorage"
import { cn } from "@/lib/utils"

/**
 * RANKINGS & STATS - the ranked table first.
 *
 * The page answers two questions: which of the sites you visited scored worst,
 * and what pulled the scores down. The ranked table is the main view, with
 * search, sorting, and a safety band filter. A score distribution filters the
 * table, and a detector breakdown shows the average score per detector, how
 * many sites each detector flagged, and the lowest-scoring sites on each.
 *
 * Every number comes from data stored on this device: the site cache for
 * scores and breakdowns, the detector journal for recorded findings, and the
 * footprint report for the personal data types recorded on each site. Clicking
 * a domain opens the shared site details panel, which owns the full breakdown.
 */

const DAY_MS = 24 * 60 * 60 * 1000
const INITIAL_VISIBLE_SITES = 50

const DETECTOR_ICONS: Record<RankingDetectorKey, React.ComponentType<{ className?: string }>> = {
  tracking: Activity,
  cookies: Cookie,
  inputs: Key,
  fingerprinting: Fingerprint,
  reputation: BadgeCheck,
  policy: FileText,
}

const DETECTOR_LABELS: Record<RankingDetectorKey, string> = {
  tracking: "Tracking",
  cookies: "Cookies",
  inputs: "Input Fields",
  fingerprinting: "Fingerprinting",
  reputation: "Reputation",
  policy: "Privacy Policy",
}

function SummaryStrip({
  summary,
  trackerCompanies,
  threshold,
}: {
  summary: RankingSummary
  trackerCompanies: number
  threshold: number
}) {
  const { t } = useTranslation()
  const items = [
    { label: t("Sites analyzed"), value: summary.sitesAnalyzed },
    { label: t("Below {{threshold}}", { threshold }), value: summary.belowThreshold },
    { label: t("Findings recorded"), value: summary.findings },
    { label: t("Tracker companies"), value: trackerCompanies },
    { label: t("Sites holding personal data"), value: summary.sitesWithData },
  ]

  return (
    <Card>
      <CardContent className="grid grid-cols-2 gap-4 p-6 sm:grid-cols-3 lg:grid-cols-5">
        {items.map(item => (
          <div key={item.label}>
            <p className="text-xs text-muted-foreground">{item.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{item.value.toLocaleString()}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

function DistributionList({
  items,
  activeBand,
  onSelect,
}: {
  items: RankingBandStat[]
  activeBand: SafetyBand | "all"
  onSelect: (band: SafetyBand) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="space-y-1">
      {items.map(item => {
        const active = activeBand === item.band
        return (
          <button
            key={item.band}
            type="button"
            onClick={() => onSelect(item.band)}
            aria-pressed={active}
            className={cn(
              "w-full rounded-md px-2 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              active ? "bg-muted ring-1 ring-ring/40" : "hover:bg-muted/50"
            )}
          >
            <span className="flex items-center justify-between gap-2 text-sm">
              <span className="flex items-center gap-2 font-medium">
                <span className={cn("h-2 w-2 rounded-full", getSafetyBarColor(item.band))} aria-hidden="true" />
                {t(item.band)}
                <span className="text-xs font-normal text-muted-foreground">{item.range}</span>
              </span>
              <span className="font-medium tabular-nums">
                {item.count}
                <span className="ml-1 text-xs font-normal text-muted-foreground">({item.pct}%)</span>
              </span>
            </span>
            <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted">
              <span
                className={cn("block h-full rounded-full", getSafetyBarColor(item.band))}
                style={{ width: `${item.pct}%` }}
              />
            </span>
          </button>
        )
      })}
    </div>
  )
}

function DetectorBreakdown({
  stats,
  totalSites,
  onOpenSite,
}: {
  stats: RankingDetectorStat[]
  totalSites: number
  onOpenSite: (domain: string) => void
}) {
  const { t } = useTranslation()

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("What drives the scores")}</CardTitle>
        <CardDescription>
          {t("Average score per detector across {{count}} sites.", { count: totalSites })}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {stats.map(stat => {
          const Icon = DETECTOR_ICONS[stat.key]
          const label = t(DETECTOR_LABELS[stat.key])
          const config = stat.avgScore !== null ? getSafetyConfig(stat.avgScore) : null
          return (
            <div key={stat.key}>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  {label}
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {t("{{affected}} of {{total}} affected", {
                    affected: stat.affectedSites,
                    total: totalSites,
                  })}
                </span>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                  {stat.avgScore !== null && (
                    <div
                      className={cn(
                        "h-full rounded-full",
                        getSafetyBarColor(config?.level ?? "fair")
                      )}
                      style={{ width: `${stat.avgScore}%` }}
                    />
                  )}
                </div>
                <span className="w-14 shrink-0 text-right text-xs font-semibold tabular-nums">
                  {stat.avgScore !== null ? (
                    stat.avgScore
                  ) : (
                    <span className="font-normal text-muted-foreground">{t("No data")}</span>
                  )}
                </span>
              </div>
              {stat.lowestSites.length > 0 && (
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  <span>{t("Lowest:")}</span>
                  {stat.lowestSites.map(site => (
                    <button
                      key={site.domain}
                      type="button"
                      onClick={() => onOpenSite(site.domain)}
                      title={t("View details")}
                      aria-label={`${t("View details")}: ${site.domain} (${label} ${site.score})`}
                      className="max-w-full truncate rounded-md hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      {site.domain} ({site.score})
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
        <p className="border-t pt-3 text-xs text-muted-foreground">
          {t("Scores run from 0 to 100. Higher is safer. Each detector adds a weighted part to the site score. Unrated privacy policies are left out of the score and the policy average.")}
        </p>
      </CardContent>
    </Card>
  )
}

export default function RankingsPage() {
  const { t } = useTranslation()
  const { openSiteDetails } = useSiteDetails()
  const { report, siteCache, isLoading } = useExposureReport()
  const rawLogs = useDetectorLogs()
  const settings = useSettings()

  const threshold = typeof settings?.wssThreshold === "number" && Number.isFinite(settings.wssThreshold)
    ? settings.wssThreshold
    : 60

  // The relative labels ("Today", "3 days ago") are computed from a clock
  // fixed when the page opens, so a render never reads the wall clock and the
  // labels cannot shift while the table is on screen.
  const [now] = useState(() => Date.now())

  const rankedSites = useMemo(() => {
    const dataTypesByDomain = groupDataTypesByDomain(report.handedOver)
    return buildRankingSites({ siteCache, logs: rawLogs, dataTypesByDomain })
  }, [siteCache, rawLogs, report.handedOver])

  const summary = useMemo(() => summarizeRankings(rankedSites, threshold), [rankedSites, threshold])
  const detectorStats = useMemo(() => buildDetectorStats(rankedSites), [rankedSites])
  const distribution = useMemo(() => buildBandDistribution(rankedSites), [rankedSites])

  const [query, setQuery] = useState("")
  const [bandFilter, setBandFilter] = useState<SafetyBand | "all">("all")
  const [sort, setSort] = useState<SiteSortState>({ key: "score", dir: "asc" })
  const [showAll, setShowAll] = useState(false)

  const filteredSites = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rankedSites.filter(site => {
      if (bandFilter !== "all" && bandFor(site.wss) !== bandFilter) return false
      if (q && !site.domain.toLowerCase().includes(q)) return false
      return true
    })
  }, [rankedSites, query, bandFilter])

  const sortedSites = useMemo(() => sortRankingSites(filteredSites, sort), [filteredSites, sort])
  // A full site cache can hold thousands of domains. Render the first 50 rows
  // until the user asks for the rest, so opening the page stays quick.
  const visibleSites = showAll || sortedSites.length <= INITIAL_VISIBLE_SITES
    ? sortedSites
    : sortedSites.slice(0, INITIAL_VISIBLE_SITES)

  const hasFilters = query.trim() !== "" || bandFilter !== "all"

  const handleSort = useCallback((key: SiteSortKey) => {
    setSort(previous =>
      previous.key === key
        ? { key, dir: previous.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "site" || key === "score" ? "asc" : "desc" }
    )
  }, [])

  const handleBandSelect = useCallback((band: SafetyBand) => {
    setBandFilter(previous => (previous === band ? "all" : band))
  }, [])

  const clearFilters = useCallback(() => {
    setQuery("")
    setBandFilter("all")
  }, [])

  const relativeTime = (ts: number | null): string => {
    if (ts === null) return t("Unknown")
    const days = Math.max(0, Math.floor((now - ts) / DAY_MS))
    if (days === 0) return t("Today")
    if (days === 1) return t("1 day ago")
    return t("{{count}} days ago", { count: days })
  }

  const siteSubtitle = (site: RankingSite): string => {
    const parts: string[] = []
    if (site.visitCount !== null) {
      parts.push(
        site.visitCount === 1
          ? t("{{count}} visit", { count: site.visitCount })
          : t("{{count}} visits", { count: site.visitCount })
      )
    }
    if (site.dataTypes.length > 0) {
      const shown = site.dataTypes.slice(0, 2).map(type => t(type)).join(", ")
      const extra = site.dataTypes.length > 2 ? ` +${site.dataTypes.length - 2}` : ""
      parts.push(t("holds {{types}}", { types: `${shown}${extra}` }))
    }
    return parts.join(" · ")
  }

  const sortDescription = (() => {
    switch (sort.key) {
      case "site":
        return sort.dir === "asc" ? t("site name, A to Z") : t("site name, Z to A")
      case "score":
        return sort.dir === "asc" ? t("safety score, lowest first") : t("safety score, highest first")
      case "findings":
        return sort.dir === "asc" ? t("findings, fewest first") : t("findings, most first")
      case "trackers":
        return sort.dir === "asc" ? t("trackers, fewest first") : t("trackers, most first")
      case "lastAnalyzed":
        return sort.dir === "asc" ? t("oldest analysis first") : t("most recent analysis first")
    }
  })()

  const meta = rankedSites.length === 1
    ? t("Based on one site analyzed on this device.")
    : t("Based on {{count}} sites analyzed on this device.", { count: rankedSites.length })

  return (
    <>
      <PageHeader
        title={t("Rankings & Stats")}
        description={t("In-depth analytics of the sites you visited and what loaded on them.")}
        meta={!isLoading && rankedSites.length > 0 ? `${meta} ${t("Scores and findings stay on this device.")}` : undefined}
      />

      {isLoading ? (
        <div className="text-sm text-muted-foreground">
          <LoadingSpinner label={t("Loading...")} />
        </div>
      ) : rankedSites.length === 0 ? (
        <EmptyStateCard
          icon={ShieldCheck}
          title={t("No sites analyzed yet")}
          description={t("Visit some websites and TraceGuard will score them here.")}
        />
      ) : (
        <>
          <SummaryStrip
            summary={summary}
            trackerCompanies={report.totals.organizations}
            threshold={threshold}
          />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-6">
            <Card className="min-w-0">
              <CardHeader>
                <CardTitle>{t("Sites ranked by safety")}</CardTitle>
                <CardDescription>{t("Lowest scores first. Click a domain to open its details.")}</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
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
                  <Select
                    value={bandFilter}
                    onValueChange={value => setBandFilter(value as SafetyBand | "all")}
                  >
                    <SelectTrigger className="h-9 sm:w-44" aria-label={t("Filter by safety band")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t("All safety bands")}</SelectItem>
                      {SAFETY_BAND_ORDER.map(band => (
                        <SelectItem key={band} value={band}>
                          {t(band)} ({SAFETY_BAND_RANGES[band]})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {hasFilters && sortedSites.length > 0 && (
                    <Button variant="ghost" size="sm" className="h-9 sm:ml-auto" onClick={clearFilters}>
                      {t("Clear filters")}
                    </Button>
                  )}
                </div>

                <div className="border-t">
                {sortedSites.length === 0 ? (
                  <EmptyFilterState
                    title={t("No sites match these filters")}
                    description={t("Try a different search or safety band.")}
                    actionLabel={t("Clear filters")}
                    onAction={clearFilters}
                  />
                ) : (
                  <>
                    <Table className="min-w-[760px]">
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="w-10 pl-4 sm:pl-6">#</TableHead>
                          <TableHead aria-sort={ariaSort(sort, "site")}>
                            <SortHeader label={t("Site")} sortKey="site" sort={sort} onSort={handleSort} />
                          </TableHead>
                          <TableHead aria-sort={ariaSort(sort, "score")}>
                            <SortHeader label={t("Score")} sortKey="score" sort={sort} onSort={handleSort} />
                          </TableHead>
                          <TableHead className="text-right" aria-sort={ariaSort(sort, "findings")}>
                            <SortHeader label={t("Findings")} sortKey="findings" sort={sort} onSort={handleSort} />
                          </TableHead>
                          <TableHead className="text-right" aria-sort={ariaSort(sort, "trackers")}>
                            <SortHeader label={t("Trackers")} sortKey="trackers" sort={sort} onSort={handleSort} />
                          </TableHead>
                          <TableHead className="pr-4 sm:pr-6" aria-sort={ariaSort(sort, "lastAnalyzed")}>
                            <SortHeader
                              label={t("Last analyzed")}
                              sortKey="lastAnalyzed"
                              sort={sort}
                              onSort={handleSort}
                            />
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {visibleSites.map((site, index) => {
                          const subtitle = siteSubtitle(site)
                          const exactDate = formatDisplayDate(site.lastAnalyzed)
                          return (
                            <TableRow key={site.domain}>
                              <TableCell className="py-3 pl-4 text-sm tabular-nums text-muted-foreground sm:pl-6">
                                {index + 1}
                              </TableCell>
                              <TableCell className="py-3">
                                <button
                                  type="button"
                                  onClick={() => openSiteDetails(site.domain)}
                                  title={t("View details")}
                                  aria-label={`${t("View details")}: ${site.domain}`}
                                  className="block max-w-[220px] truncate rounded-md text-left text-sm font-medium hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                >
                                  {site.domain}
                                </button>
                                {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
                              </TableCell>
                              <TableCell className="py-3">
                                <div className="flex items-center gap-2">
                                  <ScoreBadge wss={site.wss} />
                                  <span className="text-xs text-muted-foreground">{t(bandFor(site.wss))}</span>
                                </div>
                              </TableCell>
                              <TableCell className="py-3 text-right text-sm tabular-nums">{site.findings}</TableCell>
                              <TableCell className="py-3 text-right text-sm tabular-nums">{site.trackerCount}</TableCell>
                              <TableCell
                                className="whitespace-nowrap py-3 pr-4 text-sm text-muted-foreground sm:pr-6"
                                title={exactDate ?? undefined}
                              >
                                {relativeTime(site.lastAnalyzed)}
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                    <div className="flex flex-col gap-2 border-t px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-start sm:justify-between sm:px-6">
                      <div className="space-y-1">
                        <p>
                          {t("Showing {{shown}} of {{total}} sites", {
                            shown: visibleSites.length,
                            total: rankedSites.length,
                          })}
                          . {t("Sorted by {{sort}}", { sort: sortDescription })}.
                        </p>
                        <p>
                          {t("Findings are recorded detector events from your browsing history; repeat visits add more.")}
                        </p>
                      </div>
                      {sortedSites.length > visibleSites.length && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="shrink-0"
                          onClick={() => setShowAll(true)}
                        >
                          {t("Show all {{count}} sites", { count: sortedSites.length })}
                        </Button>
                      )}
                    </div>
                  </>
                )}
                </div>
              </CardContent>
            </Card>

            <div className="space-y-4 lg:space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>{t("Score distribution")}</CardTitle>
                  <CardDescription>{t("Click a band to filter the table.")}</CardDescription>
                </CardHeader>
                <CardContent>
                  <DistributionList
                    items={distribution}
                    activeBand={bandFilter}
                    onSelect={handleBandSelect}
                  />
                </CardContent>
              </Card>

              <DetectorBreakdown
                stats={detectorStats}
                totalSites={rankedSites.length}
                onOpenSite={openSiteDetails}
              />
            </div>
          </div>
        </>
      )}
    </>
  )
}
