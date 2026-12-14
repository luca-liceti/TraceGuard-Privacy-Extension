import React from "react"
import { useNavigate } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { Bar, BarChart, Cell, LabelList, Pie, PieChart, XAxis, YAxis } from "recharts"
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
 * Layout follows the shadcn dashboard blocks: a stat row, a weekly digest, a
 * donut with its legend, a horizontal bar chart, and two shadcn tables. Every
 * number answers a question the user can act on: which sites hold data, which
 * need a look, and which companies covered the most browsing.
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
            // The shadcn toggle, not a hand-rolled button: its outline variant
            // draws a bordered control before the click and a filled one after,
            // and it always answers the pointer.
            variant="outline"
            size="sm"
            pressed={allowed}
            onPressedChange={() => onToggle(domain)}
            disabled={saving || !ready}
            aria-label={`${allowed ? t("Remove from allow list") : t("Allow")}: ${domain}`}
            // The row itself is not a button, but the domain label beside this
            // control opens the details panel. Keep the click from reaching it.
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
            // An allowed site fills with the theme's accent and is written in the
            // theme's foreground. Hovering an allowed site turns the label red,
            // the same cue the settings list uses for a control that removes.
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
 * THE WEEK'S DIGEST, AT THE TOP OF THE PAGE THAT OWNS THE DATA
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
        <Card role="region" aria-label={t("Weekly digest")} className="@container/card">
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
                <div className="min-w-0 space-y-1.5">
                    <CardTitle>{t("Weekly digest")}</CardTitle>
                    <CardDescription>
                        {t("What TraceGuard recorded this week, from data stored on this device.")}
                    </CardDescription>
                </div>
                <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                    {t("Last 7 days")}
                </Badge>
            </CardHeader>
            <CardContent>
                <div className="grid gap-6 @[640px]/card:grid-cols-3 @[640px]/card:gap-0">
                    <div className="space-y-2 @[640px]/card:border-r @[640px]/card:border-border @[640px]/card:pr-6">
                        <p className="text-sm text-muted-foreground">{t("Personal information you entered")}</p>
                        <p className="text-2xl font-semibold tabular-nums">{digest.handovers}</p>
                        <p className="text-xs text-muted-foreground">
                            {plural(digest.handoverSites, "{{count}} site", "{{count}} sites")}
                        </p>
                        <p className="text-xs text-muted-foreground">
                            {t('Up to the last 100 entries.')}
                        </p>
                        {digest.fields.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                                {digest.fields.map((fieldType) => (
                                    <Badge key={fieldType} variant="outline" className="text-xs font-normal shadow-none">
                                        {t(fieldType)}
                                    </Badge>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="space-y-2 @[640px]/card:border-r @[640px]/card:border-border @[640px]/card:px-6">
                        <p className="text-sm text-muted-foreground">{t("Sites below {{threshold}}", { threshold })}</p>
                        <p className="text-2xl font-semibold tabular-nums">{digest.lowScoreSites}</p>
                        {digest.lowScoreSiteList.length === 0 ? (
                            <p className="text-xs text-muted-foreground">
                                {t("No site scored below {{threshold}} this week.", { threshold })}
                            </p>
                        ) : (
                            <ul className="space-y-1">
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

                    <div className="space-y-2 @[640px]/card:pl-6">
                        <p className="text-sm text-muted-foreground">{t("Tracker companies seen")}</p>
                        <p className="text-2xl font-semibold tabular-nums">{digest.trackerOrganizations.length}</p>
                        {digest.trackerOrganizations.length === 0 ? (
                            <p className="text-xs text-muted-foreground">
                                {t("No tracker companies were recorded this week.")}
                            </p>
                        ) : (
                            <div className="flex flex-wrap gap-1">
                                {digest.trackerOrganizations.map((organization) => (
                                    <Badge key={organization} variant="outline" className="text-xs font-normal shadow-none">
                                        {organization}
                                    </Badge>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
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
                    <TableHead className="hidden w-10 pl-6 sm:table-cell">#</TableHead>
                    <TableHead>{t("Company")}</TableHead>
                    <TableHead>{t("Sites covered")}</TableHead>
                    <TableHead className="hidden md:table-cell">{t("Categories")}</TableHead>
                    <TableHead className="w-[1%] pr-6 text-right">
                        <span className="sr-only">{t("Sites it was seen on")}</span>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {watchers.map((watcher, index) => {
                    const share = totalSites > 0 ? Math.round((watcher.siteCount / totalSites) * 100) : 0

                    return (
                        <TableRow key={watcher.organization}>
                            <TableCell className="hidden pl-6 text-sm tabular-nums text-muted-foreground sm:table-cell">{index + 1}</TableCell>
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
                            <TableCell>
                                <div className="flex items-center gap-2">
                                    <Progress
                                        value={share}
                                        aria-label={`${t("Share of sites")}: ${watcher.organization}`}
                                        className="hidden h-1.5 w-24 sm:block"
                                    />
                                    <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                                        {t("{{count}} of {{total}}", { count: watcher.siteCount, total: totalSites })}
                                    </span>
                                </div>
                            </TableCell>
                            <TableCell className="hidden md:table-cell">
                                <div className="flex flex-wrap gap-1">
                                    {watcher.categories.map(category => (
                                        <Badge key={category} variant="outline" className="px-1.5 py-0 text-xs font-normal shadow-none">
                                            {t(categoryLabelKey(category))}
                                        </Badge>
                                    ))}
                                </div>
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
                    )
                })}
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
                fieldType: group.fieldType,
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
    const unflaggedSites = siteSummaries.length - flaggedSites

    // Grayscale, like the Overview charts. The flagged slice is the brightest
    // because it is the one that asks for a decision; the rest recede.
    const statusLegend = [
        {
            key: "needsReview",
            label: t("Needs review"),
            value: flaggedSites,
            opacity: 1,
        },
        {
            key: "notFlagged",
            label: t("Not flagged"),
            value: unflaggedSites,
            opacity: 0.35,
        },
    ]
    const statusSlices = statusLegend.filter(entry => entry.value > 0)
    const statusChartConfig = {
        needsReview: { label: t("Needs review"), color: "var(--primary)" },
        notFlagged: { label: t("Not flagged"), color: "var(--primary)" },
    } satisfies ChartConfig
    const dataTypeChartConfig = {
        sites: { label: t("Sites"), color: "var(--primary)" },
    } satisfies ChartConfig

    const visibleWatchers = showAllWatchers
        ? report.watchers
        : report.watchers.slice(0, WATCHER_PREVIEW_COUNT)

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
                        <Card role="region" aria-label={t("Review status")} className="flex flex-col">
                            <CardHeader>
                                <CardTitle>{t("Review status")}</CardTitle>
                                <CardDescription>
                                    {t("How the sites holding your data split between flagged and not flagged.")}
                                </CardDescription>
                            </CardHeader>
                            <CardContent className="flex flex-1 flex-col gap-4">
                                {siteSummaries.length === 0 ? (
                                    <EmptyState
                                        icon={Globe}
                                        title={t("No sites hold your data yet")}
                                        description={t("Sites appear here after you enter personal information on them.")}
                                    />
                                ) : (
                                    <>
                                        <ChartContainer
                                            config={statusChartConfig}
                                            role="img"
                                            aria-label={statusLegend.map(entry => `${entry.label}: ${entry.value}`).join(", ")}
                                            className="mx-auto aspect-square h-44"
                                        >
                                            <PieChart>
                                                <ChartTooltip content={<ChartTooltipContent hideLabel />} />
                                                <Pie
                                                    data={statusSlices}
                                                    dataKey="value"
                                                    nameKey="label"
                                                    cx="50%"
                                                    cy="50%"
                                                    innerRadius={56}
                                                    outerRadius={78}
                                                    stroke="var(--background)"
                                                    strokeWidth={2}
                                                    paddingAngle={2}
                                                    isAnimationActive={false}
                                                >
                                                    {statusSlices.map(entry => (
                                                        <Cell key={entry.key} fill="var(--primary)" fillOpacity={entry.opacity} />
                                                    ))}
                                                </Pie>
                                                <text x="50%" y="50%" textAnchor="middle" dominantBaseline="middle">
                                                    <tspan x="50%" dy="-0.25em" className="fill-foreground text-2xl font-semibold">
                                                        {siteSummaries.length}
                                                    </tspan>
                                                    <tspan x="50%" dy="1.4em" className="fill-muted-foreground text-[11px]">
                                                        {t("sites")}
                                                    </tspan>
                                                </text>
                                            </PieChart>
                                        </ChartContainer>
                                        <div className="mt-auto overflow-hidden rounded-md border">
                                            <div className="divide-y">
                                                {statusLegend.map(entry => (
                                                    <button
                                                        key={entry.key}
                                                        type="button"
                                                        onClick={() => {
                                                            setReviewFilter(entry.key === "needsReview" ? "review" : "not-review")
                                                            document.getElementById("site-ledger")?.scrollIntoView?.({ behavior: "smooth", block: "start" })
                                                        }}
                                                        aria-label={entry.key === "needsReview"
                                                            ? t("Show sites that need review")
                                                            : t("Show sites that are not flagged")}
                                                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-sm transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                                    >
                                                        <span className="flex min-w-0 items-center gap-2">
                                                            <span
                                                                className="size-2.5 shrink-0 rounded-full bg-primary"
                                                                style={{ opacity: entry.opacity }}
                                                                aria-hidden="true"
                                                            />
                                                            <span className="truncate">{entry.label}</span>
                                                        </span>
                                                        <span className="flex shrink-0 items-center gap-3 tabular-nums">
                                                            <span className="font-medium">{entry.value}</span>
                                                            <span className="w-9 text-right text-xs text-muted-foreground">
                                                                {siteSummaries.length > 0
                                                                    ? `${Math.round((entry.value / siteSummaries.length) * 100)}%`
                                                                    : "0%"}
                                                            </span>
                                                            <ChevronRight className="hidden size-3.5 shrink-0 text-muted-foreground sm:block" aria-hidden="true" />
                                                        </span>
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    </>
                                )}
                            </CardContent>
                        </Card>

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
                                        className="min-h-[240px] w-full flex-1"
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
                                                tickLine={false}
                                                axisLine={false}
                                                width={80}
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
                                                maxBarSize={24}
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
                                                    <TableHead>{t("Data held")}</TableHead>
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
                                                            <div className="flex max-w-[110px] flex-col gap-1.5 sm:max-w-[260px]">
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
                                                                    <div className="flex flex-wrap gap-1">
                                                                        {site.reasons.map(reason => (
                                                                            <Badge
                                                                                key={reason}
                                                                                variant="outline"
                                                                                className="border-warning/30 bg-warning/10 px-1.5 py-0 text-xs font-medium text-warning-text shadow-none"
                                                                            >
                                                                                {reasonLabel(reason)}
                                                                            </Badge>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="py-3 align-top">
                                                            <div className="flex max-w-[120px] flex-wrap gap-1 sm:max-w-[220px]">
                                                                {site.fieldTypes.map(fieldType => (
                                                                    <Badge
                                                                        key={fieldType}
                                                                        variant="secondary"
                                                                        className="px-1.5 py-0 text-xs font-normal shadow-none"
                                                                    >
                                                                        {t(fieldType)}
                                                                    </Badge>
                                                                ))}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="hidden py-3 align-top sm:table-cell">
                                                            {site.wss !== null ? (
                                                                <div className="flex flex-wrap items-center gap-1.5">
                                                                    <span className={cn("text-sm font-semibold tabular-nums", safetyTextClass(site.wss))}>
                                                                        {site.wss}
                                                                    </span>
                                                                    <Badge
                                                                        variant="outline"
                                                                        className={cn("hidden px-1.5 py-0 text-xs font-medium shadow-none sm:inline-flex", safetyBadgeClass(site.wss))}
                                                                    >
                                                                        {t(getSafetyLabel(getSafetyLevel(site.wss)))}
                                                                    </Badge>
                                                                </div>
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
