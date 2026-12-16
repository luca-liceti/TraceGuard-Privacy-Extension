import * as React from "react"
import { Activity, AlertCircle } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts"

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/toggle-group"
import { EmptyState } from "@/components/traceguard/empty-state"
import { ErrorBoundary } from "@/components/ErrorBoundary"
import { buildDailySeries, buildRangeSeries, buildTodaySeries, ScoreHistoryLike } from "@/lib/score-history"
import type { ScoreHistoryEntry } from "@/lib/types"

const chartConfig = {
  visitors: {
    label: "Score",
  },
  score: {
    label: "Score",
    color: "var(--primary)",
  },
} satisfies ChartConfig

const EMPTY_HISTORY: ScoreHistoryLike[] = []

/**
 * Privacy Score history with its own range control.
 *
 * The page passes the already-loaded history. The control lives in this card's
 * header and changes only this plot, matching the card-owns-its-control rule
 * used on Rankings & Stats.
 */
export function ChartAreaInteractive({ history }: { history: ScoreHistoryEntry[] }) {
  const { t, i18n } = useTranslation()
  const [timeRange, setTimeRange] = React.useState("30d")
  const actualHistory = history.length > 0 ? history : EMPTY_HISTORY

  const todayData = React.useMemo(() => buildTodaySeries(actualHistory), [actualHistory])
  const dailyData = React.useMemo(() => buildDailySeries(actualHistory), [actualHistory])

  const filteredData = React.useMemo(() => {
    if (timeRange === "1d") return todayData
    const days = timeRange === "7d" ? 7 : 30
    return buildRangeSeries(dailyData, days)
  }, [todayData, dailyData, timeRange])

  const rangeLabel = timeRange === "1d"
    ? t("today")
    : timeRange === "7d"
      ? t("the last 7 days")
      : t("the last 30 days")

  const formatTooltipLabel = (value: string) => {
    if (timeRange === "1d") {
      return new Date(value).toLocaleTimeString(i18n.language, {
        hour: "numeric",
        minute: "2-digit",
      })
    }
    const [year, month, day] = value.split("T")[0].split("-")
    return new Date(Number(year), Number(month) - 1, Number(day)).toLocaleDateString(i18n.language, {
      month: "short",
      day: "numeric",
    })
  }

  return (
    <ErrorBoundary fallback={
      <Card className="flex h-full min-h-[300px] flex-col items-center justify-center text-muted-foreground">
        <AlertCircle className="mb-2 h-5 w-5" aria-hidden="true" />
        {t("Failed to load chart")}
      </Card>
    }>
      <Card className="@container/card flex h-full flex-col">
        <CardHeader className="flex flex-col gap-3 space-y-0 @[520px]/card:flex-row @[520px]/card:items-start @[520px]/card:justify-between">
          <div className="min-w-0 space-y-1.5">
            <CardTitle>{t("Privacy Score History")}</CardTitle>
            <CardDescription>
              {t("Score for")} {rangeLabel}
            </CardDescription>
          </div>
          <div className="flex w-full shrink-0 @[520px]/card:w-auto">
            <ToggleGroup
              type="single"
              value={timeRange}
              onValueChange={(value) => value && setTimeRange(value)}
              variant="outline"
              aria-label={t("Time range")}
              className="@[620px]/card:flex hidden"
            >
              <ToggleGroupItem value="1d" className="h-8 px-2.5">
                {t("Today")}
              </ToggleGroupItem>
              <ToggleGroupItem value="7d" className="h-8 px-2.5">
                {t("Last 7 days")}
              </ToggleGroupItem>
              <ToggleGroupItem value="30d" className="h-8 px-2.5">
                {t("Last 30 days")}
              </ToggleGroupItem>
            </ToggleGroup>
            <Select value={timeRange} onValueChange={setTimeRange}>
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
        <CardContent className="flex flex-1 flex-col px-2 pt-4 sm:px-6 sm:pt-6">
          {history.length === 0 ? (
            <EmptyState
              icon={Activity}
              title={t("No data yet")}
              description={t("Your privacy score history will appear here over time.")}
              className="flex-1"
            />
          ) : (
            <ChartContainer
              config={chartConfig}
              role="img"
              aria-label={`${t("Privacy Score History")}: ${rangeLabel}`}
              className="aspect-auto min-h-[260px] w-full flex-1"
            >
              <AreaChart data={filteredData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="fillScore" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--color-score)" stopOpacity={0.5} />
                    <stop offset="95%" stopColor="var(--color-score)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  minTickGap={32}
                  tickFormatter={(value) => {
                    if (timeRange === "1d") {
                      return new Date(value).toLocaleTimeString(i18n.language, {
                        hour: "numeric",
                        minute: "2-digit",
                      })
                    }
                    const [year, month, day] = value.split("T")[0].split("-")
                    return new Date(Number(year), Number(month) - 1, Number(day)).toLocaleDateString(i18n.language, {
                      month: "short",
                      day: "numeric",
                    })
                  }}
                />
                <YAxis
                  domain={[0, 100]}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                  tickMargin={8}
                />
                <ChartTooltip
                  cursor={false}
                  content={
                    <ChartTooltipContent
                      labelFormatter={(value) => formatTooltipLabel(String(value))}
                      indicator="dot"
                    />
                  }
                />
                <Area
                  dataKey="score"
                  type="monotone"
                  fill="url(#fillScore)"
                  stroke="var(--color-score)"
                  strokeWidth={2}
                  stackId="a"
                />
              </AreaChart>
            </ChartContainer>
          )}
        </CardContent>
      </Card>
    </ErrorBoundary>
  )
}
