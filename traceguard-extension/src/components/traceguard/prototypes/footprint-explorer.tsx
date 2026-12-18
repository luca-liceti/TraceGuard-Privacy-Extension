import * as React from "react"
import { useTranslation } from "react-i18next"
import {
  Building2,
  CalendarDays,
  Check,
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
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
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
  siteNeedsAttention,
  sortCompanyInsights,
  topCompanyToLookInto,
  warningSiteCount,
  type CompanyOrder,
} from "./footprint-insights"
import { PrivacyPlanCard } from "./footprint-plan"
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

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  )
}

function scrollIntoView(element: HTMLElement | null) {
  element?.scrollIntoView?.({
    behavior: prefersReducedMotion() ? "auto" : "smooth",
    block: "start",
  })
}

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
        <span
          className="block h-full rounded-full bg-warning-mark"
          style={{ width: `${width}%` }}
        />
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
  className,
  children,
}: {
  icon: LucideIcon
  iconClassName?: string
  title: string
  description: string
  aside?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-3 p-4 sm:p-6", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <h3 className="flex items-center gap-2 text-base font-semibold leading-none tracking-tight">
            <Icon className={cn("h-4 w-4 shrink-0", iconClassName)} aria-hidden="true" />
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

function DataTypeOption({
  value,
  label,
  icon: Icon,
  siteCount,
  warningCount,
}: {
  value: string
  label: string
  icon: LucideIcon
  siteCount: number
  warningCount: number
}) {
  const { t } = useTranslation()
  const siteLabel =
    siteCount === 1 ? t("1 site") : t("{{count}} sites", { count: siteCount })
  const warningLabel =
    warningCount === 0
      ? t("No warning signs")
      : warningCount === 1
        ? t("1 warning sign")
        : t("{{count}} warning signs", { count: warningCount })

  return (
    <ToggleGroupItem
      value={value}
      aria-label={t("{{field}}: {{sites}}, {{warnings}}", {
        field: label,
        sites: siteLabel,
        warnings: warningLabel,
      })}
      className="group/type h-auto w-full min-w-0 justify-start gap-3 border border-transparent px-3 py-2 text-left data-[state=on]:border-primary/30 data-[state=on]:bg-muted/60 data-[state=on]:text-foreground"
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 flex-1 space-y-1.5">
        <span className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm font-medium">{label}</span>
            <Check
              className="h-3.5 w-3.5 shrink-0 opacity-0 transition-opacity group-data-[state=on]/type:opacity-100"
              aria-hidden="true"
            />
          </span>
          <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground group-data-[state=on]/type:text-foreground/75">
            {siteLabel}
          </span>
        </span>
        <span className="flex items-center gap-2">
          <WarningBar total={siteCount} warned={warningCount} className="flex-1" />
          <span
            className={cn(
              "shrink-0 text-[11px] font-normal tabular-nums",
              warningCount > 0
                ? getIndicatorTextColor("warning")
                : "text-muted-foreground group-data-[state=on]/type:text-foreground/75"
            )}
          >
            {warningLabel}
          </span>
        </span>
      </span>
    </ToggleGroupItem>
  )
}

/**
 * PROTOTYPE A: FOOTPRINT EXPLORER
 *
 * A call-to-action page that starts with the findings worth acting on, then
 * shows the weekly digest with its seven-day handover chart, then a short
 * privacy plan drawn from the recorded browsing patterns, then keeps the
 * data-type explorer: one picker beside the sites that hold the selected kind
 * of data. Each data type shows a warning bar, and companies are ranked with
 * the warning signs seen on the user's own sites.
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
  const { t, i18n } = useTranslation()

  const explorerRef = React.useRef<HTMLDivElement>(null)
  const listRef = React.useRef<HTMLDivElement>(null)
  const companiesRef = React.useRef<HTMLDivElement>(null)
  const listingHeadingRef = React.useRef<HTMLHeadingElement>(null)
  const pendingListFocusRef = React.useRef(false)
  const companyButtonRefs = React.useRef(new Map<string, HTMLButtonElement>())
  const companyIdPrefix = React.useId().replace(/:/g, "")
  const [expandedCompany, setExpandedCompany] = React.useState<string | null>(null)
  const [showAllCompanies, setShowAllCompanies] = React.useState(false)
  const [showAllRows, setShowAllRows] = React.useState(false)
  const [companyOrder, setCompanyOrder] = React.useState<CompanyOrder>("warnings")
  const [companyFocusRequest, setCompanyFocusRequest] = React.useState(0)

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
  const priorityColumnCount = 1 + (leadSite ? 1 : 0) + (topCompany ? 1 : 0)
  const priorityGridClass =
    priorityColumnCount >= 3
      ? "grid grid-cols-1 border-t md:grid-cols-2 lg:grid-cols-3"
      : priorityColumnCount === 2
        ? "grid grid-cols-1 border-t md:grid-cols-2"
        : "grid grid-cols-1 border-t"
  const leadIsFlagged = leadSite
    ? reviewSites.some(site => site.domain === leadSite.site.domain)
    : false
  const listedReviewSites = reviewSites
    .filter(site => site.domain !== leadSite?.site.domain)
    .slice(0, 3)
  const moreReviewSites = Math.max(
    0,
    reviewCount - listedReviewSites.length - (leadIsFlagged ? 1 : 0)
  )
  const visibleAttentionCount = sortedSites.filter(siteNeedsAttention).length
  const visibleCompanies = showAllCompanies
    ? orderedCompanies
    : orderedCompanies.slice(0, INITIAL_COMPANIES)
  const visibleSites =
    showAllRows || sortedSites.length <= INITIAL_SITES
      ? sortedSites
      : sortedSites.slice(0, INITIAL_SITES)

  React.useEffect(() => {
    if (companyFocusRequest === 0 || !expandedCompany) return
    companyButtonRefs.current.get(expandedCompany)?.focus({ preventScroll: true })
  }, [companyFocusRequest, expandedCompany])

  const applyFieldFilter = (next: string) => {
    const resolved = next === "all" ? "all" : next
    if (resolved === fieldFilter) return
    setFieldFilter(resolved)
  }

  const scrollToExplorer = () => {
    window.setTimeout(() => {
      scrollIntoView(explorerRef.current)
      listingHeadingRef.current?.focus({ preventScroll: true })
    }, 0)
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

  const showDataField = (fieldType: string) => {
    clearFilters()
    setFieldFilter(fieldType)
    scrollToExplorer()
  }

  const openCompany = (organization: string) => {
    setExpandedCompany(organization)
    setShowAllCompanies(true)
    setCompanyFocusRequest(previous => previous + 1)
    window.setTimeout(() => scrollIntoView(companiesRef.current), 0)
  }

  const setCompanyButtonRef = (organization: string, node: HTMLButtonElement | null) => {
    if (node) companyButtonRefs.current.set(organization, node)
    else companyButtonRefs.current.delete(organization)
  }

  if (!report.hasData) {
    return (
      <>
        <FootprintPageHeader report={report} ledgerCount={ledger.length} />
        <FootprintEmptyState />
      </>
    )
  }

  const listingTitle =
    fieldFilter === "all"
      ? t("Sites that hold your data")
      : t("Sites that hold your {{field}}", { field: formatFieldLabel(fieldFilter, t) })

  const listingSummary =
    sortedSites.length === 0
      ? t("No sites match these filters.")
      : visibleAttentionCount === 0
        ? t("No sites in this view have a warning sign. Select a site name to see what loaded alongside your data.")
        : visibleAttentionCount === 1
          ? sortedSites.length === 1
            ? t("This site has a warning sign. Select its site name to see what loaded alongside your data.")
            : t("1 of these {{total}} sites has a warning sign. Select its site name to see what loaded alongside your data.", {
                total: sortedSites.length,
              })
          : t("{{count}} of these {{total}} sites have a warning sign. Select a site name to see what loaded alongside your data.", {
              count: visibleAttentionCount,
              total: sortedSites.length,
            })

  const weeklySince = new Date(digest.since).toLocaleDateString(i18n.language, {
    month: "short",
    day: "numeric",
  })

  return (
    <>
      <FootprintPageHeader report={report} ledgerCount={ledger.length} />

      <Card>
        <CardHeader className="p-4 sm:p-6">
          <CardTitle>
            <h2 className="flex items-center gap-2">
              <ListChecks className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              {t("Start here")}
            </h2>
          </CardTitle>
          <CardDescription>
            {t("The findings worth acting on first, with the action to take for each.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className={priorityGridClass}>
            <PriorityColumn
              icon={TriangleAlert}
              iconClassName={
                reviewCount > 0
                  ? getIndicatorTextColor("warning")
                  : "text-muted-foreground"
              }
              title={t("Sites to review")}
              description={
                reviewCount === 0
                  ? t("No site is flagged to review right now.")
                  : t("Flagged because they might be forgotten, or because you entered data while they scored low. Remove what you no longer need on each site.")
              }
              aside={
                ledger.length > 0 ? (
                  <span className="shrink-0 text-right">
                    <span className="block text-2xl font-semibold leading-none tabular-nums">
                      {reviewCount}
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {ledger.length === 1
                        ? t("of 1 site")
                        : t("of {{total}} sites", { total: ledger.length })}
                    </span>
                  </span>
                ) : undefined
              }
            >
              {reviewCount > 0 ? (
                <>
                  <WarningBar total={ledger.length} warned={reviewCount} />
                  {listedReviewSites.length > 0 && (
                    <ul className="space-y-2">
                      {listedReviewSites.map(site => (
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
                  )}
                  {moreReviewSites > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {t("+{{count}} more", { count: moreReviewSites })}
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
                className="border-t md:border-l md:border-t-0"
                title={t("Site to look into")}
                description={
                  leadSite.lowScore
                    ? t("Scored below {{threshold}} and holds personal data.", {
                        threshold: LOW_TRUST_WSS,
                      })
                    : leadSite.site.surprising
                      ? leadSite.site.reasons[0]
                        ? t("Flagged to review: {{reason}}.", {
                            reason: t(reasonLabelKey(leadSite.site.reasons[0])),
                          })
                        : t("Flagged to review.")
                      : leadSite.site.wss === null
                        ? t("No score yet. Open it to see what loaded alongside your data.")
                        : t("Has the lowest score among the sites that hold your data.")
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
                <ScoreTrack wss={leadSite.site.wss} className="max-w-none" />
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
                className={
                  priorityColumnCount === 3
                    ? "border-t md:col-span-2 md:border-l-0 lg:col-span-1 lg:border-l lg:border-t-0"
                    : "border-t md:border-l md:border-t-0"
                }
                title={t("Company to look into")}
                description={
                  topWarningSites > 0
                    ? t("Has the most warning-sign sites among the companies on your sites.")
                    : t("Loaded on the most sites you visited.")
                }
              >
                <p className="text-base font-semibold leading-tight">
                  {topCompany.watcher.organization}
                </p>
                <CompanyCoverage
                  insight={topCompany}
                  sitesVisited={report.totals.sitesVisited}
                />
                <CompanyCategories insight={topCompany} />
                <CompanyFactorBadges insight={topCompany} />
                <Button
                  variant="outline"
                  className="mt-auto w-full"
                  aria-label={`${t("Show sites")}: ${topCompany.watcher.organization}`}
                  onClick={() => openCompany(topCompany.watcher.organization)}
                >
                  {t("Show sites")}
                </Button>
              </PriorityColumn>
            )}
          </div>
        </CardContent>
      </Card>

      {digest.hasActivity && (
        <Card>
          <CardHeader className="p-4 sm:p-6">
            <CardTitle>
              <h2 className="flex items-center gap-2">
                <CalendarDays className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                {t("Last 7 days")}
              </h2>
            </CardTitle>
            <CardDescription>
              {digest.handovers === 0
                ? t("No personal information entered this week. The weekly score line is below {{threshold}}.", {
                    threshold: digest.threshold,
                  })
                : t("{{handovers}} on {{sites}} since {{date}}. The weekly score line is below {{threshold}}.", {
                    handovers:
                      digest.handovers === 1
                        ? t("1 handover")
                        : t("{{count}} handovers", { count: digest.handovers }),
                    sites:
                      digest.handoverSites === 1
                        ? t("1 site")
                        : t("{{count}} sites", { count: digest.handoverSites }),
                    date: weeklySince,
                    threshold: digest.threshold,
                  })}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 p-4 pt-0 sm:p-6 sm:pt-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,280px)] lg:gap-6">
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
            </div>
          </CardContent>
        </Card>
      )}

      <PrivacyPlanCard
        report={report}
        ledger={ledger}
        onOpenSite={onOpenSite}
        onReviewSites={showReview}
        onShowField={showDataField}
        onShowCompany={openCompany}
      />

      <Card ref={explorerRef} className="min-w-0 scroll-mt-28 sm:scroll-mt-24">
        <CardHeader className="flex flex-col gap-3 space-y-0 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-6">
          <div className="min-w-0 space-y-1.5">
            <CardTitle>
              <h2 className="flex items-center gap-2">
                <Layers className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                {t("Explore by data type")}
              </h2>
            </CardTitle>
            <CardDescription>
              {t("Pick a data type to see the sites that hold it. A warning sign means the site is flagged to review or scores below {{threshold}}.", {
                threshold: LOW_TRUST_WSS,
              })}
            </CardDescription>
          </div>
          <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
            <TriangleAlert
              className={cn("h-3.5 w-3.5", getIndicatorTextColor("warning"))}
              aria-hidden="true"
            />
            {t("Warning sign: flagged or below {{threshold}}", { threshold: LOW_TRUST_WSS })}
          </span>
        </CardHeader>
        <CardContent className="p-0">
          <div className="grid border-t lg:grid-cols-[300px_minmax(0,1fr)]">
            <div className="border-b lg:border-b-0 lg:border-r">
              <div className="lg:sticky lg:top-24">
                <div className="p-4 lg:hidden">
                  <p
                    id="explorer-mobile-data-type"
                    className="px-1 text-xs font-medium text-muted-foreground"
                  >
                    {t("Data type")}
                  </p>
                  <Select
                    value={fieldFilter}
                    onValueChange={value => {
                      pendingListFocusRef.current = true
                      applyFieldFilter(value)
                    }}
                  >
                    <SelectTrigger
                      className="mt-2 h-11 w-full"
                      aria-labelledby="explorer-mobile-data-type"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent
                      onCloseAutoFocus={event => {
                        if (!pendingListFocusRef.current) return
                        pendingListFocusRef.current = false
                        event.preventDefault()
                        scrollIntoView(listRef.current)
                        listingHeadingRef.current?.focus({ preventScroll: true })
                      }}
                    >
                      <SelectItem value="all">
                        {t("All data types")} (
                        {report.totals.domains === 1
                          ? t("1 site")
                          : t("{{count}} sites", { count: report.totals.domains })}
                        )
                      </SelectItem>
                      {report.handedOver.map(group => (
                        <SelectItem key={group.fieldType} value={group.fieldType}>
                          {formatFieldLabel(group.fieldType, t)} (
                          {group.siteCount === 1
                            ? t("1 site")
                            : t("{{count}} sites", { count: group.siteCount })}
                          )
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="hidden p-4 lg:block">
                  <h3
                    id="explorer-data-types"
                    className="px-3 pb-2 text-xs font-medium text-muted-foreground"
                  >
                    {t("Data types")}
                  </h3>
                  <ToggleGroup
                    type="single"
                    value={fieldFilter}
                    onValueChange={value => applyFieldFilter(value || "all")}
                    aria-labelledby="explorer-data-types"
                    className="grid w-full grid-cols-1 gap-1"
                  >
                    <DataTypeOption
                      value="all"
                      label={t("All data types")}
                      icon={Layers}
                      siteCount={report.totals.domains}
                      warningCount={attentionSites.length}
                    />
                    {report.handedOver.map(group => {
                      const insight = dataTypeInsights.find(
                        item => item.fieldType === group.fieldType
                      )
                      return (
                        <DataTypeOption
                          key={group.fieldType}
                          value={group.fieldType}
                          label={formatFieldLabel(group.fieldType, t)}
                          icon={fieldIcon(group.fieldType)}
                          siteCount={group.siteCount}
                          warningCount={insight?.warningCount ?? 0}
                        />
                      )
                    })}
                  </ToggleGroup>
                </div>
              </div>
            </div>

            <div ref={listRef} className="min-w-0 scroll-mt-28 sm:scroll-mt-24">
              <div className="px-4 pt-5 sm:px-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3
                    ref={listingHeadingRef}
                    tabIndex={-1}
                    className="rounded-md text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
                  >
                    {listingTitle}
                  </h3>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {sortedSites.length === 1
                      ? t("1 site")
                      : t("{{count}} sites", { count: sortedSites.length })}
                  </span>
                </div>
                <p
                  className={cn(
                    "mt-1 text-sm text-muted-foreground",
                    sortedSites.length === 0 && "sr-only"
                  )}
                  aria-live="polite"
                >
                  {listingSummary}
                </p>
              </div>
              {ledger.length > 0 && (
                <div className="px-4 pt-4 sm:px-6">
                  <SiteListToolbar filters={filters} />
                  <AllowNote className="mt-2" />
                </div>
              )}

              <div className="mt-4 border-t">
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
                          showDetailsButton
                        />
                      ))}
                    </div>
                    <div className="flex flex-col gap-1 border-t px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
                      <span className="flex flex-wrap items-center gap-2">
                        <ShowingSites
                          shown={visibleSites.length}
                          total={sortedSites.length}
                        />
                        {sortedSites.length > INITIAL_SITES && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2 text-xs"
                            onClick={() => setShowAllRows(previous => !previous)}
                          >
                            {showAllRows
                              ? t("Show fewer")
                              : t("Show all {{count}}", { count: sortedSites.length })}
                          </Button>
                        )}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card ref={companiesRef} className="min-w-0 scroll-mt-28 sm:scroll-mt-24">
        <CardHeader className="flex flex-col gap-3 space-y-0 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-6">
          <div className="min-w-0 space-y-1.5">
            <CardTitle>
              <h2 className="flex items-center gap-2">
                <Building2 className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                {t("Companies to look into")}
              </h2>
            </CardTitle>
            <CardDescription>
              {t("Ranked by the warning signs on your sites or by how many sites loaded each company. Open one to see its sites and what you can do.")}
            </CardDescription>
          </div>
          <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:shrink-0">
            <span
              id="company-order-label"
              className="whitespace-nowrap text-xs text-muted-foreground"
            >
              {t("Order by")}
            </span>
            <CompanyOrderSelect
              value={companyOrder}
              onChange={setCompanyOrder}
              labelledBy="company-order-label"
            />
          </div>
        </CardHeader>
        <CardContent className="space-y-4 p-4 pt-0 sm:p-6 sm:pt-0">
          {companyInsights.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("No tracker organizations recorded yet.")}
            </p>
          ) : (
            <>
              <ol className="space-y-3">
                {visibleCompanies.map((insight, index) => {
                  const { watcher } = insight
                  const isOpen = expandedCompany === watcher.organization
                  const headingId = `${companyIdPrefix}-heading-${index}`
                  return (
                    <li key={watcher.organization} className="rounded-lg border bg-card p-4">
                      <Collapsible
                        open={isOpen}
                        onOpenChange={open =>
                          setExpandedCompany(open ? watcher.organization : null)
                        }
                      >
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_13rem] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_13rem] lg:gap-6">
                          <div className="min-w-0 space-y-2 sm:col-start-1 sm:row-start-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium tabular-nums text-muted-foreground"
                                aria-hidden="true"
                              >
                                {index + 1}
                              </span>
                              <h3 id={headingId} className="text-sm font-semibold">
                                {watcher.organization}
                              </h3>
                              {index === 0 && (
                                <CompanyHighlightBadge order={companyOrder} insight={insight} />
                              )}
                            </div>
                            <CompanyCategories insight={insight} />
                          </div>
                          <div className="min-w-0 sm:col-start-1 sm:row-start-2 lg:col-start-2 lg:row-start-1">
                            <CompanyFactorBadges insight={insight} />
                          </div>
                          <div className="flex w-full flex-col gap-2 sm:col-start-2 sm:row-span-2 sm:row-start-1 lg:col-start-3 lg:row-span-1">
                            <CompanyCoverage
                              insight={insight}
                              sitesVisited={report.totals.sitesVisited}
                            />
                            <CollapsibleTrigger asChild>
                              <Button
                                ref={node =>
                                  setCompanyButtonRef(watcher.organization, node)
                                }
                                variant="outline"
                                size="sm"
                                className="h-8 w-full justify-between"
                                aria-label={`${isOpen ? t("Hide sites") : t("Show sites")}: ${watcher.organization}`}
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
                            </CollapsibleTrigger>
                          </div>
                        </div>
                        <CollapsibleContent>
                          <div
                            role="region"
                            aria-labelledby={headingId}
                            className="mt-4 space-y-4 border-t pt-4"
                          >
                            <CompanySites insight={insight} onOpenSite={onOpenSite} />
                            <CompanyAdvice insight={insight} />
                          </div>
                        </CollapsibleContent>
                      </Collapsible>
                    </li>
                  )
                })}
              </ol>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs text-muted-foreground">
                  <ShowingCompanies
                    shown={visibleCompanies.length}
                    total={companyInsights.length}
                  />
                  {report.totals.organizations > companyInsights.length && (
                    <p className="mt-1">
                      {t("{{total}} companies appeared on your sites. This list keeps the {{listed}} with the widest coverage.", {
                        total: report.totals.organizations,
                        listed: companyInsights.length,
                      })}
                    </p>
                  )}
                </div>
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
