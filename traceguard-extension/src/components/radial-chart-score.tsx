import * as React from "react"
import { TrendingUp, TrendingDown, Activity } from "lucide-react"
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
import { useAppState, useExposureReport, useScoreHistory, useSettings } from "@/lib/useStorage"
import { buildHandovers, scoreUps } from "@/lib/ups"
import { siteGradesFor } from "@/lib/scoring"
import { getScoreColor } from "@/lib/risk-utils"
import { EmptyStateBody } from "@/components/traceguard/empty-state"

const chartConfig = {
  visitors: {
    label: "Score",
  },
  score: {
    label: "Score",
    color: "var(--primary)",
  },
} satisfies ChartConfig

export function RadialChartScore({ timeRange = "30d" }: { timeRange?: string }) {
  const { t } = useTranslation()
  const state = useAppState()
  const history = useScoreHistory()
  const settings = useSettings()
  const { piiEvents, exposure, siteCache, closures } = useExposureReport()
  const targetScore = !state ? 0 : (state.ups ?? 100)
  
  const [currentScore, setCurrentScore] = React.useState(0)
  
  React.useEffect(() => {
    const timer = setTimeout(() => setCurrentScore(targetScore), 100)
    return () => clearTimeout(timer)
  }, [targetScore])
  
  const chartData = [
    { name: "score", visitors: currentScore, fill: "var(--color-score)" },
  ]
  
  let days = 30;
  if (timeRange === "1d") days = 1;
  else if (timeRange === "7d") days = 7;
  
  const targetDate = new Date();
  targetDate.setHours(0, 0, 0, 0);
  if (days > 1) {
    // The 7/30-day chart includes today and the previous days - 1 days.
    targetDate.setDate(targetDate.getDate() - (days - 1));
  }

  // Anchor the change at the score the user had when the window STARTED (the
  // last recorded point before it), matching the area chart's series. Using
  // the first entry INSIDE the window would misattribute mid-window movement
  // to the window's start (e.g. a drop at 2pm would look like "no change").
  const beforeWindow = (history || []).filter(h => h.timestamp < targetDate.getTime())
  const anchorScore = beforeWindow.length > 0 ? beforeWindow[beforeWindow.length - 1].ups : 100
  
  // Compare the rounded numbers the ring shows, so the change label always
  // matches them (61 after 100 reads "down by 39", not 40).
  const displayedScore = Math.ceil(currentScore)
  const displayedAnchor = Math.ceil(anchorScore)
  const scoreChange = displayedScore - displayedAnchor
  const isUp = scoreChange >= 0
  
  const timeText = timeRange === "1d" ? t("today") : timeRange === "7d" ? t("this week") : t("this month")

  // Price the open handovers with the same rules as the background worker, so
  // a zero-cost or closed handover never appears next to "0 sites with open
  // handovers".
  const ups = React.useMemo(() => {
    const whitelist = (settings?.whitelist || []).map(domain => domain.toLowerCase());
    const snapshots: Record<string, { safety: number | null; data: number | null; trustedForSafety: boolean }> = {};
    for (const [domain, site] of Object.entries(siteCache)) {
      const host = domain.toLowerCase();
      const grades = siteGradesFor(site);
      snapshots[domain] = {
        safety: grades.safety,
        data: grades.data,
        trustedForSafety: whitelist.some(allowed => host === allowed || host.endsWith('.' + allowed)),
      };
    }
    return scoreUps(buildHandovers(exposure, piiEvents, snapshots, closures));
  }, [settings?.whitelist, siteCache, exposure, piiEvents, closures]);
  const openKeys = new Set(ups.contributions.map(contribution => `${contribution.fieldType}\u0000${contribution.domain}`));
  const lastHandover = (piiEvents || [])
    .filter(event => typeof event.site === 'string'
      && event.timestamp >= targetDate.getTime()
      && openKeys.has(`${event.fieldType}\u0000${event.site}`))
    .sort((a, b) => b.timestamp - a.timestamp)[0]
  const openSites = ups.openSites

  const hasHistory = Boolean(history && history.length > 0)

  return (
    <Card
      className={hasHistory
        ? "grid h-full grid-cols-1 min-[480px]:grid-cols-[12rem_minmax(0,1fr)] min-[480px]:content-center md:grid-cols-1 md:grid-rows-[auto_1fr_auto] md:content-normal"
        : "flex h-full flex-col"}
    >
      <CardHeader
        className={hasHistory
          ? "items-center p-4 pb-0 text-center min-[480px]:col-start-2 min-[480px]:row-start-1 min-[480px]:items-start min-[480px]:text-left md:col-start-1 md:row-start-1 md:items-center md:p-6 md:pb-0 md:text-center"
          : "items-center p-6 pb-0"}
      >
        <CardTitle>{t("Privacy Score")}</CardTitle>
        <CardDescription>{t("Open handovers at weak sites lower it. Closing an account raises it.")}</CardDescription>
      </CardHeader>
      <CardContent
        className={hasHistory
          ? "flex items-center justify-center p-4 py-0 min-[480px]:col-start-1 min-[480px]:row-start-1 min-[480px]:row-span-2 min-[480px]:p-4 md:col-start-1 md:row-start-2 md:row-span-1 md:px-6 md:py-0"
          : "flex flex-1 items-center justify-center px-6 py-0"}
      >
        {history && history.length === 0 ? (
          <EmptyStateBody
            className="h-full w-full pb-6"
            icon={Activity}
            title={t("No data yet")}
            description={t("Your privacy score will appear here.")}
          />
        ) : (
          <ChartContainer
            config={chartConfig}
            role="img"
            aria-label={`${t("Privacy Score")}: ${Math.ceil(currentScore)}/100`}
            className={hasHistory
              ? "mx-auto aspect-square w-full max-w-[180px] min-[480px]:max-w-none md:max-w-[250px]"
              : "mx-auto aspect-square w-full max-w-[250px]"}
          >
            {/*
             * Ring geometry follows the shadcn radial-text block, whose grid ring
             * is polarRadius [90, 80]. The radii below are not the block's 80 / 90
             * because the two recharts majors place the bar band differently:
             * recharts 2 (what this project uses) centres the band on innerRadius
             * and draws it at 0.4 of the inner-to-outer range, while recharts 3
             * (what shadcn ships) centres it between the two radii at 0.8 of the
             * range. Both produce the same 8px bar from radius 81 to 89. Moving
             * this project to recharts 3 means putting 80 / 90 back.
             */}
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
                isAnimationActive={true}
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
                            className={`fill-current tabular-nums ${getScoreColor(currentScore)} text-4xl font-bold`}
                          >
                            {Math.ceil(chartData[0].visitors)}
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
      {hasHistory && (
        <CardFooter className="flex-col gap-2 p-4 pb-4 pt-0 text-sm min-[480px]:col-start-2 min-[480px]:row-start-2 min-[480px]:items-start min-[480px]:pt-2 min-[480px]:text-left md:col-start-1 md:row-start-3 md:items-center md:p-6 md:pt-0 md:text-center">
          <div className="flex items-center justify-center gap-2 text-center font-medium leading-none tabular-nums min-[480px]:justify-start min-[480px]:text-left md:justify-center md:text-center">
            {scoreChange === 0 
              ? `${t("Score is stable")} ${timeText}` 
              : `${t("Trending")} ${isUp ? t('up') : t('down')} ${t("by")} ${Math.abs(scoreChange)} ${t("pts")} ${timeText}`} 
            {isUp ? <TrendingUp className="h-4 w-4 shrink-0" /> : <TrendingDown className="h-4 w-4 shrink-0" />}
          </div>
          <div className="leading-none text-muted-foreground text-center min-[480px]:text-left md:text-center">
            {lastHandover
              ? t("Last open handover: {{fieldType}} on {{site}}", {
                  fieldType: t(lastHandover.fieldType),
                  site: lastHandover.site,
                })
              : openSites > 0
                ? t("No handover from data you entered {{period}}", { period: timeText })
                : t("No open handovers")}
          </div>
          <div className="text-xs leading-none text-muted-foreground text-center min-[480px]:text-left md:text-center">
            {openSites === 1
              ? t("{{count}} site with open handovers", { count: openSites })
              : t("{{count}} sites with open handovers", { count: openSites })}
            {' · '}
            {t("This browser, since install")}
          </div>
        </CardFooter>
      )}
    </Card>
  )
}
