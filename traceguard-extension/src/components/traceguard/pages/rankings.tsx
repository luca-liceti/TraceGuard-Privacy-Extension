import React, { useMemo, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import {
  Area,
  AreaChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from "recharts"
import {
  Activity,
  AlertCircle,
  ChevronRight,
  Key,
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
import {
  ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart"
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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { StatCard } from "@/components/ui/stat-card"
import { LoadingSpinner } from "@/components/ui/pending"
import {
  useActivityLogsState,
  useDetectorLogsState,
  useSettingsState,
  useSiteCache,
} from "@/lib/useStorage"
import { cn } from "@/lib/utils"
import { isThreatLog } from "@/lib/risk-utils"
import { SafetyBadge } from "@/components/traceguard/safety-badge"
import { POLICY_UNRATED_SCORE } from "@/lib/scoring"
import { localDateKey, startOfToday } from "@/lib/score-history"
import { useSiteDetails } from "@/components/traceguard/site-details-context"
import type { ScoreBreakdown, SiteRiskData } from "@/lib/types"

/**
 * RANKINGS & STATS - which sites need a look, and where findings come from.
 *
 * The table of lowest-scoring sites leads the body so the reader sees the
 * actionable list first. Three metric tiles sit above it; both charts follow
 * it. The findings chart owns its own range control, and every other number
 * states its period (the last 30 days, or the current site cache), so moving
 * the chart control never changes a figure elsewhere on the page.
 */

export type RankingRange = "1d" | "7d" | "30d"

/** The period the activity tiles, detector split, and detector averages cover. */
export const ACTIVITY_RANGE: RankingRange = "30d"

export const FINDING_DETECTORS = ["tracking", "cookies", "inputs", "reputation", "policy"] as const
export type FindingDetector = typeof FINDING_DETECTORS[number]

const DETECTOR_LABELS: Record<FindingDetector, string> = {
  tracking: "Tracking",
  cookies: "Cookies",
  inputs: "Input Fields",
  reputation: "Reputation",
  policy: "Privacy Policy",
}

// The six signals that make up the WSS, in the order the score weights them.
// `input` is the breakdown key; the detector log calls the same signal `inputs`.
const SIGNALS: Array<{ key: keyof ScoreBreakdown; label: string }> = [
  { key: "tracking", label: "Tracking" },
  { key: "cookies", label: "Cookies" },
  { key: "input", label: "Input Fields" },
  { key: "reputation", label: "Reputation" },
  { key: "policy", label: "Privacy Policy" },
  { key: "fingerprinting", label: "Fingerprinting" },
]

/** First moment included by a range. "Last 7 days" means today plus six days. */
export function startOfRange(now: number, range: RankingRange): number {
  const start = startOfToday(now)
  if (range === "1d") return start
  const date = new Date(start)
  date.setDate(date.getDate() - (range === "7d" ? 6 : 29))
  return date.getTime()
}

/**
 * A detector's average safety, as a labelled bar.
 *
 * Kept as a progressbar instead of a plain bar so a screen reader gets the
 * detector name, the bounds, and the value.
 */
export function SafetyScoreBar({ label, score, hasData }: { label: string; score: number; hasData: boolean }) {
  const { t } = useTranslation()
  const rounded = Math.round(score)
  // One accent, like the Overview. The score number and the risk badge carry
  // the severity; a row of four saturated bars would drown them out.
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

/** One point in the findings chart. */
export interface ActivityPoint {
  date: string
  events: number
}

/**
 * Counts privacy findings per hour for today, or per day for 7 and 30 days.
 *
 * Today stops at the current hour. Plotting the rest of the day as zero would
 * draw a cliff that has not happened yet.
 */
export function buildActivitySeries(
  logs: Array<{ timestamp: number }>,
  range: RankingRange,
  now: number
): ActivityPoint[] {
  const start = startOfToday(now)

  if (range === "1d") {
    const currentHour = new Date(now).getHours()
    const counts = new Array<number>(currentHour + 1).fill(0)
    for (const log of logs) {
      if (log.timestamp < start || log.timestamp > now) continue
      const hour = new Date(log.timestamp).getHours()
      if (hour <= currentHour) counts[hour] += 1
    }
    return counts.map((events, hour) => {
      const date = new Date(start)
      date.setHours(hour, 0, 0, 0)
      return { date: date.toISOString(), events }
    })
  }

  const days = range === "7d" ? 7 : 30
  const points: ActivityPoint[] = []
  const indexByDate = new Map<string, number>()
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(start)
    date.setDate(date.getDate() - i)
    const key = localDateKey(date.getTime())
    indexByDate.set(key, points.length)
    points.push({ date: key, events: 0 })
  }

  const first = new Date(start)
  first.setDate(first.getDate() - (days - 1))
  const firstTimestamp = first.getTime()
  for (const log of logs) {
    if (log.timestamp < firstTimestamp || log.timestamp > now) continue
    const index = indexByDate.get(localDateKey(log.timestamp))
    if (index !== undefined) points[index].events += 1
  }
  return points
}

/** Finding counts per detector inside the selected range. */
export function detectorCountsInRange(
  logs: Array<{ timestamp: number; detector: string }>,
  range: RankingRange,
  now: number
): Record<FindingDetector, number> {
  const start = startOfRange(now, range)
  const counts: Record<FindingDetector, number> = {
    tracking: 0,
    cookies: 0,
    inputs: 0,
    reputation: 0,
    policy: 0,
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
 *
 * The old table averaged the scores of finding logs, which only included the
 * bad results and made every detector look worse than it was. This uses the
 * current per-site breakdown, so the number matches the score the popup shows.
 * The neutral policy sentinel (50, "found but not rated") is excluded, because
 * it is not a rating and would drag the average toward the middle.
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

function formatSiteDate(value: number | string | undefined, language: string): string | null {
  const timestamp = typeof value === "number"
    ? value
    : typeof value === "string"
      ? Date.parse(value)
      : NaN
  if (!Number.isFinite(timestamp)) return null
  return new Date(timestamp).toLocaleDateString(language, { year: "numeric", month: "short", day: "numeric" })
}

export default function RankingsPage() {
  const { t, i18n } = useTranslation()
  const { openSiteDetails } = useSiteDetails()
  const [searchParams, setSearchParams] = useSearchParams()

  const detectorLogsState = useDetectorLogsState()
  const activityState = useActivityLogsState()
  const siteCacheState = useSiteCache()
  const settingsState = useSettingsState()

  const rawLogs = detectorLogsState.logs
  const piiLogs = activityState.logs
  const sites = siteCacheState.sites
  const threshold = settingsState.settings?.wssThreshold ?? 60

  const isLoading = detectorLogsState.isLoading
    || activityState.isLoading
    || siteCacheState.isLoading
    || settingsState.isLoading
  const error = detectorLogsState.error
    || activityState.error
    || siteCacheState.error
    || settingsState.error
  const retryAll = () => {
    detectorLogsState.reload()
    activityState.reload()
    siteCacheState.reload()
    settingsState.reload()
  }

  // Only privacy findings count. Every page visit otherwise writes one routine
  // log per detector, most of them "all clear".
  const logs = useMemo(() => rawLogs.filter(log => log.detector !== "permissions" && isThreatLog(log)), [rawLogs])

  const belowOnly = searchParams.get("below") === "1"
  const [timeRange, setTimeRange] = useState<RankingRange>("30d")
  // The clock is fixed when the page opens, so a count does not change under
  // the reader while they look at it.
  const [now] = useState(() => Date.now())
  const [siteSearch, setSiteSearch] = useState("")
  const [sitePage, setSitePage] = useState(0)
  const [sitePageSize, setSitePageSize] = useState(DEFAULT_PAGE_SIZE)

  // The metric row, detector split, and detector averages cover the last 30
  // days. Only the chart follows its own control, so choosing 7 days there
  // cannot move a 30-day number somewhere else on the page.
  const windowStart = startOfRange(now, ACTIVITY_RANGE)
  const windowLogs = useMemo(
    () => logs.filter(log => log.timestamp >= windowStart && log.timestamp <= now),
    [logs, windowStart, now]
  )
  const windowPii = useMemo(
    () => piiLogs.filter(event => event.timestamp >= windowStart && event.timestamp <= now),
    [piiLogs, windowStart, now]
  )
  const windowLabel = t("over the last 30 days")
  const windowShort = t("Last 30 days")

  const activityData = useMemo(
    () => buildActivitySeries(logs, timeRange, now),
    [logs, timeRange, now]
  )
  const chartTotal = activityData.reduce((sum, point) => sum + point.events, 0)
  // The chart names the period its own control selects.
  const rangeShort = timeRange === "1d"
    ? t("Today")
    : timeRange === "7d"
      ? t("Last 7 days")
      : t("Last 30 days")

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

  const rankedSites = useMemo(
    () => sites
      .map(([, site]) => site)
      .sort((a, b) => a.wss - b.wss || a.domain.localeCompare(b.domain)),
    [sites]
  )
  // Rank numbers come from the full ranked list, so searching or filtering
  // never renumbers the rows that remain.
  const rankByDomain = useMemo(
    () => new Map(rankedSites.map((site, index) => [site.domain, index + 1])),
    [rankedSites]
  )

  const searchedSites = useMemo(() => {
    const query = siteSearch.trim().toLowerCase()
    return rankedSites.filter(site => {
      if (query && !site.domain.toLowerCase().includes(query)) return false
      if (belowOnly && !(site.wss < threshold)) return false
      return true
    })
  }, [rankedSites, siteSearch, belowOnly, threshold])

  const pageCount = Math.max(1, Math.ceil(searchedSites.length / sitePageSize))
  const safePage = Math.min(sitePage, pageCount - 1)
  const pagedSites = pageSlice(searchedSites, safePage, sitePageSize)

  React.useEffect(() => { setSitePage(0) }, [siteSearch, belowOnly, threshold, sitePageSize])
  React.useEffect(() => { setSitePage(page => Math.min(page, pageCount - 1)) }, [pageCount])

  const sitesBelow = sites.filter(([, site]) => site.wss < threshold).length
  const hasSiteFilter = siteSearch.trim().length > 0 || belowOnly

  const activityChartConfig = {
    events: { label: t("Privacy findings"), color: "var(--primary)" },
  } satisfies ChartConfig

  const formatActivityTick = (value: string) => {
    if (timeRange === "1d") {
      return new Date(value).toLocaleTimeString(i18n.language, { hour: "numeric", minute: "2-digit" })
    }
    const [year, month, day] = value.split("T")[0].split("-")
    return new Date(Number(year), Number(month) - 1, Number(day)).toLocaleDateString(i18n.language, {
      month: "short",
      day: "numeric",
    })
  }

  const plural = (count: number, one: string, many: string): string =>
    count === 1 ? t(one, { count }) : t(many, { count })

  const countLabel = hasSiteFilter
    ? t("{{shown}} of {{total}} sites", { shown: searchedSites.length, total: rankedSites.length })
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

  const hasAnyData = sites.length > 0 || logs.length > 0 || piiLogs.length > 0

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <div className="min-w-0">
        <h1 className="text-3xl font-bold tracking-tight">{t("Rankings & Stats")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("Where your risks cluster, which sites score lowest, and how your findings changed.")}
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
              <p className="text-sm font-medium">{t("Could not load your rankings")}</p>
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
            <LoadingSpinner label={t("Loading your rankings")} />
          </CardContent>
        </Card>
      ) : !hasAnyData ? (
        <Card>
          <CardContent>
            <EmptyState
              icon={ShieldUser}
              title={t("No rankings yet")}
              description={t("Visit some websites and TraceGuard will rank them by safety score and show where findings come from.")}
            />
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              title={t("Sites below {{threshold}}", { threshold })}
              value={sitesBelow.toLocaleString(i18n.language)}
              subtitle={t("Current sites below your threshold")}
              icon={ShieldAlert}
              iconColor="text-warning-text"
              href="/rankings?below=1"
            />
            <StatCard
              title={t("Privacy findings")}
              value={windowLogs.length.toLocaleString(i18n.language)}
              subtitle={`${t("Detector findings")} ${windowLabel}.`}
              icon={Activity}
            />
            <StatCard
              title={t("Form entries")}
              value={windowPii.length.toLocaleString(i18n.language)}
              subtitle={`${windowShort} · ${t("Up to the last 100 entries.")}`}
              icon={Key}
            />
          </div>

          <Card
            role="region"
            aria-label={t("Lowest-scoring sites")}
            className="@container/card"
          >
            <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
              <div className="min-w-0 flex-1 space-y-1.5">
                <CardTitle>{t("Lowest-scoring sites")}</CardTitle>
                <CardDescription>
                  {t("Ranked by current safety score, lowest first. Open a site to see what lowered its score.")}
                </CardDescription>
              </div>
              <CardAction>
                <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                  {countLabel}
                </Badge>
              </CardAction>
            </CardHeader>
            <CardContent className="p-0">
              {rankedSites.length === 0 ? (
                <div className="border-t p-6">
                  <EmptyState
                    icon={ShieldUser}
                    title={t("No sites analyzed yet")}
                    description={t("Visit some websites and TraceGuard will rank them by safety score here.")}
                  />
                </div>
              ) : (
                <>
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
                              <TableHead className="w-12 pl-6">#</TableHead>
                              <TableHead>{t("Site")}</TableHead>
                              <TableHead className="pr-6 lg:pr-2">{t("Safety score")}</TableHead>
                              <TableHead className="hidden lg:table-cell lg:pr-6">{t("Last analyzed")}</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {pagedSites.map(site => (
                              <TableRow key={site.domain}>
                                <TableCell className="pl-6 text-sm tabular-nums text-muted-foreground">
                                  {rankByDomain.get(site.domain) ?? "—"}
                                </TableCell>
                                <TableCell>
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
                                </TableCell>
                                <TableCell className="pr-6 lg:pr-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <SafetyBadge score={site.wss} />
                                    <span className="text-xs tabular-nums text-muted-foreground">{site.wss}/100</span>
                                  </div>
                                </TableCell>
                                <TableCell className="hidden text-xs text-muted-foreground lg:table-cell lg:pr-6">
                                  {formatSiteDate(site.lastAnalyzed, i18n.language) ?? "—"}
                                </TableCell>
                              </TableRow>
                            ))}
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
                </>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6">
            <Card role="region" aria-label={t("Privacy findings over time")} className="@container/card flex flex-col lg:col-span-2">
              <CardHeader className="flex flex-col gap-3 space-y-0 @[520px]/card:flex-row @[520px]/card:items-start @[520px]/card:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <CardTitle>{t("Privacy findings over time")}</CardTitle>
                  <CardDescription>
                    {t("Findings recorded by detector")} · {rangeShort}
                  </CardDescription>
                </div>
                {/* The range belongs to this chart, so it sits in this card's header. */}
                <div className="flex w-full shrink-0 @[520px]/card:w-auto">
                  <ToggleGroup
                    type="single"
                    value={timeRange}
                    onValueChange={(value) => value && setTimeRange(value as RankingRange)}
                    variant="outline"
                    aria-label={t("Time range")}
                    className="hidden @[620px]/card:flex"
                  >
                    <ToggleGroupItem value="1d" className="h-8 px-2.5">{t("Today")}</ToggleGroupItem>
                    <ToggleGroupItem value="7d" className="h-8 px-2.5">{t("Last 7 days")}</ToggleGroupItem>
                    <ToggleGroupItem value="30d" className="h-8 px-2.5">{t("Last 30 days")}</ToggleGroupItem>
                  </ToggleGroup>
                  <Select value={timeRange} onValueChange={(value) => setTimeRange(value as RankingRange)}>
                    <SelectTrigger
                      className="h-8 w-full @[460px]/card:w-40 @[620px]/card:hidden"
                      aria-label={t("Select a time range")}
                    >
                      <SelectValue placeholder={t("Last 30 days")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1d">{t("Today")}</SelectItem>
                      <SelectItem value="7d">{t("Last 7 days")}</SelectItem>
                      <SelectItem value="30d">{t("Last 30 days")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col">
                {chartTotal === 0 ? (
                  <EmptyState
                    icon={Activity}
                    title={t("No findings in this period")}
                    description={t("Privacy findings from the sites you visit will appear here.")}
                  />
                ) : (
                  <ChartContainer
                    config={activityChartConfig}
                    role="img"
                    aria-label={`${t("Privacy findings over time")}: ${chartTotal}, ${rangeShort}`}
                    className="aspect-auto min-h-[240px] w-full flex-1"
                  >
                    {/* Recharts keeps the empty first render of an Area chart. The key
                        includes the per-bucket counts, so any change to the series
                        remounts the chart with the current data. */}
                    <AreaChart
                      key={`${timeRange}-${activityData.map(entry => entry.events).join(",")}`}
                      data={activityData}
                      margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="fillFindings" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--color-events)" stopOpacity={0.5} />
                          <stop offset="95%" stopColor="var(--color-events)" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                      <XAxis
                        dataKey="date"
                        tickLine={false}
                        axisLine={false}
                        tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                        tickMargin={8}
                        minTickGap={30}
                        tickFormatter={formatActivityTick}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                        tickMargin={8}
                        allowDecimals={false}
                      />
                      <ChartTooltip
                        cursor={false}
                        content={<ChartTooltipContent indicator="dot" labelFormatter={(value) => formatActivityTick(String(value))} />}
                      />
                      <Area
                        dataKey="events"
                        type="monotone"
                        fill="url(#fillFindings)"
                        stroke="var(--color-events)"
                        strokeWidth={2}
                        isAnimationActive={false}
                        dot={activityData.length < 2 ? { r: 3 } : false}
                      />
                    </AreaChart>
                  </ChartContainer>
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

          <Card role="region" aria-label={t("Detector scores")} className="@container/card">
            <CardHeader>
              <CardTitle>{t("Detector scores")}</CardTitle>
              <CardDescription>
                {t("Average score from each signal across your current sites, weakest first. Sample counts exclude unrated sites.")}
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {detectorAverages.every(row => row.avgSafety === null) ? (
                <EmptyState
                  icon={ShieldUser}
                  title={t("No detector scores yet")}
                  description={t("Visit some websites and TraceGuard will score each detector here.")}
                />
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
        </>
      )}
    </div>
  )
}
