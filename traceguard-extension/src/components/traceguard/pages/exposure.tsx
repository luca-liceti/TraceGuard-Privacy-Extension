import React from "react"
import { useNavigate } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { Bar, BarChart, LabelList, XAxis, YAxis } from "recharts"
import {
    AlertTriangle,
    Building2,
    Check,
    ChevronRight,
    Globe,
    Key,
    Plus,
    Search,
    ShieldCheck,
} from "lucide-react"

import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/traceguard/empty-state"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { StatCard } from "@/components/ui/stat-card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Toggle } from "@/components/ui/toggle"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
    ChartConfig,
    ChartContainer,
    ChartTooltip,
    ChartTooltipContent,
} from "@/components/ui/chart"
import { LoadingSpinner } from "@/components/ui/pending"
import { useExposureReport, useSettings } from "@/lib/useStorage"
import { cn } from "@/lib/utils"
import { getSafetyLabel, getSafetyLevel } from "@/lib/risk-utils"
import { storage } from "@/lib/storage"
import { captureError } from "@/lib/diagnostics"
import { toast } from "@/components/ui/toast"
import { useSiteDetails } from "@/components/traceguard/site-details-context"
import { categoryLabelKey } from "@/lib/exposure"
import type { ExposureReport, SurpriseReason, Watcher } from "@/lib/exposure"
import { buildWeeklyDigest } from "@/lib/digest"
import type { WeeklyDigest } from "@/lib/digest"

/**
 * YOUR FOOTPRINT - what you handed over, who holds it, and what to look at.
 *
 * The page is read-only by design: it states what TraceGuard recorded and
 * nothing more. It cannot see the values typed into a form (only the field
 * type), and it does not claim to stop a site from keeping what it already
 * has. Keeping that honest is the whole point of the page.
 *
 * The page follows the shadcn dashboard blocks: a metric row, one chart card,
 * one table card, and a short digest strip. The site ledger is the centerpiece;
 * every other block is a summary of it.
 */

/** How many tracker companies show before the "Show all" control. */
export const WATCHER_PREVIEW_COUNT = 8

/** Count-aware label, so a single tracker never reads "1 trackers". */
function usePlural() {
    const { t } = useTranslation()
    return (count: number, one: string, many: string): string =>
        count === 1 ? t(one, { count }) : t(many, { count })
}

function formatDate(ts: number | null): string | null {
    // A null or non-finite timestamp has no date to show. `toLocaleDateString`
    // returns the string "Invalid Date" instead of throwing, so this guard is
    // what keeps that text out of the UI. No catch is needed, and a silent one
    // would have hidden a bad timestamp rather than showing nothing.
    if (ts === null || !Number.isFinite(ts)) return null
    return new Date(ts).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
}

/** Every flag is explainable; the UI must show the reason, not just the flag. */
function useReasonLabel() {
    const { t } = useTranslation()
    return (reason: SurpriseReason): string => {
        switch (reason) {
            case 'single-visit': return t("Visited once")
            case 'dormant': return t("Not visited in a long time")
            case 'low-trust': return t("Entered while the site scored low")
            case 'not-recently-visited': return t("Not in your recent sites")
            default: return ''
        }
    }
}

/**
 * The allow-list entry that vouches for a domain, if one does.
 *
 * This has to read the list exactly the way the engine does, or a row could
 * claim a site is allowed while the PII gate still penalizes it. An entry
 * vouches for its own host and for any subdomain of it, so `patreon.com`
 * covers `www.patreon.com` and not the other way around.
 */
function entryCovers(host: string, entry: string): boolean {
    return host === entry || host.endsWith(`.${entry}`)
}

function allowEntryFor(domain: string, whitelist: string[]): string | undefined {
    const host = domain.toLowerCase()
    return whitelist.find(entry => entryCovers(host, entry))
}

/**
 * Allow and un-allow a site, from the row that names it.
 *
 * The same action already exists while you type, through the confirmation card
 * in `content/pii-confirm.ts`, and this writes the same list, so the two cannot
 * disagree about which sites are trusted. It is also the only control on this
 * page that lowers safety, which is why the state stays visible on the row and
 * a second click takes it back.
 */
function useAllowList() {
    const { t } = useTranslation()
    const settings = useSettings()
    const [isSaving, setIsSaving] = React.useState(false)

    const whitelist = React.useMemo(() => settings?.whitelist ?? [], [settings])
    // A click before the stored list arrives would write only the new host and
    // could replace an existing list. The control stays disabled until then.
    const ready = Boolean(settings)

    const isAllowed = React.useCallback(
        (domain: string) => allowEntryFor(domain, whitelist) !== undefined,
        [whitelist]
    )

    const toggleAllow = React.useCallback(async (domain: string) => {
        const host = domain.toLowerCase()
        const covering = allowEntryFor(host, whitelist)
        // Removing every covering entry is what actually un-allows the row:
        // dropping only the first one would leave a parent or duplicate entry
        // vouching for it, and the row would still read as allowed.
        const next = covering === undefined
            ? [...whitelist, host]
            : whitelist.filter(entry => !entryCovers(host, entry))

        setIsSaving(true)
        try {
            await storage.updateSettings({ whitelist: next })
            toast.add({
                type: 'success',
                title: covering === undefined ? t('Added to allow list') : t('Removed from allow list'),
                description: domain,
            })
        } catch (error) {
            // No toast on failure: the row keeps its old state, and the error goes
            // to the durable log rather than reading as a successful change.
            captureError('dashboard', error, 'whitelist_save_failed')
        } finally {
            setIsSaving(false)
        }
    }, [whitelist, t])

    return { isAllowed, toggleAllow, isSaving, ready }
}

/**
 * The allow control on one holder row.
 *
 * A toggle rather than two buttons: `aria-pressed` carries the state for screen
 * readers, and the label flips between Allow and Allowed so the current state is
 * readable without hovering.
 */
function AllowControl({
    domain,
    allowed,
    saving,
    ready,
    onToggle,
}: {
    domain: string
    allowed: boolean
    saving: boolean
    ready: boolean
    onToggle: (domain: string) => void
}) {
    const { t } = useTranslation()

    return (
        <Toggle
            variant="outline"
            size="sm"
            pressed={allowed}
            onPressedChange={() => onToggle(domain)}
            disabled={saving || !ready}
            aria-label={`${allowed ? t("Remove from allow list") : t("Allow")}: ${domain}`}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
            className={cn(
                "h-7 min-w-0 px-2.5 text-xs font-medium shadow-none",
                allowed
                    ? "text-foreground data-[state=on]:hover:text-destructive"
                    : "text-muted-foreground"
            )}
        >
            {allowed
                ? <Check className="size-3.5 sm:hidden" aria-hidden="true" />
                : <Plus className="size-3.5 sm:hidden" aria-hidden="true" />}
            <span className="hidden sm:inline">{allowed ? t("Allowed") : t("Allow")}</span>
        </Toggle>
    )
}

/** Text color for a safety score, using the contrast-checked theme tokens. */
function safetyTextClass(wss: number): string {
    switch (getSafetyLevel(wss)) {
        case "excellent":
        case "good":
            return "text-success-text"
        case "fair":
            return "text-warning-text"
        case "poor":
            return "text-alert-text"
        default:
            return "text-destructive-text"
    }
}

/** Badge colors for a safety level, using the contrast-checked theme tokens. */
function safetyBadgeClass(wss: number): string {
    switch (getSafetyLevel(wss)) {
        case "excellent":
        case "good":
            return "border-success/30 bg-success/10 text-success-text"
        case "fair":
            return "border-warning/30 bg-warning/10 text-warning-text"
        case "poor":
            return "border-alert/30 bg-alert/10 text-alert-text"
        default:
            return "border-destructive/30 bg-destructive/10 text-destructive-text"
    }
}

/**
 * One site, with every kind of data it holds.
 *
 * The ledger groups by data type, which answers "who has my email?" but hides
 * the site-level question: "what does this one site have, and is it worth
 * trusting?" This flattens the same records by domain so the table can answer
 * that without a second aggregation pass in the component.
 */
/** The data types on one row, each as its own text node so a test can read one. */
function FieldTypeList({ fieldTypes }: { fieldTypes: string[] }) {
    const { t } = useTranslation()
    return (
        <>
            {fieldTypes.map((fieldType, index) => (
                <React.Fragment key={fieldType}>
                    {index > 0 && ", "}
                    <span>{t(fieldType)}</span>
                </React.Fragment>
            ))}
        </>
    )
}

export interface SiteSummary {
    domain: string
    fieldTypes: string[]
    wss: number | null
    lastSeen: number | null
    visitCount: number
    surprising: boolean
    reasons: SurpriseReason[]
}

/** Flatten the per-data-type ledger into one row per site. */
export function buildSiteSummaries(report: ExposureReport): SiteSummary[] {
    const byDomain = new Map<string, SiteSummary>()

    for (const group of report.handedOver) {
        for (const site of group.sites) {
            const existing = byDomain.get(site.domain)
            if (!existing) {
                byDomain.set(site.domain, {
                    domain: site.domain,
                    fieldTypes: [group.fieldType],
                    wss: site.wss,
                    lastSeen: site.lastSeen,
                    visitCount: site.visitCount,
                    surprising: site.surprising,
                    reasons: [...site.reasons],
                })
                continue
            }

            if (!existing.fieldTypes.includes(group.fieldType)) {
                existing.fieldTypes.push(group.fieldType)
            }
            if (existing.wss === null && site.wss !== null) existing.wss = site.wss
            if (site.lastSeen !== null && (existing.lastSeen === null || site.lastSeen > existing.lastSeen)) {
                existing.lastSeen = site.lastSeen
            }
            existing.visitCount = Math.max(existing.visitCount, site.visitCount)
            existing.surprising = existing.surprising || site.surprising
            for (const reason of site.reasons) {
                if (!existing.reasons.includes(reason)) existing.reasons.push(reason)
            }
        }
    }

    // The sites that need a look lead. Within each group the lowest safety score
    // is the most useful first row, then the site that holds the most data.
    return [...byDomain.values()].sort((a, b) => {
        if (a.surprising !== b.surprising) return a.surprising ? -1 : 1
        const aScore = a.wss ?? 101
        const bScore = b.wss ?? 101
        if (aScore !== bScore) return aScore - bScore
        if (a.fieldTypes.length !== b.fieldTypes.length) return b.fieldTypes.length - a.fieldTypes.length
        return a.domain.localeCompare(b.domain)
    })
}

/**
 * THE WEEK'S DIGEST, AS ONE COMPACT STRIP
 *
 * It shows the same records as the ledger below, limited to seven days. The
 * window is stated in the header: the ledger is all-time and the two must not
 * blur together.
 */
function WeeklyDigestSection({ digest, threshold }: { digest: WeeklyDigest; threshold: number }) {
    const { t } = useTranslation()
    const { openSiteDetails } = useSiteDetails()
    const plural = usePlural()

    return (
        <Card role="region" aria-label={t("Weekly digest")}>
            <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="text-base">{t("Weekly digest")}</CardTitle>
                    <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                        {t("Last 7 days")}
                    </Badge>
                </div>
                <CardDescription className="text-xs">
                    {t("What TraceGuard recorded this week, from data stored on this device.")}
                </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">{t("Personal information you entered")}</p>
                    <p className="text-xl font-semibold tabular-nums">
                        {digest.handovers}
                        <span className="ml-2 text-sm font-normal text-muted-foreground">
                            {plural(digest.handoverSites, "{{count}} site", "{{count}} sites")}
                        </span>
                    </p>
                    {digest.fields.length > 0 && (
                        <p className="text-xs text-muted-foreground">{digest.fields.map(field => t(field)).join(", ")}</p>
                    )}
                    <p className="text-xs text-muted-foreground">{t('Up to the last 100 entries.')}</p>
                </div>

                <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">{t("Sites below {{threshold}}", { threshold })}</p>
                    <p className="text-xl font-semibold tabular-nums">{digest.lowScoreSites}</p>
                    {digest.lowScoreSiteList.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                            {t("No site scored below {{threshold}} this week.", { threshold })}
                        </p>
                    ) : (
                        <ul className="space-y-0.5">
                            {digest.lowScoreSiteList.map((site) => (
                                <li key={site.domain}>
                                    <button
                                        type="button"
                                        title={t("View details")}
                                        aria-label={`${t("View details")}: ${site.domain}`}
                                        onClick={() => openSiteDetails(site.domain)}
                                        className="inline-flex max-w-full items-center gap-2 rounded-sm text-left text-xs hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                    >
                                        <span className="truncate text-muted-foreground">{site.domain}</span>
                                        <span className={cn("shrink-0 font-semibold tabular-nums", safetyTextClass(site.wss))}>
                                            {site.wss}
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>

                <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">{t("Tracker companies seen")}</p>
                    <p className="text-xl font-semibold tabular-nums">{digest.trackerOrganizations.length}</p>
                    {digest.trackerOrganizations.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                            {t("No tracker companies were recorded this week.")}
                        </p>
                    ) : (
                        <p className="text-xs text-muted-foreground">{digest.trackerOrganizations.join(", ")}</p>
                    )}
                </div>
            </CardContent>
        </Card>
    )
}

/**
 * Review status, as a progress list.
 *
 * A donut was the wrong shape for a two-way split: it spent a whole card on a
 * ring and a legend. Two rows with a progress bar answer the same question and
 * leave the card small enough to sit beside the chart.
 */
function ReviewStatusCard({
    flagged,
    total,
    onFilter,
}: {
    flagged: number
    total: number
    onFilter: (filter: "review" | "not-review") => void
}) {
    const { t } = useTranslation()
    const notFlagged = total - flagged
    const percent = (value: number) => total > 0 ? Math.round((value / total) * 100) : 0

    const rows = [
        {
            key: "review" as const,
            label: t("Needs review"),
            value: flagged,
            aria: t("Show sites that need review"),
        },
        {
            key: "not-review" as const,
            label: t("Not flagged"),
            value: notFlagged,
            aria: t("Show sites that are not flagged"),
        },
    ]

    return (
        <Card role="region" aria-label={t("Review status")} className="flex flex-col">
            <CardHeader>
                <CardTitle>{t("Review status")}</CardTitle>
                <CardDescription>
                    {t("How the sites holding your data split between flagged and not flagged.")}
                </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col justify-start gap-6">
                {total === 0 ? (
                    <EmptyState
                        icon={Globe}
                        title={t("No sites hold your data yet")}
                        description={t("Sites appear here after you enter personal information on them.")}
                    />
                ) : (
                    <>
                        <div className="flex items-baseline gap-2">
                            <span className="text-4xl font-semibold tabular-nums">{flagged}</span>
                            <span className="text-sm text-muted-foreground">
                                {t("of {{count}} sites need a look", { count: total })}
                            </span>
                        </div>
                        <div className="space-y-5">
                            {rows.map(row => (
                                <button
                                    key={row.key}
                                    type="button"
                                    onClick={() => onFilter(row.key)}
                                    aria-label={row.aria}
                                    aria-describedby={`review-${row.key}-count`}
                                    className="-mx-2 w-[calc(100%+1rem)] space-y-1.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                >
                                    <span className="flex items-center justify-between gap-3 text-sm">
                                        <span className="font-medium">{row.label}</span>
                                        <span id={`review-${row.key}-count`} className="flex shrink-0 items-center gap-2 tabular-nums text-muted-foreground">
                                            {row.value} · {percent(row.value)}%
                                            <ChevronRight className="size-3.5" aria-hidden="true" />
                                        </span>
                                    </span>
                                    <Progress value={percent(row.value)} aria-hidden="true" className="h-1.5" />
                                </button>
                            ))}
                        </div>
                    </>
                )}
            </CardContent>
        </Card>
    )
}

/**
 * One tracker company, with the sites it covered.
 *
 * Coverage is the meaningful fact ("on 5 of your 8 sites"), not tracker volume.
 * Opening the row names the sites, because a list you can open is a list you
 * can act on; a bare count is not.
 */
function WatcherTable({
    watchers,
    totalSites,
    onOpenCompany,
}: {
    watchers: Watcher[]
    totalSites: number
    onOpenCompany: (organization: string) => void
}) {
    const { t } = useTranslation()

    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead className="pl-6">{t("Company")}</TableHead>
                    <TableHead>{t("Sites covered")}</TableHead>
                    <TableHead className="hidden md:table-cell">{t("Categories")}</TableHead>
                    <TableHead className="w-[1%] pr-6 text-right">
                        <span className="sr-only">{t("Sites it was seen on")}</span>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {watchers.map((watcher) => (
                    <TableRow key={watcher.organization}>
                        <TableCell className="sm:max-w-0">
                            <button
                                type="button"
                                title={watcher.organization}
                                aria-label={`${t("View company")}: ${watcher.organization}`}
                                onClick={() => onOpenCompany(watcher.organization)}
                                className="block max-w-full rounded-sm text-left text-sm font-medium hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring sm:truncate"
                            >
                                {watcher.organization}
                            </button>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm tabular-nums text-muted-foreground">
                            {t("{{count}} of {{total}}", { count: watcher.siteCount, total: totalSites })}
                        </TableCell>
                        <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                            {watcher.categories.map(category => t(categoryLabelKey(category))).join(", ")}
                        </TableCell>
                        <TableCell className="pr-6 text-right">
                            <Button
                                variant="ghost"
                                size="icon"
                                className="size-7 text-muted-foreground"
                                aria-label={`${t("Open company details")}: ${watcher.organization}`}
                                onClick={() => onOpenCompany(watcher.organization)}
                            >
                                <ChevronRight className="size-4" aria-hidden="true" />
                            </Button>
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    )
}

export default function ExposurePage() {
    const { t } = useTranslation()
    const { report, siteCache, piiEvents, isLoading } = useExposureReport()
    const navigate = useNavigate()
    const reasonLabel = useReasonLabel()
    const settings = useSettings()
    const threshold = settings?.wssThreshold ?? 60
    const plural = usePlural()
    const { openSiteDetails } = useSiteDetails()

    // The window is fixed when the page opens. A digest that slid forward on
    // every render would drop entries out of the week while it was on screen,
    // and Date.now() is not allowed in render logic.
    const [now] = React.useState(() => Date.now())

    // The digest shares the records the page already decrypted, so opening Your
    // Footprint does not read the site cache twice.
    const digest = React.useMemo(
        () => buildWeeklyDigest({ piiEvents, siteCache, now, threshold }),
        [piiEvents, siteCache, now, threshold]
    )

    // One allow list for the whole page rather than a subscription per row, and a
    // stable object so the memoized rows below are not invalidated each render.
    const { isAllowed, toggleAllow, isSaving, ready } = useAllowList()
    const allow = React.useMemo(
        () => ({ isAllowed, onToggle: toggleAllow, saving: isSaving, ready }),
        [isAllowed, toggleAllow, isSaving, ready]
    )

    const siteSummaries = React.useMemo(() => buildSiteSummaries(report), [report])

    const dataTypeData = React.useMemo(
        () => report.handedOver
            .map(group => ({
                label: t(group.fieldType),
                sites: group.siteCount,
            }))
            .sort((a, b) => b.sites - a.sites || a.label.localeCompare(b.label)),
        [report.handedOver, t]
    )

    const dataTypeOptions = React.useMemo(
        () => [...report.handedOver].sort((a, b) =>
            b.siteCount - a.siteCount || a.fieldType.localeCompare(b.fieldType)
        ),
        [report.handedOver]
    )

    const [search, setSearch] = React.useState("")
    const [dataTypeFilter, setDataTypeFilter] = React.useState("all")
    const [reviewFilter, setReviewFilter] = React.useState<"all" | "review" | "not-review">("all")
    const [showAllWatchers, setShowAllWatchers] = React.useState(false)

    const baseSites = React.useMemo(() => {
        const query = search.trim().toLowerCase()
        return siteSummaries.filter(site => {
            if (query && !site.domain.toLowerCase().includes(query)) return false
            if (dataTypeFilter !== "all" && !site.fieldTypes.includes(dataTypeFilter)) return false
            return true
        })
    }, [siteSummaries, search, dataTypeFilter])

    const reviewCount = baseSites.filter(site => site.surprising).length
    const notReviewCount = baseSites.length - reviewCount
    const filteredSites = reviewFilter === "review"
        ? baseSites.filter(site => site.surprising)
        : reviewFilter === "not-review"
            ? baseSites.filter(site => !site.surprising)
            : baseSites

    const flaggedSites = siteSummaries.filter(site => site.surprising).length

    const dataTypeChartConfig = {
        sites: { label: t("Sites"), color: "var(--primary)" },
    } satisfies ChartConfig

    const visibleWatchers = showAllWatchers
        ? report.watchers
        : report.watchers.slice(0, WATCHER_PREVIEW_COUNT)

    const applyReviewFilter = (filter: "review" | "not-review") => {
        setReviewFilter(filter)
        document.getElementById("site-ledger")?.scrollIntoView?.({ behavior: "smooth", block: "start" })
    }

    return (
        <div className="flex flex-col gap-4 md:gap-6">
            <div>
                <h1 className="text-3xl font-bold tracking-tight">{t("Your Footprint")}</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                    {t("What you have handed over, and which tracker companies loaded on those sites. Built from your own browsing, stored only on this device.")}
                </p>
            </div>

            {isLoading ? (
                <Card>
                    <CardContent className="flex items-center justify-center py-12">
                        <LoadingSpinner label={t("Loading...")} />
                    </CardContent>
                </Card>
            ) : !report.hasData ? (
                <Card>
                    <CardContent>
                        <EmptyState
                            icon={ShieldCheck}
                            title={t("Nothing to show yet")}
                            description={t("This page fills in as you browse. It lists the personal data you enter, the sites that received it, and the companies whose trackers loaded alongside.")}
                        />
                    </CardContent>
                </Card>
            ) : (
                <>
                    <section aria-label={t("Footprint summary")} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <StatCard
                            title={t("Sites that received data")}
                            value={report.totals.domains.toLocaleString()}
                            subtitle={
                                report.totals.sitesVisited > 0
                                    ? report.totals.sitesVisited === 1
                                        ? t("Of 1 site analyzed")
                                        : t("Of {{count}} sites analyzed", { count: report.totals.sitesVisited })
                                    : t("Domains that hold data you entered")
                            }
                            icon={Globe}
                        />
                        <StatCard
                            title={t("Data types handed over")}
                            value={report.totals.fieldTypes.toLocaleString()}
                            subtitle={t("Kinds of personal data recorded")}
                            icon={Key}
                        />
                        <StatCard
                            title={t("Tracker companies")}
                            value={report.totals.organizations.toLocaleString()}
                            subtitle={t("Companies whose trackers loaded")}
                            icon={Building2}
                        />
                        <StatCard
                            title={t("Sites to review")}
                            value={flaggedSites.toLocaleString()}
                            subtitle={t("Flagged for a closer look")}
                            icon={AlertTriangle}
                            iconColor="text-warning-text"
                        />
                    </section>

                    {digest.hasActivity && (
                        <WeeklyDigestSection digest={digest} threshold={threshold} />
                    )}

                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6">
                        <Card role="region" aria-label={t("What you handed over")} className="flex flex-col lg:col-span-2">
                            <CardHeader>
                                <CardTitle>{t("What you handed over")}</CardTitle>
                                <CardDescription>
                                    {t("Kinds of personal data and how many sites hold each one.")}
                                </CardDescription>
                            </CardHeader>
                            <CardContent className="flex flex-1 flex-col">
                                {dataTypeData.length === 0 ? (
                                    <EmptyState
                                        icon={Key}
                                        title={t("Nothing handed over yet")}
                                        description={t("No personal data recorded yet.")}
                                    />
                                ) : (
                                    <ChartContainer
                                        config={dataTypeChartConfig}
                                        role="img"
                                        aria-label={dataTypeData.map(entry => `${entry.label}: ${entry.sites}`).join(", ")}
                                        className="aspect-auto min-h-[240px] w-full flex-1"
                                    >
                                        <BarChart
                                            data={dataTypeData}
                                            layout="vertical"
                                            margin={{ top: 4, right: 36, bottom: 4, left: 4 }}
                                        >
                                            <XAxis type="number" dataKey="sites" hide />
                                            <YAxis
                                                type="category"
                                                dataKey="label"
                                                width={80}
                                                tickLine={false}
                                                axisLine={false}
                                                tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                                            />
                                            <ChartTooltip
                                                cursor={{ fill: "var(--muted)" }}
                                                content={<ChartTooltipContent hideIndicator />}
                                            />
                                            <Bar
                                                dataKey="sites"
                                                fill="var(--color-sites)"
                                                radius={[0, 4, 4, 0]}
                                                maxBarSize={20}
                                                isAnimationActive={false}
                                            >
                                                <LabelList
                                                    dataKey="sites"
                                                    position="right"
                                                    offset={8}
                                                    className="fill-foreground text-[11px] font-medium"
                                                />
                                            </Bar>
                                        </BarChart>
                                    </ChartContainer>
                                )}
                            </CardContent>
                        </Card>

                        <ReviewStatusCard
                            flagged={flaggedSites}
                            total={siteSummaries.length}
                            onFilter={applyReviewFilter}
                        />
                    </div>

                    <Card id="site-ledger" role="region" aria-label={t("Sites holding your data")} className="@container/card">
                        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
                            <div className="min-w-0 space-y-1.5">
                                <CardTitle>{t("Sites holding your data")}</CardTitle>
                                <CardDescription>
                                    {t("Every site that received data you entered, with its current safety score. Open a site for details.")}
                                </CardDescription>
                            </div>
                            <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                                {plural(filteredSites.length, "{{count}} site", "{{count}} sites")}
                            </Badge>
                        </CardHeader>
                        <CardContent className="p-0">
                            {report.handedOver.length === 0 ? (
                                <EmptyState
                                    icon={Key}
                                    title={t("Nothing handed over yet")}
                                    description={t("No personal data recorded yet.")}
                                />
                            ) : (
                                <>
                                    <div className="flex flex-col gap-2 border-t px-6 py-4 sm:flex-row sm:flex-wrap sm:items-center">
                                        <div className="relative w-full sm:max-w-xs">
                                            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                                            <Input
                                                value={search}
                                                onChange={(event) => setSearch(event.target.value)}
                                                placeholder={t("Search domains...")}
                                                aria-label={t("Search domains")}
                                                className="h-8 pl-8 text-sm"
                                            />
                                        </div>
                                        <Select value={dataTypeFilter} onValueChange={setDataTypeFilter}>
                                            <SelectTrigger className="h-8 w-full sm:w-44" aria-label={t("Filter by data type")}>
                                                <SelectValue placeholder={t("All data types")} />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="all">{t("All data types")}</SelectItem>
                                                {dataTypeOptions.map(group => (
                                                    <SelectItem key={group.fieldType} value={group.fieldType}>
                                                        {t(group.fieldType)}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                        <ToggleGroup
                                            type="single"
                                            value={reviewFilter}
                                            onValueChange={(value) => value && setReviewFilter(value as "all" | "review" | "not-review")}
                                            variant="outline"
                                            aria-label={t("Filter sites")}
                                            className="flex-wrap sm:ml-auto"
                                        >
                                            <ToggleGroupItem value="all" className="h-8 px-2.5 text-xs">
                                                {t("All sites")} ({baseSites.length})
                                            </ToggleGroupItem>
                                            <ToggleGroupItem value="review" className="h-8 px-2.5 text-xs">
                                                {t("Needs review")} ({reviewCount})
                                            </ToggleGroupItem>
                                            <ToggleGroupItem value="not-review" className="h-8 px-2.5 text-xs">
                                                {t("Not flagged")} ({notReviewCount})
                                            </ToggleGroupItem>
                                        </ToggleGroup>
                                    </div>

                                    {filteredSites.length === 0 ? (
                                        <EmptyState
                                            icon={Search}
                                            title={t("No matching sites")}
                                            description={t("Try another search term or clear the filters.")}
                                        />
                                    ) : (
                                        <Table>
                                            <TableHeader>
                                                <TableRow>
                                                    <TableHead className="pl-3 sm:pl-6">{t("Site")}</TableHead>
                                                    <TableHead>
                                                        <span className="sm:hidden">{t("Types")}</span>
                                                        <span className="hidden sm:inline">{t("Data held")}</span>
                                                    </TableHead>
                                                    <TableHead className="hidden sm:table-cell">{t("Safety")}</TableHead>
                                                    <TableHead className="hidden md:table-cell">{t("Last seen")}</TableHead>
                                                    <TableHead className="w-[1%] pr-3 text-right sm:pr-6">
                                                        <span className="sr-only">{t("Allow list")}</span>
                                                    </TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {filteredSites.map(site => (
                                                    <TableRow key={site.domain}>
                                                        <TableCell className="py-3 pl-3 align-top sm:pl-6">
                                                            <div className="flex max-w-[180px] flex-col gap-1 sm:max-w-[260px]">
                                                                <button
                                                                    type="button"
                                                                    title={site.domain}
                                                                    aria-label={`${t("View details")}: ${site.domain}`}
                                                                    onClick={() => openSiteDetails(site.domain)}
                                                                    className="w-fit max-w-full truncate rounded-sm text-left text-sm font-medium hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                                                >
                                                                    {site.domain}
                                                                </button>
                                                                {site.wss !== null && (
                                                                    <span className="flex flex-wrap items-center gap-1.5 sm:hidden">
                                                                        <span className={cn("text-xs font-semibold tabular-nums", safetyTextClass(site.wss))}>
                                                                            {site.wss}
                                                                        </span>
                                                                        <Badge
                                                                            variant="outline"
                                                                            className={cn("px-1.5 py-0 text-xs font-medium shadow-none", safetyBadgeClass(site.wss))}
                                                                        >
                                                                            {t(getSafetyLabel(getSafetyLevel(site.wss)))}
                                                                        </Badge>
                                                                    </span>
                                                                )}
                                                                {site.reasons.length > 0 && (
                                                                    <span className="line-clamp-2 text-xs text-muted-foreground">
                                                                        {site.reasons.map(reasonLabel).join(" · ")}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="py-3 align-top">
                                                            <span className="hidden max-w-[220px] text-sm text-muted-foreground sm:block">
                                                                <FieldTypeList fieldTypes={site.fieldTypes} />
                                                            </span>
                                                            <span className="text-xs text-muted-foreground sm:hidden">
                                                                {plural(site.fieldTypes.length, "{{count}} type", "{{count}} types")}
                                                            </span>
                                                        </TableCell>
                                                        <TableCell className="hidden py-3 align-top sm:table-cell">
                                                            {site.wss !== null ? (
                                                                <Badge
                                                                    variant="outline"
                                                                    className={cn("px-2 py-0.5 text-xs font-medium tabular-nums shadow-none", safetyBadgeClass(site.wss))}
                                                                >
                                                                    {site.wss} {t(getSafetyLabel(getSafetyLevel(site.wss)))}
                                                                </Badge>
                                                            ) : (
                                                                <span className="text-xs text-muted-foreground">{t("Not analyzed")}</span>
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="hidden py-3 align-top text-xs text-muted-foreground md:table-cell">
                                                            {formatDate(site.lastSeen) ?? "—"}
                                                        </TableCell>
                                                        <TableCell className="py-3 pl-1 pr-3 text-right align-top sm:pl-2 sm:pr-6">
                                                            <AllowControl
                                                                domain={site.domain}
                                                                allowed={allow.isAllowed(site.domain)}
                                                                saving={allow.saving}
                                                                ready={allow.ready}
                                                                onToggle={allow.onToggle}
                                                            />
                                                        </TableCell>
                                                    </TableRow>
                                                ))}
                                            </TableBody>
                                        </Table>
                                    )}
                                </>
                            )}
                        </CardContent>
                    </Card>

                    <Card role="region" aria-label={t("Tracker companies on your sites")} className="@container/card">
                        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
                            <div className="min-w-0 space-y-1.5">
                                <CardTitle>{t("Tracker companies on your sites")}</CardTitle>
                                <CardDescription>
                                    {t("Companies whose code loaded on the sites you visited, ranked by how many of your sites they covered.")}
                                </CardDescription>
                            </div>
                            <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                                {plural(report.totals.organizations, "{{count}} company", "{{count}} companies")}
                            </Badge>
                        </CardHeader>
                        <CardContent className="p-0">
                            {report.watchers.length === 0 ? (
                                <EmptyState
                                    icon={Building2}
                                    title={t("No tracker companies yet")}
                                    description={t("Tracker companies appear here after their code loads on a site you visit.")}
                                />
                            ) : (
                                <WatcherTable
                                    watchers={visibleWatchers}
                                    totalSites={report.totals.sitesVisited}
                                    onOpenCompany={(organization) => navigate(`/company/${encodeURIComponent(organization)}`)}
                                />
                            )}
                        </CardContent>
                        {report.watchers.length > WATCHER_PREVIEW_COUNT && (
                            <CardFooter className="border-t p-0">
                                <Button
                                    variant="ghost"
                                    className="h-11 w-full rounded-none"
                                    onClick={() => setShowAllWatchers(value => !value)}
                                >
                                    {showAllWatchers
                                        ? t("Show fewer")
                                        : t("Show all {{count}} companies", { count: report.watchers.length })}
                                </Button>
                            </CardFooter>
                        )}
                    </Card>
                </>
            )}
        </div>
    )
}
