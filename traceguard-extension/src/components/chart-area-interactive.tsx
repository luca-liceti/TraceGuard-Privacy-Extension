import * as React from "react"
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts"

import { useIsMobile } from "@/hooks/use-mobile"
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
import { useAppState, useScoreHistory } from "@/lib/useStorage"
import { buildDailySeries, buildRangeSeries, buildTodaySeries, ScoreHistoryLike } from "@/lib/score-history"
import { useTranslation } from "react-i18next"

const chartConfig = {
  visitors: {
    label: "Score",
  },
  score: {
    label: "Score",
    color: "var(--primary)",
  },
} satisfies ChartConfig

import { Activity, AlertCircle } from "lucide-react"
import { ErrorBoundary } from "@/components/ErrorBoundary"
import { LoadingSpinner } from "@/components/ui/pending"
import { EmptyStateBody } from "@/components/traceguard/empty-state"

// Stable reference so chart memos don't recompute while history is loading.
const EMPTY_HISTORY: ScoreHistoryLike[] = []

const RANGE_SELECT_TRIGGER_CLASS = "w-full max-w-full @[400px]/card:w-auto @[400px]/card:min-w-40"

// ... (in imports at top)

export function ChartAreaInteractive({
  timeRange: externalTimeRange,
  onTimeRangeChange,
}: {
  timeRange?: string;
  onTimeRangeChange?: (value: string) => void;
} = {}) {
  const { t, i18n } = useTranslation()
  const isMobile = useIsMobile()
  const [internalTimeRange, setInternalTimeRange] = React.useState("1d")
  // Keep the narrow-layout Select trigger visible while its menu is open.
  // Hiding it through the container query leaves Radix without an anchor and
  // moves the open menu to the top-left corner of the page.
  const [rangeSelectOpen, setRangeSelectOpen] = React.useState(false)
  const rangeTriggerRef = React.useRef<HTMLButtonElement>(null)
  const rangeToggleGroupRef = React.useRef<HTMLDivElement>(null)
  
  const timeRange = externalTimeRange !== undefined ? externalTimeRange : internalTimeRange
  const setTimeRange = onTimeRangeChange || setInternalTimeRange

  React.useEffect(() => {
    if (isMobile) {
      setTimeRange("7d")
    }
  }, [isMobile, setTimeRange])

  const history = useScoreHistory()
  const appState = useAppState()
  // Stable reference so the memos below only recompute when history changes.
  const actualHistory = history ?? EMPTY_HISTORY
  const liveScore = typeof appState?.ups === "number" && Number.isFinite(appState.ups)
    ? appState.ups
    : undefined

  // Today: the raw score trajectory from midnight to now, ending at the live
  // score so the chart cannot disagree with the score ring.
  const todayData = React.useMemo(
    () => buildTodaySeries(actualHistory, undefined, liveScore),
    [actualHistory, liveScore]
  )
  // Last 7 / 30 days: one point per day at that day's last (closing) score.
  const dailyData = React.useMemo(() => buildDailySeries(actualHistory), [actualHistory])

  const filteredData = React.useMemo(() => {
    if (timeRange === "1d") return todayData;
    const days = timeRange === "7d" ? 7 : 30;
    return buildRangeSeries(dailyData, days, undefined, liveScore)
  }, [todayData, dailyData, timeRange, liveScore])

  // Today uses a numeric time axis so points sit at their recorded time instead
  // of being spaced evenly. Daily views keep the discrete date axis. Points at
  // the exact same timestamp collapse to the last score so the area has no
  // zero-width segment.
  const chartData = React.useMemo(() => {
    if (timeRange !== "1d") return filteredData
    const points: Array<{ date: string; score: number; at: number }> = []
    for (const point of filteredData) {
      const at = new Date(point.date).getTime()
      const previous = points[points.length - 1]
      if (previous && previous.at === at) {
        points[points.length - 1] = { ...point, at }
      } else {
        points.push({ ...point, at })
      }
    }
    return points
  }, [filteredData, timeRange])

  return (
    <ErrorBoundary fallback={
      <Card className="h-[300px] flex items-center justify-center text-muted-foreground">
        <AlertCircle className="mr-2 h-5 w-5" />
        {t("Failed to load chart")}
      </Card>
    }>
    <Card className="@container/card h-full">
      {/* The range control sits in normal flow beside the title and wraps below
          it on a narrow card. Absolutely positioning it (as the shadcn block
          does) overlapped the title once the card was narrower than the control
          plus the text. */}
      <CardHeader className="flex flex-col gap-3 space-y-0 @[400px]/card:flex-row @[400px]/card:items-start @[400px]/card:justify-between">
        <div className="min-w-0 space-y-1.5">
          <CardTitle>{t("Privacy Score History")}</CardTitle>
          <CardDescription>
            <span className="@[540px]/card:block hidden">
              {t('Score for')} {timeRange === '1d' ? t('today') : timeRange === '7d' ? t('the last 7 days') : t('the last 30 days')}
            </span>
            <span className="@[540px]/card:hidden">
              {timeRange === '1d' ? t('Today') : timeRange === '7d' ? t('Last 7 days') : t('Last 30 days')}
            </span>
          </CardDescription>
        </div>
        <div className="flex max-w-full">
          <ToggleGroup
            type="single"
            value={timeRange}
            onValueChange={(val) => val && setTimeRange(val)}
            variant="outline"
            ref={rangeToggleGroupRef}
            className={rangeSelectOpen ? "hidden" : "@[767px]/card:flex hidden"}
          >
            <ToggleGroupItem value="1d" className="min-h-9 px-3">
              {t("Today")}
            </ToggleGroupItem>
            <ToggleGroupItem value="7d" className="min-h-9 px-3">
              {t("Last 7 days")}
            </ToggleGroupItem>
            <ToggleGroupItem value="30d" className="min-h-9 px-3">
              {t("Last 30 days")}
            </ToggleGroupItem>
          </ToggleGroup>
          <Select value={timeRange} onValueChange={setTimeRange} open={rangeSelectOpen} onOpenChange={setRangeSelectOpen}>
            <SelectTrigger
              ref={rangeTriggerRef}
              className={rangeSelectOpen ? RANGE_SELECT_TRIGGER_CLASS : `@[767px]/card:hidden ${RANGE_SELECT_TRIGGER_CLASS}`}
              aria-label={t("Select a value")}
            >
              <SelectValue placeholder={t("Last 30 days")} />
            </SelectTrigger>
            <SelectContent
              onCloseAutoFocus={(event) => {
                event.preventDefault()
                // The container query may hide the trigger once the menu closes
                // at a wide card width. Move focus to the visible control.
                const trigger = rangeTriggerRef.current
                if (trigger && trigger.getClientRects().length > 0) {
                  trigger.focus({ preventScroll: true })
                  return
                }
                const group = rangeToggleGroupRef.current
                const target = group?.querySelector<HTMLElement>('[data-state="on"]')
                  ?? group?.querySelector<HTMLElement>('button')
                target?.focus({ preventScroll: true })
              }}
            >
              <SelectItem value="1d">
                {t("Today")}
              </SelectItem>
              <SelectItem value="7d">
                {t("Last 7 days")}
              </SelectItem>
              <SelectItem value="30d">
                {t("Last 30 days")}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="px-2 pt-4 sm:px-6 sm:pt-6">
        {history === null ? (
          <div className="flex h-48 w-full items-center justify-center text-sm text-muted-foreground pb-6 sm:h-52 md:h-64">
            <LoadingSpinner label={t("Loading...")} />
          </div>
        ) : history.length === 0 ? (
          <EmptyStateBody
            className="h-48 w-full pb-6 sm:h-52 md:h-64"
            icon={Activity}
            title={t("No data yet")}
            description={t("Your privacy score history will appear here over time.")}
          />
        ) : (
          <ChartContainer
            config={chartConfig}
            role="img"
            aria-label={t("Privacy Score History")}
            className="aspect-auto h-48 w-full sm:h-52 md:h-64"
          >
            <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="fillScore" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="5%"
                    stopColor="var(--color-score)"
                    stopOpacity={0.5}
                  />
                  <stop
                    offset="95%"
                    stopColor="var(--color-score)"
                    stopOpacity={0.02}
                  />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
              {timeRange === "1d" ? (
                <XAxis
                  dataKey="at"
                  type="number"
                  scale="time"
                  domain={["dataMin", "dataMax"]}
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  minTickGap={32}
                  tickFormatter={(value) => new Date(Number(value)).toLocaleTimeString(i18n.language, {
                    hour: "numeric",
                    minute: "2-digit"
                  })}
                />
              ) : (
                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  minTickGap={32}
                  tickFormatter={(value) => {
                    const [y, m, d] = String(value).split('T')[0].split('-');
                    const localDate = new Date(Number(y), Number(m) - 1, Number(d));
                    return localDate.toLocaleDateString(i18n.language, {
                      month: "short",
                      day: "numeric",
                    })
                  }}
                />
              )}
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
                    labelFormatter={(value, payload) => {
                      if (timeRange === '1d') {
                        // A numeric axis hands ChartTooltipContent a non-string label,
                        // which it swaps for the series name; read the point time.
                        const at = payload?.[0]?.payload?.at
                        return new Date(typeof at === 'number' ? at : Number(value)).toLocaleTimeString(i18n.language, {
                          hour: "numeric",
                          minute: "2-digit"
                        })
                      }
                      const [y, m, d] = String(value).split('T')[0].split('-');
                      const localDate = new Date(Number(y), Number(m) - 1, Number(d));
                      return localDate.toLocaleDateString(i18n.language, {
                        month: "short",
                        day: "numeric",
                      })
                    }}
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
