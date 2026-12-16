import * as React from "react"
import { Activity, Minus, TrendingDown, TrendingUp } from "lucide-react"
import { useTranslation } from "react-i18next"
import {
  Label,
  PolarGrid,
  PolarRadiusAxis,
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
} from "recharts"

import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { ChartConfig, ChartContainer } from "@/components/ui/chart"
import { EmptyState } from "@/components/traceguard/empty-state"
import { getStatusConfig } from "@/lib/risk-utils"
import type { AppState, PIIDetectionEvent, ScoreHistoryEntry } from "@/lib/types"

const chartConfig = {
  visitors: {
    label: "Score",
  },
  score: {
    label: "Score",
    color: "var(--primary)",
  },
} satisfies ChartConfig

/**
 * The Privacy Score ring and its 30-day movement.
 *
 * The card owns its fixed 30-day window; the separate history chart owns its
 * range control, so changing that control never moves this number. The ring
 * uses the dashboard's primary grayscale so the number stays readable in both
 * themes, and the band word travels in the accessible label.
 */
export function RadialChartScore({
  state,
  history,
  piiEvents,
}: {
  state: AppState | null
  history: ScoreHistoryEntry[]
  piiEvents: PIIDetectionEvent[]
}) {
  const { t } = useTranslation()
  const [now] = React.useState(() => Date.now())
  const [reduceMotion, setReduceMotion] = React.useState(false)
  const targetScore = Math.max(0, Math.min(100, state?.ups ?? 100))
  const displayScore = Math.round(targetScore)
  const status = getStatusConfig(displayScore)

  React.useEffect(() => {
    if (typeof window.matchMedia !== "function") return
    const query = window.matchMedia("(prefers-reduced-motion: reduce)")
    const update = () => setReduceMotion(query.matches)
    update()
    query.addEventListener?.("change", update)
    return () => query.removeEventListener?.("change", update)
  }, [])

  const startOfWindow = new Date(now)
  startOfWindow.setHours(0, 0, 0, 0)
  startOfWindow.setDate(startOfWindow.getDate() - 29)
  const windowStart = startOfWindow.getTime()

  // Anchor the change at the score the user had when the 30-day window began
  // (the last recorded point before it), matching the history chart's series.
  const sortedHistory = React.useMemo(
    () => [...history].sort((a, b) => a.timestamp - b.timestamp),
    [history]
  )
  const beforeWindow = sortedHistory.filter(entry => entry.timestamp < windowStart)
  const anchorScore = beforeWindow.length > 0 ? beforeWindow[beforeWindow.length - 1].ups : 100
  const scoreChange = displayScore - Math.round(anchorScore)
  const isUp = scoreChange > 0
  const isStable = scoreChange === 0
  const timeText = t("this month")

  const chartData = [
    { name: "score", visitors: displayScore, fill: "var(--color-score)" },
  ]

  const lastDrop = React.useMemo(
    () => piiEvents
      .filter(event => event.scoreImpact < 0 && event.timestamp >= windowStart)
      .sort((a, b) => b.timestamp - a.timestamp)[0],
    [piiEvents, windowStart]
  )

  return (
    <Card className="flex h-full flex-col">
      <CardHeader>
        <CardTitle>{t("Privacy Score")}</CardTitle>
        <CardDescription>{t("From the data you entered and how risky each site was.")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 items-center justify-center pb-0">
        {history.length === 0 ? (
          <EmptyState
            icon={Activity}
            title={t("No data yet")}
            description={t("Your privacy score will appear here.")}
            className="pb-6 pt-2"
          />
        ) : (
          <ChartContainer
            config={chartConfig}
            role="img"
            aria-label={`${t("Privacy Score")}: ${displayScore}/100, ${t(status.label)}`}
            className="mx-auto aspect-square w-full max-w-[250px]"
          >
            {/* Ring geometry follows the shadcn radial-text block. Recharts 2
                centres the band on innerRadius, so these radii give the same
                8px ring as the 80/90 pair in the Recharts 3 block. */}
            <RadialBarChart
              data={chartData}
              startAngle={90}
              endAngle={-270}
              innerRadius={85}
              outerRadius={105}
            >
              <PolarAngleAxis type="number" domain={[0, 100]} angleAxisId={0} tick={false} />
              <PolarGrid
                gridType="circle"
                radialLines={false}
                stroke="none"
                className="first:fill-muted last:fill-background"
                polarRadius={[90, 80]}
              />
              <RadialBar
                dataKey="visitors"
                background
                cornerRadius={10}
                isAnimationActive={!reduceMotion}
                animationDuration={1500}
                animationEasing="ease-out"
              />
              <PolarRadiusAxis tick={false} tickLine={false} axisLine={false}>
                <Label
                  content={({ viewBox }) => {
                    if (viewBox && "cx" in viewBox && "cy" in viewBox) {
                      return (
                        <text
                          x={viewBox.cx}
                          y={viewBox.cy}
                          textAnchor="middle"
                          dominantBaseline="middle"
                        >
                          <tspan
                            x={viewBox.cx}
                            y={viewBox.cy}
                            className="fill-foreground text-4xl font-bold"
                          >
                            {displayScore}
                          </tspan>
                          <tspan
                            x={viewBox.cx}
                            y={(viewBox.cy || 0) + 24}
                            className="fill-muted-foreground"
                          >
                            / 100
                          </tspan>
                        </text>
                      )
                    }
                  }}
                />
              </PolarRadiusAxis>
            </RadialBarChart>
          </ChartContainer>
        )}
      </CardContent>
      {history.length > 0 && (
        <CardFooter className="flex-col gap-2 text-sm">
          <div className="flex items-center justify-center gap-2 text-center font-medium leading-none">
            {isStable
              ? `${t("Score is stable")} ${timeText}`
              : `${t("Trending")} ${isUp ? t("up") : t("down")} ${t("by")} ${Math.abs(scoreChange)} ${t("pts")} ${timeText}`}
            {isStable
              ? <Minus className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              : isUp
                ? <TrendingUp className="h-4 w-4 shrink-0" aria-hidden="true" />
                : <TrendingDown className="h-4 w-4 shrink-0" aria-hidden="true" />}
          </div>
          <div className="text-center leading-snug text-muted-foreground">
            {lastDrop
              ? t("Last drop: {{points}} pts from {{fieldType}} on {{site}}", {
                  points: Math.abs(lastDrop.scoreImpact),
                  fieldType: t(lastDrop.fieldType),
                  site: lastDrop.site,
                })
              : t("No drop from data you entered {{period}}", { period: timeText })}
          </div>
        </CardFooter>
      )}
    </Card>
  )
}
