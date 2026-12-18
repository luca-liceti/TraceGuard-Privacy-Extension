import * as React from "react"
import { useTranslation } from "react-i18next"
import {
  Building2,
  CalendarDays,
  ChevronDown,
  CircleCheck,
  Layers,
  ListChecks,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Toggle } from "@/components/ui/toggle"
import { EmptyFilterState } from "@/components/traceguard/empty-state"
import { ScoreBadge } from "@/components/traceguard/site-display"
import { WEEKLY_DIGEST_WINDOW_MS } from "@/lib/digest"
import { LOW_TRUST_WSS } from "@/lib/exposure"
import { getIndicatorTextColor } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"
import { WeeklyHandoverChart } from "./footprint-charts"
import {
  CompanyAdvice,
  CompanyBoundaryNote,
  CompanyCategories,
  CompanyCoverage,
  CompanyFactorBadges,
  CompanyHighlightBadge,
  CompanyOrderSelect,
  CompanySites,
} from "./footprint-companies"
import {
  buildCompanyInsights,
  buildDataTypeInsights,
  buildSiteInsights,
  buildWeekActivity,
  reasonLabelKey,
  sortCompanyInsights,
  topCompanyToLookInto,
  warningSiteCount,
  type CompanyOrder,
} from "./footprint-insights"
import {
  AllowNote,
  FieldChipList,
  FootprintEmptyState,
  FootprintPageHeader,
  ScoreTrack,
  ShowingCompanies,
  ShowingSites,
  SiteAdvice,
  SiteDomainButton,
  SiteFactorBadges,
  SiteListToolbar,
  SiteRow,
  fieldIcon,
  formatFieldLabel,
  useLedgerFilters,
  type FootprintExplorerProps,
} from "./footprint-shared"

const INITIAL_COMPANIES = 4
const INITIAL_SITES = 5

function WarningBar({
  total,
  warned,
  className,
}: {
  total: number
  warned: number
  className?: string
}) {
  const width =
    total > 0 ? Math.max(0, Math.min(100, Math.round((warned / total) * 100))) : 0
  return (
    <span
      className={cn("flex h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}
      aria-hidden="true"
    >
      {width > 0 && (
        <span className="block h-full rounded-full bg-warning" style={{ width: `${width}%` }} />
      )}
    </span>
  )
}

function PriorityColumn({
  icon: Icon,
  iconClassName,
  title,
  description,
  aside,
  children,
}: {
  icon: LucideIcon
  iconClassName?: string
  title: string
  description: string
  aside?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <h3 className="flex items-center gap-2 text-lg font-semibold leading-none tracking-tight">
            <Icon className={cn("h-5 w-5 shrink-0", iconClassName)} aria-hidden="true" />
            {title}
          </h3>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        {aside}
      </div>
      {children}
    </div>
  )
}

/**
 * PROTOTYPE A: FOOTPRINT EXPLORER
 *
 * A call-to-action page that starts with the findings worth acting on, then
 * keeps the data-type explorer: one picker beside the sites that hold the
 * selected kind of data. Each data type shows a warning bar, the weekly digest
 * carries a seven-day handover chart, and companies are ranked with the warning
 * signs seen on the user's own sites.
 */
export function FootprintExplorer({
  report,
  ledger,
  digest,
  piiEvents,
  isAllowed,
  onToggleAllow,
  onOpenSite,
  allowSaving,
  allowReady,
}: FootprintExplorerProps) {
  const { t } = useTranslation()

  const explorerRef = React.useRef<HTMLDivElement>(null)
  const listRef = React.useRef<HTMLDivElement>(null)
  const companiesRef = React.useRef<HTMLDivElement>(null)
  const companyPanelId = React.useId().replace(/:/g, "")
  const [expandedCompany, setExpandedCompany] = React.useState<string | null>(null)
  const [showAllCompanies, setShowAllCompanies] = React.useState(false)
  const [showAllRows, setShowAllRows] = React.useState(false)
  const [companyOrder, setCompanyOrder] = React.useState<CompanyOrder>("warnings")

  const fieldTypes = React.useMemo(
    () => report.handedOver.map(group => group.fieldType),
    [report.handedOver]
  )
  const filters = useLedgerFilters({ ledger, isAllowed, fieldTypes })
  const {
    fieldFilter,
    setFieldFilter,
    setReviewOnly,
    reviewCount,
    sortedSites,
    clearFilters,
  } = filters

  const siteInsights = React.useMemo(() => buildSiteInsights(ledger), [ledger])
  const reviewSites = React.useMemo(
    () => siteInsights.filter(insight => insight.site.surprising).map(insight => insight.site),
    [siteInsights]
  )
  const attentionSites = React.useMemo(
    () => siteInsights.filter(insight => insight.needsAttention),
    [siteInsights]
  )
  const dataTypeInsights = React.useMemo(
    () => buildDataTypeInsights(report, ledger),
    [report, ledger]
  )
  const companyInsights = React.useMemo(
    () => buildCompanyInsights(report.watchers, ledger, report.totals.sitesVisited),
    [report.watchers, report.totals.sitesVisited, ledger]
  )
  const topCompany = React.useMemo(
    () => topCompanyToLookInto(companyInsights),
    [companyInsights]
  )
  const topWarningSites = topCompany ? warningSiteCount(topCompany) : 0
  const orderedCompanies = React.useMemo(
    () => sortCompanyInsights(companyInsights, companyOrder),
    [companyInsights, companyOrder]
  )
  const weekDays = React.useMemo(
    () =>
      buildWeekActivity(
        piiEvents ?? [],
        digest.since,
        digest.since + WEEKLY_DIGEST_WINDOW_MS,
        digest.threshold
      ),
    [piiEvents, digest.since, digest.threshold]
  )
  const leadSite = attentionSites[0] ?? siteInsights[0] ?? null
  const visibleCompanies = showAllCompanies
    ? orderedCompanies
    : orderedCompanies.slice(0, INITIAL_COMPANIES)
  const visibleSites =
    showAllRows || sortedSites.length <= INITIAL_SITES
      ? sortedSites
      : sortedSites.slice(0, INITIAL_SITES)
  const selectedInsight =
    fieldFilter === "all"
      ? undefined
      : dataTypeInsights.find(insight => insight.fieldType === fieldFilter)

  const selectField = (fieldType: string) => {
    const next = fieldFilter === fieldType ? "all" : fieldType
    setFieldFilter(next)
    if (
      next !== "all" &&
      typeof window !== "undefined" &&
      window.matchMedia?.("(max-width: 1023px)").matches
    ) {
      window.setTimeout(
        () => listRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }),
        0
      )
    }
  }

  const scrollToExplorer = () => {
    window.setTimeout(
      () => explorerRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }),
      0
    )
  }

  const showReview = () => {
    clearFilters()
    setReviewOnly(true)
    scrollToExplorer()
  }

  const showAllSites = () => {
    clearFilters()
    scrollToExplorer()
  }

  const openCompany = (organization: string) => {
    setExpandedCompany(organization)
    setShowAllCompanies(true)
    window.setTimeout(
      () => companiesRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }),
      0
    )
  }

  if (!report.hasData) {
    return (
      <>
        <FootprintPageHeader report={report} />
        <FootprintEmptyState />
      </>
    )
  }

  const listingTitle =
    fieldFilter === "all"
      ? t("Sites that hold your data")
      : t("Sites that hold your {{field}}", { field: t(fieldFilter) })

  const selectedFieldLabel = fieldFilter === "all" ? "" : formatFieldLabel(fieldFilter, t)
  const selectedWarnings = selectedInsight?.warningCount ?? 0
  const listingSummary =
    fieldFilter === "all"
      ? attentionSites.length > 0
        ? t("{{count}} sites carry a warning sign. Open a row to see what loaded alongside your data.", {
            count: attentionSites.length,
          })
        : t("No site has a warning sign right now. Open a row to see what loaded alongside your data.")
      : selectedWarnings > 0
        ? selectedWarnings === 1
          ? t("1 of these sites has a warning sign. Check the row marked with a warning first.")
          : t("{{count}} of these sites have a warning sign. Check the rows marked with a warning first.", {
              count: selectedWarnings,
            })
        : t("No site holding {{field}} has a warning sign right now. Open a domain to see its details.", {
            field: selectedFieldLabel,
          })

  return (
    <>
      <FootprintPageHeader report={report} />

      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="flex items-center gap-2">
              <ListChecks className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              {t("Start here")}
            </h2>
          </CardTitle>
          <CardDescription>
            {t("The findings worth acting on first. Each column names the priority and the action to take.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="grid divide-y border-t md:grid-cols-[repeat(auto-fit,minmax(220px,1fr))] md:divide-y-0 md:divide-x">
            <PriorityColumn
              icon={TriangleAlert}
              iconClassName={
                reviewCount > 0
                  ? getIndicatorTextColor("warning")
                  : "text-muted-foreground"
              }
              title={t("Sites that might be forgotten")}
              description={
                reviewCount === 0
                  ? t("No handovers look forgotten right now.")
                  : t("Review them to see what they still hold, and remove data you no longer need.")
              }
              aside={
                <span className="shrink-0 text-2xl font-semibold tabular-nums">
                  {reviewCount}
                </span>
              }
            >
              {reviewCount > 0 ? (
                <>
                  <WarningBar total={ledger.length} warned={reviewCount} />
                  <ul className="space-y-2">
                    {reviewSites.slice(0, 3).map(site => (
                      <li key={site.domain} className="min-w-0">
                        <SiteDomainButton domain={site.domain} onOpenSite={onOpenSite} />
                        <p className="truncate text-xs text-muted-foreground">
                          {site.reasons[0]
                            ? t(reasonLabelKey(site.reasons[0]))
                            : t("Needs a look")}
                        </p>
                      </li>
                    ))}
                  </ul>
                  {reviewCount > 3 && (
                    <p className="text-xs text-muted-foreground">
                      {t("+{{count}} more", { count: reviewCount - 3 })}
                    </p>
                  )}
                  <Button className="mt-auto w-full" onClick={showReview}>
                    {t("Review these sites")}
                  </Button>
                </>
              ) : (
                <>
                  <p className="flex items-start gap-2 text-sm text-muted-foreground">
                    <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    {t("Check the companies below for repeat tracking, or browse the sites by data type.")}
                  </p>
                  <Button variant="outline" className="mt-auto w-full" onClick={showAllSites}>
                    {t("Browse all sites")}
                  </Button>
                </>
              )}
            </PriorityColumn>

            {leadSite && (
              <PriorityColumn
                icon={ShieldAlert}
                iconClassName="text-muted-foreground"
                title={t("Site to look into")}
                description={
                  leadSite.lowScore
                    ? t("It scored below {{threshold}} and holds personal data.", {
                        threshold: LOW_TRUST_WSS,
                      })
                    : leadSite.site.surprising
                      ? t("It matches a forgotten-data rule.")
                      : t("It has the lowest score among the sites holding your data.")
                }
              >
                <div className="flex flex-wrap items-center gap-2">
                  <SiteDomainButton
                    domain={leadSite.site.domain}
                    onOpenSite={onOpenSite}
                    className="text-base font-semibold"
                  />
                  <ScoreBadge wss={leadSite.site.wss} />
                </div>
                <ScoreTrack wss={leadSite.site.wss} />
                <FieldChipList fields={leadSite.site.fields} />
                <SiteFactorBadges site={leadSite.site} />
                <SiteAdvice site={leadSite.site} />
                <Button
                  variant="outline"
                  className="mt-auto w-full"
                  onClick={() => onOpenSite?.(leadSite.site.domain)}
                >
                  {t("Open site details")}
                </Button>
              </PriorityColumn>
            )}

            {topCompany && (
              <PriorityColumn
                icon={Building2}
                iconClassName="text-muted-foreground"
                title={t("Company to look into")}
                description={
                  topWarningSites > 0
                    ? t("{{company}} has the most warning-sign sites ({{count}}) among the companies on your sites.", {
                        company: topCompany.watcher.organization,
                        count: topWarningSites,
                      })
                    : t("{{company}} loaded on the most sites you visited.", {
                        company: topCompany.watcher.organization,
                      })
                }
              >
                <CompanyCoverage
                  insight={topCompany}
                  sitesVisited={report.totals.sitesVisited}
                />
                <CompanyCategories insight={topCompany} />
                <CompanyFactorBadges insight={topCompany} />
                <Button
                  variant="outline"
                  className="mt-auto w-full"
                  onClick={() => openCompany(topCompany.watcher.organization)}
                >
                  {t("See its sites")}
                </Button>
              </PriorityColumn>
            )}
          </div>
        </CardContent>
      </Card>

      {digest.hasActivity && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarDays className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              {t("Last 7 days")}
            </CardTitle>
            <CardDescription>
              {digest.handovers === 0
                ? t("No personal information entered this week.")
                : t("{{handovers}} on {{sites}}.", {
                    handovers:
                      digest.handovers === 1
                        ? t("1 handover")
                        : t("{{count}} handovers", { count: digest.handovers }),
                    sites:
                      digest.handoverSites === 1
                        ? t("1 site")
                        : t("{{count}} sites", { count: digest.handoverSites }),
                  })}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,280px)] lg:gap-6">
            <div className="min-w-0">
              {weekDays.some(day => day.total > 0) ? (
                <WeeklyHandoverChart
                  days={weekDays}
                  threshold={digest.threshold}
                  className="h-44"
                />
              ) : (
                <p className="flex h-44 items-center justify-center text-sm text-muted-foreground">
                  {t("No personal-data handovers were recorded in the last 7 days.")}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-3">
              <div className="rounded-md border bg-muted/30 p-3">
                <p className="text-xs font-medium text-muted-foreground">
                  {t("Sites below {{threshold}} this week", { threshold: digest.threshold })}
                </p>
                {digest.lowScoreSites === 0 ? (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("No site scored below {{threshold}} this week.", {
                      threshold: digest.threshold,
                    })}
                  </p>
                ) : (
                  <>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {digest.lowScoreSiteList.map(site => (
                        <Button
                          key={site.domain}
                          variant="outline"
                          size="sm"
                          className="h-8"
                          onClick={() => onOpenSite?.(site.domain)}
                          title={`${t("View details")}: ${site.domain} (${site.wss})`}
                        >
                          {site.domain} ({site.wss})
                        </Button>
                      ))}
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {t("Open a site to see why it scored low and what loaded there.")}
                    </p>
                  </>
                )}
              </div>
              {digest.fields.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-muted-foreground">
                    {t("Data types entered")}
                  </p>
                  <FieldChipList fields={digest.fields} className="mt-2" />
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Card ref={explorerRef} className="min-w-0 scroll-mt-24">
        <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <CardTitle className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              {t("Explore by data type")}
            </CardTitle>
            <CardDescription>
              {t("Pick a data type to see the sites that hold it. The bar marks sites flagged to review or scoring below {{threshold}}.", {
                threshold: LOW_TRUST_WSS,
              })}
            </CardDescription>
          </div>
          <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
            <span className="h-2 w-2 rounded-full bg-warning" aria-hidden="true" />
            {t("Flagged or below {{threshold}}", { threshold: LOW_TRUST_WSS })}
          </span>
        </CardHeader>
        <CardContent className="p-0">
          <div className="grid border-t lg:grid-cols-[300px_minmax(0,1fr)]">
            <div className="border-b p-4 lg:border-b-0 lg:border-r">
              <p
                id="explorer-data-types"
                className="px-3 pb-2 text-xs font-medium text-muted-foreground"
              >
                {t("Data types")}
              </p>
              <div
                role="group"
                aria-labelledby="explorer-data-types"
                className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-1"
              >
                <Toggle
                  pressed={fieldFilter === "all"}
                  onPressedChange={() => setFieldFilter("all")}
                  title={t("Show every site")}
                  className="h-auto w-full min-w-0 justify-start gap-3 px-3 py-2 text-left sm:col-span-2 lg:col-span-1"
                >
                  <Layers className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{t("All data types")}</span>
                    <WarningBar
                      total={ledger.length}
                      warned={attentionSites.length}
                      className="mt-1.5"
                    />
                    <span className="mt-1 flex items-center justify-between gap-2 text-xs font-normal text-muted-foreground">
                      <span>
                        {report.totals.domains === 1
                          ? t("{{count}} site", { count: report.totals.domains })
                          : t("{{count}} sites", { count: report.totals.domains })}
                      </span>
                      {attentionSites.length > 0 && (
                        <span
                          className={cn(
                            "inline-flex items-center gap-1",
                            getIndicatorTextColor("warning")
                          )}
                        >
                          <TriangleAlert className="h-3 w-3" aria-hidden="true" />
                          {t("{{count}} to review", { count: attentionSites.length })}
                        </span>
                      )}
                    </span>
                  </span>
                </Toggle>

                {report.handedOver.map(group => {
                  const Icon = fieldIcon(group.fieldType)
                  const label = formatFieldLabel(group.fieldType, t)
                  const active = fieldFilter === group.fieldType
                  const insight = dataTypeInsights.find(
                    item => item.fieldType === group.fieldType
                  )
                  const warned = insight?.warningCount ?? 0
                  return (
                    <Toggle
                      key={group.fieldType}
                      pressed={active}
                      onPressedChange={() => selectField(group.fieldType)}
                      title={
                        active
                          ? t("Show every site")
                          : t("Show sites holding {{field}}", { field: label })
                      }
                      className="h-auto w-full min-w-0 justify-start gap-3 px-3 py-2 text-left"
                    >
                      <Icon
                        className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{label}</span>
                        <WarningBar
                          total={group.siteCount}
                          warned={warned}
                          className="mt-1.5"
                        />
                        <span className="mt-1 flex items-center justify-between gap-2 text-xs font-normal text-muted-foreground">
                          <span>
                            {group.siteCount === 1
                              ? t("{{count}} site", { count: group.siteCount })
                              : t("{{count}} sites", { count: group.siteCount })}
                          </span>
                          {warned > 0 && (
                            <span
                              className={cn(
                                "inline-flex items-center gap-1",
                                getIndicatorTextColor("warning")
                              )}
                            >
                              <TriangleAlert className="h-3 w-3" aria-hidden="true" />
                              {t("{{count}} to review", { count: warned })}
                            </span>
                          )}
                        </span>
                      </span>
                    </Toggle>
                  )
                })}
              </div>
            </div>

            <div ref={listRef} className="min-w-0 scroll-mt-24">
              <div className="px-4 pt-5 sm:px-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-base font-semibold">{listingTitle}</p>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {sortedSites.length === 1
                      ? t("{{count}} site", { count: sortedSites.length })
                      : t("{{count}} sites", { count: sortedSites.length })}
                  </span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{listingSummary}</p>
              </div>
              {ledger.length > 0 && (
                <div className="p-4 sm:px-6">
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
                    <div className="space-y-3 p-4 sm:p-6">
                      {visibleSites.map(site => (
                        <SiteRow
                          key={site.domain}
                          site={site}
                          onOpenSite={onOpenSite}
                          allowed={isAllowed(site.domain)}
                          allowSaving={allowSaving}
                          allowReady={allowReady}
                          onToggleAllow={onToggleAllow}
                        />
                      ))}
                    </div>
                    <div className="flex flex-col gap-1 border-t px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
                      <span className="flex flex-wrap items-center gap-2">
                        <ShowingSites shown={visibleSites.length} total={ledger.length} />
                        {sortedSites.length > INITIAL_SITES && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => setShowAllRows(previous => !previous)}
                          >
                            {showAllRows
                              ? t("Show fewer")
                              : t("Show all {{count}}", { count: sortedSites.length })}
                          </Button>
                        )}
                      </span>
                      <AllowNote />
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card ref={companiesRef} className="min-w-0 scroll-mt-24">
        <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              {t("Companies to look into")}
            </CardTitle>
            <CardDescription>
              {t("Ranked by the warning signs on your sites or by how many sites loaded each company. Open one to see its sites and what you can do.")}
            </CardDescription>
          </div>
          <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:shrink-0">
            <span className="whitespace-nowrap text-xs text-muted-foreground">
              {t("Order by")}
            </span>
            <CompanyOrderSelect value={companyOrder} onChange={setCompanyOrder} />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {companyInsights.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("No tracker organizations recorded yet.")}
            </p>
          ) : (
            <>
              <div className="space-y-3">
                {visibleCompanies.map((insight, index) => {
                  const { watcher } = insight
                  const isOpen = expandedCompany === watcher.organization
                  const panelId = `${companyPanelId}-panel-${index}`
                  return (
                    <div key={watcher.organization} className="rounded-lg border bg-card p-4">
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium tabular-nums text-muted-foreground"
                              aria-hidden="true"
                            >
                              {index + 1}
                            </span>
                            <p className="text-sm font-semibold">{watcher.organization}</p>
                            {index === 0 && (
                              <CompanyHighlightBadge order={companyOrder} insight={insight} />
                            )}
                          </div>
                          <CompanyCategories insight={insight} />
                          <CompanyFactorBadges insight={insight} />
                        </div>
                        <div className="flex w-full shrink-0 flex-col gap-2 sm:w-52">
                          <CompanyCoverage
                            insight={insight}
                            sitesVisited={report.totals.sitesVisited}
                          />
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 w-full justify-between"
                            aria-expanded={isOpen}
                            aria-controls={isOpen ? panelId : undefined}
                            onClick={() =>
                              setExpandedCompany(isOpen ? null : watcher.organization)
                            }
                          >
                            {isOpen ? t("Hide sites") : t("Show sites")}
                            <ChevronDown
                              className={cn(
                                "h-4 w-4 transition-transform",
                                isOpen && "rotate-180"
                              )}
                              aria-hidden="true"
                            />
                          </Button>
                        </div>
                      </div>
                      {isOpen && (
                        <div id={panelId} className="mt-4 space-y-4 border-t pt-4">
                          <CompanySites insight={insight} onOpenSite={onOpenSite} />
                          <CompanyAdvice insight={insight} />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-muted-foreground">
                  <ShowingCompanies
                    shown={visibleCompanies.length}
                    total={report.totals.organizations}
                  />
                </p>
                {companyInsights.length > INITIAL_COMPANIES && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 shrink-0"
                    onClick={() => setShowAllCompanies(previous => !previous)}
                  >
                    {showAllCompanies
                      ? t("Show fewer")
                      : t("Show all {{count}}", { count: companyInsights.length })}
                  </Button>
                )}
              </div>

              <CompanyBoundaryNote className="border-t pt-4" />
            </>
          )}
        </CardContent>
      </Card>
    </>
  )
}
