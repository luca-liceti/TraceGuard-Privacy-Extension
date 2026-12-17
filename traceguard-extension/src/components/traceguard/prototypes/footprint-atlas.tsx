import * as React from "react"
import { useTranslation } from "react-i18next"
import {
  Building2,
  CalendarDays,
  CircleCheck,
  Layers,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react"
import { ReferenceLine, Scatter, ScatterChart, XAxis, YAxis } from "recharts"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import { EmptyFilterState } from "@/components/traceguard/empty-state"
import { ScoreBadge } from "@/components/traceguard/site-display"
import { SAFE_WSS_THRESHOLD } from "@/lib/pii"
import type { WeeklyDigest } from "@/lib/digest"
import type { SiteLedgerEntry } from "@/lib/exposure"
import type { PIIDetectionEvent } from "@/lib/types"
import { getIndicatorTextColor } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"
import {
  AllowControl,
  AllowNote,
  FieldChipList,
  FootprintEmptyState,
  FootprintPageHeader,
  ReasonNote,
  ShowingSites,
  SiteCountSummary,
  SiteDomainButton,
  SiteLastSeen,
  SiteListToolbar,
  TrackerCompaniesCard,
  buildWeekBuckets,
  fieldColor,
  fieldColorMap,
  fieldIcon,
  fieldInk,
  formatFieldLabel,
  totalHandovers,
  useLedgerFilters,
  type FootprintPrototypeProps,
} from "./footprint-shared"

const INITIAL_REVIEW_SITES = 4
const EMPTY_EVENTS: PIIDetectionEvent[] = []

interface MapPoint {
  domain: string
  wss: number
  fieldCount: number
  visits: number
  surprising: boolean
  radius: number
}

interface ScatterDotProps {
  cx?: number
  cy?: number
  payload?: MapPoint
}

/**
 * PROTOTYPE B: FOOTPRINT ATLAS
 *
 * An editorial overview first: an exposure map places every scored site by
 * safety score and how many data types it holds, a seven-day strip shows when
 * you entered personal data, and the forgotten sites get their own spotlight
 * cards. The complete list sits below with data-type chips that double as
 * filters, so the page never reads as a second Rankings table.
 */
export function FootprintAtlas({
  report,
  ledger,
  digest,
  piiEvents,
  isAllowed,
  onToggleAllow,
  onOpenSite,
  allowSaving,
  allowReady,
}: FootprintPrototypeProps) {
  const { t } = useTranslation()

  const [showAllReviews, setShowAllReviews] = React.useState(false)
  const fieldColors = React.useMemo(() => fieldColorMap(report.handedOver), [report.handedOver])
  const fieldTypes = React.useMemo(
    () => report.handedOver.map(group => group.fieldType),
    [report.handedOver]
  )
  const reviewSites = React.useMemo(() => ledger.filter(site => site.surprising), [ledger])
  const points = React.useMemo<MapPoint[]>(
    () =>
      ledger.flatMap(site => {
        if (site.wss === null) return []
        return [
          {
            domain: site.domain,
            wss: site.wss,
            fieldCount: site.fields.length,
            visits: site.visitCount,
            surprising: site.surprising,
            radius: 6 + Math.min(8, Math.sqrt(Math.max(0, site.visitCount)) * 1.4),
          },
        ]
      }),
    [ledger]
  )
  const unscoredSites = React.useMemo(
    () => ledger.filter(site => site.wss === null),
    [ledger]
  )
  const filters = useLedgerFilters({ ledger, isAllowed, fieldTypes })
  const { fieldFilter, setFieldFilter, sortedSites, clearFilters } = filters
  const reviewCount = reviewSites.length
  const visibleReviewSites = showAllReviews
    ? reviewSites
    : reviewSites.slice(0, INITIAL_REVIEW_SITES)

  if (!report.hasData) {
    return (
      <>
        <FootprintPageHeader report={report} />
        <FootprintEmptyState />
      </>
    )
  }

  return (
    <>
      <FootprintPageHeader report={report} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-6">
        <ExposureMapCard
          className="lg:col-span-8"
          points={points}
          unscoredSites={unscoredSites}
          threshold={digest.threshold}
          handoverCount={totalHandovers(report)}
          domains={report.totals.domains}
          highTrustShare={report.totals.highTrustShare}
          onOpenSite={onOpenSite}
        />
        <WeeklyPulseCard
          className="lg:col-span-4"
          digest={digest}
          events={piiEvents ?? EMPTY_EVENTS}
          onOpenSite={onOpenSite}
        />
      </div>

      <section aria-labelledby="footprint-review-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2
              id="footprint-review-heading"
              className="flex items-center gap-2 text-xl font-semibold tracking-tight"
            >
              <TriangleAlert
                className={cn("h-5 w-5", getIndicatorTextColor("warning"))}
                aria-hidden="true"
              />
              {t("Worth a second look")}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {reviewCount === 0
                ? t("No handovers look forgotten right now.")
                : t("Sites that hold your data and match a forgotten-data rule. Open the site for details, or allow one you trust.")}
            </p>
          </div>
          {reviewCount > 0 && (
            <span className="text-xs tabular-nums text-muted-foreground">
              {reviewCount === 1
                ? t("{{count}} site", { count: reviewCount })
                : t("{{count}} sites", { count: reviewCount })}
            </span>
          )}
        </div>

        {reviewCount === 0 ? (
          <Card>
            <CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground">
              <CircleCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t("Nothing needs a second look.")}</span>
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {visibleReviewSites.map(site => (
                <Card key={site.domain} className="flex flex-col">
                  <CardContent className="flex flex-1 flex-col gap-3 p-5">
                    <div className="flex items-start justify-between gap-2">
                      <SiteDomainButton
                        domain={site.domain}
                        onOpenSite={onOpenSite}
                        className="min-w-0"
                      />
                      <ScoreBadge wss={site.wss} />
                    </div>
                    <ReasonNote reasons={site.reasons} />
                    <FieldChipList fields={site.fields} fieldColors={fieldColors} />
                    <div className="mt-auto flex items-center justify-between gap-3 border-t pt-3">
                      <SiteLastSeen
                        timestamp={site.lastSeen}
                        className="text-xs leading-tight text-muted-foreground"
                      />
                      <AllowControl
                        domain={site.domain}
                        allowed={isAllowed(site.domain)}
                        saving={allowSaving}
                        ready={allowReady}
                        onToggle={onToggleAllow}
                      />
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <AllowNote />
              {reviewCount > INITIAL_REVIEW_SITES && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 shrink-0"
                  onClick={() => setShowAllReviews(previous => !previous)}
                >
                  {showAllReviews
                    ? t("Show fewer")
                    : t("Show all {{count}}", { count: reviewCount })}
                </Button>
              )}
            </div>
          </>
        )}
      </section>

      <Card className="min-w-0 overflow-hidden">
        <CardHeader>
          <CardTitle>{t("Every site holding your data")}</CardTitle>
          <CardDescription>
            {t("Filter by data type, search, or sort. Click a domain to open its details.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {ledger.length > 0 && (
            <div className="space-y-3 border-t p-4 sm:px-6">
              <div
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-label={t("Filter by data type")}
              >
                <button
                  type="button"
                  onClick={() => setFieldFilter("all")}
                  aria-pressed={fieldFilter === "all"}
                  title={t("Show every site")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    fieldFilter === "all"
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted/70 text-foreground/80 hover:bg-muted"
                  )}
                >
                  <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {t("All data types")}
                  <span
                    className={cn(
                      "tabular-nums",
                      fieldFilter === "all" ? "text-primary-foreground/80" : "text-muted-foreground"
                    )}
                  >
                    {ledger.length}
                  </span>
                </button>
                {report.handedOver.map(group => {
                  const active = fieldFilter === group.fieldType
                  const Icon = fieldIcon(group.fieldType)
                  const color = fieldColors[group.fieldType] ?? fieldColor(group.fieldType)
                  const label = formatFieldLabel(group.fieldType, t)
                  return (
                    <button
                      key={group.fieldType}
                      type="button"
                      onClick={() => setFieldFilter(active ? "all" : group.fieldType)}
                      aria-pressed={active}
                      title={
                        active
                          ? t("Show every site")
                          : t("Show sites holding {{field}}", { field: label })
                      }
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                        active
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted/70 text-foreground/80 hover:bg-muted"
                      )}
                    >
                      <Icon
                        className="h-3.5 w-3.5 shrink-0"
                        style={active ? undefined : { color: fieldInk(color) }}
                        aria-hidden="true"
                      />
                      {label}
                      <span
                        className={cn(
                          "tabular-nums",
                          active ? "text-primary-foreground/80" : "text-muted-foreground"
                        )}
                      >
                        {group.siteCount}
                      </span>
                    </button>
                  )
                })}
              </div>
              <SiteListToolbar filters={filters} />
            </div>
          )}

          <div className="border-t">
            {ledger.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground sm:px-6">
                {t("No personal data recorded yet.")}
              </p>
            ) : sortedSites.length === 0 ? (
              <EmptyFilterState
                title={t("No sites match these filters")}
                description={t("Try a different search, data type, or clear the filters.")}
                actionLabel={t("Clear filters")}
                onAction={clearFilters}
              />
            ) : (
              <>
                <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-6">
                  {sortedSites.map(site => (
                    <div
                      key={site.domain}
                      className="flex min-w-0 flex-col rounded-md bg-muted/35 p-4 transition-colors hover:bg-muted/50"
                    >
                      <div className="flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <SiteDomainButton domain={site.domain} onOpenSite={onOpenSite} />
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              <SiteCountSummary site={site} />
                            </p>
                          </div>
                          <ScoreBadge wss={site.wss} />
                        </div>
                        <FieldChipList
                          fields={site.fields}
                          fieldColors={fieldColors}
                          className="mt-3"
                        />
                        {site.reasons.length > 0 && (
                          <ReasonNote reasons={site.reasons} className="mt-2" />
                        )}
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-3 border-t border-border/60 pt-3">
                        <SiteLastSeen
                          timestamp={site.lastSeen}
                          className="text-xs text-muted-foreground"
                        />
                        <AllowControl
                          domain={site.domain}
                          allowed={isAllowed(site.domain)}
                          saving={allowSaving}
                          ready={allowReady}
                          onToggle={onToggleAllow}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex flex-col gap-1 border-t px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <ShowingSites shown={sortedSites.length} total={ledger.length} />
                  <AllowNote />
                </div>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      <TrackerCompaniesCard
        watchers={report.watchers}
        sitesVisited={report.totals.sitesVisited}
        totalCompanies={report.totals.organizations}
        onOpenSite={onOpenSite}
        title={t("Who follows you")}
        description={t("Tracker companies ranked by share of the sites you visited. Click a company to see its sites.")}
        initialLimit={8}
      />
    </>
  )
}

function ExposureMapCard({
  className,
  points,
  unscoredSites,
  threshold,
  handoverCount,
  domains,
  highTrustShare,
  onOpenSite,
}: {
  className?: string
  points: MapPoint[]
  unscoredSites: SiteLedgerEntry[]
  threshold: number
  handoverCount: number
  domains: number
  highTrustShare: number | null
  onOpenSite?: (domain: string) => void
}) {
  const { t } = useTranslation()
  const maxFieldCount = Math.max(1, ...points.map(point => point.fieldCount))
  const yTicks = React.useMemo(
    () => Array.from({ length: maxFieldCount + 1 }, (_, index) => index),
    [maxFieldCount]
  )
  const config = React.useMemo<ChartConfig>(
    () => ({
      wss: { label: t("Safety score"), color: "var(--primary)" },
      fieldCount: { label: t("Data types"), color: "var(--primary)" },
    }),
    [t]
  )

  const renderExposureDot = (props: ScatterDotProps) => {
    const { cx, cy, payload: point } = props
    if (typeof cx !== "number" || typeof cy !== "number" || !point) return <g />
    return (
      <g
        className={cn(
          "cursor-pointer",
          point.surprising ? getIndicatorTextColor("warning") : "text-primary"
        )}
        onClick={() => onOpenSite?.(point.domain)}
      >
        <circle cx={cx} cy={cy} r={point.radius + 4} className="fill-current opacity-15" />
        <circle
          cx={cx}
          cy={cy}
          r={point.radius}
          className="fill-current"
          stroke="var(--background)"
          strokeWidth={2}
        />
      </g>
    )
  }

  const handoversText =
    handoverCount === 1
      ? t("1 handover")
      : t("{{count}} handovers", { count: handoverCount })
  const sitesText =
    domains === 1 ? t("1 site") : t("{{count}} sites", { count: domains })

  return (
    <Card className={cn("flex min-w-0 flex-col", className)}>
      <CardHeader>
        <CardTitle>{t("Exposure map")}</CardTitle>
        <CardDescription>
          {t("Each dot is a site that holds your data. Higher dots hold more data types; further right scored safer. Dot size shows visits. The dashed line marks your safety threshold of {{threshold}}.", {
            threshold,
          })}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        {points.length === 0 ? (
          <div className="flex h-[320px] items-center justify-center text-center text-sm text-muted-foreground">
            {t("No site with personal data has a current score yet.")}
          </div>
        ) : (
          <>
            <ChartContainer
              config={config}
              role="img"
              aria-label={t("Exposure map of sites placed by safety score and data types held.")}
              className="aspect-auto h-[320px] w-full"
            >
              <ScatterChart margin={{ top: 12, right: 16, bottom: 4, left: 0 }}>
                <XAxis
                  type="number"
                  dataKey="wss"
                  name={t("Safety score")}
                  domain={[0, 100]}
                  ticks={[0, 20, 40, 60, 80, 100]}
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                />
                <YAxis
                  type="number"
                  dataKey="fieldCount"
                  name={t("Data types")}
                  domain={[0, maxFieldCount + 0.6]}
                  ticks={yTicks}
                  allowDecimals={false}
                  tickLine={false}
                  axisLine={false}
                  tickMargin={4}
                  width={32}
                />
                <ReferenceLine
                  x={threshold}
                  stroke="var(--muted-foreground)"
                  strokeOpacity={0.4}
                  strokeDasharray="4 4"
                />
                <ChartTooltip
                  cursor={false}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null
                    const point = payload[0]?.payload as MapPoint | undefined
                    if (!point?.domain) return null
                    return (
                      <div className="rounded-lg border bg-background px-3 py-2 text-xs shadow-xl">
                        <p className="font-medium">{point.domain}</p>
                        <p className="mt-1 text-muted-foreground">
                          {t("Score")}:{" "}
                          <span className="font-medium tabular-nums text-foreground">
                            {point.wss}
                          </span>
                        </p>
                        <p className="text-muted-foreground">
                          {t("Data types")}:{" "}
                          <span className="font-medium tabular-nums text-foreground">
                            {point.fieldCount}
                          </span>
                        </p>
                        <p className="text-muted-foreground">
                          {t("Visits")}:{" "}
                          <span className="font-medium tabular-nums text-foreground">
                            {point.visits}
                          </span>
                        </p>
                        {point.surprising && (
                          <p className={cn("mt-1 font-medium", getIndicatorTextColor("warning"))}>
                            {t("Worth a second look")}
                          </p>
                        )}
                      </div>
                    )
                  }}
                />
                <Scatter
                  data={points}
                  isAnimationActive={false}
                  shape={renderExposureDot}
                />
              </ScatterChart>
            </ChartContainer>

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-primary" aria-hidden="true" />
                {t("Site")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={cn(
                    "h-2.5 w-2.5 rounded-full bg-current",
                    getIndicatorTextColor("warning")
                  )}
                  aria-hidden="true"
                />
                {t("Worth a second look")}
              </span>
              <span>{t("Click a dot to open the site.")}</span>
            </div>
          </>
        )}

        {unscoredSites.length > 0 && (
          <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span>{t("No current score (not in your recent site cache):")}</span>
            {unscoredSites.map(site => (
              <SiteDomainButton
                key={site.domain}
                domain={site.domain}
                onOpenSite={onOpenSite}
                className="text-xs font-medium text-foreground"
              />
            ))}
          </p>
        )}

        <p className="mt-auto border-t pt-4 text-xs text-muted-foreground">
          {t("{{handovers}} across {{sites}}.", { handovers: handoversText, sites: sitesText })}
          {highTrustShare !== null &&
            ` ${t("{{percent}}% of handovers went to trusted sites (scoring {{threshold}} or above, or expected use).", {
              percent: highTrustShare,
              threshold: SAFE_WSS_THRESHOLD,
            })}`}
        </p>
      </CardContent>
    </Card>
  )
}

function WeeklyPulseCard({
  className,
  digest,
  events,
  onOpenSite,
}: {
  className?: string
  digest: WeeklyDigest
  events: PIIDetectionEvent[]
  onOpenSite?: (domain: string) => void
}) {
  const { t, i18n } = useTranslation()
  const buckets = React.useMemo(
    () => buildWeekBuckets(digest.since, events),
    [digest.since, events]
  )
  const maxDayCount = Math.max(1, ...buckets.map(bucket => bucket.count))
  const hasWeekEvents = buckets.some(bucket => bucket.count > 0)

  return (
    <Card className={cn("flex min-w-0 flex-col", className)}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          {t("Last 7 days")}
        </CardTitle>
        <CardDescription>{t("From data stored on this device.")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        {!digest.hasActivity ? (
          <div className="flex flex-1 items-center gap-2 rounded-md border p-4 text-sm text-muted-foreground">
            <CircleCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("Nothing recorded in the last 7 days.")}</span>
          </div>
        ) : (
          <>
            <div>
              <p className="text-xs text-muted-foreground">
                {t("Personal information you entered")}
              </p>
              {digest.handovers === 0 ? (
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {t("No personal information entered this week.")}
                </p>
              ) : (
                <>
                  <p className="mt-0.5 flex items-baseline gap-2">
                    <span className="text-3xl font-semibold leading-none tabular-nums">
                      {digest.handovers}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {digest.handoverSites === 1
                        ? t("on {{count}} site", { count: digest.handoverSites })
                        : t("on {{count}} sites", { count: digest.handoverSites })}
                    </span>
                  </p>
                  {digest.fields.length > 0 && (
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      {digest.fields.map(fieldType => t(fieldType)).join(", ")}
                    </p>
                  )}
                </>
              )}
            </div>

            {hasWeekEvents && (
              <div
                className="flex h-28 items-end gap-1.5"
                role="img"
                aria-label={t("Personal data entered per day over the last 7 days.")}
              >
                {buckets.map(bucket => {
                  const day = new Date(bucket.start)
                  const weekday = day.toLocaleDateString(i18n.language, { weekday: "short" })
                  const dayLabel = day.toLocaleDateString(i18n.language, {
                    month: "short",
                    day: "numeric",
                  })
                  return (
                    <div
                      key={bucket.start}
                      className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
                      title={`${dayLabel}: ${bucket.count}`}
                    >
                      <span className="h-4 text-[10px] font-medium tabular-nums text-muted-foreground">
                        {bucket.count > 0 ? bucket.count : ""}
                      </span>
                      <div className="flex h-20 w-full max-w-[28px] flex-col-reverse overflow-hidden rounded-t-md bg-muted/60">
                        {bucket.count > 0 && (
                          <span
                            className="block w-full rounded-t-md bg-primary"
                            style={{ height: `${(bucket.count / maxDayCount) * 100}%` }}
                          />
                        )}
                      </div>
                      <span className="text-[10px] text-muted-foreground">{weekday}</span>
                    </div>
                  )
                })}
              </div>
            )}

            <dl className="border-t pt-4 text-sm">
              <div className="flex items-start gap-3">
                <ShieldAlert
                  className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">
                    {t("Sites below {{threshold}}", { threshold: digest.threshold })}
                  </dt>
                  {digest.lowScoreSites === 0 ? (
                    <dd className="mt-0.5 text-xs text-muted-foreground">
                      {t("No site scored below {{threshold}} this week.", {
                        threshold: digest.threshold,
                      })}
                    </dd>
                  ) : (
                    <dd className="mt-0.5 flex flex-wrap items-baseline gap-x-2 font-semibold tabular-nums">
                      {digest.lowScoreSites}
                      <span className="flex flex-wrap gap-x-2 text-xs font-normal text-muted-foreground">
                        {digest.lowScoreSiteList.map(site => (
                          <button
                            key={site.domain}
                            type="button"
                            title={t("View details")}
                            aria-label={`${t("View details")}: ${site.domain} (${site.wss})`}
                            onClick={() => onOpenSite?.(site.domain)}
                            className="rounded-md underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          >
                            {site.domain} ({site.wss})
                          </button>
                        ))}
                      </span>
                    </dd>
                  )}
                </div>
              </div>

              <div className="mt-4 flex items-start gap-3">
                <Building2
                  className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">
                    {t("Tracker companies seen")}
                  </dt>
                  {digest.trackerOrganizations.length === 0 ? (
                    <dd className="mt-0.5 text-xs text-muted-foreground">
                      {t("No tracker companies were recorded this week.")}
                    </dd>
                  ) : (
                    <>
                      <dd className="mt-0.5 text-lg font-semibold leading-tight tabular-nums">
                        {digest.trackerOrganizations.length}
                      </dd>
                      <dd className="mt-1 text-xs text-muted-foreground">
                        {digest.trackerOrganizations.join(", ")}
                      </dd>
                    </>
                  )}
                </div>
              </div>
            </dl>
          </>
        )}
      </CardContent>
    </Card>
  )
}
