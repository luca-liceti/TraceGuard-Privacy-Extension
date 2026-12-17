import * as React from "react"
import { useTranslation } from "react-i18next"
import {
  Building2,
  CalendarDays,
  ChevronDown,
  Layers,
  ListChecks,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Toggle } from "@/components/ui/toggle"
import { EmptyFilterState } from "@/components/traceguard/empty-state"
import { PageSectionHeading } from "@/components/traceguard/page-header"
import { ScoreBadge } from "@/components/traceguard/site-display"
import { LOW_TRUST_WSS } from "@/lib/exposure"
import { getIndicatorTextColor } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"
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
  buildSiteInsights,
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

const INITIAL_COMPANIES = 5

/**
 * PROTOTYPE A: FOOTPRINT EXPLORER
 *
 * A call-to-action page that starts with the findings worth acting on, then
 * keeps the data-type explorer: one picker beside the sites that hold the
 * selected kind of data. The company list ties each tracker organization to
 * the sites that carry warning signs and explains what the user can do.
 */
export function FootprintExplorer({
  report,
  ledger,
  digest,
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

  const reviewSites = React.useMemo(
    () => ledger.filter(site => site.surprising),
    [ledger]
  )
  const siteInsights = React.useMemo(() => buildSiteInsights(ledger), [ledger])
  const attentionSites = React.useMemo(
    () => siteInsights.filter(insight => insight.needsAttention),
    [siteInsights]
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
  const leadSite = attentionSites[0] ?? siteInsights[0] ?? null
  const visibleCompanies = showAllCompanies
    ? orderedCompanies
    : orderedCompanies.slice(0, INITIAL_COMPANIES)
  const selectedGroup =
    fieldFilter === "all"
      ? undefined
      : report.handedOver.find(group => group.fieldType === fieldFilter)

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

  return (
    <>
      <FootprintPageHeader report={report} />

      <section className="space-y-4">
        <PageSectionHeading
          icon={ListChecks}
          title={t("Start here")}
          description={t("The findings that lead to a concrete step. Choose one to open the site or company.")}
        />

        <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-4 lg:gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <TriangleAlert
                  className={cn(
                    "h-5 w-5",
                    reviewCount > 0 ? getIndicatorTextColor("warning") : "text-muted-foreground"
                  )}
                  aria-hidden="true"
                />
                {t("Sites to review")}
              </CardTitle>
              <CardDescription>
                {reviewCount === 0
                  ? t("No handovers look forgotten right now.")
                  : reviewCount === 1
                    ? t("One site might be forgotten.")
                    : t("{{count}} sites might be forgotten.", { count: reviewCount })}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {reviewCount > 0 ? (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {reviewSites.slice(0, 3).map(site => (
                      <button
                        key={site.domain}
                        type="button"
                        onClick={() => onOpenSite?.(site.domain)}
                        title={t("View details")}
                        aria-label={`${t("View details")}: ${site.domain}`}
                        className="rounded-md border border-border bg-background px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        {site.domain}
                      </button>
                    ))}
                    {reviewCount > 3 && (
                      <span className="self-center text-xs text-muted-foreground">
                        {t("+{{count}} more", { count: reviewCount - 3 })}
                      </span>
                    )}
                  </div>
                  <Button className="w-fit" onClick={showReview}>
                    {t("Review these sites")}
                  </Button>
                </>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">
                    {t("Check the companies below for repeat tracking, or browse the sites by data type.")}
                  </p>
                  <Button variant="outline" className="w-fit" onClick={showAllSites}>
                    {t("Browse all sites")}
                  </Button>
                </>
              )}
            </CardContent>
          </Card>

          {leadSite && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ShieldAlert className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  {t("Site to look into")}
                </CardTitle>
                <CardDescription>
                  {leadSite.lowScore
                    ? t("It scored below {{threshold}} and holds personal data.", {
                        threshold: LOW_TRUST_WSS,
                      })
                    : leadSite.site.surprising
                      ? t("It matches a forgotten-data rule.")
                      : t("It has the lowest score among the sites holding your data.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <SiteDomainButton
                    domain={leadSite.site.domain}
                    onOpenSite={onOpenSite}
                  />
                  <ScoreBadge wss={leadSite.site.wss} />
                </div>
                <FieldChipList fields={leadSite.site.fields} />
                <SiteFactorBadges site={leadSite.site} />
                <SiteAdvice site={leadSite.site} />
                <Button
                  variant="outline"
                  className="w-fit"
                  onClick={() => onOpenSite?.(leadSite.site.domain)}
                >
                  {t("Open site details")}
                </Button>
              </CardContent>
            </Card>
          )}

          {topCompany && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Building2 className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  {t("Company to look into")}
                </CardTitle>
                <CardDescription>
                  {report.totals.sitesVisited === 1
                    ? t("{{company}} loaded on {{sites}} of 1 site you visited.", {
                        company: topCompany.watcher.organization,
                        sites: topCompany.watcher.siteCount,
                      })
                    : t("{{company}} loaded on {{sites}} of {{total}} sites you visited.", {
                        company: topCompany.watcher.organization,
                        sites: topCompany.watcher.siteCount,
                        total: report.totals.sitesVisited,
                      })}{" "}
                  {topWarningSites > 0
                    ? t("It has the most warning-sign sites ({{count}}).", {
                        count: topWarningSites,
                      })
                    : t("It has the widest coverage in your list.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <CompanyCategories insight={topCompany} />
                <CompanyFactorBadges insight={topCompany} />
                <Button
                  variant="outline"
                  className="w-fit"
                  onClick={() => openCompany(topCompany.watcher.organization)}
                >
                  {t("See its sites")}
                </Button>
              </CardContent>
            </Card>
          )}
        </div>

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
                  : t("{{handovers}} on {{sites}} in the last 7 days.", {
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
            <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                {digest.lowScoreSites === 0
                  ? t("No site scored below {{threshold}} this week.", {
                      threshold: digest.threshold,
                    })
                  : digest.lowScoreSites === 1
                    ? t("1 site scored below {{threshold}} this week. Open it to see why.", {
                        threshold: digest.threshold,
                      })
                    : t("{{count}} sites scored below {{threshold}} this week. Open one to see why.", {
                        count: digest.lowScoreSites,
                        threshold: digest.threshold,
                      })}
              </p>
              {digest.lowScoreSites > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {digest.lowScoreSiteList.map(site => (
                    <Button
                      key={site.domain}
                      variant="outline"
                      size="sm"
                      onClick={() => onOpenSite?.(site.domain)}
                      title={`${t("View details")}: ${site.domain} (${site.wss})`}
                    >
                      {site.domain} ({site.wss})
                    </Button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </section>

      <Card ref={explorerRef} className="min-w-0 scroll-mt-24">
        <CardHeader>
          <CardTitle>{t("Explore by data type")}</CardTitle>
          <CardDescription>
            {t("Pick a data type to see the sites that hold it. Each row shows why the site matters and what to check first.")}
          </CardDescription>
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
                className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-1"
              >
                <Toggle
                  pressed={fieldFilter === "all"}
                  onPressedChange={() => setFieldFilter("all")}
                  title={t("Show every site")}
                  className="col-span-2 h-auto w-full min-w-0 justify-start gap-3 px-3 py-2 text-left sm:col-span-3 lg:col-span-1"
                >
                  <Layers className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block whitespace-nowrap text-sm font-medium">
                      {t("All data types")}
                    </span>
                    <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                      {report.totals.domains === 1
                        ? t("{{count}} site", { count: report.totals.domains })
                        : t("{{count}} sites", { count: report.totals.domains })}
                    </span>
                  </span>
                </Toggle>

                {report.handedOver.map(group => {
                  const Icon = fieldIcon(group.fieldType)
                  const label = formatFieldLabel(group.fieldType, t)
                  const active = fieldFilter === group.fieldType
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
                        className="h-4 w-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{label}</span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
                          {group.siteCount === 1
                            ? t("{{count}} site", { count: group.siteCount })
                            : t("{{count}} sites", { count: group.siteCount })}
                          {group.surprisingCount > 0 && (
                            <span
                              className={cn(
                                "inline-flex items-center gap-0.5",
                                getIndicatorTextColor("warning")
                              )}
                            >
                              <TriangleAlert className="h-3 w-3" aria-hidden="true" />
                              <span aria-hidden="true">{group.surprisingCount}</span>
                              <span className="sr-only">
                                {t("{{count}} flagged to review", {
                                  count: group.surprisingCount,
                                })}
                              </span>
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
                {selectedGroup && selectedGroup.surprisingCount > 0 && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {selectedGroup.surprisingCount === 1
                      ? t("1 of these sites might be forgotten. Check the flagged row first.")
                      : t("{{count}} of these sites might be forgotten. Check the flagged rows first.", {
                          count: selectedGroup.surprisingCount,
                        })}
                  </p>
                )}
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
                      {sortedSites.map(site => (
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
                      <ShowingSites shown={sortedSites.length} total={ledger.length} />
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
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            {t("Companies to look into")}
          </CardTitle>
          <CardDescription>
            {t("Companies across your sites, ordered by warning signs or by how many sites loaded them. Open one to see its sites and what you can do.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {companyInsights.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("No tracker organizations recorded yet.")}
            </p>
          ) : (
            <>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-muted-foreground">
                  {companyOrder === "warnings"
                    ? t("Warning signs first: sites that might be forgotten or scored below the threshold.")
                    : t("Coverage first: how many of your sites loaded each company.")}
                </p>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">{t("Order by")}</span>
                  <CompanyOrderSelect value={companyOrder} onChange={setCompanyOrder} />
                </div>
              </div>
              <div className="space-y-3">
                {visibleCompanies.map((insight, index) => {
                  const { watcher } = insight
                  const isOpen = expandedCompany === watcher.organization
                  const panelId = `${companyPanelId}-panel-${index}`
                  return (
                    <div key={watcher.organization} className="rounded-lg border bg-card p-4">
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs tabular-nums text-muted-foreground">
                              {index + 1}
                            </span>
                            <p className="text-sm font-medium">{watcher.organization}</p>
                            {index === 0 && (
                              <CompanyHighlightBadge order={companyOrder} insight={insight} />
                            )}
                          </div>
                          <CompanyCategories insight={insight} className="mt-2" />
                          <CompanyFactorBadges insight={insight} className="mt-2" />
                        </div>
                        <CompanyCoverage
                          insight={insight}
                          sitesVisited={report.totals.sitesVisited}
                          className="w-full shrink-0 sm:w-52"
                        />
                      </div>
                      <div className="mt-3 flex justify-end border-t pt-3">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8"
                          aria-expanded={isOpen}
                          aria-controls={isOpen ? panelId : undefined}
                          onClick={() =>
                            setExpandedCompany(isOpen ? null : watcher.organization)
                          }
                        >
                          {isOpen ? t("Hide sites") : t("Show sites")}
                          <ChevronDown
                            className={cn("h-4 w-4 transition-transform", isOpen && "rotate-180")}
                            aria-hidden="true"
                          />
                        </Button>
                      </div>
                      {isOpen && (
                        <div id={panelId} className="mt-3 space-y-4 border-t pt-4">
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
