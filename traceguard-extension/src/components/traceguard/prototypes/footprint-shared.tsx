import * as React from "react"
import { useTranslation } from "react-i18next"
import type { LucideIcon } from "lucide-react"
import {
  AtSign,
  ChevronDown,
  CreditCard,
  FileText,
  IdCard,
  KeyRound,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  TriangleAlert,
  UserRound,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Toggle } from "@/components/ui/toggle"
import { categoryLabelKey } from "@/lib/exposure"
import type { ExposureReport, SiteLedgerEntry, SurpriseReason, Watcher } from "@/lib/exposure"
import type { WeeklyDigest } from "@/lib/digest"
import { getStatusBadgeClass } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"

/**
 * Shared pieces for the Your Footprint design prototypes.
 *
 * Prototypes are preview-only and live outside the shipped dashboard routes.
 * They use the same pure aggregation output as the real page (`ExposureReport`,
 * `SiteLedgerEntry`, `WeeklyDigest`) so a prototype never invents a number the
 * shipped page could not produce.
 */
export interface FootprintPrototypeProps {
  report: ExposureReport
  ledger: SiteLedgerEntry[]
  digest: WeeklyDigest
  isAllowed: (domain: string) => boolean
  onToggleAllow: (domain: string) => void
  onOpenSite?: (domain: string) => void
  allowSaving?: boolean
  allowReady?: boolean
}

export type LedgerSortKey = "site" | "fields" | "lastSeen" | "score"
export type LedgerSort = { key: LedgerSortKey; dir: "asc" | "desc" }

const CHART_TOKENS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
] as const

export function chartToken(index: number): string {
  return CHART_TOKENS[index % CHART_TOKENS.length]
}

const FIELD_ICONS: Record<string, LucideIcon> = {
  email: Mail,
  password: KeyRound,
  "credit card": CreditCard,
  creditcard: CreditCard,
  phone: Phone,
  address: MapPin,
  name: UserRound,
  username: AtSign,
  ssn: IdCard,
  "security code": ShieldCheck,
}

const FIELD_COLORS: Record<string, string> = {
  email: "var(--chart-1)",
  password: "var(--chart-5)",
  "credit card": "var(--chart-3)",
  creditcard: "var(--chart-3)",
  phone: "var(--chart-2)",
  address: "var(--chart-4)",
  name: "var(--chart-2)",
  username: "var(--chart-3)",
  ssn: "var(--chart-5)",
  "security code": "var(--chart-1)",
}

export function fieldIcon(fieldType: string): LucideIcon {
  return FIELD_ICONS[fieldType.toLowerCase()] ?? FileText
}

export function fieldColor(fieldType: string): string {
  return FIELD_COLORS[fieldType.toLowerCase()] ?? "var(--chart-1)"
}

export function formatFieldLabel(fieldType: string, t: (key: string) => string): string {
  const label = t(fieldType)
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function reasonLabelKey(reason: SurpriseReason): string {
  switch (reason) {
    case "single-visit":
      return "Visited once"
    case "dormant":
      return "Not visited in a long time"
    case "low-trust":
      return "Entered while the site scored low"
    case "not-recently-visited":
      return "Not in your recent sites"
  }
}

export function FieldBadge({ fieldType }: { fieldType: string }) {
  const { t } = useTranslation()
  return (
    <Badge variant="outline" className="whitespace-nowrap font-medium shadow-none">
      {formatFieldLabel(fieldType, t)}
    </Badge>
  )
}

export function ReasonBadge({ reason }: { reason: SurpriseReason }) {
  const { t } = useTranslation()
  return (
    <Badge
      variant="outline"
      className={`gap-1 whitespace-nowrap font-medium shadow-none ${getStatusBadgeClass("warning")}`}
    >
      <TriangleAlert className="h-3 w-3" aria-hidden="true" />
      {t(reasonLabelKey(reason))}
    </Badge>
  )
}

export function AllowControl({
  domain,
  allowed,
  saving,
  ready,
  onToggle,
}: {
  domain: string
  allowed: boolean
  saving?: boolean
  ready?: boolean
  onToggle: (domain: string) => void
}) {
  const { t } = useTranslation()
  return (
    <Toggle
      variant="outline"
      size="sm"
      pressed={allowed}
      onPressedChange={() => onToggle(domain)}
      disabled={saving || ready === false}
      aria-label={`${allowed ? t("Remove from allow list") : t("Allow")}: ${domain}`}
      className={cn(
        "min-w-0",
        allowed
          ? "text-foreground data-[state=on]:hover:text-destructive"
          : "text-muted-foreground"
      )}
    >
      {allowed ? t("Allowed") : t("Allow")}
    </Toggle>
  )
}

export function AllowNote() {
  const { t } = useTranslation()
  return (
    <p className="text-xs text-muted-foreground">
      {t("Allowing a site exempts it from the handover penalty. Nothing is deleted.")}
    </p>
  )
}

export function totalHandovers(report: ExposureReport): number {
  return report.handedOver.reduce((sum, group) => sum + group.siteCount, 0)
}

export function watcherShare(watcher: Watcher, sitesVisited: number): number {
  if (sitesVisited <= 0) return 0
  return Math.round((watcher.siteCount / sitesVisited) * 100)
}

export function filterLedgerSites({
  ledger,
  query,
  fieldType,
  reviewOnly,
  allowedOnly,
  isAllowed,
}: {
  ledger: SiteLedgerEntry[]
  query: string
  fieldType: string
  reviewOnly: boolean
  allowedOnly: boolean
  isAllowed: (domain: string) => boolean
}): SiteLedgerEntry[] {
  const q = query.trim().toLowerCase()
  return ledger.filter(site => {
    if (reviewOnly && !site.surprising) return false
    if (allowedOnly && !isAllowed(site.domain)) return false
    if (fieldType !== "all" && !site.fields.includes(fieldType)) return false
    if (q && !site.domain.toLowerCase().includes(q)) return false
    return true
  })
}

export function sortLedgerSites(sites: SiteLedgerEntry[], sort: LedgerSort): SiteLedgerEntry[] {
  const direction = sort.dir === "asc" ? 1 : -1
  return [...sites].sort((a, b) => {
    switch (sort.key) {
      case "site":
        return a.domain.localeCompare(b.domain) * direction
      case "fields":
        return (a.fields.length - b.fields.length) * direction || a.domain.localeCompare(b.domain)
      case "lastSeen": {
        if (a.lastSeen === null && b.lastSeen === null) return a.domain.localeCompare(b.domain)
        if (a.lastSeen === null) return 1
        if (b.lastSeen === null) return -1
        return (a.lastSeen - b.lastSeen) * direction || a.domain.localeCompare(b.domain)
      }
      case "score": {
        if (a.wss === null && b.wss === null) return a.domain.localeCompare(b.domain)
        if (a.wss === null) return 1
        if (b.wss === null) return -1
        return (a.wss - b.wss) * direction || a.domain.localeCompare(b.domain)
      }
    }
  })
}

export function useLedgerFilters({
  ledger,
  isAllowed,
}: {
  ledger: SiteLedgerEntry[]
  isAllowed: (domain: string) => boolean
}) {
  const [query, setQuery] = React.useState("")
  const [fieldFilter, setFieldFilter] = React.useState("all")
  const [reviewOnly, setReviewOnly] = React.useState(false)
  const [allowedOnly, setAllowedOnly] = React.useState(false)

  const filteredSites = React.useMemo(
    () =>
      filterLedgerSites({
        ledger,
        query,
        fieldType: fieldFilter,
        reviewOnly,
        allowedOnly,
        isAllowed,
      }),
    [ledger, query, fieldFilter, reviewOnly, allowedOnly, isAllowed]
  )

  const hasFilters =
    query.trim() !== "" || fieldFilter !== "all" || reviewOnly || allowedOnly

  const clearFilters = React.useCallback(() => {
    setQuery("")
    setFieldFilter("all")
    setReviewOnly(false)
    setAllowedOnly(false)
  }, [])

  return {
    query,
    setQuery,
    fieldFilter,
    setFieldFilter,
    reviewOnly,
    setReviewOnly,
    allowedOnly,
    setAllowedOnly,
    filteredSites,
    hasFilters,
    clearFilters,
  }
}

export function TrackerCompaniesCard({
  watchers,
  sitesVisited,
  totalCompanies,
  onOpenSite,
  title,
  description,
  initialLimit,
  ranked = false,
}: {
  watchers: Watcher[]
  sitesVisited: number
  totalCompanies: number
  onOpenSite?: (domain: string) => void
  title: string
  description: string
  initialLimit: number
  ranked?: boolean
}) {
  const { t } = useTranslation()
  const idPrefix = React.useId().replace(/:/g, "")
  const [expanded, setExpanded] = React.useState<string | null>(null)
  const [showAll, setShowAll] = React.useState(false)
  const visibleWatchers = showAll ? watchers : watchers.slice(0, initialLimit)

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {watchers.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {t("No tracker organizations recorded yet.")}
          </p>
        ) : (
          <>
            {visibleWatchers.map((watcher, index) => {
              const share = watcherShare(watcher, sitesVisited)
              const isOpen = expanded === watcher.organization
              const hasDomains = watcher.domains.length > 0
              const panelId = `${idPrefix}-tracker-${index}`
              return (
                <div
                  key={watcher.organization}
                  className={cn(
                    "-mx-2 rounded-md px-2 py-1.5 transition-colors",
                    isOpen ? "bg-muted/60" : "hover:bg-muted/40"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setExpanded(isOpen ? null : watcher.organization)}
                    aria-expanded={isOpen}
                    aria-controls={isOpen ? panelId : undefined}
                    disabled={!hasDomains}
                    title={
                      isOpen
                        ? t("Hide sites for {{company}}", { company: watcher.organization })
                        : t("Show sites for {{company}}", { company: watcher.organization })
                    }
                    className="block w-full rounded-md text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-default"
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2">
                        {ranked && (
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-muted text-[10px] font-semibold tabular-nums text-muted-foreground">
                            {index + 1}
                          </span>
                        )}
                        <span className="truncate text-sm font-medium">{watcher.organization}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-muted-foreground">
                        {t("{{count}} of {{total}}", {
                          count: watcher.siteCount,
                          total: sitesVisited,
                        })}
                        <ChevronDown
                          className={cn("h-3.5 w-3.5 transition-transform", isOpen && "rotate-180")}
                          aria-hidden="true"
                        />
                      </span>
                    </span>
                    <span className="mt-1.5 flex items-center gap-2">
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <span
                          className="block h-full rounded-full bg-primary"
                          style={{ width: `${share}%` }}
                        />
                      </span>
                      <span className="w-9 shrink-0 text-right text-xs font-semibold tabular-nums">
                        {share}%
                      </span>
                    </span>
                    <span className="mt-1 block truncate text-xs text-muted-foreground">
                      {watcher.categories.map(category => t(categoryLabelKey(category))).join(", ")}
                    </span>
                  </button>
                  {isOpen && hasDomains && (
                    <div id={panelId} className="mt-1.5 flex flex-wrap gap-1.5 border-t pt-2">
                      {watcher.domains.map(domain => (
                        <button
                          key={domain}
                          type="button"
                          onClick={() => onOpenSite?.(domain)}
                          title={t("View details")}
                          aria-label={`${t("View details")}: ${domain}`}
                          className="rounded-md border border-border bg-background px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        >
                          {domain}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
            {watchers.length > initialLimit && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-full"
                onClick={() => setShowAll(previous => !previous)}
              >
                {showAll
                  ? t("Show fewer")
                  : t("Show all {{count}}", { count: watchers.length })}
              </Button>
            )}
            <p className="border-t pt-3 text-xs text-muted-foreground">
              {t("Showing {{shown}} of {{total}} tracker companies", {
                shown: visibleWatchers.length,
                total: totalCompanies,
              })}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  )
}
