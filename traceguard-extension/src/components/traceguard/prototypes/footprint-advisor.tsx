import * as React from "react"
import { useTranslation } from "react-i18next"
import { Building2, CircleCheck, ListChecks, TriangleAlert } from "lucide-react"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ScoreBadge } from "@/components/traceguard/site-display"
import { categoryLabelKey, LOW_TRUST_WSS } from "@/lib/exposure"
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
  siteAdviceText,
  sortCompanyInsights,
  topCompanyToLookInto,
  warningSiteCount,
  type CompanyOrder,
} from "./footprint-insights"
import {
  AllowNote,
  FootprintEmptyState,
  FootprintPageHeader,
  ShowingCompanies,
  ShowingSites,
  SiteFactorBadges,
  SiteRow,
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

function FactorCount({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border bg-muted/30 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  )
}

/**
 * PROTOTYPE B: FOOTPRINT ADVISOR
 *
 * An advice-first layout: an ordered action plan names the site and company to
 * look into first, company dossiers list the warning signs and practical next
 * steps, and a short list gathers the sites with a warning sign. Every card
 * uses the shadcn primitives and semantic theme tokens.
 */
export function FootprintAdvisor({
  report,
  ledger,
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
          ? t("{{domain}} scored {{score}} while holding your data", {
              domain: site.domain,
              score: site.wss,
            })
          : t("Review the handovers on {{domain}}", { domain: site.domain }),
      detail: (
        <>
          {t("It holds {{fields}}.", {
            fields: site.fields.map(fieldType => t(fieldType)).join(", "),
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
          ? t("{{company}} loaded on {{sites}} of 1 site you visited", {
              company: watcher.organization,
              sites: watcher.siteCount,
            })
          : t("{{company}} loaded on {{sites}} of {{total}} sites you visited", {
              company: watcher.organization,
              sites: watcher.siteCount,
              total: report.totals.sitesVisited,
            }),
      detail: (
        <>
          {categories
            ? t("Tracker categories: {{categories}}.", { categories })
            : t("Seen in the trackers loaded on your recent sites.")}{" "}
          {warningSites > 0
            ? t("It has the most warning-sign sites ({{count}}).", { count: warningSites })
            : t("It has the widest coverage in your list.")}
        </>
      ),
      badges: <CompanyFactorBadges insight={topCompany} />,
      actionLabel: t("See its sites"),
      target: { kind: "company", organization: watcher.organization },
    })
  }

  return (
    <>
      <FootprintPageHeader report={report} />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ListChecks className="h-5 w-5 text-primary" aria-hidden="true" />
            {t("Your action plan")}
          </CardTitle>
          <CardDescription>
            {t("Start with the finding that matters most. Each step opens the site or company and says what you can do.")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {steps.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("No urgent findings right now. Check the companies and sites below when you are ready.")}
            </p>
          ) : (
            <ol className="space-y-4">
              {steps.map((step, index) => (
                <li key={step.key} className="rounded-lg border bg-card p-4">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground"
                        aria-hidden="true"
                      >
                        {index + 1}
                      </span>
                      <div className="min-w-0 space-y-1.5">
                        <p className="text-sm font-medium">{step.title}</p>
                        <p className="text-sm text-muted-foreground">{step.detail}</p>
                        {step.badges}
                      </div>
                    </div>
                    <div className="shrink-0 sm:pl-4">
                      <Button
                        variant={step.primary ? "default" : "outline"}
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
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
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
        <CardContent>
          {companyInsights.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("No tracker organizations recorded yet.")}
            </p>
          ) : (
            <>
              <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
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
                            <div className="grid gap-3 sm:grid-cols-3">
                              <FactorCount label={t("Flagged sites")} value={insight.flaggedSites.length} />
                              <FactorCount
                                label={t("Sites scoring below {{threshold}}", {
                                  threshold: LOW_TRUST_WSS,
                                })}
                                value={insight.lowScoreSites.length}
                              />
                              <FactorCount
                                label={t("Sites with password, card, or ID data")}
                                value={insight.sensitiveSites.length}
                              />
                            </div>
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

              <p className="mt-4 border-t pt-4 text-xs text-muted-foreground">
                <ShowingCompanies
                  shown={companyInsights.length}
                  total={report.totals.organizations}
                />
              </p>
              <CompanyBoundaryNote className="mt-3 border-t pt-4" />
            </>
          )}
        </CardContent>
      </Card>

      <Card ref={sitesRef} className="min-w-0 scroll-mt-24">
        <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <CardTitle className="flex items-center gap-2">
              <TriangleAlert
                className={cn("h-5 w-5", getIndicatorTextColor("warning"))}
                aria-hidden="true"
              />
              {t("Sites to look into")}
            </CardTitle>
            <CardDescription>
              {t("These sites have a warning sign. Open one to see why, decide whether to allow it, and look for a way to limit what it keeps.")}
            </CardDescription>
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
