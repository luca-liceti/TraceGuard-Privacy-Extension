import React from "react"
import { useNavigate } from "react-router-dom"
import { useTranslation } from "react-i18next"
import {
    AlertTriangle,
    Building2,
    Check,
    ChevronRight,
    Globe,
    Key,
    Plus,
    Search,
    ShieldAlert,
    ShieldCheck,
} from "lucide-react"

import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/traceguard/empty-state"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { StatCard } from "@/components/ui/stat-card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { DEFAULT_PAGE_SIZE, TablePagination, pageSlice } from "@/components/traceguard/table-pagination"
import { Toggle } from "@/components/ui/toggle"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { LoadingSpinner } from "@/components/ui/pending"
import { useExposureReport, useSettings } from "@/lib/useStorage"
import { cn } from "@/lib/utils"
import { SafetyBadge } from "@/components/traceguard/safety-badge"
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
 * The page follows the shadcn dashboard blocks: a metric row, the weekly
 * digest strip, and the two table cards. The site ledger is the centerpiece;
 * the data type filter counts and the tracker table are its summary.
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

/**
 * One site, with every kind of data it holds.
 *
 * The ledger groups by data type, which answers "who has my email?" but hides
 * the site-level question: "what does this one site have, and is it worth
 * trusting?" This flattens the same records by domain so the table can answer
 * that without a second aggregation pass in the component.
 */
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
 * THE WEEK'S DIGEST, AS THREE SMALL TILES
 *
 * It shows the same records as the ledger below, limited to seven days. The
 * window is stated in the header: the ledger is all-time and the two must not
 * blur together.
 */
function WeeklyDigestSection({ digest, threshold }: { digest: WeeklyDigest; threshold: number }) {
    const { t } = useTranslation()
    const { openSiteDetails } = useSiteDetails()
    const plural = usePlural()
    // The digest is a summary, not the ledger. Three sites and four companies
    // are enough to recognise the week; the rest are counted, not listed.
    const lowScoreSites = digest.lowScoreSiteList.slice(0, 3)
    const trackerOrganizations = digest.trackerOrganizations.slice(0, 4)

    return (
        <section aria-label={t("Weekly digest")} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">{t("Weekly digest")}</h2>
                <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                    {t("Last 7 days")}
                </Badge>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <StatCard
                    title={t("Personal information you entered")}
                    value={digest.handovers}
                    icon={Key}
                    subtitle={
                        <div className="space-y-1">
                            <p>{plural(digest.handoverSites, "{{count}} site", "{{count}} sites")}</p>
                            {digest.fields.length > 0 && (
                                <p className="line-clamp-2">
                                    {digest.fields.map((field, index) => (
                                        <React.Fragment key={field}>
                                            {index > 0 && ", "}
                                            <span>{t(field)}</span>
                                        </React.Fragment>
                                    ))}
                                </p>
                            )}
                            <p>{t('Up to the last 100 entries.')}</p>
                        </div>
                    }
                />

                <StatCard
                    title={t("Sites below {{threshold}}", { threshold })}
                    value={digest.lowScoreSites}
                    icon={ShieldAlert}
                    iconColor="text-warning-text"
                    subtitle={
                        lowScoreSites.length === 0 ? (
                            <p>{t("No site scored below {{threshold}} this week.", { threshold })}</p>
                        ) : (
                            <ul className="space-y-0.5">
                                {lowScoreSites.map((site) => (
                                    <li key={site.domain} className="flex items-center justify-between gap-2">
                                        <button
                                            type="button"
                                            title={t("View details")}
                                            aria-label={`${t("View details")}: ${site.domain}`}
                                            onClick={() => openSiteDetails(site.domain)}
                                            className="min-w-0 truncate rounded-sm text-left hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                        >
                                            {site.domain}
                                        </button>
                                        <SafetyBadge score={site.wss} className="shrink-0 px-1.5 py-0 text-[11px]" />
                                    </li>
                                ))}
                                {digest.lowScoreSites > lowScoreSites.length && (
                                    <li>{t("and {{count}} more", { count: digest.lowScoreSites - lowScoreSites.length })}</li>
                                )}
                            </ul>
                        )
                    }
                />

                <StatCard
                    title={t("Tracker companies seen")}
                    value={digest.trackerOrganizations.length}
                    icon={Building2}
                    subtitle={
                        trackerOrganizations.length === 0 ? (
                            <p>{t("No tracker companies were recorded this week.")}</p>
                        ) : (
                            <ul className="space-y-0.5">
                                {trackerOrganizations.map((organization) => (
                                    <li key={organization} className="truncate" title={organization}>{organization}</li>
                                ))}
                                {digest.trackerOrganizations.length > trackerOrganizations.length && (
                                    <li>{t("and {{count}} more", { count: digest.trackerOrganizations.length - trackerOrganizations.length })}</li>
                                )}
                            </ul>
                        )
                    }
                />
            </div>
        </section>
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
                    <TableHead className="text-right">{t("Sites covered")}</TableHead>
                    <TableHead className="hidden md:table-cell">{t("Categories")}</TableHead>
                    <TableHead className="w-[1%] pr-6 text-right">
                        <span className="sr-only">{t("Sites it was seen on")}</span>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {watchers.map((watcher) => (
                    <TableRow key={watcher.organization}>
                        <TableCell className="py-3 pl-6">
                            <button
                                type="button"
                                title={watcher.organization}
                                aria-label={`${t("View company")}: ${watcher.organization}`}
                                onClick={() => onOpenCompany(watcher.organization)}
                                className="block max-w-[18rem] truncate rounded-sm text-left text-sm font-medium hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            >
                                {watcher.organization}
                            </button>
                        </TableCell>
                        <TableCell className="whitespace-nowrap py-3 text-right text-sm tabular-nums text-muted-foreground">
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
    const [sitePage, setSitePage] = React.useState(0)
    const [sitePageSize, setSitePageSize] = React.useState(DEFAULT_PAGE_SIZE)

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
    const pagedSites = pageSlice(filteredSites, sitePage, sitePageSize)

    React.useEffect(() => { setSitePage(0) }, [search, dataTypeFilter, reviewFilter])

    const flaggedSites = siteSummaries.filter(site => site.surprising).length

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

                    <Card role="region" aria-label={t("Sites holding your data")}>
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
                                <div className="border-t">
                                    <EmptyState
                                        icon={Key}
                                        title={t("Nothing handed over yet")}
                                        description={t("No personal data recorded yet.")}
                                    />
                                </div>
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
                                                        {t(group.fieldType)} ({group.siteCount})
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
                                        <div className="border-t">
                                            <EmptyState
                                                icon={Search}
                                                title={t("No matching sites")}
                                                description={t("Try another search term or clear the filters.")}
                                            />
                                        </div>
                                    ) : (
                                        <>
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
                                                    {pagedSites.map(site => (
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
                                                                        <span className="sm:hidden">
                                                                            <SafetyBadge score={site.wss} className="px-1.5 py-0 text-[11px]" />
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
                                                                    <SafetyBadge score={site.wss} />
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
                                            <div className="border-t px-6 py-3">
                                                <TablePagination
                                                    page={sitePage}
                                                    pageSize={sitePageSize}
                                                    total={filteredSites.length}
                                                    onPageChange={setSitePage}
                                                    onPageSizeChange={(size) => { setSitePageSize(size); setSitePage(0) }}
                                                    itemLabel="sites"
                                                />
                                            </div>
                                        </>
                                    )}
                                </>
                            )}
                        </CardContent>
                    </Card>

                    <Card role="region" aria-label={t("Tracker companies on your sites")}>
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
                                <div className="border-t">
                                    <EmptyState
                                        icon={Building2}
                                        title={t("No tracker companies yet")}
                                        description={t("Tracker companies appear here after their code loads on a site you visit.")}
                                    />
                                </div>
                            ) : (
                                <div className="border-t">
                                    <WatcherTable
                                        watchers={visibleWatchers}
                                        totalSites={report.totals.sitesVisited}
                                        onOpenCompany={(organization) => navigate(`/company/${encodeURIComponent(organization)}`)}
                                    />
                                </div>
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
