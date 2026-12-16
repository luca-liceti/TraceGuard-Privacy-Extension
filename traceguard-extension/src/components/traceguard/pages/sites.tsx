import React, { useMemo, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import {
  AlertCircle,
  ChevronRight,
  Search,
  ShieldAlert,
  ShieldUser,
  X,
} from "lucide-react"

import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/traceguard/empty-state"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { DEFAULT_PAGE_SIZE, TablePagination, pageSlice } from "@/components/traceguard/table-pagination"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Toggle } from "@/components/ui/toggle"
import { LoadingSpinner } from "@/components/ui/pending"
import {
  useDetectorLogsState,
  useSettingsState,
  useSiteCache,
} from "@/lib/useStorage"
import { cn } from "@/lib/utils"
import { isThreatLog } from "@/lib/risk-utils"
import { SafetyBadge } from "@/components/traceguard/safety-badge"
import { POLICY_UNRATED_SCORE } from "@/lib/scoring"
import { startOfToday } from "@/lib/score-history"
import { isStoppedBeforeLoading } from "@/lib/tracker-status"
import { useSiteDetails } from "@/components/traceguard/site-details-context"
import type { ScoreBreakdown, SiteRiskData } from "@/lib/types"

/**
 * SITES - every site analyzed on this device, plus per-detector safety health.
 *
 * Replaces the bloated Rankings & Stats view: drops visit-multiplied findings
 * and duplicate tiles, keeps the searchable analyzed-sites directory (defaulting
 * to lowest safety score first with a `?below=1` filter), and pairs it with
 * read-only detector safety averages and a 30-day finding share breakdown.
 */

export type SitesRange = "1d" | "7d" | "30d"
export type SiteSortMode = "lowest" | "trackers" | "recent"

/** Period covered by the detector findings share card. */
export const ACTIVITY_RANGE: SitesRange = "30d"

export const FINDING_DETECTORS = [
  "tracking",
  "cookies",
  "inputs",
  "reputation",
  "policy",
  "fingerprinting",
] as const
export type FindingDetector = typeof FINDING_DETECTORS[number]

const DETECTOR_LABELS: Record<FindingDetector, string> = {
  tracking: "Tracking",
  cookies: "Cookies",
  inputs: "Input Fields",
  reputation: "Reputation",
  policy: "Privacy Policy",
  fingerprinting: "Fingerprinting",
}

// The six signals that make up the WSS, in the order the score weights them.
const SIGNALS: Array<{ key: keyof ScoreBreakdown; label: string }> = [
  { key: "tracking", label: "Tracking" },
  { key: "cookies", label: "Cookies" },
  { key: "input", label: "Input Fields" },
  { key: "reputation", label: "Reputation" },
  { key: "policy", label: "Privacy Policy" },
  { key: "fingerprinting", label: "Fingerprinting" },
]

/** First moment included by a range. "Last 7 days" means today plus six days. */
export function startOfRange(now: number, range: SitesRange): number {
  const start = startOfToday(now)
  if (range === "1d") return start
  const date = new Date(start)
  date.setDate(date.getDate() - (range === "7d" ? 6 : 29))
  return date.getTime()
}

/** Counts active (not browser-stopped) trackers recorded on the site, if detailed tracking data exists. */
export function getActiveTrackerCount(site: SiteRiskData): number | null {
  const items = site.enrichedDetails?.trackers?.items
  if (!Array.isArray(items)) return null
  return items.filter(item => !isStoppedBeforeLoading(item.status)).length
}

/** Returns numeric timestamp for lastAnalyzed or lastVisit, or null if unavailable. */
function analyzedTimestamp(site: SiteRiskData): number | null {
  const raw = site.lastAnalyzed ?? site.lastVisit
  if (typeof raw === "number" && Number.isFinite(raw)) return raw
  if (typeof raw === "string") {
    const parsed = Date.parse(raw)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

/**
 * A detector's average safety, as a labelled progress bar.
 */
export function SafetyScoreBar({ label, score, hasData }: { label: string; score: number; hasData: boolean }) {
  const { t } = useTranslation()
  const rounded = Math.round(score)
  const barClass = !hasData ? "bg-muted-foreground/30" : "bg-primary"

  return (
    <div
      className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={hasData ? rounded : 0}
      aria-valuetext={hasData ? `${rounded} ${t("out of 100")}` : t("No data")}
    >
      <div
        className={cn("h-full rounded-full transition-all duration-500", barClass)}
        style={{ width: `${hasData ? rounded : 0}%` }}
      />
    </div>
  )
}

/** Finding counts per detector inside the selected range. */
export function detectorCountsInRange(
  logs: Array<{ timestamp: number; detector: string }>,
  range: SitesRange,
  now: number
): Record<FindingDetector, number> {
  const start = startOfRange(now, range)
  const counts: Record<FindingDetector, number> = {
    tracking: 0,
    cookies: 0,
    inputs: 0,
    reputation: 0,
    policy: 0,
    fingerprinting: 0,
  }
  for (const log of logs) {
    if (log.timestamp < start || log.timestamp > now) continue
    if (log.detector in counts) counts[log.detector as FindingDetector] += 1
  }
  return counts
}

/** One detector's average score across the current site cache. */
export interface DetectorAverage {
  detector: keyof ScoreBreakdown
  label: string
  avgSafety: number | null
  sites: number
}

/**
 * Averages each signal across the sites in the cache.
 * Excludes the neutral policy sentinel (50, "found but not rated").
 */
export function buildDetectorAverages(sites: SiteRiskData[]): DetectorAverage[] {
  const order = new Map(SIGNALS.map((signal, index) => [signal.key, index]))

  const rows = SIGNALS.map(signal => {
    let sum = 0
    let count = 0
    for (const site of sites) {
      const raw = site.breakdown?.[signal.key]
      if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || raw > 100) continue
      if (signal.key === "policy" && raw === POLICY_UNRATED_SCORE) continue
      sum += raw
      count += 1
    }
    const avgSafety = count > 0 ? Math.round(sum / count) : null
    return {
      detector: signal.key,
      label: signal.label,
      avgSafety,
      sites: count,
    }
  })

  return rows.sort((a, b) => {
    if (a.avgSafety === null && b.avgSafety === null) {
      return (order.get(a.detector) ?? 0) - (order.get(b.detector) ?? 0)
    }
    if (a.avgSafety === null) return 1
    if (b.avgSafety === null) return -1
    return a.avgSafety - b.avgSafety || (order.get(a.detector) ?? 0) - (order.get(b.detector) ?? 0)
  })
}

function formatSiteDate(timestamp: number | null, language: string): string | null {
  if (timestamp === null) return null
  return new Date(timestamp).toLocaleDateString(language, { year: "numeric", month: "short", day: "numeric" })
}

export default function SitesPage() {
  const { t, i18n } = useTranslation()
  const { openSiteDetails } = useSiteDetails()
  const [searchParams, setSearchParams] = useSearchParams()

  const detectorLogsState = useDetectorLogsState()
  const siteCacheState = useSiteCache()
  const settingsState = useSettingsState()

  const rawLogs = detectorLogsState.logs
  const sites = siteCacheState.sites
  const threshold = settingsState.settings?.wssThreshold ?? 60

  const isLoading = detectorLogsState.isLoading
    || siteCacheState.isLoading
    || settingsState.isLoading
  const error = detectorLogsState.error
    || siteCacheState.error
    || settingsState.error
  const retryAll = () => {
    detectorLogsState.reload()
    siteCacheState.reload()
    settingsState.reload()
  }

  const logs = useMemo(
    () => rawLogs.filter(log => log.detector !== "permissions" && isThreatLog(log)),
    [rawLogs]
  )

  const belowOnly = searchParams.get("below") === "1"
  const [now] = useState(() => Date.now())
  const [siteSearch, setSiteSearch] = useState("")
  const [sortMode, setSortMode] = useState<SiteSortMode>("lowest")
  const [sitePage, setSitePage] = useState(0)
  const [sitePageSize, setSitePageSize] = useState(DEFAULT_PAGE_SIZE)

  const windowLabel = t("over the last 30 days")

  const detectorCounts = useMemo(
    () => detectorCountsInRange(logs, ACTIVITY_RANGE, now),
    [logs, now]
  )
  const detectorData = useMemo(
    () => FINDING_DETECTORS
      .map(detector => ({
        detector,
        label: t(DETECTOR_LABELS[detector]),
        value: detectorCounts[detector],
      }))
      .filter(entry => entry.value > 0)
      .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label)),
    [detectorCounts, t]
  )
  const totalFindings = detectorData.reduce((sum, entry) => sum + entry.value, 0)

  const detectorAverages = useMemo(
    () => buildDetectorAverages(sites.map(([, site]) => site)),
    [sites]
  )

  // Lowest-first list determines the global rank badge so filtering keeps each site's score rank.
  const lowestFirstSites = useMemo(
    () => sites
      .map(([, site]) => site)
      .sort((a, b) => a.wss - b.wss || a.domain.localeCompare(b.domain)),
    [sites]
  )
  const rankByDomain = useMemo(
    () => new Map(lowestFirstSites.map((site, index) => [site.domain, index + 1])),
    [lowestFirstSites]
  )

  const sortedSites = useMemo(() => {
    if (sortMode === "lowest") return lowestFirstSites
    return [...lowestFirstSites].sort((a, b) => {
      if (sortMode === "trackers") {
        const ta = getActiveTrackerCount(a) ?? -1
        const tb = getActiveTrackerCount(b) ?? -1
        return tb - ta || a.wss - b.wss || a.domain.localeCompare(b.domain)
      }
      const da = analyzedTimestamp(a) ?? 0
      const db = analyzedTimestamp(b) ?? 0
      return db - da || a.wss - b.wss || a.domain.localeCompare(b.domain)
    })
  }, [lowestFirstSites, sortMode])

  const searchedSites = useMemo(() => {
    const query = siteSearch.trim().toLowerCase()
    return sortedSites.filter(site => {
      if (query && !site.domain.toLowerCase().includes(query)) return false
      if (belowOnly && !(site.wss < threshold)) return false
      return true
    })
  }, [sortedSites, siteSearch, belowOnly, threshold])

  const pageCount = Math.max(1, Math.ceil(searchedSites.length / sitePageSize))
  const safePage = Math.min(sitePage, pageCount - 1)
  const pagedSites = pageSlice(searchedSites, safePage, sitePageSize)

  React.useEffect(() => { setSitePage(0) }, [siteSearch, belowOnly, threshold, sortMode, sitePageSize])
  React.useEffect(() => { setSitePage(page => Math.min(page, pageCount - 1)) }, [pageCount])

  const hasSiteFilter = siteSearch.trim().length > 0 || belowOnly

  const plural = (count: number, one: string, many: string): string =>
    count === 1 ? t(one, { count }) : t(many, { count })

  const countLabel = hasSiteFilter
    ? t("{{shown}} of {{total}} sites", { shown: searchedSites.length, total: lowestFirstSites.length })
    : plural(searchedSites.length, "{{count}} site", "{{count}} sites")

  const clearSiteFilters = () => {
    setSiteSearch("")
    if (belowOnly) {
      const next = new URLSearchParams(searchParams)
      next.delete("below")
      setSearchParams(next, { replace: true })
    }
  }

  const handleBelowChange = (pressed: boolean) => {
    const next = new URLSearchParams(searchParams)
    if (pressed) next.set("below", "1")
    else next.delete("below")
    setSearchParams(next, { replace: true })
  }

  const hasAnyData = sites.length > 0

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <div className="min-w-0">
        <h1 className="text-3xl font-bold tracking-tight">{t("Sites")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("Every site analyzed on this device, which ones score lowest, and how each detector scores across them.")}
        </p>
        {sites.length > 0 && (
          <p className="mt-1 text-sm text-muted-foreground">
            {sites.length === 1
              ? t("Based on one site analyzed on this device.")
              : t("Based on {{count}} sites analyzed on this device.", { count: sites.length })}
          </p>
        )}
      </div>

      {error && !isLoading ? (
        <Card role="alert">
          <CardContent className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <AlertCircle className="size-5 text-muted-foreground" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-medium">{t("Could not load analyzed sites")}</p>
              <p className="mx-auto max-w-sm text-xs text-muted-foreground">
                {t("Your data is still on this device. Try again to reload it.")}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={retryAll}>
              {t("Try again")}
            </Button>
          </CardContent>
        </Card>
      ) : isLoading ? (
        <Card>
          <CardContent className="flex items-center justify-center py-12">
            <LoadingSpinner label={t("Loading analyzed sites")} />
          </CardContent>
        </Card>
      ) : !hasAnyData ? (
        <Card>
          <CardContent>
            <EmptyState
              icon={ShieldUser}
              title={t("No sites analyzed yet")}
              description={t("Visit some websites and TraceGuard will analyze their safety score and trackers here.")}
            />
          </CardContent>
        </Card>
      ) : (
        <>
          <Card
            role="region"
            aria-label={t("Analyzed sites")}
            className="@container/card"
          >
            <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
              <div className="min-w-0 flex-1 space-y-1.5">
                <CardTitle>{t("Analyzed sites")}</CardTitle>
                <CardDescription>
                  {t("Open a site to inspect its score breakdown, trackers, cookies, and form entries.")}
                </CardDescription>
              </div>
              <CardAction>
                <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                  {countLabel}
                </Badge>
              </CardAction>
            </CardHeader>
            <CardContent className="p-0">
              <div className="flex flex-col gap-2 border-t px-6 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative w-full sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input
                    value={siteSearch}
                    onChange={(event) => setSiteSearch(event.target.value)}
                    placeholder={t("Search sites...")}
                    aria-label={t("Search sites")}
                    className="h-8 pl-8 pr-8 text-sm"
                  />
                  {siteSearch && (
                    <button
                      type="button"
                      onClick={() => setSiteSearch("")}
                      aria-label={t("Clear search field")}
                      title={t("Clear search field")}
                      className="absolute right-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={sortMode} onValueChange={(value) => setSortMode(value as SiteSortMode)}>
                    <SelectTrigger className="h-8 w-full text-xs sm:w-48" aria-label={t("Sort sites")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="lowest">{t("Lowest score first")}</SelectItem>
                      <SelectItem value="trackers">{t("Most active trackers")}</SelectItem>
                      <SelectItem value="recent">{t("Most recently analyzed")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <Toggle
                    variant="outline"
                    size="sm"
                    pressed={belowOnly}
                    onPressedChange={handleBelowChange}
                    aria-label={t("Show only sites below {{threshold}}", { threshold })}
                    className="h-8 shrink-0 justify-start px-2.5 text-xs sm:justify-center"
                  >
                    <ShieldAlert className="size-3.5" aria-hidden="true" />
                    {t("Below {{threshold}}", { threshold })}
                  </Toggle>
                </div>
              </div>

              {searchedSites.length === 0 ? (
                <div className="border-t">
                  <EmptyState
                    icon={Search}
                    title={t("No matching sites")}
                    description={t("Try another search term or clear the filters.")}
                    action={(
                      <Button variant="outline" size="sm" onClick={clearSiteFilters}>
                        {t("Clear filters")}
                      </Button>
                    )}
                  />
                </div>
              ) : (
                <>
                  <div className="border-t">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-12 pl-6" title={t("Lowest score rank")}>#</TableHead>
                          <TableHead>{t("Site")}</TableHead>
                          <TableHead className="pr-6 md:pr-2">{t("Safety score")}</TableHead>
                          <TableHead className="hidden md:table-cell">{t("Active trackers")}</TableHead>
                          <TableHead className="hidden lg:table-cell lg:pr-6">{t("Last analyzed")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pagedSites.map(site => {
                          const activeTrackers = getActiveTrackerCount(site)
                          const dateStr = formatSiteDate(analyzedTimestamp(site), i18n.language)
                          return (
                            <TableRow key={site.domain}>
                              <TableCell className="pl-6 align-top text-sm tabular-nums text-muted-foreground">
                                {rankByDomain.get(site.domain) ?? "-"}
                              </TableCell>
                              <TableCell className="align-top">
                                <button
                                  type="button"
                                  title={`${t("View details")}: ${site.domain}`}
                                  aria-label={`${t("View details")}: ${site.domain}`}
                                  onClick={() => openSiteDetails(site.domain)}
                                  className="group flex w-full items-start justify-between gap-2 rounded-sm text-left text-sm font-medium hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <span className="min-w-0 break-words">{site.domain.replace(/^www\./, "")}</span>
                                  <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                                </button>
                                {(activeTrackers !== null || dateStr) && (
                                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground md:hidden">
                                    {activeTrackers !== null && (
                                      <span>
                                        {activeTrackers === 1
                                          ? t("{{count}} active tracker", { count: activeTrackers })
                                          : t("{{count}} active trackers", { count: activeTrackers })}
                                      </span>
                                    )}
                                    {dateStr && <span>{dateStr}</span>}
                                  </div>
                                )}
                              </TableCell>
                              <TableCell className="pr-6 align-top md:pr-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <SafetyBadge score={site.wss} />
                                  <span className="text-xs tabular-nums text-muted-foreground">{site.wss}/100</span>
                                </div>
                              </TableCell>
                              <TableCell className="hidden align-top text-sm tabular-nums text-muted-foreground md:table-cell">
                                {activeTrackers !== null ? activeTrackers.toLocaleString(i18n.language) : t("No data")}
                              </TableCell>
                              <TableCell className="hidden align-top text-xs text-muted-foreground lg:table-cell lg:pr-6">
                                {dateStr ?? t("No data")}
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  </div>
                  <div className="border-t px-6 py-3">
                    <TablePagination
                      page={safePage}
                      pageSize={sitePageSize}
                      total={searchedSites.length}
                      onPageChange={setSitePage}
                      onPageSizeChange={(size) => { setSitePageSize(size); setSitePage(0) }}
                      itemLabel="sites"
                    />
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-6">
            <Card role="region" aria-label={t("Detector scores")} className="@container/card">
              <CardHeader>
                <CardTitle>{t("Detector scores")}</CardTitle>
                <CardDescription>
                  {t("Average score from each signal across your current sites, weakest first. Sample counts exclude unrated sites.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {detectorAverages.every(row => row.avgSafety === null) ? (
                  <div className="border-t p-6">
                    <EmptyState
                      icon={ShieldUser}
                      title={t("No detector scores yet")}
                      description={t("Visit some websites and TraceGuard will score each detector here.")}
                    />
                  </div>
                ) : (
                  <div className="border-t">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="pl-6">{t("Detector")}</TableHead>
                          <TableHead>{t("Sites with data")}</TableHead>
                          <TableHead className="pr-6">{t("Average safety")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {detectorAverages.map(row => (
                          <TableRow key={row.detector}>
                            <TableCell className="pl-6 text-sm font-medium">{t(row.label)}</TableCell>
                            <TableCell className="text-sm tabular-nums text-muted-foreground">{row.sites}</TableCell>
                            <TableCell className="pr-6">
                              {row.avgSafety === null ? (
                                <span className="text-xs text-muted-foreground">{t("No data")}</span>
                              ) : (
                                <div className="flex min-w-[96px] items-center gap-2">
                                  <SafetyScoreBar label={t(row.label)} score={row.avgSafety} hasData />
                                  <span className="w-12 shrink-0 text-right text-xs font-semibold tabular-nums">
                                    {row.avgSafety}/100
                                  </span>
                                </div>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card role="region" aria-label={t("Findings by detector")} className="flex flex-col">
              <CardHeader>
                <CardTitle>{t("Findings by detector")}</CardTitle>
                <CardDescription>
                  {t("Share of privacy findings by detector {{period}}.", { period: windowLabel })}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col justify-start">
                {detectorData.length === 0 ? (
                  <EmptyState
                    icon={ShieldUser}
                    title={t("No findings in this period")}
                    description={t("Detector findings from the sites you visit will appear here.")}
                  />
                ) : (
                  <div className="space-y-5">
                    {detectorData.map(entry => {
                      const percent = totalFindings > 0 ? Math.round((entry.value / totalFindings) * 100) : 0
                      return (
                        <div key={entry.detector} className="space-y-1.5">
                          <div className="flex items-start justify-between gap-3 text-sm">
                            <span className="min-w-0 break-words">{entry.label}</span>
                            <span className="shrink-0 tabular-nums text-muted-foreground">
                              {entry.value} · {percent}%
                            </span>
                          </div>
                          <Progress value={percent} aria-hidden="true" className="h-1.5" />
                        </div>
                      )
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}
