import * as React from "react"
import { useTranslation } from "react-i18next"
import { Building2, CircleCheck, ListChecks, TriangleAlert } from "lucide-react"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { PageSectionHeading } from "@/components/traceguard/page-header"
import { ScoreBadge } from "@/components/traceguard/site-display"
import { categoryLabelKey, LOW_TRUST_WSS } from "@/lib/exposure"
import { getIndicatorTextColor } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"
import { CompanyRiskChart } from "./footprint-charts"
import {
  CompanyAdvice,
  CompanyBoundaryNote,
  CompanyCategories,
  CompanyCoverage,
  CompanyFactorBadges,
  CompanyFactorTiles,
  CompanyHighlightBadge,
  CompanyOrderSelect,
  CompanySites,
  CompanySpotlight,
} from "./footprint-companies"
import {
  buildCompanyInsights,
  buildSiteInsights,
  siteAdviceText,
  sortCompanyInsights,
  topCompanyToLookInto,
  warningSiteCount,
  type CompanyOrder,
} from "./footprint-insights"
import {
  AllowNote,
  FootprintDigestCard,
  FootprintEmptyState,
  FootprintPageHeader,
  ShowingCompanies,
  ShowingSites,
  SiteFactorBadges,
  SiteRow,
  formatFieldLabel,
  type FootprintPrototypeProps,
} from "./footprint-shared"

type ActionTarget =
  | { kind: "site"; domain: string }
  | { kind: "sites" }
  | { kind: "company"; organization: string }

interface ActionStep {
  key: string
  title: string
  detail: React.ReactNode
  badges?: React.ReactNode
  actionLabel: string
  target: ActionTarget
  primary?: boolean
}

/**
 * PROTOTYPE B: FOOTPRINT ADVISOR
 *
 * A briefing-first layout: three numbered action cards open the page, a stacked
 * chart and spotlight explain which tracker companies carry the most warning
 * signs, company dossiers expand with factor counts and practical advice, and
 * a site shortlist gathers the sites that need a look.
 */
export function FootprintAdvisor({
  report,
  ledger,
  digest,
  isAllowed,
  onToggleAllow,
  onOpenSite,
  allowSaving,
  allowReady,
}: FootprintPrototypeProps) {
  const { t } = useTranslation()

  const companiesRef = React.useRef<HTMLDivElement>(null)
  const sitesRef = React.useRef<HTMLDivElement>(null)
  const [showAllSites, setShowAllSites] = React.useState(false)
  const [companyOrder, setCompanyOrder] = React.useState<CompanyOrder>("warnings")

  const siteInsights = React.useMemo(() => buildSiteInsights(ledger), [ledger])
  const attentionSites = React.useMemo(
    () => siteInsights.filter(insight => insight.needsAttention),
    [siteInsights]
  )
  const flaggedCount = React.useMemo(
    () => ledger.filter(site => site.surprising).length,
    [ledger]
  )
  const companyInsights = React.useMemo(
    () => buildCompanyInsights(report.watchers, ledger, report.totals.sitesVisited),
    [report.watchers, report.totals.sitesVisited, ledger]
  )
  const topCompany = React.useMemo(
    () => topCompanyToLookInto(companyInsights),
    [companyInsights]
  )
  const orderedCompanies = React.useMemo(
    () => sortCompanyInsights(companyInsights, companyOrder),
    [companyInsights, companyOrder]
  )
  const [expandedCompany, setExpandedCompany] = React.useState<string>(
    topCompany?.watcher.organization ?? ""
  )

  if (!report.hasData) {
    return (
      <>
        <FootprintPageHeader report={report} />
        <FootprintEmptyState />
      </>
    )
  }

  const leadSite = attentionSites.find(insight => insight.lowScore) ?? attentionSites[0] ?? null
  const visibleSiteInsights = showAllSites ? siteInsights : attentionSites
  const chartableCompanies = orderedCompanies.filter(insight => insight.dataSites.length > 0)

  const openCompany = (organization: string) => {
    setExpandedCompany(organization)
    window.setTimeout(
      () => companiesRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }),
      0
    )
  }

  const reviewSites = () => {
    setShowAllSites(false)
    window.setTimeout(
      () => sitesRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }),
      0
    )
  }

  const steps: ActionStep[] = []

  if (leadSite) {
    const { site } = leadSite
    steps.push({
      key: "site",
      title:
        leadSite.lowScore && site.wss !== null
          ? t("{{domain}} scored {{score}}", { domain: site.domain, score: site.wss })
          : t("Review {{domain}}", { domain: site.domain }),
      detail: (
        <>
          {t("It holds {{fields}}.", {
            fields: site.fields.map(fieldType => formatFieldLabel(fieldType, t)).join(", "),
          })}{" "}
          {siteAdviceText(site, t)}
        </>
      ),
      badges: (
        <div className="flex flex-wrap items-center gap-2">
          <ScoreBadge wss={site.wss} />
          <SiteFactorBadges site={site} />
        </div>
      ),
      actionLabel: t("Open site details"),
      target: { kind: "site", domain: site.domain },
      primary: true,
    })
  }

  if (topCompany) {
    const { watcher } = topCompany
    const categories = watcher.categories
      .map(category => t(categoryLabelKey(category)))
      .join(", ")
    const warningSites = warningSiteCount(topCompany)
    steps.push({
      key: "company",
      title:
        report.totals.sitesVisited === 1
          ? t("{{company}} on 1 site", { company: watcher.organization })
          : t("{{company}} on {{sites}} of {{total}} sites", {
              company: watcher.organization,
              sites: watcher.siteCount,
              total: report.totals.sitesVisited,
            }),
      detail: (
        <>
          {categories
            ? t("Tracker categories: {{categories}}.", { categories })
            : t("Seen in the trackers loaded on your recent sites.")}{" "}
          {warningSites === 0
            ? t("It has the widest coverage in your list.")
            : warningSites === 1
              ? t("1 of those sites shows a warning sign. Open the company to see what you can do.")
              : t("{{count}} of those sites show a warning sign. Open the company to see what you can do.", {
                  count: warningSites,
                })}
        </>
      ),
      badges: <CompanyFactorBadges insight={topCompany} />,
      actionLabel: t("See its sites"),
      target: { kind: "company", organization: watcher.organization },
    })
  }

  if (flaggedCount > 0) {
    steps.push({
      key: "flagged",
      title:
        flaggedCount === 1
          ? t("One site might be forgotten")
          : t("{{count}} sites might be forgotten", { count: flaggedCount }),
      detail: t("Open each site to check what it still holds, and look for a way to remove it in its privacy or account settings."),
      actionLabel: t("Review sites"),
      target: { kind: "sites" },
    })
  }

  const attentionSummary =
    attentionSites.length === 0
      ? t("No site holding your data shows a warning sign right now.")
      : attentionSites.length === 1
        ? ledger.length === 1
          ? t("Your only site holding data shows a warning sign. Open it to see why and what you can do.")
          : t("1 of your {{total}} sites holding data shows a warning sign. Open it to see why and what you can do.", {
              total: ledger.length,
            })
        : t("{{count}} of your {{total}} sites holding data show a warning sign. Open one to see why and what you can do.", {
            count: attentionSites.length,
            total: ledger.length,
          })

  return (
    <>
      <FootprintPageHeader report={report} />

      <FootprintDigestCard digest={digest} onOpenSite={onOpenSite} />

      <section className="space-y-4">
        <PageSectionHeading
          icon={ListChecks}
          title={t("Your action plan")}
          description={t("Start with the finding that matters most. Each step says why it matters and opens the site or company.")}
        />
        {steps.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              {t("No urgent findings right now. Check the companies and sites below when you are ready.")}
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(270px,1fr))] gap-4 lg:gap-6">
            {steps.map((step, index) => (
              <Card key={step.key} className="flex flex-col">
                <CardHeader>
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {t("Step {{count}}", { count: index + 1 })}
                  </p>
                  <CardTitle>{step.title}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col gap-3">
                  <p className="text-sm text-muted-foreground">{step.detail}</p>
                  {step.badges}
                  <Button
                    variant={step.primary ? "default" : "outline"}
                    className="mt-auto w-fit"
                    onClick={() => {
                      if (step.target.kind === "site") {
                        onOpenSite?.(step.target.domain)
                      } else if (step.target.kind === "sites") {
                        reviewSites()
                      } else {
                        openCompany(step.target.organization)
                      }
                    }}
                  >
                    {step.actionLabel}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      <Card ref={companiesRef} className="min-w-0 scroll-mt-24">
        <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              {t("Companies to look into")}
            </CardTitle>
            <CardDescription>
              {t("Which companies loaded on the most sites, and which of those sites carry warning signs. Open a company to see its sites and what you can do.")}
            </CardDescription>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="text-xs text-muted-foreground">{t("Order by")}</span>
            <CompanyOrderSelect value={companyOrder} onChange={setCompanyOrder} />
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {companyInsights.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("No tracker organizations recorded yet.")}
            </p>
          ) : (
            <>
              <div
                className={cn(
                  "grid gap-4",
                  chartableCompanies.length > 0 && "xl:grid-cols-[minmax(0,1fr)_320px] xl:gap-6"
                )}
              >
                {chartableCompanies.length > 0 && (
                  <div className="min-w-0">
                    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-sm font-medium">{t("Warning signs by company")}</p>
                      <span className="text-xs text-muted-foreground">
                        {t("Showing the top {{count}}", {
                          count: Math.min(6, chartableCompanies.length),
                        })}
                      </span>
                    </div>
                    <CompanyRiskChart insights={chartableCompanies} maxItems={6} />
                    <p className="mt-2 text-xs text-muted-foreground">
                      {t("Bar length is the number of your sites holding data that loaded the company. The highlighted part is sites flagged to review or scoring below {{threshold}}.", {
                        threshold: LOW_TRUST_WSS,
                      })}
                    </p>
                  </div>
                )}
                {topCompany && (
                  <CompanySpotlight
                    insight={topCompany}
                    sitesVisited={report.totals.sitesVisited}
                    onShowSites={() => openCompany(topCompany.watcher.organization)}
                  />
                )}
              </div>

              <Accordion
                type="single"
                collapsible
                value={expandedCompany}
                onValueChange={setExpandedCompany}
                className="w-full border-t"
              >
                {orderedCompanies.map((insight, index) => {
                  const { watcher } = insight
                  return (
                    <AccordionItem
                      key={watcher.organization}
                      value={watcher.organization}
                      className="last:border-b-0"
                    >
                      <AccordionTrigger className="gap-4 py-4 text-left hover:no-underline">
                        <span className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <span className="min-w-0">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold">
                                {index + 1}. {watcher.organization}
                              </span>
                              {index === 0 && (
                                <CompanyHighlightBadge order={companyOrder} insight={insight} />
                              )}
                            </span>
                            <CompanyCategories insight={insight} className="mt-1.5" />
                            <CompanyFactorBadges
                              insight={insight}
                              includeSensitive={false}
                              className="mt-2"
                            />
                          </span>
                          <CompanyCoverage
                            insight={insight}
                            sitesVisited={report.totals.sitesVisited}
                            className="w-full shrink-0 sm:w-48"
                          />
                        </span>
                      </AccordionTrigger>
                      <AccordionContent className="pb-4">
                        <div className="space-y-4">
                          <div>
                            <CompanyFactorTiles insight={insight} />
                            <p className="mt-2 text-xs text-muted-foreground">
                              {t("Counts cover sites where you entered personal data.")}
                            </p>
                          </div>
                          <CompanySites insight={insight} onOpenSite={onOpenSite} />
                          <CompanyAdvice insight={insight} />
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                  )
                })}
              </Accordion>

              <p className="border-t pt-4 text-xs text-muted-foreground">
                <ShowingCompanies
                  shown={orderedCompanies.length}
                  total={report.totals.organizations}
                />
              </p>
              <CompanyBoundaryNote className="border-t pt-4" />
            </>
          )}
        </CardContent>
      </Card>

      <Card ref={sitesRef} className="min-w-0 scroll-mt-24">
        <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <CardTitle className="flex items-center gap-2">
              <TriangleAlert
                className={cn(
                  "h-5 w-5",
                  attentionSites.length > 0
                    ? getIndicatorTextColor("warning")
                    : "text-muted-foreground"
                )}
                aria-hidden="true"
              />
              {t("Sites to look into")}
            </CardTitle>
            <CardDescription>{attentionSummary}</CardDescription>
          </div>
          {ledger.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="h-9 shrink-0"
              onClick={() => setShowAllSites(previous => !previous)}
            >
              {showAllSites
                ? t("Show fewer")
                : t("Show all {{count}} sites", { count: ledger.length })}
            </Button>
          )}
        </CardHeader>
        <CardContent className="p-0">
          <div className="border-t">
            {ledger.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground sm:px-6">
                {t("No personal data recorded yet.")}
              </p>
            ) : visibleSiteInsights.length === 0 ? (
              <div className="flex items-start gap-3 p-4 text-sm text-muted-foreground sm:p-6">
                <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p>{t("No sites have a warning sign right now.")}</p>
              </div>
            ) : (
              <>
                <div className="space-y-3 p-4 sm:p-6">
                  {visibleSiteInsights.map(insight => (
                    <SiteRow
                      key={insight.site.domain}
                      site={insight.site}
                      onOpenSite={onOpenSite}
                      allowed={isAllowed(insight.site.domain)}
                      allowSaving={allowSaving}
                      allowReady={allowReady}
                      onToggleAllow={onToggleAllow}
                      showDetailsButton
                    />
                  ))}
                </div>
                <div className="flex flex-col gap-1 border-t px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <ShowingSites shown={visibleSiteInsights.length} total={ledger.length} />
                  <AllowNote />
                </div>
              </>
            )}
          </div>
        </CardContent>
      </Card>
    </>
  )
}
