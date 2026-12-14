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
import { EmptyState } from "@/components/traceguard/empty-state"
import { Progress } from "@/components/ui/progress"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { useActivityLogs, useDetectorLogs, useSettings, useSiteCache } from "@/lib/useStorage"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { StatCard } from "@/components/ui/stat-card"
import {
  Activity,
  BadgeCheck,
  Cookie,
  FileText,
  Key,
  ShieldAlert,
  ShieldUser,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { isThreatLog } from "@/lib/risk-utils"
import { useSiteDetails } from "@/components/traceguard/site-details-context"

// Detector colors use the theme's chart tokens, so a detector keeps its color
// in the pie, the legend, and the risk table.
const DETECTOR_COLORS: Record<string, string> = {
  tracking:    "var(--chart-1)",
  cookies:     "var(--chart-2)",
  inputs:      "var(--chart-3)",
  reputation:  "var(--chart-4)",
  policy:      "var(--chart-5)",
}

const DETECTOR_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  tracking:    Activity,
  cookies:     Cookie,
  inputs:      Key,
  reputation:  BadgeCheck,
  policy:      FileText,
}

const DETECTOR_LABELS: Record<string, string> = {
  tracking:    "Tracking",
  cookies:     "Cookies",
  inputs:      "Input Fields",
  reputation:  "Reputation",
  policy:      "Privacy Policy",
}

// WSS buckets use a single hue, from full opacity for Excellent to the
// lightest shade for Critical. The bar chart is about shape, not identity.
const WSS_OPACITIES: Record<string, number> = {
  Excellent: 1,
  Good:      0.8,
  Fair:      0.6,
  Poor:      0.4,
  Critical:  0.2,
}

const getActivityConfig = (t: (key: string) => string): ChartConfig => ({
  events: { label: t("Events Detected"), color: "var(--primary)" },
})

const getPieChartConfig = (t: (key: string) => string): ChartConfig => ({
  tracking:    { label: t("Tracking"),    color: DETECTOR_COLORS.tracking },
  cookies:     { label: t("Cookies"),     color: DETECTOR_COLORS.cookies },
  inputs:      { label: t("Input Fields"), color: DETECTOR_COLORS.inputs },
  reputation:  { label: t("Reputation"),  color: DETECTOR_COLORS.reputation },
  policy:      { label: t("Privacy Policy"), color: DETECTOR_COLORS.policy },
})

const getWssConfig = (t: (key: string) => string): ChartConfig => ({
  count: { label: t("Sites"), color: "var(--primary)" },
})

export const RANKING_WINDOW_DAYS = 30
const DAY_MS = 86400000

/** Counts records inside the page's window. The boundary itself counts. */
export function countWithinDays(items: { timestamp: number }[], now: number, days = RANKING_WINDOW_DAYS): number {
  const cutoff = now - days * DAY_MS
  return items.filter(item => item.timestamp >= cutoff).length
}

export type RiskLevel = "Low" | "Medium" | "High" | "Critical"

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

/**
 * A detector's average safety, as a labelled bar.
 *
 * Kept as a progressbar instead of a plain bar so a screen reader gets the
 * detector name, the bounds, and the value.
 */
export function SafetyScoreBar({ label, score, hasData }: { label: string; score: number; hasData: boolean }) {
  const { t } = useTranslation()
  const rounded = Math.round(score)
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
        className={cn("h-full rounded-full bg-primary transition-all duration-500", hasData ? "opacity-80" : "opacity-20")}
        style={{ width: `${hasData ? rounded : 100}%` }}
      />
    </div>
  )
}

export default function RankingsPage() {
  const { t } = useTranslation()
  const { openSiteDetails } = useSiteDetails()
  const rawLogs = useDetectorLogs()
  // Only privacy findings count as threats. Every page visit otherwise writes
  // one routine log per detector, most of them "all clear".
  const logs = useMemo(() => rawLogs.filter(l => l.detector !== "permissions" && isThreatLog(l)), [rawLogs])
  const piiLogs = useActivityLogs()
  const { sites } = useSiteCache()
  const settings = useSettings()
  const threshold = settings?.wssThreshold ?? 60

  const [timeRange, setTimeRange] = useState("1d")
  // The 30-day window is fixed when the page opens, so a count does not change
  // under the reader while they look at it.
  const [now] = useState(() => Date.now())

  // The cards and tables on this page cover the same 30 days as the KPIs.
  // The Activity card states its own range, and the site safety figures are
  // current values from the cache.
  const recentLogs = useMemo(
    () => logs.filter(log => log.timestamp >= now - RANKING_WINDOW_DAYS * DAY_MS),
    [logs, now]
  )

  const heroStats = useMemo(() => {
    const riskEvents = countWithinDays(logs, now)
    const piiEntries = countWithinDays(piiLogs, now)
    const sitesBelow = sites.filter(([, data]) => data.wss < threshold).length
    const avgWSS = sites.length > 0
      ? Math.round(sites.reduce((sum, [, data]) => sum + data.wss, 0) / sites.length)
      : null

    return { riskEvents, piiEntries, sitesBelow, avgWSS }
  }, [logs, piiLogs, sites, now, threshold])

  const activityData = useMemo(() => {
    const daysToSubtract = timeRange === "1d" ? 1 : timeRange === "7d" ? 7 : 30
    const today = new Date()
    today.setHours(0, 0, 0, 0)

    if (timeRange === "1d") {
      const formatHour = (h: number) => `${h % 12 || 12}:00 ${h >= 12 ? "PM" : "AM"}`
      const hours: Record<string, number> = {}
      for (let i = 0; i < 24; i++) hours[formatHour(i)] = 0
      logs.forEach(log => {
        const d = new Date(log.timestamp)
        if (d.getTime() >= today.getTime()) {
          const hourStr = formatHour(d.getHours())
          if (hours[hourStr] !== undefined) hours[hourStr]++
        }
      })
      return Object.entries(hours).map(([date, events]) => ({ date, events }))
    }

    const days: Record<string, number> = {}
    for (let i = daysToSubtract - 1; i >= 0; i--) {
      const d = new Date(today)
      d.setDate(d.getDate() - i)
      days[d.toLocaleDateString(undefined, { month: "short", day: "numeric" })] = 0
    }
    const cutoff = today.getTime() - (daysToSubtract - 1) * 86400000
    logs.forEach(log => {
      const d = new Date(log.timestamp)
      if (d.getTime() >= cutoff) {
        const key = d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
        if (days[key] !== undefined) days[key]++
      }
    })
    return Object.entries(days).map(([date, events]) => ({ date, events }))
  }, [logs, timeRange])

  const leaderboardData = useMemo(() => {
    const domainCounts: Record<string, number> = {}
    recentLogs.forEach(log => {
      domainCounts[log.domain] = (domainCounts[log.domain] || 0) + 1
    })
    const sorted = Object.entries(domainCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
    const total = sorted.reduce((sum, [, count]) => sum + count, 0)
    return sorted.map(([domain, count]) => ({
      domain,
      count,
      pct: total > 0 ? Math.round((count / total) * 100) : 0,
    }))
  }, [recentLogs])

  const categoryData = useMemo(() => {
    const counts: Record<string, number> = {
      tracking: 0, cookies: 0, inputs: 0, reputation: 0, policy: 0,
    }
    recentLogs.forEach(log => {
      if (counts[log.detector] !== undefined) counts[log.detector]++
    })
    return Object.entries(counts)
      .filter(([, count]) => count > 0)
      .map(([name, value]) => ({ name, value, fill: DETECTOR_COLORS[name] }))
  }, [recentLogs])

  const totalCategoryEvents = categoryData.reduce((sum, entry) => sum + entry.value, 0)

  const riskBreakdown = useMemo(() => {
    const stats: Record<string, { sum: number; count: number }> = {
      tracking:    { sum: 0, count: 0 },
      cookies:     { sum: 0, count: 0 },
      inputs:      { sum: 0, count: 0 },
      reputation:  { sum: 0, count: 0 },
      policy:      { sum: 0, count: 0 },
    }
    recentLogs.forEach(log => {
      if (stats[log.detector]) {
        stats[log.detector].sum += log.score
        stats[log.detector].count++
      }
    })
    const order = ["tracking", "cookies", "inputs", "reputation", "policy"]
    return order.map(detector => {
      const data = stats[detector]
      const avgSafety = data.count > 0 ? Math.round(data.sum / data.count) : null
      return { detector, avgSafety, events: data.count, riskLevel: riskLevelFor(avgSafety) }
    })
  }, [recentLogs])

  const wssData = useMemo(() => {
    const bins = { Critical: 0, Poor: 0, Fair: 0, Good: 0, Excellent: 0 }
    sites.forEach(([, data]) => {
      const score = data.wss
      if (score < 20) bins.Critical++
      else if (score < 40) bins.Poor++
      else if (score < 60) bins.Fair++
      else if (score < 80) bins.Good++
      else bins.Excellent++
    })
    const total = Object.values(bins).reduce((sum, value) => sum + value, 0)
    return Object.entries(bins).map(([category, count]) => ({
      category,
      count,
      pct: total > 0 ? Math.round((count / total) * 100) : 0,
      opacity: WSS_OPACITIES[category] ?? 1,
    }))
  }, [sites])

  const wssTotalSites = sites.length

  return (
    <div className="flex flex-col gap-6 @container/main">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">{t("Rankings & Stats")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("In-depth analytics of the sites you visited and what loaded on them.")}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard
          title={t("Risk events")}
          value={heroStats.riskEvents.toLocaleString()}
          subtitle={t("Last 30 days")}
          icon={Activity}
          iconColor="text-primary"
        />
        <StatCard
          title={t("Sites below {{threshold}}", { threshold })}
          value={heroStats.sitesBelow}
          subtitle={t("Current sites below your threshold")}
          icon={ShieldAlert}
          iconColor="text-warning-text"
        />
        <StatCard
          title={t("PII entries")}
          value={heroStats.piiEntries.toLocaleString()}
          subtitle={t("Last 30 days, never their values")}
          icon={Key}
        />
        <StatCard
          title={t("Avg. current safety")}
          value={heroStats.avgWSS !== null ? `${heroStats.avgWSS}/100` : "—"}
          subtitle={
            heroStats.avgWSS !== null
              ? heroStats.avgWSS >= 80 ? t("Mostly safe sites")
              : heroStats.avgWSS >= 60 ? t("Some risky sites")
              : heroStats.avgWSS >= 40 ? t("Many risky sites")
              : t("Mostly risky sites")
              : t("Visit some websites first")
          }
          icon={BadgeCheck}
        />
      </div>

      <Card className="@container/card">
        <CardHeader className="flex flex-col gap-3 space-y-0 @[460px]/card:flex-row @[460px]/card:items-start @[460px]/card:justify-between">
          <div className="min-w-0 space-y-1.5">
            <CardTitle>{t("Activity Volume")}</CardTitle>
            <CardDescription>
              <span className="hidden @[540px]/card:block">
                {t("Volume of privacy risks detected")}{" "}
                {timeRange === "1d" ? t("today") : timeRange === "7d" ? t("over the last 7 days") : t("over the last 30 days")}
              </span>
              <span className="@[540px]/card:hidden">
                {timeRange === "1d" ? t("Today") : timeRange === "7d" ? t("Last 7 days") : t("Last 30 days")}
              </span>
            </CardDescription>
          </div>
          <CardAction className="flex w-full shrink-0 justify-start @[460px]/card:w-auto @[460px]/card:justify-end">
            <ToggleGroup
              type="single"
              value={timeRange}
              onValueChange={val => val && setTimeRange(val)}
              variant="outline"
              className="hidden @[767px]/card:flex"
            >
              <ToggleGroupItem value="1d" className="h-8 px-2.5">{t("Today")}</ToggleGroupItem>
              <ToggleGroupItem value="7d" className="h-8 px-2.5">{t("Last 7 days")}</ToggleGroupItem>
              <ToggleGroupItem value="30d" className="h-8 px-2.5">{t("Last 30 days")}</ToggleGroupItem>
            </ToggleGroup>
            <Select value={timeRange} onValueChange={setTimeRange}>
              <SelectTrigger className="flex w-full @[767px]/card:hidden @[460px]/card:w-40" aria-label={t("Select a time range")}>
                <SelectValue placeholder={t("Last 7 days")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1d">{t("Today")}</SelectItem>
                <SelectItem value="7d">{t("Last 7 days")}</SelectItem>
                <SelectItem value="30d">{t("Last 30 days")}</SelectItem>
              </SelectContent>
            </Select>
          </CardAction>
        </CardHeader>
        <CardContent>
          {activityData.every(entry => entry.events === 0) ? (
            <EmptyState icon={Activity} title={t("No activity yet")} description={t("Threats will appear here as you browse the web.")} />
          ) : (
            <ChartContainer config={getActivityConfig(t)} className="h-56 w-full">
              {/* Recharts keeps the empty first render of an Area chart. The key
                  includes the per-hour counts, so any change to the series
                  remounts the chart with the current data. */}
              <AreaChart key={`${timeRange}-${activityData.map(entry => entry.events).join(",")}`} data={activityData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="fillEvents" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--color-events)" stopOpacity={0.5} />
                    <stop offset="95%" stopColor="var(--color-events)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                <XAxis dataKey="date" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} tickMargin={8} minTickGap={30} />
                <YAxis tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} tickMargin={8} allowDecimals={false} />
                <ChartTooltip cursor={false} content={<ChartTooltipContent indicator="dot" />} />
                <Area dataKey="events" type="monotone" fill="url(#fillEvents)" stroke="var(--color-events)" strokeWidth={2} stackId="a" isAnimationActive={false} />
              </AreaChart>
            </ChartContainer>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("Top offenders")}</CardTitle>
          <CardDescription>{t("Domains with the most privacy findings in the last 30 days.")}</CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          {leaderboardData.length === 0 ? (
            <EmptyState icon={ShieldAlert} title={t("No threats recorded yet")} description={t("Leaderboard will populate as you visit websites.")} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10 pl-6">#</TableHead>
                  <TableHead>{t("Site")}</TableHead>
                  <TableHead className="text-right">{t("Events")}</TableHead>
                  <TableHead className="hidden w-44 pr-6 text-right sm:table-cell">{t("Share")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {leaderboardData.map((entry, index) => (
                  <TableRow key={entry.domain}>
                    <TableCell className="pl-6 text-sm tabular-nums text-muted-foreground">{index + 1}</TableCell>
                    <TableCell className="max-w-0">
                      <button
                        type="button"
                        title={entry.domain}
                        aria-label={`${t("View details")}: ${entry.domain}`}
                        onClick={() => openSiteDetails(entry.domain)}
                        className="block max-w-full truncate text-left text-sm font-medium hover:underline focus-visible:underline focus-visible:outline-none"
                      >
                        {entry.domain.replace(/^www\./, "")}
                      </button>
                    </TableCell>
                    <TableCell className="text-right text-sm font-semibold tabular-nums">{entry.count}</TableCell>
                    <TableCell className="hidden pr-6 sm:table-cell">
                      <div className="flex items-center justify-end gap-2">
                        <Progress
                          value={entry.pct}
                          aria-label={`${t("Share of events")}: ${entry.domain}`}
                          className="h-1.5 w-24"
                        />
                        <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">{entry.pct}%</span>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:gap-6">
        <Card>
          <CardHeader>
            <CardTitle>{t("Threat Categories")}</CardTitle>
            <CardDescription>{t("Distribution of threats by detector type in the last 30 days.")}</CardDescription>
          </CardHeader>
          <CardContent>
            {categoryData.length === 0 ? (
              <EmptyState icon={ShieldUser} title={t("No threats detected yet")} description={t("Category breakdown will appear after browsing.")} />
            ) : (
              <div className="grid items-center gap-4 sm:grid-cols-2">
                <ChartContainer config={getPieChartConfig(t)} className="mx-auto aspect-square h-56">
                  <PieChart>
                    <ChartTooltip content={<ChartTooltipContent hideLabel />} />
                    <Pie
                      data={categoryData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={58}
                      outerRadius={88}
                      stroke="var(--background)"
                      strokeWidth={2}
                      paddingAngle={2}
                      isAnimationActive={false}
                    >
                      {categoryData.map(entry => (
                        <Cell key={entry.name} fill={entry.fill} />
                      ))}
                    </Pie>
                    <text x="50%" y="50%" textAnchor="middle" dominantBaseline="middle">
                      <tspan x="50%" dy="-0.25em" className="fill-foreground text-2xl font-bold">
                        {totalCategoryEvents}
                      </tspan>
                      <tspan x="50%" dy="1.4em" className="fill-muted-foreground text-[11px]">
                        {t("total events")}
                      </tspan>
                    </text>
                  </PieChart>
                </ChartContainer>
                <ul className="space-y-2" aria-label={t("Threat categories")}>
                  {categoryData.map(entry => (
                    <li key={entry.name} className="flex items-center justify-between gap-3 text-sm">
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: entry.fill }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{t(DETECTOR_LABELS[entry.name] || entry.name)}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-3 tabular-nums">
                        <span className="font-medium">{entry.value}</span>
                        <span className="w-9 text-right text-xs text-muted-foreground">
                          {Math.round((entry.value / totalCategoryEvents) * 100)}%
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("Web Safety Score Distribution")}</CardTitle>
            <CardDescription>{t("Current safety ratings across the sites in your cache.")}</CardDescription>
          </CardHeader>
          <CardContent>
            {wssTotalSites === 0 ? (
              <EmptyState icon={ShieldUser} title={t("No sites analyzed yet")} description={t("Visit some websites and TraceGuard will score them here.")} />
            ) : (
              <ChartContainer config={getWssConfig(t)} className="h-56 w-full">
                <BarChart data={wssData} margin={{ top: 20, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="category" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} tickMargin={8} tickFormatter={(value) => t(value)} />
                  <YAxis tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} tickMargin={8} allowDecimals={false} />
                  <ChartTooltip
                    cursor={{ fill: "var(--muted)" }}
                    content={<ChartTooltipContent
                      hideIndicator
                      className="w-[100px] min-w-[100px]"
                      labelFormatter={(label) => t(label)}
                      formatter={(value) => [
                        `${value} ${value === 1 ? t("site") : t("sites")}`,
                        "",
                      ]}
                    />}
                  />
                  <Bar dataKey="count" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                    {wssData.map(entry => (
                      <Cell key={entry.category} fill="var(--primary)" fillOpacity={entry.opacity} />
                    ))}
                    <LabelList
                      dataKey="count"
                      position="top"
                      formatter={(value: number) => value > 0 ? `${value} ${value === 1 ? t("site") : t("sites")}` : ""}
                      className="fill-muted-foreground text-[11px] font-medium"
                    />
                  </Bar>
                </BarChart>
              </ChartContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("Risk Breakdown by Category")}</CardTitle>
          <CardDescription>{t("Average safety score and event count per detector in the last 30 days.")}</CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          {riskBreakdown.every(row => row.events === 0) ? (
            <EmptyState icon={ShieldUser} title={t("All clear")} description={t("Risk breakdown will appear after browsing.")} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">{t("Detector")}</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">{t("Events")}</TableHead>
                  <TableHead>{t("Avg. safety")}</TableHead>
                  <TableHead className="hidden pr-6 text-right sm:table-cell">{t("Level")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {riskBreakdown.map(row => {
                  const Icon = DETECTOR_ICONS[row.detector] ?? Activity
                  return (
                    <TableRow key={row.detector}>
                      <TableCell className="pl-6">
                        <span className="flex flex-col gap-1">
                          <span className="flex items-center gap-2">
                            <Icon className="size-4 shrink-0 text-muted-foreground" />
                            <span className="text-sm font-medium">{t(DETECTOR_LABELS[row.detector] || row.detector)}</span>
                          </span>
                          <span className="flex items-center gap-2 sm:hidden">
                            <span className="text-xs text-muted-foreground">
                              {row.events > 0 ? `${row.events} ${t("events")}` : t("No data")}
                            </span>
                            {row.riskLevel && (
                              <Badge variant="outline" className={cn("px-1.5 text-xs", levelClass(row.riskLevel))}>
                                {t(row.riskLevel)}
                              </Badge>
                            )}
                          </span>
                        </span>
                      </TableCell>
                      <TableCell className="hidden text-right text-sm tabular-nums text-muted-foreground sm:table-cell">
                        {row.events > 0 ? row.events : "—"}
                      </TableCell>
                      <TableCell>
                        <div className="flex min-w-[140px] items-center gap-2">
                          <SafetyScoreBar
                            label={t(DETECTOR_LABELS[row.detector] || row.detector)}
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
                          <Badge variant="outline" className={cn("px-1.5 text-xs", levelClass(row.riskLevel))}>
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
  )
}
