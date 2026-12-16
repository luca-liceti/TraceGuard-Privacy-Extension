"use client"

import * as React from "react"
import { ColumnDef } from "@tanstack/react-table"
import {
  Activity,
  AlertCircle,
  ChevronRightIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  DownloadIcon,
  MoreVerticalIcon,
  SearchIcon,
  XIcon,
} from "lucide-react"
import { z } from "zod"
import { useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { SafetyBadge } from "@/components/traceguard/safety-badge"
import { EmptyState } from "@/components/traceguard/empty-state"
import { DEFAULT_PAGE_SIZE, TablePagination } from "@/components/traceguard/table-pagination"
import { ErrorBoundary } from "@/components/ErrorBoundary"
import { captureError } from "@/lib/diagnostics"
import { storage } from "@/lib/storage"
import { downloadJson } from "@/lib/export"
import { ExportDataDialog } from "@/components/traceguard/export-data-dialog"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { useSiteDetails } from "@/components/traceguard/site-details-context"
import { getColumns } from "./data-table-columns"
import { SiteRiskData } from "@/lib/types"
import { DomainGroup } from "@/lib/types"
import { toast } from "@/components/ui/toast"

export const schema = z.object({
  id: z.string().optional(),
  domain: z.string(),
  timestamp: z.number(),
  wss: z.number(),
  safetyLevel: z.string(),
  safetyWss: z.number().optional(),
  trackers: z.number(),
  cookies: z.number(),
  inputs: z.string(),
  reputation: z.string(),
  policy: z.string(),
  headersGrade: z.string().optional(),
  fingerprintingAttempts: z.number().optional(),
  details: z.any().optional(),
})

export type SiteVisit = z.infer<typeof schema>

// ── Safety level ordering for worst-case aggregation ────────────────────────
const SAFETY_ORDER: Record<string, number> = {
  Critical: 0,
  Poor: 1,
  Fair: 2,
  Good: 3,
  Excellent: 4,
}

const REPUTATION_ORDER: Record<string, number> = {
  Blacklisted: 0,
  Suspicious: 1,
  Clean: 2,
  Unknown: 3,
}

function formatVisitTime(timestamp: number, language: string): string {
  const date = new Date(timestamp)
  if (!Number.isFinite(date.getTime())) return "—"
  return date.toLocaleString(language, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })
}

/**
 * Converts an array of SiteVisit rows for the same domain into a single
 * aggregated DomainGroup using the agreed-upon worst-case / avg / recency rules.
 */
export function buildDomainGroups(visits: SiteVisit[]): DomainGroup[] {
  const map = new Map<string, SiteVisit[]>()
  for (const v of visits) {
    const arr = map.get(v.domain) ?? []
    arr.push(v)
    map.set(v.domain, arr)
  }

  const groups: DomainGroup[] = []

  for (const [domain, domVisits] of map.entries()) {
    // Sort newest-first so [0] is the most recent visit
    const sorted = [...domVisits].sort((a, b) => b.timestamp - a.timestamp)
    const newest = sorted[0]

    // WSS: average
    const avgWss = Math.round(sorted.reduce((s, v) => s + v.wss, 0) / sorted.length)

    // Safety Level: worst-case, and the score that goes with it. The badge
    // shows the worst band, so its tooltip names the worst visit's score, not
    // the average, or the word and the number would contradict each other.
    const worstVisit = sorted.reduce((worst, v) => {
      const vOrder = SAFETY_ORDER[v.safetyLevel] ?? 99
      const worstOrder = SAFETY_ORDER[worst.safetyLevel] ?? 99
      if (vOrder !== worstOrder) return vOrder < worstOrder ? v : worst
      return v.wss < worst.wss ? v : worst
    }, sorted[0])
    const worstSafety = worstVisit.safetyLevel

    const maxTrackers = Math.max(...sorted.map(v => v.trackers))
    const maxCookies = Math.max(...sorted.map(v => v.cookies))

    const anyPii = sorted.some(v => v.inputs === "Yes" || v.inputs === "Sì" || v.inputs?.toLowerCase() === "yes")
      ? sorted.find(v => v.inputs === "Yes" || v.inputs === "Sì" || v.inputs?.toLowerCase() === "yes")!.inputs
      : sorted[0].inputs

    const worstReputation = sorted.reduce((worst, v) => {
      return (REPUTATION_ORDER[v.reputation] ?? 99) < (REPUTATION_ORDER[worst] ?? 99)
        ? v.reputation
        : worst
    }, sorted[0].reputation)

    const latestPolicy = newest.policy
    const latestHeaders = newest.headersGrade
    const maxFp = sorted.reduce((m, v) => Math.max(m, v.fingerprintingAttempts ?? 0), 0)

    const summary: SiteVisit = {
      id: `group-${domain}`,
      domain,
      timestamp: newest.timestamp,
      wss: avgWss,
      safetyLevel: worstSafety,
      safetyWss: worstVisit.wss,
      trackers: maxTrackers,
      cookies: maxCookies,
      inputs: anyPii,
      reputation: worstReputation,
      policy: latestPolicy,
      headersGrade: latestHeaders,
      fingerprintingAttempts: maxFp || undefined,
      details: newest.details,
    }

    groups.push({ domain, visitCount: sorted.length, summary, visits: sorted })
  }

  // Sort groups by most recent visit timestamp descending
  groups.sort((a, b) => b.summary.timestamp - a.summary.timestamp)
  return groups
}

/**
 * A log value that opens the site details panel at the section it summarizes.
 * The accessible name includes the domain so a screen reader moving through
 * the links can tell which site each one belongs to.
 */
function SectionLink({
  section,
  label,
  visit,
  onViewDetails,
  children,
}: {
  section: string
  label: string
  visit: SiteVisit
  onViewDetails: (visit: SiteVisit, section?: string) => void
  children: React.ReactNode
}) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      title={`${t("View details")}: ${visit.domain}`}
      aria-label={`${t("View details")}: ${visit.domain}, ${t(label)}`}
      onClick={(e) => {
        e.stopPropagation()
        onViewDetails(visit, section)
      }}
      onKeyDown={(e) => e.stopPropagation()}
      className="cursor-pointer rounded-sm text-left hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </button>
  )
}

interface GroupedTableBodyProps {
  groups: DomainGroup[]
  columns: ColumnDef<SiteVisit>[]
  expandedDomains: Set<string>
  onToggle: (domain: string) => void
  onViewDetails: (visit: SiteVisit, section?: string) => void
  onExportLog: (visit: SiteVisit) => void
  onDeleteLog: (target: { visit: SiteVisit; deleteDomain: boolean; visitCount: number }) => void
  t: (key: string, opts?: any) => string
  language: string
}

function GroupedTableBody({
  groups,
  columns,
  expandedDomains,
  onToggle,
  onViewDetails,
  onExportLog,
  onDeleteLog,
  t,
  language,
}: GroupedTableBodyProps) {
  const colCount = columns.length

  if (groups.length === 0) {
    return (
      <TableRow>
        <TableCell colSpan={colCount} className="h-24 text-center">
          {t("No logs found.")}
        </TableCell>
      </TableRow>
    )
  }

  return (
    <>
      {groups.map((group) => {
        const isExpanded = expandedDomains.has(group.domain)
        const isMulti = group.visitCount > 1
        const s = group.summary
        const listId = `visit-list-${encodeURIComponent(group.domain)}`

        return (
          <React.Fragment key={group.domain}>
            {/* ── Parent / Summary Row ─────────────────────────────────── */}
            <TableRow className={`transition-colors ${isMulti ? "hover:bg-muted/60" : ""}`}>
              <TableCell className="pl-6">
                <div className="flex items-start gap-2">
                  {isMulti ? (
                    <button
                      type="button"
                      aria-label={`${isExpanded ? t("Collapse visits for") : t("Expand visits for")} ${s.domain}`}
                      aria-expanded={isExpanded}
                      aria-controls={listId}
                      onClick={() => onToggle(group.domain)}
                      className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ChevronRightIcon
                        className="size-4 transition-transform duration-200"
                        style={{ transform: isExpanded ? "rotate(90deg)" : "rotate(0deg)" }}
                        aria-hidden="true"
                      />
                    </button>
                  ) : (
                    <span className="w-7 shrink-0" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        title={t("View details")}
                        aria-label={`${t("View details")}: ${s.domain}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          onViewDetails(s)
                        }}
                        onKeyDown={(e) => e.stopPropagation()}
                        className="break-words rounded-sm text-left font-medium hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {s.domain}
                      </button>
                      {isMulti && (
                        <Badge
                          variant="secondary"
                          className="h-4 bg-muted px-1.5 py-0 font-mono text-[11px] tabular-nums text-muted-foreground"
                          aria-label={t("{{count}} visits", { count: group.visitCount })}
                        >
                          ×{group.visitCount}
                        </Badge>
                      )}
                    </div>
                    <span className="mt-0.5 block whitespace-nowrap text-xs text-muted-foreground md:hidden">
                      {formatVisitTime(s.timestamp, language)}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground xl:hidden">
                      <span className="lg:hidden">{t("Trackers")}: {s.trackers} · </span>
                      {t("Cookies")}: {s.cookies}
                    </span>
                  </div>
                </div>
              </TableCell>

              <TableCell className="hidden whitespace-nowrap md:table-cell">
                <span className="text-xs leading-snug text-muted-foreground">
                  {formatVisitTime(s.timestamp, language)}
                </span>
              </TableCell>

              <TableCell>
                <SafetyBadge score={s.safetyWss ?? s.wss} />
              </TableCell>

              <TableCell className="hidden lg:table-cell">
                <SectionLink section="trackers" label="Trackers" visit={s} onViewDetails={onViewDetails}>
                  <span className="inline-flex items-center gap-1">
                    <span>{s.trackers}</span>
                    {isMulti && s.trackers > 0 && (
                      <span className="text-[11px] text-muted-foreground">{t("max")}</span>
                    )}
                  </span>
                </SectionLink>
              </TableCell>

              <TableCell className="hidden xl:table-cell">
                <SectionLink section="cookies" label="Cookies" visit={s} onViewDetails={onViewDetails}>
                  <span className="inline-flex items-center gap-1">
                    <span>{s.cookies}</span>
                    {isMulti && s.cookies > 0 && (
                      <span className="text-[11px] text-muted-foreground">{t("max")}</span>
                    )}
                  </span>
                </SectionLink>
              </TableCell>

              <TableCell className="hidden sm:table-cell">
                <SectionLink section="inputs" label="Sensitive fields" visit={s} onViewDetails={onViewDetails}>
                  <span>{t(s.inputs)}</span>
                </SectionLink>
              </TableCell>

              <TableCell className="w-[1%] pr-6 text-right" onClick={(e) => e.stopPropagation()}>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      className="flex size-8 text-muted-foreground data-[state=open]:bg-muted"
                      size="icon"
                      aria-label={`${t("Open menu")}: ${s.domain}`}
                      title={`${t("Open menu")}: ${s.domain}`}
                    >
                      <MoreVerticalIcon className="size-4" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-40">
                    <DropdownMenuItem onClick={() => onViewDetails(s)}>
                      {t("View details")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onExportLog(s)}>
                      {t("Export log")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-destructive-text focus:text-destructive-text"
                      onClick={() => onDeleteLog({ visit: s, deleteDomain: isMulti, visitCount: group.visitCount })}
                    >
                      {isMulti ? t("Delete all logs") : t("Delete log")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </TableRow>

            {/* ── Child / Individual Visit Rows (expanded only) ─────────── */}
            {isMulti && isExpanded && group.visits.map((visit, idx) => (
              <TableRow
                key={visit.id ?? `${visit.domain}-${visit.timestamp}`}
                id={idx === 0 ? listId : undefined}
                className="bg-muted/20 transition-colors hover:bg-muted/40"
              >
                <TableCell className="pl-6">
                  <div className="flex items-start gap-2 pl-7">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          title={t("View details")}
                          aria-label={`${t("View details")}: ${visit.domain}`}
                          onClick={() => onViewDetails(visit)}
                          className="border-l-2 border-muted-foreground/30 pl-2 text-left text-sm text-muted-foreground hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {visit.domain}
                        </button>
                        {idx === 0 && (
                          <Badge className="h-4 border-primary/30 bg-primary/15 px-1.5 py-0 text-[11px] font-medium text-primary hover:bg-primary/15">
                            {t("Latest")}
                          </Badge>
                        )}
                      </div>
                      <span className="mt-0.5 block pl-2 text-xs text-muted-foreground md:hidden">
                        {formatVisitTime(visit.timestamp, language)}
                      </span>
                    </div>
                  </div>
                </TableCell>

                <TableCell className="hidden whitespace-nowrap md:table-cell">
                  <span className="text-xs leading-snug text-muted-foreground">
                    {formatVisitTime(visit.timestamp, language)}
                  </span>
                </TableCell>

                <TableCell>
                  <SafetyBadge score={visit.wss} />
                </TableCell>

                <TableCell className="hidden lg:table-cell">
                  <SectionLink section="trackers" label="Trackers" visit={visit} onViewDetails={onViewDetails}>
                    <span className="text-sm">{visit.trackers}</span>
                  </SectionLink>
                </TableCell>

                <TableCell className="hidden xl:table-cell">
                  <SectionLink section="cookies" label="Cookies" visit={visit} onViewDetails={onViewDetails}>
                    <span className="text-sm">{visit.cookies}</span>
                  </SectionLink>
                </TableCell>

                <TableCell className="hidden sm:table-cell">
                  <SectionLink section="inputs" label="Sensitive fields" visit={visit} onViewDetails={onViewDetails}>
                    <span className="text-sm">{t(visit.inputs)}</span>
                  </SectionLink>
                </TableCell>

                <TableCell className="w-[1%] pr-6 text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        className="flex size-8 text-muted-foreground data-[state=open]:bg-muted"
                        size="icon"
                        aria-label={`${t("Open menu")}: ${visit.domain}`}
                        title={`${t("Open menu")}: ${visit.domain}`}
                      >
                        <MoreVerticalIcon className="size-4" aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-36">
                      <DropdownMenuItem onClick={() => onViewDetails(visit)}>
                        {t("View details")}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => onExportLog(visit)}>
                        {t("Export log")}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive-text focus:text-destructive-text"
                        onClick={() => onDeleteLog({ visit, deleteDomain: false, visitCount: 1 })}
                      >
                        {t("Delete log")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </React.Fragment>
        )
      })}
    </>
  )
}

// ── Main DataTable component ─────────────────────────────────────────────────

export function DataTable({
  data,
  siteCache = {},
  domainGroups,
}: {
  data: SiteVisit[]
  siteCache?: Record<string, SiteRiskData>
  /** Pre-built domain groups. If omitted, groups are built from `data`. */
  domainGroups?: DomainGroup[]
}) {
  const { t, i18n } = useTranslation()
  const columns = React.useMemo(() => getColumns(t), [t])

  const groups = React.useMemo<DomainGroup[]>(() => {
    return domainGroups ?? buildDomainGroups(data)
  }, [domainGroups, data])

  const [domainFilter, setDomainFilter] = React.useState("")
  const filteredGroups = React.useMemo(() => {
    const query = domainFilter.trim().toLowerCase()
    if (!query) return groups
    return groups.filter(group => group.domain.toLowerCase().includes(query))
  }, [groups, domainFilter])

  const [pageIndex, setPageIndex] = React.useState(0)
  const [pageSize, setPageSize] = React.useState(DEFAULT_PAGE_SIZE)
  const pageCount = Math.max(1, Math.ceil(filteredGroups.length / pageSize))
  const safePage = Math.min(pageIndex, pageCount - 1)
  const pagedGroups = filteredGroups.slice(safePage * pageSize, (safePage + 1) * pageSize)

  const [expandedDomains, setExpandedDomains] = React.useState<Set<string>>(new Set())
  const allExpandable = pagedGroups.filter(group => group.visitCount > 1).map(group => group.domain)
  const allExpanded = allExpandable.length > 0 && allExpandable.every(domain => expandedDomains.has(domain))

  const toggleDomain = (domain: string) => {
    setExpandedDomains(prev => {
      const next = new Set(prev)
      if (next.has(domain)) next.delete(domain)
      else next.add(domain)
      return next
    })
  }

  const toggleAll = () => {
    if (allExpanded) setExpandedDomains(new Set())
    else setExpandedDomains(new Set(allExpandable))
  }

  const [exportDataOpen, setExportDataOpen] = React.useState(false)
  const [pendingDelete, setPendingDelete] = React.useState<{
    visit: SiteVisit
    deleteDomain: boolean
    visitCount: number
  } | null>(null)
  const { openSiteDetails } = useSiteDetails()
  const [searchParams, setSearchParams] = useSearchParams()

  React.useEffect(() => {
    const domainToView = searchParams.get('viewSite')
    const sectionToView = searchParams.get('section') ?? undefined
    if (!domainToView) return

    // Prefer the journal row, then fall back to the site cache (detector logs
    // are capped, so a notification for an older site would otherwise do
    // nothing). A domain with neither still does nothing: an empty panel would
    // read as "this site is clean".
    const visit = data.find(v => v.domain === domainToView)
    if (visit) {
      openSiteDetails(domainToView, { visit, highlightSection: sectionToView })
    } else if (siteCache[domainToView]) {
      openSiteDetails(domainToView, { highlightSection: sectionToView })
    } else {
      return
    }
    searchParams.delete('viewSite')
    searchParams.delete('section')
    setSearchParams(searchParams, { replace: true })
  }, [searchParams, data, siteCache, openSiteDetails, setSearchParams])

  React.useEffect(() => { setPageIndex(0) }, [domainFilter, pageSize])
  React.useEffect(() => { setPageIndex(index => Math.min(index, pageCount - 1)) }, [pageCount])

  const handleViewDetails = (visit: SiteVisit, section?: string) => {
    openSiteDetails(visit.domain, { visit, highlightSection: section })
  }

  const handleExportSingleLog = async (visit: SiteVisit) => {
    try {
      await downloadJson(
        JSON.stringify(visit, null, 2),
        `traceguard-log-${visit.domain}-${visit.timestamp}.json`
      )
      toast.add({ type: "success", title: t("Log exported successfully") })
    } catch (e) {
      captureError('dashboard', e, 'log_export_failed')
      toast.add({ type: "error", title: t("Failed to export log"), priority: "high" })
    }
  }

  const handleDeleteLog = async (target: { visit: SiteVisit; deleteDomain: boolean }) => {
    try {
      const key = await storage.getVaultKey()
      const { visit, deleteDomain } = target
      if (deleteDomain) {
        await storage.removeDetectorLogs((log: any) => log.domain === visit.domain, key)
        toast.add({ type: "success", title: t("Logs deleted successfully") })
        return
      }
      const timeWindow = Math.floor(visit.timestamp / 5000) * 5000
      await storage.removeDetectorLogs((log: any) => {
        if (log.domain !== visit.domain) return false
        const logTimeWindow = Math.floor(log.timestamp / 5000) * 5000
        return logTimeWindow === timeWindow || Math.abs(log.timestamp - visit.timestamp) <= 2500
      }, key)
      toast.add({ type: "success", title: t("Log deleted successfully") })
    } catch (e) {
      captureError('dashboard', e, 'log_delete_failed')
      toast.add({ type: "error", title: t("Failed to delete log"), priority: "high" })
    }
  }

  const query = domainFilter.trim()

  return (
    <ErrorBoundary fallback={
      <div className="flex h-64 w-full items-center justify-center gap-2 rounded-lg border text-muted-foreground">
        <AlertCircle className="h-6 w-6" aria-hidden="true" />
        <p>{t("Failed to load activity logs table")}</p>
      </div>
    }>
      <Card role="region" aria-label={t("Recent site activity")}>
        <CardHeader>
          <CardTitle>{t("Recent site activity")}</CardTitle>
          <CardDescription>
            {t("Sites from your activity log, grouped by domain and visit. Open a site for details.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="flex flex-col gap-2 border-t px-6 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-[240px]">
              <SearchIcon
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                placeholder={t("Search domain...")}
                aria-label={t("Search domains")}
                value={domainFilter}
                onChange={(e) => setDomainFilter(e.target.value)}
                className="h-8 pl-8 pr-8 text-sm"
              />
              {domainFilter && (
                <button
                  type="button"
                  onClick={() => setDomainFilter("")}
                  aria-label={t("Clear search field")}
                  title={t("Clear search field")}
                  className="absolute right-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <XIcon className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {allExpandable.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={toggleAll}
                  aria-label={allExpanded ? t("Collapse All") : t("Expand All")}
                  title={allExpanded ? t("Collapse All") : t("Expand All")}
                  className="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground"
                >
                  {allExpanded
                    ? <><ChevronsDownUpIcon className="size-3.5" aria-hidden="true" /><span>{t("Collapse All")}</span></>
                    : <><ChevronsUpDownIcon className="size-3.5" aria-hidden="true" /><span>{t("Expand All")}</span></>
                  }
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setExportDataOpen(true)}
                aria-label={t("Export Data")}
                title={t("Export Data")}
                className="h-8 gap-1.5 px-2.5 text-xs"
              >
                <DownloadIcon className="size-3.5" aria-hidden="true" />
                <span>{t("Export Data")}</span>
              </Button>
              <ExportDataDialog open={exportDataOpen} onOpenChange={setExportDataOpen} />
            </div>
          </div>

          {filteredGroups.length === 0 ? (
            <div className="border-t">
              <EmptyState
                icon={query ? SearchIcon : Activity}
                title={query ? t("No matching sites") : t("No activity yet")}
                description={query
                  ? t("Try another search term or clear the search.")
                  : t("Sites you visit and their safety checks will appear here.")}
                action={query
                  ? (
                    <Button variant="outline" size="sm" onClick={() => setDomainFilter("")}>
                      {t("Clear search")}
                    </Button>
                  )
                  : undefined}
              />
            </div>
          ) : (
            <>
              <div className="border-t">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {columns.map((col) => {
                        const id = (col as any).accessorKey ?? (col as any).id
                        const header = typeof col.header === "string" ? col.header : String(id)
                        const headClass =
                          id === "actions" ? "w-[1%] whitespace-nowrap pr-6 text-right"
                            : `whitespace-nowrap ${id === "domain" ? "pl-6"
                              : id === "timestamp" ? "hidden md:table-cell"
                                : id === "trackers" ? "hidden lg:table-cell"
                                  : id === "cookies" ? "hidden xl:table-cell"
                                    : id === "inputs" ? "hidden sm:table-cell"
                                      : ""}`
                        return (
                          <TableHead key={String(id)} className={headClass}>
                            {id === "actions" ? <span className="sr-only">{header}</span> : header}
                          </TableHead>
                        )
                      })}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <GroupedTableBody
                      groups={pagedGroups}
                      columns={columns}
                      expandedDomains={expandedDomains}
                      onToggle={toggleDomain}
                      onViewDetails={handleViewDetails}
                      onExportLog={handleExportSingleLog}
                      onDeleteLog={setPendingDelete}
                      t={t}
                      language={i18n.language}
                    />
                  </TableBody>
                </Table>
              </div>

              <div className="border-t px-6 py-3">
                <TablePagination
                  page={safePage}
                  pageSize={pageSize}
                  total={filteredGroups.length}
                  onPageChange={setPageIndex}
                  onPageSizeChange={(size) => { setPageSize(size); setPageIndex(0) }}
                  itemLabel="sites"
                />
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => { if (!open) setPendingDelete(null) }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingDelete?.deleteDomain
                ? t("Delete all {{count}} logs for {{domain}}?", {
                    count: pendingDelete.visitCount,
                    domain: pendingDelete.visit.domain,
                  })
                : t("Delete this log?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.deleteDomain
                ? t("This removes every visit recorded for this domain from this device. It cannot be undone.")
                : t("This removes the visit from this device. It cannot be undone.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = pendingDelete
                setPendingDelete(null)
                if (target) void handleDeleteLog(target)
              }}
            >
              {pendingDelete?.deleteDomain ? t("Delete all logs") : t("Delete log")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ErrorBoundary>
  )
}
