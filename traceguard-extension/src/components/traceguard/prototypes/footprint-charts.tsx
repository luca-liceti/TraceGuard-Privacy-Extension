import * as React from "react"
import { useTranslation } from "react-i18next"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"

import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import { LOW_TRUST_WSS } from "@/lib/exposure"
import { cn } from "@/lib/utils"
import {
  warningSiteCount,
  type CompanyInsight,
  type WeekActivityDay,
} from "./footprint-insights"

/**
 * Charts for the Your Footprint prototypes. Every series comes from the same
 * report and ledger as the lists beside it, so a bar and its row cannot
 * disagree. Each chart is read-only context; the buttons and rows next to it
 * carry the actions.
 */

export function CompanyRiskChart({
  insights,
  maxItems = 6,
  className,
}: {
  insights: CompanyInsight[]
  maxItems?: number
  className?: string
}) {
  const { t } = useTranslation()
  const rows = React.useMemo(
    () =>
      insights
        .filter(insight => insight.dataSites.length > 0)
        .slice(0, maxItems)
        .map(insight => {
          const warnings = warningSiteCount(insight)
          return {
            name: insight.watcher.organization,
            warnings,
            other: Math.max(0, insight.dataSites.length - warnings),
          }
        }),
    [insights, maxItems]
  )

  const config = React.useMemo<ChartConfig>(
    () => ({
      warnings: {
        label: t("Flagged or below {{threshold}}", { threshold: LOW_TRUST_WSS }),
        color: "var(--warning)",
      },
      other: {
        label: t("Other sites holding data"),
        color: "var(--muted-foreground)",
      },
    }),
    [t]
  )

  if (rows.length === 0) return null

  return (
    <ChartContainer
      config={config}
      role="img"
      aria-label={t("Sites holding your data by tracker company, split into warning-sign sites and other sites")}
      className={cn("aspect-auto h-[272px] w-full", className)}
    >
      <BarChart
        data={rows}
        layout="vertical"
        margin={{ top: 4, right: 12, bottom: 4, left: 0 }}
        barCategoryGap={10}
      >
        <CartesianGrid horizontal={false} stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis
          type="number"
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          tickMargin={6}
        />
        <YAxis
          type="category"
          dataKey="name"
          width={112}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          tick={{ fontSize: 12 }}
        />
        <ChartTooltip cursor={{ fill: "var(--muted)" }} content={<ChartTooltipContent indicator="dot" />} />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar
          dataKey="warnings"
          stackId="sites"
          fill="var(--color-warnings)"
          radius={[4, 0, 0, 4]}
          maxBarSize={22}
        />
        <Bar
          dataKey="other"
          stackId="sites"
          fill="var(--color-other)"
          radius={[0, 4, 4, 0]}
          maxBarSize={22}
        />
      </BarChart>
    </ChartContainer>
  )
}

export function WeeklyHandoverChart({
  days,
  threshold,
  className,
}: {
  days: WeekActivityDay[]
  threshold: number
  className?: string
}) {
  const { t, i18n } = useTranslation()
  const rows = React.useMemo(
    () =>
      days.map(day => ({
        day: new Date(day.start).toLocaleDateString(i18n.language, {
          weekday: "short",
          day: "numeric",
        }),
        risky: day.risky,
        other: day.total - day.risky,
      })),
    [days, i18n.language]
  )

  const config = React.useMemo<ChartConfig>(
    () => ({
      risky: {
        label: t("Entered on sites below {{threshold}}", { threshold }),
        color: "var(--warning)",
      },
      other: {
        label: t("Other handovers"),
        color: "var(--primary)",
      },
    }),
    [t, threshold]
  )

  return (
    <ChartContainer
      config={config}
      role="img"
      aria-label={t("Personal-data handovers per day in the last 7 days, split by the site score at entry")}
      className={cn("aspect-auto h-52 w-full", className)}
    >
      <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis
          dataKey="day"
          tickLine={false}
          axisLine={false}
          tickMargin={6}
          interval="preserveStartEnd"
          minTickGap={8}
        />
        <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={36} tickMargin={4} />
        <ChartTooltip cursor={{ fill: "var(--muted)" }} content={<ChartTooltipContent indicator="dot" />} />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar
          dataKey="other"
          stackId="handovers"
          fill="var(--color-other)"
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
        />
        <Bar
          dataKey="risky"
          stackId="handovers"
          fill="var(--color-risky)"
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
        />
      </BarChart>
    </ChartContainer>
  )
}
