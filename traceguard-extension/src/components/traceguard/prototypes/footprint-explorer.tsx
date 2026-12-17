import * as React from "react"
import { useTranslation } from "react-i18next"
import { CalendarDays, Layers, ShieldCheck, TriangleAlert } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { EmptyFilterState } from "@/components/traceguard/empty-state"
import { ScoreBadge } from "@/components/traceguard/site-display"
import { SAFE_WSS_THRESHOLD } from "@/lib/pii"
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
  fieldColor,
  fieldColorMap,
  fieldIcon,
  fieldInk,
  fieldTint,
  formatFieldLabel,
  totalHandovers,
  useLedgerFilters,
  type FootprintPrototypeProps,
} from "./footprint-shared"

const NAV_BUTTON_CLASS =
  "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
const NAV_ACTIVE_CLASS = "bg-muted ring-1 ring-border"

/**
 * PROTOTYPE A: FOOTPRINT EXPLORER
 *
 * A summary panel answers the first question in one glance: how many sites
 * hold your data, how many may be forgotten, and what happened in the last
 * seven days. Below it, one data-type picker sits beside the sites that hold
 * the selected type, so the page reads as a focused explorer instead of a
 * second ranked table.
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
}: FootprintPrototypeProps) {
  const { t } = useTranslation()

  const explorerRef = React.useRef<HTMLDivElement>(null)
  const listRef = React.useRef<HTMLDivElement>(null)
  const fieldColors = React.useMemo(() => fieldColorMap(report.handedOver), [report.handedOver])
  const fieldTypes = React.useMemo(
    () => report.handedOver.map(group => group.fieldType),
    [report.handedOver]
  )
  const filters = useLedgerFilters({ ledger, isAllowed, fieldTypes })
  const { fieldFilter, setFieldFilter, setReviewOnly, reviewCount, sortedSites, clearFilters } =
    filters
  const handoverCount = React.useMemo(() => totalHandovers(report), [report])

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

  const showReview = () => {
    clearFilters()
    setReviewOnly(true)
    window.setTimeout(
      () => explorerRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }),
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

  const reviewSentence =
    reviewCount === 0
      ? t("Nothing looks forgotten right now.")
      : reviewCount === 1
        ? t("One site might be forgotten.")
        : t("{{count}} sites might be forgotten.", { count: reviewCount })

  const typesText =
    report.totals.fieldTypes === 1
      ? t("1 data type")
      : t("{{count}} data types", { count: report.totals.fieldTypes })
  const handoversText =
    handoverCount === 1
      ? t("1 handover")
      : t("{{count}} handovers", { count: handoverCount })

  const listingTitle =
    fieldFilter === "all"
      ? t("Sites that hold your data")
      : t("Sites that hold your {{field}}", { field: t(fieldFilter) })

  return (
    <>
      <FootprintPageHeader report={report} />

      <Card className="overflow-hidden border-transparent bg-primary text-primary-foreground shadow-sm">
        <CardContent className="grid gap-6 p-6 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] md:gap-10 md:p-8">
          <div className="flex flex-col justify-between gap-6">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-primary-foreground/70">
                {t("Your data, at a glance")}
              </p>
              <h2 className="mt-2 text-balance text-3xl font-semibold tracking-tight md:text-4xl">
                {report.totals.domains === 1
                  ? t("One site holds your personal data.")
                  : t("{{count}} sites hold your personal data.", {
                      count: report.totals.domains,
                    })}
              </h2>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-primary-foreground/80">
                {t("{{types}}, {{handovers}} in total.", {
                  types: typesText,
                  handovers: handoversText,
                })}{" "}
                {reviewSentence}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              {reviewCount > 0 ? (
                <Button variant="secondary" className="h-9" onClick={showReview}>
                  <TriangleAlert className="h-4 w-4" aria-hidden="true" />
                  {t("Review {{count}} sites", { count: reviewCount })}
                </Button>
              ) : (
                <span className="inline-flex items-center gap-2 text-sm text-primary-foreground/80">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  {t("Nothing needs a second look.")}
                </span>
              )}
              {report.totals.highTrustShare !== null && (
                <span className="text-xs text-primary-foreground/70">
                  {t("{{percent}}% of handovers went to trusted sites (scoring {{threshold}} or above, or expected use).", {
                    percent: report.totals.highTrustShare,
                    threshold: SAFE_WSS_THRESHOLD,
                  })}
                </span>
              )}
            </div>
          </div>

          <div className="border-t border-primary-foreground/15 pt-6 md:border-l md:border-t-0 md:pl-8 md:pt-0">
            <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.16em] text-primary-foreground/70">
              <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
              {t("Last 7 days")}
            </p>
            <div className="mt-4 space-y-4">
              <div>
                <p className="text-xs text-primary-foreground/70">
                  {t("Personal information you entered")}
                </p>
                {digest.handovers === 0 ? (
                  <p className="mt-1 text-sm text-primary-foreground/80">
                    {t("No personal information entered this week.")}
                  </p>
                ) : (
                  <>
                    <p className="mt-0.5 text-lg font-semibold tabular-nums">
                      {digest.handovers}{" "}
                      <span className="text-xs font-normal text-primary-foreground/70">
                        {digest.handoverSites === 1
                          ? t("on {{count}} site", { count: digest.handoverSites })
                          : t("on {{count}} sites", { count: digest.handoverSites })}
                      </span>
                    </p>
                    {digest.fields.length > 0 && (
                      <p className="mt-1 text-xs text-primary-foreground/70">
                        {digest.fields.map(fieldType => t(fieldType)).join(", ")}
                      </p>
                    )}
                  </>
                )}
              </div>

              <div>
                <p className="text-xs text-primary-foreground/70">
                  {t("Sites below {{threshold}}", { threshold: digest.threshold })}
                </p>
                {digest.lowScoreSites === 0 ? (
                  <p className="mt-1 text-sm text-primary-foreground/80">
                    {t("No site scored below {{threshold}} this week.", {
                      threshold: digest.threshold,
                    })}
                  </p>
                ) : (
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold tabular-nums">
                    {digest.lowScoreSites}
                    <span className="flex flex-wrap gap-x-2 text-xs font-normal">
                      {digest.lowScoreSiteList.map(site => (
                        <button
                          key={site.domain}
                          type="button"
                          title={t("View details")}
                          aria-label={`${t("View details")}: ${site.domain} (${site.wss})`}
                          onClick={() => onOpenSite?.(site.domain)}
                          className="rounded-md underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-foreground"
                        >
                          {site.domain} ({site.wss})
                        </button>
                      ))}
                    </span>
                  </p>
                )}
              </div>

              <div>
                <p className="text-xs text-primary-foreground/70">
                  {t("Tracker companies seen")}
                </p>
                {digest.trackerOrganizations.length === 0 ? (
                  <p className="mt-1 text-sm text-primary-foreground/80">
                    {t("No tracker companies were recorded this week.")}
                  </p>
                ) : (
                  <p className="mt-0.5 text-lg font-semibold tabular-nums">
                    {digest.trackerOrganizations.length}
                  </p>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card ref={explorerRef} className="min-w-0 scroll-mt-24 overflow-hidden">
        <CardHeader className="border-b">
          <CardTitle>{t("Explore by data type")}</CardTitle>
          <CardDescription>
            {t("Pick a data type to see the sites that hold it. Click a domain to open its details.")}
          </CardDescription>
        </CardHeader>

        <div className="grid lg:grid-cols-[300px_minmax(0,1fr)]">
          <div className="border-b p-4 lg:border-b-0 lg:border-r">
            <p
              id="explorer-data-types"
              className="px-3 pb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground"
            >
              {t("Data types")}
            </p>
            <div
              role="group"
              aria-labelledby="explorer-data-types"
              className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-1 lg:gap-1"
            >
              <button
                type="button"
                onClick={() => setFieldFilter("all")}
                aria-pressed={fieldFilter === "all"}
                title={t("Show every site")}
                className={cn(
                  NAV_BUTTON_CLASS,
                  "col-span-2 sm:col-span-3 lg:col-span-1",
                  fieldFilter === "all" && NAV_ACTIVE_CLASS
                )}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
                  <Layers className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block whitespace-nowrap text-sm font-medium">
                    {t("All data types")}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {report.totals.domains === 1
                      ? t("{{count}} site", { count: report.totals.domains })
                      : t("{{count}} sites", { count: report.totals.domains })}
                  </span>
                </span>
              </button>

              {report.handedOver.map(group => {
                const Icon = fieldIcon(group.fieldType)
                const color = fieldColors[group.fieldType] ?? fieldColor(group.fieldType)
                const label = formatFieldLabel(group.fieldType, t)
                const active = fieldFilter === group.fieldType
                return (
                  <button
                    key={group.fieldType}
                    type="button"
                    onClick={() => selectField(group.fieldType)}
                    aria-pressed={active}
                    title={
                      active
                        ? t("Show every site")
                        : t("Show sites holding {{field}}", { field: label })
                    }
                    className={cn(NAV_BUTTON_CLASS, active && NAV_ACTIVE_CLASS)}
                  >
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                      style={{ backgroundColor: fieldTint(color), color: fieldInk(color) }}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{label}</span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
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
                  </button>
                )
              })}
            </div>
          </div>

          <div ref={listRef} className="min-w-0 scroll-mt-24">
            <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-5 sm:px-6">
              <p className="text-base font-semibold">{listingTitle}</p>
              <span className="text-xs tabular-nums text-muted-foreground">
                {sortedSites.length === 1
                  ? t("{{count}} site", { count: sortedSites.length })
                  : t("{{count}} sites", { count: sortedSites.length })}
              </span>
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
                  <ul className="divide-y">
                    {sortedSites.map(site => (
                      <li
                        key={site.domain}
                        className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <SiteDomainButton domain={site.domain} onOpenSite={onOpenSite} />
                            <ScoreBadge wss={site.wss} />
                          </div>
                          <FieldChipList
                            fields={site.fields}
                            fieldColors={fieldColors}
                            className="mt-2"
                          />
                          {site.reasons.length > 0 && (
                            <ReasonNote reasons={site.reasons} className="mt-2" />
                          )}
                          <p className="mt-2 text-xs text-muted-foreground">
                            <SiteLastSeen timestamp={site.lastSeen} />
                            {" · "}
                            <SiteCountSummary site={site} />
                          </p>
                        </div>
                        <AllowControl
                          domain={site.domain}
                          allowed={isAllowed(site.domain)}
                          saving={allowSaving}
                          ready={allowReady}
                          onToggle={onToggleAllow}
                        />
                      </li>
                    ))}
                  </ul>
                  <div className="flex flex-col gap-1 border-t px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
                    <ShowingSites shown={sortedSites.length} total={ledger.length} />
                    <AllowNote />
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </Card>

      <TrackerCompaniesCard
        watchers={report.watchers}
        sitesVisited={report.totals.sitesVisited}
        totalCompanies={report.totals.organizations}
        onOpenSite={onOpenSite}
        title={t("Tracker companies")}
        description={t("Share of the sites you visited that loaded each company. Click a company to see its sites.")}
        initialLimit={8}
      />
    </>
  )
}
