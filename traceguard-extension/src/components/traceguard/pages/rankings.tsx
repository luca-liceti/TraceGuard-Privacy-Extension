import React, { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from "recharts"
import {
  Activity,
  BadgeCheck,
  ChevronRight,
  Key,
  Search,
  ShieldAlert,
  ShieldUser,
} from "lucide-react"

import {
  Card,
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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { StatCard } from "@/components/ui/stat-card"
import { LoadingSpinner } from "@/components/ui/pending"
import { useActivityLogs, useDetectorLogs, useSettings, useSiteCache } from "@/lib/useStorage"
import { cn } from "@/lib/utils"
import { getSafetyLabel, getSafetyLevel, isThreatLog } from "@/lib/risk-utils"
import { POLICY_UNRATED_SCORE } from "@/lib/scoring"
import { localDateKey, startOfToday } from "@/lib/score-history"
import { useSiteDetails } from "@/components/traceguard/site-details-context"
import { useIsMobile } from "@/hooks/use-mobile"
import type { ScoreBreakdown, SiteRiskData } from "@/lib/types"

/**
 * RANKINGS & STATS - where the risks come from, and which sites need a look.
 *
 * The page is built from the shadcn dashboard blocks: a stat row, an area
 * chart, a donut with a boxed legend, a ranked table, a distribution bar chart,
 * and a detector table. The time control scopes every activity figure on the
 * page. The site figures are current values from the cache, and each card says
 * so, because mixing a 30-day count with a current score without a label is
 * how a dashboard starts to mislead.
 */

export const RANKING_WINDOW_DAYS = 30
const DAY_MS = 86400000

export type RankingRange = "1d" | "7d" | "30d"

export type RiskLevel = "Low" | "Medium" | "High" | "Critical"

export const FINDING_DETECTORS = ["tracking", "cookies", "inputs", "reputation", "policy"] as const
export type FindingDetector = typeof FINDING_DETECTORS[number]

const DETECTOR_LABELS: Record<FindingDetector, string> = {
  tracking: "Tracking",
  cookies: "Cookies",
  inputs: "Input Fields",
  reputation: "Reputation",
  policy: "Privacy Policy",
}

/** The detector log calls the input signal "inputs"; the score breakdown calls it "input". */
function signalKeyForDetector(detector: FindingDetector): keyof ScoreBreakdown {
  return detector === "inputs" ? "input" : detector
}

// The donut is grayscale, like the Overview charts. The largest slice is the
// brightest; the rest recede so the shape reads before the color does.
const GRAY_OPACITIES = [1, 0.8, 0.62, 0.48, 0.35] as const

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

// WSS buckets use a single hue, from full opacity for the worst bucket to the
// lightest for the best. The chart asks where to look, so the worst bucket is
// the one that stands out.
const WSS_OPACITIES: Record<string, number> = {
  Critical: 1,
  Poor: 0.85,
  Fair: 0.7,
  Good: 0.55,
  Excellent: 0.4,
}

/** Counts records inside a rolling window. The boundary itself counts. */
export function countWithinDays(items: { timestamp: number }[], now: number, days = RANKING_WINDOW_DAYS): number {
  const cutoff = now - days * DAY_MS
  return items.filter(item => item.timestamp >= cutoff).length
}

/** First moment included by a range. "Last 7 days" means today plus six days. */
export function startOfRange(now: number, range: RankingRange): number {
  const start = startOfToday(now)
  if (range === "1d") return start
  const date = new Date(start)
  date.setDate(date.getDate() - (range === "7d" ? 6 : 29))
  return date.getTime()
}

/**
 * The level for one detector row.
 *
 * Null when the detector recorded nothing: a missing value is not a good score,
 * and the old default of 100 made an empty detector read "Low".
 */
export function riskLevelFor(avgSafety: number | null): RiskLevel | null {
  if (avgSafety === null) return null
  if (avgSafety >= 80) return "Low"
  if (avgSafety >= 50) return "Medium"
  if (avgSafety >= 20) return "High"
  return "Critical"
}

function levelClass(level: RiskLevel): string {
  switch (level) {
    case "Low":      return "border-success/30 bg-success/10 text-success-text"
    case "Medium":   return "border-warning/30 bg-warning/10 text-warning-text"
    case "High":     return "border-alert/30 bg-alert/10 text-alert-text"
    case "Critical": return "border-destructive/30 bg-destructive/10 text-destructive-text"
  }
}

function safetyBadgeClass(score: number): string {
  switch (getSafetyLevel(score)) {
    case "excellent":
    case "good":
      return "border-success/30 bg-success/10 text-success-text"
    case "fair":
      return "border-warning/30 bg-warning/10 text-warning-text"
    case "poor":
      return "border-alert/30 bg-alert/10 text-alert-text"
    default:
      return "border-destructive/30 bg-destructive/10 text-destructive-text"
  }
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
  riskLevel: RiskLevel | null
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
      riskLevel: riskLevelFor(avgSafety),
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

/** The lowest signal on one site, for the ranked table. */
export interface WeakestArea {
  detector: keyof ScoreBreakdown
  label: string
  score: number
}

/**
 * The signal that most lowered a site's score.
 *
 * The neutral policy sentinel is skipped for the same reason as above: it is
 * not a rating, so calling it the weakest area would blame the site for a
 * missing ToS;DR entry.
 */
export function weakestArea(site: SiteRiskData): WeakestArea | null {
  let weakest: WeakestArea | null = null
  for (const signal of SIGNALS) {
    const raw = site.breakdown?.[signal.key]
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || raw > 100) continue
    if (signal.key === "policy" && raw === POLICY_UNRATED_SCORE) continue
    const score = Math.round(raw)
    if (!weakest || score < weakest.score) {
      weakest = { detector: signal.key, label: signal.label, score }
    }
  }
  return weakest
}

function formatSiteDate(value: number | string | undefined): string | null {
  const timestamp = typeof value === "number"
    ? value
    : typeof value === "string"
      ? Date.parse(value)
      : NaN
  if (!Number.isFinite(timestamp)) return null
  return new Date(timestamp).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
}

export default function RankingsPage() {
  const { t, i18n } = useTranslation()
  const { openSiteDetails } = useSiteDetails()
  const isMobile = useIsMobile()

  const rawLogs = useDetectorLogs()
  // Only privacy findings count. Every page visit otherwise writes one routine
  // log per detector, most of them "all clear".
  const logs = useMemo(() => rawLogs.filter(log => log.detector !== "permissions" && isThreatLog(log)), [rawLogs])
  const piiLogs = useActivityLogs()
  const { sites, isLoading } = useSiteCache()
  const settings = useSettings()
  const threshold = settings?.wssThreshold ?? 60

  const [timeRange, setTimeRange] = useState<RankingRange>("30d")
  // The range is fixed when the page opens, so a count does not change under
  // the reader while they look at it.
  const [now] = useState(() => Date.now())
  const [detectorFocus, setDetectorFocus] = useState<keyof ScoreBreakdown | null>(null)
  const [siteSearch, setSiteSearch] = useState("")
  const [sitePage, setSitePage] = useState(0)
  const [sitePageSize, setSitePageSize] = useState(DEFAULT_PAGE_SIZE)

  const rangeStart = startOfRange(now, timeRange)
  const windowLogs = useMemo(
    () => logs.filter(log => log.timestamp >= rangeStart && log.timestamp <= now),
    [logs, rangeStart, now]
  )
  const windowPii = useMemo(
    () => piiLogs.filter(event => event.timestamp >= rangeStart && event.timestamp <= now),
    [piiLogs, rangeStart, now]
  )

  const periodLong = timeRange === "1d"
    ? t("today")
    : timeRange === "7d"
      ? t("over the last 7 days")
      : t("over the last 30 days")
  const periodShort = timeRange === "1d"
    ? t("Today")
    : timeRange === "7d"
      ? t("Last 7 days")
      : t("Last 30 days")

  const activityData = useMemo(
    () => buildActivitySeries(logs, timeRange, now),
    [logs, timeRange, now]
  )

  const detectorCounts = useMemo(
    () => detectorCountsInRange(logs, timeRange, now),
    [logs, timeRange, now]
  )
  const detectorData = useMemo(
    () => FINDING_DETECTORS
      .map(detector => ({
        detector,
        label: t(DETECTOR_LABELS[detector]),
        value: detectorCounts[detector],
      }))
      .filter(entry => entry.value > 0)
      .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
      .map((entry, index) => ({ ...entry, opacity: GRAY_OPACITIES[index] ?? 0.18 })),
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
  const focusedSites = useMemo(() => {
    if (!detectorFocus) return rankedSites
    return [...rankedSites].sort((a, b) => {
      const aScore = a.breakdown[detectorFocus] ?? 101
      const bScore = b.breakdown[detectorFocus] ?? 101
      return aScore - bScore || a.wss - b.wss || a.domain.localeCompare(b.domain)
    })
  }, [detectorFocus, rankedSites])
  const searchedSites = useMemo(() => {
    const query = siteSearch.trim().toLowerCase()
    if (!query) return focusedSites
    return focusedSites.filter(site => site.domain.toLowerCase().includes(query))
  }, [focusedSites, siteSearch])
  const pagedSites = pageSlice(searchedSites, sitePage, sitePageSize)
  const focusedSignal = detectorFocus ? SIGNALS.find(signal => signal.key === detectorFocus) : null
  const focusedLabel = focusedSignal ? t(focusedSignal.label) : null

  React.useEffect(() => { setSitePage(0) }, [siteSearch, detectorFocus])

  const sitesBelow = sites.filter(([, site]) => site.wss < threshold).length
  const avgWss = sites.length > 0
    ? Math.round(sites.reduce((sum, [, site]) => sum + site.wss, 0) / sites.length)
    : null

  const wssData = useMemo(() => {
    const bins = { Critical: 0, Poor: 0, Fair: 0, Good: 0, Excellent: 0 }
    sites.forEach(([, site]) => {
      const score = site.wss
      if (score < 20) bins.Critical++
      else if (score < 40) bins.Poor++
      else if (score < 60) bins.Fair++
      else if (score < 80) bins.Good++
      else bins.Excellent++
    })
    return Object.entries(bins).map(([category, count]) => ({
      category,
      count,
      opacity: WSS_OPACITIES[category] ?? 1,
    }))
  }, [sites])

  const activityChartConfig = {
    events: { label: t("Privacy findings"), color: "var(--primary)" },
  } satisfies ChartConfig
  const detectorChartConfig = {
    tracking: { label: t("Tracking"), color: "var(--primary)" },
    cookies: { label: t("Cookies"), color: "var(--primary)" },
    inputs: { label: t("Input Fields"), color: "var(--primary)" },
    reputation: { label: t("Reputation"), color: "var(--primary)" },
    policy: { label: t("Privacy Policy"), color: "var(--primary)" },
  } satisfies ChartConfig
  const wssChartConfig = {
    count: { label: t("Sites"), color: "var(--primary)" },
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

  // At 360px the five category names are wider than the plot. Rotating them
  // keeps every label visible instead of hiding the middle ones.
  type AxisTickProps = { x?: number; y?: number; payload?: { value?: string | number } }
  const renderWssTick = ({ x = 0, y = 0, payload }: AxisTickProps) => (
    <text
      x={x}
      y={y}
      dy={4}
      textAnchor={isMobile ? "end" : "middle"}
      fill="var(--muted-foreground)"
      fontSize={10}
      transform={isMobile ? `rotate(-30 ${x} ${y})` : undefined}
    >
      {t(String(payload?.value ?? ""))}
    </text>
  )

  // The site cache is the heaviest read on this page. Showing zeroed KPIs and
  // "No sites analyzed yet" while it decrypts would read as real data.
  if (isLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <LoadingSpinner label={t("Loading your rankings")} />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <div className="flex flex-col gap-3 @[640px]/main:flex-row @[640px]/main:items-start @[640px]/main:justify-between">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold tracking-tight">{t("Rankings & Stats")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Where your risks cluster, which sites score lowest, and how your findings changed.")}
          </p>
          {sites.length > 0 && (
            <p className="mt-1 text-sm text-muted-foreground/80">
              {sites.length === 1
                ? t("Based on one site analyzed on this device.")
                : t("Based on {{count}} sites analyzed on this device.", { count: sites.length })}
            </p>
          )}
        </div>
        <div className="flex w-full shrink-0 @[640px]/main:w-auto">
          <ToggleGroup
            type="single"
            value={timeRange}
            onValueChange={(value) => value && setTimeRange(value as RankingRange)}
            variant="outline"
            aria-label={t("Time range")}
            className="hidden @[560px]/main:flex"
          >
            <ToggleGroupItem value="1d" className="h-8 px-2.5">{t("Today")}</ToggleGroupItem>
            <ToggleGroupItem value="7d" className="h-8 px-2.5">{t("Last 7 days")}</ToggleGroupItem>
            <ToggleGroupItem value="30d" className="h-8 px-2.5">{t("Last 30 days")}</ToggleGroupItem>
          </ToggleGroup>
          <Select value={timeRange} onValueChange={(value) => setTimeRange(value as RankingRange)}>
            <SelectTrigger
              className="w-full @[560px]/main:hidden @[400px]/main:w-44"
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
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title={t("Privacy findings")}
          value={windowLogs.length.toLocaleString()}
          subtitle={`${t("Detector findings")} ${periodLong}.`}
          icon={Activity}
        />
        <StatCard
          title={t("Sites below {{threshold}}", { threshold })}
          value={sitesBelow}
          subtitle={t("Current sites below your threshold")}
          icon={ShieldAlert}
          iconColor="text-warning-text"
        />
        <StatCard
          title={t("PII entries")}
          value={windowPii.length.toLocaleString()}
          subtitle={`${periodShort} · ${t("Up to the last 100 entries.")}`}
          icon={Key}
        />
        <StatCard
          title={t("Average site safety")}
          value={avgWss !== null ? `${avgWss}/100` : "—"}
          subtitle={
            sites.length === 0
              ? t("Visit some websites first")
              : sites.length === 1
                ? t("{{count}} site analyzed", { count: 1 })
                : t("{{count}} sites analyzed", { count: sites.length })
          }
          icon={BadgeCheck}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6">
        <Card role="region" aria-label={t("Privacy findings over time")} className="@container/card flex flex-col lg:col-span-2">
          <CardHeader>
            <CardTitle>{t("Privacy findings over time")}</CardTitle>
            <CardDescription>
              <span className="hidden @[420px]/card:block">
                {t("Findings detected")} {periodLong}
              </span>
              <span className="@[420px]/card:hidden">{periodShort}</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col">
            {windowLogs.length === 0 ? (
              <EmptyState
                icon={Activity}
                title={t("No findings in this period")}
                description={t("Privacy findings from the sites you visit will appear here.")}
              />
            ) : (
              <ChartContainer
                config={activityChartConfig}
                role="img"
                aria-label={`${t("Privacy findings over time")}: ${windowLogs.length}`}
                className="min-h-[280px] w-full flex-1"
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
              {t("Share of privacy findings by detector {{period}}.", { period: periodLong })}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-4">
            {detectorData.length === 0 ? (
              <EmptyState
                icon={ShieldUser}
                title={t("No findings in this period")}
                description={t("Detector findings from the sites you visit will appear here.")}
              />
            ) : (
              <>
                <ChartContainer
                  config={detectorChartConfig}
                  role="img"
                  aria-label={detectorData.map(entry => `${entry.label}: ${entry.value}`).join(", ")}
                  className="mx-auto aspect-square h-44"
                >
                  <PieChart>
                    <ChartTooltip content={<ChartTooltipContent hideLabel />} />
                    <Pie
                      data={detectorData}
                      dataKey="value"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={78}
                      stroke="var(--background)"
                      strokeWidth={2}
                      paddingAngle={2}
                      isAnimationActive={false}
                    >
                      {detectorData.map(entry => (
                        <Cell key={entry.detector} fill="var(--primary)" fillOpacity={entry.opacity} />
                      ))}
                    </Pie>
                    <text x="50%" y="50%" textAnchor="middle" dominantBaseline="middle">
                      <tspan x="50%" dy="-0.25em" className="fill-foreground text-2xl font-semibold">
                        {totalFindings}
                      </tspan>
                      <tspan x="50%" dy="1.4em" className="fill-muted-foreground text-[11px]">
                        {t("findings")}
                      </tspan>
                    </text>
                  </PieChart>
                </ChartContainer>
                <div className="mt-auto overflow-hidden rounded-md border">
                  <div className="divide-y">
                    {detectorData.map(entry => (
                      <button
                        key={entry.detector}
                        type="button"
                        onClick={() => {
                          setDetectorFocus(signalKeyForDetector(entry.detector))
                          document.getElementById("lowest-sites")?.scrollIntoView?.({ behavior: "smooth", block: "start" })
                        }}
                        aria-label={`${t("Show sites with the lowest")} ${entry.label} ${t("score")}`}
                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-sm transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className="size-2.5 shrink-0 rounded-full bg-primary"
                            style={{ opacity: entry.opacity }}
                            aria-hidden="true"
                          />
                          <span className="truncate">{entry.label}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-3 tabular-nums">
                          <span className="font-medium">{entry.value}</span>
                          <span className="w-9 text-right text-xs text-muted-foreground">
                            {totalFindings > 0 ? `${Math.round((entry.value / totalFindings) * 100)}%` : "0%"}
                          </span>
                          <ChevronRight className="hidden size-3.5 text-muted-foreground sm:block" aria-hidden="true" />
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Card
        id="lowest-sites"
        role="region"
        aria-label={t("Lowest-scoring sites")}
        className="@container/card"
      >
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div className="min-w-0 space-y-1.5">
            <CardTitle>
              {focusedLabel
                ? t("Sites with the lowest {{detector}} score", { detector: focusedLabel })
                : t("Lowest-scoring sites")}
            </CardTitle>
            <CardDescription>
              {focusedLabel
                ? t("Ranked by the current {{detector}} score, lowest first. Clear the filter to return to overall safety.", { detector: focusedLabel })
                : t("Ranked by current safety score, lowest first. Open a site to see what lowered its score.")}
            </CardDescription>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {detectorFocus && (
              <Button variant="outline" size="sm" className="h-8" onClick={() => setDetectorFocus(null)}>
                {t("Clear filter")}
              </Button>
            )}
            <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
              {plural(searchedSites.length, "{{count}} site", "{{count}} sites")}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {rankedSites.length === 0 ? (
            <EmptyState
              icon={ShieldUser}
              title={t("No sites analyzed yet")}
              description={t("Visit some websites and TraceGuard will rank them by safety score here.")}
            />
          ) : (
            <>
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  value={siteSearch}
                  onChange={(event) => setSiteSearch(event.target.value)}
                  placeholder={t("Search sites...")}
                  aria-label={t("Search sites")}
                  className="h-8 pl-8 text-sm"
                />
              </div>

              {searchedSites.length === 0 ? (
                <EmptyState
                  icon={Search}
                  title={t("No matching sites")}
                  description={t("Try another search term or clear the filter.")}
                />
              ) : (
                <>
                  <div className="overflow-hidden rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-10 pl-4">#</TableHead>
                          <TableHead>{t("Site")}</TableHead>
                          <TableHead>{t("Safety score")}</TableHead>
                          <TableHead className="hidden md:table-cell">{focusedLabel ?? t("Weakest area")}</TableHead>
                          <TableHead className="hidden lg:table-cell">{t("Last analyzed")}</TableHead>
                          <TableHead className="w-[1%] pr-4 text-right">
                            <span className="sr-only">{t("Actions")}</span>
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pagedSites.map((site, index) => {
                          const weakest = weakestArea(site)
                          const focusScore = detectorFocus ? site.breakdown[detectorFocus] : null
                          return (
                            <TableRow key={site.domain}>
                              <TableCell className="pl-4 text-sm tabular-nums text-muted-foreground">
                                {sitePage * sitePageSize + index + 1}
                              </TableCell>
                              <TableCell className="max-w-[140px] sm:max-w-[220px]">
                                <button
                                  type="button"
                                  title={site.domain}
                                  aria-label={`${t("View details")}: ${site.domain}`}
                                  onClick={() => openSiteDetails(site.domain)}
                                  className="block max-w-full truncate rounded-sm text-left text-sm font-medium hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                >
                                  {site.domain.replace(/^www\./, "")}
                                </button>
                                {detectorFocus ? (
                                  <span className="mt-1 block text-xs text-muted-foreground md:hidden">
                                    {focusedLabel}: {focusScore ?? "—"}
                                  </span>
                                ) : weakest && (
                                  <span className="mt-1 block text-xs text-muted-foreground md:hidden">
                                    {t("Weakest area")}: {t(weakest.label)} {weakest.score}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell>
                                <Badge
                                  variant="outline"
                                  className={cn("px-2 py-0.5 text-xs font-semibold tabular-nums shadow-none", safetyBadgeClass(site.wss))}
                                >
                                  {site.wss} {t(getSafetyLabel(getSafetyLevel(site.wss)))}
                                </Badge>
                              </TableCell>
                              <TableCell className="hidden md:table-cell">
                                {detectorFocus ? (
                                  <span className="text-xs tabular-nums text-muted-foreground">
                                    {focusScore ?? "—"}
                                  </span>
                                ) : weakest ? (
                                  <span className="text-xs text-muted-foreground">
                                    {t(weakest.label)}{" "}
                                    <span className="font-medium tabular-nums text-foreground">{weakest.score}</span>
                                  </span>
                                ) : (
                                  <span className="text-xs text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              <TableCell className="hidden text-xs text-muted-foreground lg:table-cell">
                                {formatSiteDate(site.lastAnalyzed) ?? "—"}
                              </TableCell>
                              <TableCell className="pr-4 text-right">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-7 text-muted-foreground"
                                  aria-label={`${t("Open details")}: ${site.domain}`}
                                  onClick={() => openSiteDetails(site.domain)}
                                >
                                  <ChevronRight className="size-4" aria-hidden="true" />
                                </Button>
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  </div>
                  <TablePagination
                    page={sitePage}
                    pageSize={sitePageSize}
                    total={searchedSites.length}
                    onPageChange={setSitePage}
                    onPageSizeChange={(size) => { setSitePageSize(size); setSitePage(0) }}
                    itemLabel="sites"
                  />
                </>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-6">
        <Card role="region" aria-label={t("Site safety distribution")} className="flex flex-col">
          <CardHeader>
            <CardTitle>{t("Site safety distribution")}</CardTitle>
            <CardDescription>
              {sites.length === 1
                ? t("Current safety rating for the one site in your cache.")
                : t("Current safety ratings across the {{count}} sites in your cache.", { count: sites.length })}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col">
            {sites.length === 0 ? (
              <EmptyState
                icon={ShieldUser}
                title={t("No sites analyzed yet")}
                description={t("Visit some websites and TraceGuard will score them here.")}
              />
            ) : (
              <ChartContainer
                config={wssChartConfig}
                role="img"
                aria-label={wssData.map(entry => `${t(entry.category)}: ${entry.count}`).join(", ")}
                className="min-h-[240px] w-full flex-1"
              >
                <BarChart data={wssData} margin={{ top: 20, right: 10, left: -20, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis
                    dataKey="category"
                    tickLine={false}
                    axisLine={false}
                    tick={renderWssTick}
                    height={isMobile ? 52 : 30}
                    tickMargin={isMobile ? 4 : 8}
                    interval={0}
                    tickFormatter={(value) => t(value)}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                    tickMargin={8}
                    allowDecimals={false}
                  />
                  <ChartTooltip
                    cursor={{ fill: "var(--muted)" }}
                    content={<ChartTooltipContent
                      hideIndicator
                      className="w-[110px] min-w-[110px]"
                      labelFormatter={(label) => t(label)}
                      formatter={(value) => [
                        `${value} ${value === 1 ? t("site") : t("sites")}`,
                        "",
                      ]}
                    />}
                  />
                  <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={56} isAnimationActive={false}>
                    {wssData.map(entry => (
                      <Cell key={entry.category} fill="var(--primary)" fillOpacity={entry.opacity} />
                    ))}
                    <LabelList
                      dataKey="count"
                      position="top"
                      formatter={(value: number) => value > 0 ? `${value}` : ""}
                      className="fill-muted-foreground text-[11px] font-medium"
                    />
                  </Bar>
                </BarChart>
              </ChartContainer>
            )}
          </CardContent>
        </Card>

        <Card role="region" aria-label={t("Detector scores")} className="@container/card">
          <CardHeader>
            <CardTitle>{t("Detector scores")}</CardTitle>
            <CardDescription>
              {t("Average score from each signal across your current sites, weakest first.")}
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
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-6">{t("Detector")}</TableHead>
                    <TableHead>{t("Average safety")}</TableHead>
                    <TableHead className="hidden pr-6 text-right sm:table-cell">{t("Risk level")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detectorAverages.map(row => {
                    return (
                      <TableRow key={row.detector}>
                        <TableCell className="pl-6">
                          <span className="flex flex-col gap-1">
                            <button
                              type="button"
                              onClick={() => setDetectorFocus(current => current === row.detector ? null : row.detector)}
                              aria-pressed={detectorFocus === row.detector}
                              aria-label={`${t("Show sites with the lowest")} ${t(row.label)} ${t("score")}`}
                              className="flex w-fit items-center gap-1.5 rounded-sm text-left hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            >
                              <span className="text-sm font-medium">{t(row.label)}</span>
                              <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
                            </button>
                            {row.riskLevel && (
                              <span className="flex items-center gap-2 sm:hidden">
                                <Badge variant="outline" className={cn("px-1.5 text-xs font-medium", levelClass(row.riskLevel))}>
                                  {t(row.riskLevel)}
                                </Badge>
                              </span>
                            )}
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="flex min-w-[120px] items-center gap-2">
                            <SafetyScoreBar
                              label={t(row.label)}
                              score={row.avgSafety ?? 0}
                              hasData={row.avgSafety !== null}
                            />
                            <span className={cn(
                              "w-12 text-right text-xs font-semibold tabular-nums",
                              row.avgSafety !== null ? "text-foreground" : "text-muted-foreground"
                            )}>
                              {row.avgSafety !== null ? `${row.avgSafety}/100` : "—"}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="hidden pr-6 text-right sm:table-cell">
                          {row.riskLevel ? (
                            <Badge variant="outline" className={cn("px-1.5 text-xs font-medium", levelClass(row.riskLevel))}>
                              {t(row.riskLevel)}
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">{t("No data")}</span>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
