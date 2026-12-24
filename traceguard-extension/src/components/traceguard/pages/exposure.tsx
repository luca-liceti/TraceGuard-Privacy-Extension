import React from "react"
import { useTranslation } from "react-i18next"
import {
    CalendarDays,
    ChevronDown,
    Search,
    ShieldCheck,
    TriangleAlert,
    UserX,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { LoadingSpinner } from "@/components/ui/pending"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Toggle } from "@/components/ui/toggle"
import { toast } from "@/components/ui/toast"
import { useSiteDetails } from "@/components/traceguard/site-details-context"
import { ScoreBadge, SiteLink, SortHeader, ariaSort, formatDisplayDate } from "@/components/traceguard/site-display"
import { PageHeader } from "@/components/traceguard/page-header"
import { EmptyFilterState, EmptyStateCard } from "@/components/traceguard/empty-state"
import { AccountDeletionDialog } from "@/components/traceguard/account-deletion-dialog"
import { useDeletionDirectory } from "@/components/traceguard/use-deletion-directory"
import { getStatusBadgeClass } from "@/lib/theme-utils"
import { captureError } from "@/lib/diagnostics"
import { lookupDeletionGuideInIndex } from "@/lib/deletion-directory"
import type { DeletionGuide } from "@/lib/deletion-directory"
import { documentUrls } from "@/lib/policy-links"
import { sanitizeURL } from "@/lib/sanitize"
import { buildWeeklyDigest } from "@/lib/digest"
import type { WeeklyDigest } from "@/lib/digest"
import { buildSiteLedger, categoryLabelKey } from "@/lib/exposure"
import { buildTrafficSummary } from "@/lib/traffic"
import type { SiteLedgerEntry, SurpriseReason } from "@/lib/exposure"
import { storage } from "@/lib/storage"
import type { UserSettings } from "@/lib/types"
import { useExposureReport, useSettings, useSiteClosures } from "@/lib/useStorage"
import { cn } from "@/lib/utils"

/**
 * YOUR FOOTPRINT - what you handed over, who holds it, and what to look at.
 *
 * Read-only by design: this page states what TraceGuard recorded and nothing
 * more. It cannot see the values typed into a form (only the field type), and
 * it does not claim to stop a site from keeping what it already has. Keeping
 * that honest is the whole point of the page.
 *
 * The page is site-first: one compact weekly digest strip, then one card with
 * two tabs. The Sites tab lists every site that holds personal data, one row
 * per site, with the data types, the flags, the last seen date, the score, and
 * the allow control. The Tracker companies tab ranks companies by how much of
 * the browsing they covered and expands to the sites each was seen on.
 */

type TabKey = 'sites' | 'trackers' | 'traffic'
type SortKey = 'site' | 'lastSeen' | 'score'
type SortDir = 'asc' | 'desc'

interface SortState {
    key: SortKey
    dir: SortDir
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
 * True when an allow-list entry vouches for a host.
 *
 * This has to read the list exactly the way the engine does, or a row could
 * claim a site is allowed while the PII gate still penalizes it. An entry
 * vouches for its own host and for any subdomain of it, so `patreon.com`
 * covers `www.patreon.com` and not the other way around.
 */
function entryCovers(host: string, entry: string): boolean {
    const normalized = entry.toLowerCase()
    return host === normalized || host.endsWith(`.${normalized}`)
}

/** The allow-list entry that vouches for a domain, if one does. */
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
function useAllowList(settings: UserSettings | null) {
    const { t } = useTranslation()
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
        // dropping only the bare host would leave a parent entry vouching for it.
        const next = covering === undefined
            ? [...whitelist, host]
            : whitelist.filter(entry => !entryCovers(host, entry))

        setIsSaving(true)
        try {
            await storage.updateSettings({ whitelist: next })
            toast.add({
                type: 'success',
                title: covering === undefined ? t('Added to allow list') : t('Removed from whitelist'),
                description: domain,
            })
        } catch (error) {
            // No toast on failure: the row keeps its old state, and the error
            // goes to the durable log rather than reading as a successful change.
            captureError('dashboard', error, 'whitelist_save_failed')
        } finally {
            setIsSaving(false)
        }
    }, [whitelist, t])

    return { isAllowed, toggleAllow, isSaving, ready }
}

/**
 * The allow control on one site row.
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
            // An allowed site fills with the theme's accent and is written in the
            // theme's foreground, so it is white on the dark theme and black on
            // the light one. Hovering an allowed site turns the label red, the
            // same cue the settings list uses for a control that removes.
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

function AllowNote() {
    const { t } = useTranslation()
    return (
        <p className="text-xs text-muted-foreground">
            {t("Allowing a site trusts it for safety only. It does not excuse a weak data grade. Nothing is deleted.")}
        </p>
    )
}

function DataBadge({ fieldType }: { fieldType: string }) {
    const { t } = useTranslation()
    return (
        <Badge variant="outline" className="whitespace-nowrap font-medium shadow-none">
            {t(fieldType)}
        </Badge>
    )
}

function ReasonBadge({ label }: { label: string }) {
    return (
        <Badge variant="outline" className={`gap-1 whitespace-nowrap font-medium shadow-none ${getStatusBadgeClass('warning')}`}>
            <TriangleAlert className="h-3 w-3" aria-hidden="true" />
            {label}
        </Badge>
    )
}

function sortSites(sites: SiteLedgerEntry[], sort: SortState): SiteLedgerEntry[] {
    const direction = sort.dir === 'asc' ? 1 : -1
    return [...sites].sort((a, b) => {
        switch (sort.key) {
            case 'site':
                return a.domain.localeCompare(b.domain) * direction
            case 'lastSeen': {
                // A site with no recorded date always sorts last, in either direction.
                if (a.lastSeen === null && b.lastSeen === null) return a.domain.localeCompare(b.domain)
                if (a.lastSeen === null) return 1
                if (b.lastSeen === null) return -1
                return (a.lastSeen - b.lastSeen) * direction || a.domain.localeCompare(b.domain)
            }
            case 'score': {
                // A site with no score always sorts last, in either direction.
                if (a.wss === null && b.wss === null) return a.domain.localeCompare(b.domain)
                if (a.wss === null) return 1
                if (b.wss === null) return -1
                return (a.wss - b.wss) * direction || a.domain.localeCompare(b.domain)
            }
        }
    })
}

/**
 * THE WEEK'S DIGEST, AT THE TOP OF THE PAGE THAT OWNS THE DATA
 *
 * This was its own page, reachable only from a toast or a notification. It
 * shows the same records as the ledger below, limited to seven days, so it
 * lives here. The window is stated in the header: the ledger is all-time and
 * the two must not blur together.
 */
function WeeklyDigestStrip({ digest }: { digest: WeeklyDigest }) {
    const { t } = useTranslation()
    const { openSiteDetails } = useSiteDetails()

    return (
        <Card role="region" aria-label={t("Weekly digest")}>
            <CardContent className="flex flex-col gap-4 p-6 md:flex-row md:items-start md:justify-between">
                <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <CalendarDays className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                    <CardTitle>{t("Last 7 days")}</CardTitle>
                    <span className="text-xs text-muted-foreground">{t("from data stored on this device")}</span>
                </div>
                <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3 sm:gap-8">
                    <div>
                        <dt className="text-xs text-muted-foreground">{t("Personal information you entered")}</dt>
                        {digest.handovers === 0 ? (
                            <dd className="mt-0.5 text-xs text-muted-foreground">
                                {t("No personal information entered this week.")}
                            </dd>
                        ) : (
                            <dd className="mt-0.5 font-semibold tabular-nums">
                                {digest.handovers}{' '}
                                <span className="text-xs font-normal text-muted-foreground">
                                    {digest.handoverSites === 1
                                        ? t("on {{count}} site", { count: digest.handoverSites })
                                        : t("on {{count}} sites", { count: digest.handoverSites })}
                                </span>
                            </dd>
                        )}
                        {digest.fields.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                                {digest.fields.map(fieldType => (
                                    <DataBadge key={fieldType} fieldType={fieldType} />
                                ))}
                            </div>
                        )}
                    </div>
                    <div>
                        <dt className="text-xs text-muted-foreground">
                            {t("Sites below {{threshold}}", { threshold: digest.threshold })}
                        </dt>
                        {digest.lowScoreSites === 0 ? (
                            <dd className="mt-0.5 text-xs text-muted-foreground">
                                {t("No site scored below {{threshold}} this week.", { threshold: digest.threshold })}
                            </dd>
                        ) : (
                            <dd className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold tabular-nums">
                                {digest.lowScoreSites}
                                <span className="flex flex-wrap gap-x-2 text-xs font-normal text-muted-foreground">
                                    {digest.lowScoreSiteList.map(site => (
                                        <button
                                            key={site.domain}
                                            type="button"
                                            title={`${t("View details")}: ${site.domain}`}
                                            aria-label={`${t("View details")}: ${site.domain} (${site.wss})`}
                                            onClick={() => openSiteDetails(site.domain)}
                                            className="rounded-md hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                        >
                                            {site.domain} ({site.wss})
                                        </button>
                                    ))}
                                </span>
                            </dd>
                        )}
                    </div>
                    <div>
                        <dt className="text-xs text-muted-foreground">{t("Tracker companies seen")}</dt>
                        {digest.trackerOrganizations.length === 0 ? (
                            <dd className="mt-0.5 text-xs text-muted-foreground">
                                {t("No tracker companies were recorded this week.")}
                            </dd>
                        ) : (
                            <>
                                <dd className="mt-0.5 font-semibold tabular-nums">
                                    {digest.trackerOrganizations.length}
                                </dd>
                                <dd className="mt-1 flex flex-wrap gap-1">
                                    {digest.trackerOrganizations.map(organization => (
                                        <Badge
                                            key={organization}
                                            variant="outline"
                                            className="font-normal text-muted-foreground shadow-none"
                                        >
                                            {organization}
                                        </Badge>
                                    ))}
                                </dd>
                            </>
                        )}
                    </div>
                </dl>
            </CardContent>
        </Card>
    )
}

export default function ExposurePage() {
    const { t, i18n } = useTranslation()
    const { report, siteCache, piiEvents, exposure, isLoading } = useExposureReport()
    const traffic = React.useMemo(() => buildTrafficSummary(siteCache, exposure), [siteCache, exposure])
    const reasonLabel = useReasonLabel()
    const settings = useSettings()
    const threshold = settings?.wssThreshold ?? 60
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

    // One row per site, with every field type it holds and its distinct tracker
    // companies. Built from the same report the page already has.
    const siteLedger = React.useMemo(
        () => buildSiteLedger({ report, siteCache }),
        [report, siteCache]
    )

    // One allow list for the whole page rather than a subscription per row.
    const { isAllowed, toggleAllow, isSaving, ready } = useAllowList(settings)

    // The deletion directory is loaded once per page open. Close account is
    // offered on every row; when the directory has no guide for a site, the
    // dialog still prepares the request and offers the site's policy link.
    const closures = useSiteClosures()
    const { state: deletionState, retry: retryDeletionDirectory } = useDeletionDirectory()
    const deletionDirectory = deletionState.status === 'ready' ? deletionState.directory : null
    const deletionFailed = deletionState.status === 'error'
    const [deletionTarget, setDeletionTarget] = React.useState<{ domain: string; guide: DeletionGuide | null; policyUrl: string | null } | null>(null)
    const [deletionOpen, setDeletionOpen] = React.useState(false)
    const deletionOpenerRef = React.useRef<HTMLElement | null>(null)

    // Classification: Entitlement. The dialog opens from a row the user chose
    // and makes no claim on behaviour; it links to a directory entry when one
    // exists and prepares the request for the user to send.
    const openDeletion = (event: React.MouseEvent<HTMLButtonElement>, domain: string) => {
        const guide = deletionDirectory
            ? lookupDeletionGuideInIndex(deletionDirectory.index, domain)
            : null
        const docs = siteCache[domain]?.detectionDetails?.policy?.documents
        const policyUrl = guide ? null : sanitizeURL(documentUrls(docs)[0])
        deletionOpenerRef.current = event.currentTarget
        setDeletionTarget({ domain, guide, policyUrl })
        setDeletionOpen(true)
    }

    const setClosure = React.useCallback(async (domain: string, action: 'request' | 'done' | 'clear') => {
        try {
            const response = await chrome.runtime.sendMessage({ type: 'SET_SITE_CLOSURE', domain, action }) as { success?: boolean; error?: string }
            if (!response?.success) {
                captureError('ui', new Error(response?.error ?? 'Site closure mark was not saved'), 'site_closure_mark_failed')
            }
        } catch (error) {
            captureError('ui', error, 'site_closure_mark_failed')
        }
    }, [])

    const [tab, setTab] = React.useState<TabKey>('sites')
    const [query, setQuery] = React.useState('')
    const [trackerQuery, setTrackerQuery] = React.useState('')
    const [fieldFilter, setFieldFilter] = React.useState('all')
    const [forgottenOnly, setForgottenOnly] = React.useState(false)
    const [allowedOnly, setAllowedOnly] = React.useState(false)
    const [sort, setSort] = React.useState<SortState>({ key: 'lastSeen', dir: 'desc' })
    const [expandedTracker, setExpandedTracker] = React.useState<string | null>(null)

    const fieldTypes = React.useMemo(
        () => report.handedOver.map(group => group.fieldType),
        [report.handedOver]
    )
    // A stored filter can point at a data type that is no longer present.
    const activeFieldFilter = fieldFilter === 'all' || fieldTypes.includes(fieldFilter) ? fieldFilter : 'all'

    const surprisingSitesCount = React.useMemo(
        () => siteLedger.filter(site => site.surprising).length,
        [siteLedger]
    )

    const filteredSites = React.useMemo(() => {
        const q = query.trim().toLowerCase()
        return siteLedger.filter(site => {
            if (forgottenOnly && !site.surprising) return false
            if (allowedOnly && !isAllowed(site.domain)) return false
            if (activeFieldFilter !== 'all' && !site.fields.includes(activeFieldFilter)) return false
            if (q && !site.domain.toLowerCase().includes(q)) return false
            return true
        })
    }, [siteLedger, query, forgottenOnly, allowedOnly, activeFieldFilter, isAllowed])

    const sortedSites = React.useMemo(() => sortSites(filteredSites, sort), [filteredSites, sort])

    const filteredWatchers = React.useMemo(() => {
        const q = trackerQuery.trim().toLowerCase()
        return q
            ? report.watchers.filter(watcher => watcher.organization.toLowerCase().includes(q))
            : report.watchers
    }, [report.watchers, trackerQuery])

    const clearFilters = () => {
        setQuery('')
        setFieldFilter('all')
        setForgottenOnly(false)
        setAllowedOnly(false)
    }

    const handleSort = (key: SortKey) => {
        setSort(previous =>
            previous.key === key
                ? { key, dir: previous.dir === 'asc' ? 'desc' : 'asc' }
                : { key, dir: key === 'site' ? 'asc' : 'desc' }
        )
    }

    return (
        <>
            <PageHeader
                title={t("Your Footprint")}
                description={t("What you have handed over, and which tracker companies loaded on those sites. Built from your own browsing, stored only on this device.")}
                meta={!isLoading && report.totals.sitesVisited > 0
                    ? (report.totals.sitesVisited === 1
                        ? t("Based on one site analyzed on this device.")
                        : t("Based on {{count}} sites analyzed on this device.", { count: report.totals.sitesVisited }))
                    : undefined}
            />

            {deletionFailed && (
                <div
                    role="alert"
                    className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
                >
                    <span>
                        {t("Account deletion guides could not be loaded. You can still prepare a request from any site row.")}
                    </span>
                    <Button
                        variant="outline"
                        size="sm"
                        className="min-h-9 self-start sm:self-auto"
                        onClick={retryDeletionDirectory}
                    >
                        {t("Try again")}
                    </Button>
                </div>
            )}

            {!isLoading && digest.hasActivity && <WeeklyDigestStrip digest={digest} />}

            {isLoading ? (
                <div className="text-sm text-muted-foreground"><LoadingSpinner label={t("Loading...")} /></div>
            ) : !report.hasData && !traffic.hasData ? (
                <EmptyStateCard
                    icon={ShieldCheck}
                    title={t("Nothing to show yet")}
                    description={t("This page fills in as you browse. It lists the personal data you enter, the sites that received it, and the companies whose trackers loaded alongside.")}
                />
            ) : (
                <Card>
                    <Tabs value={tab} onValueChange={value => setTab(value as TabKey)}>
                        <CardHeader className="flex flex-col gap-4 space-y-0 p-6">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0 space-y-1">
                                    <CardTitle>
                                        {tab === 'sites'
                                            ? t("Sites that hold your data")
                                            : tab === 'trackers'
                                                ? t("Tracker companies on your sites")
                                                : t("Page loads by company")}
                                    </CardTitle>
                                    <CardDescription>
                                        {tab === 'sites'
                                            ? t("Every site where you entered personal data. Click a column to sort.")
                                            : tab === 'trackers'
                                                ? t("Ranked by how many sites you visited loaded each company.")
                                                : t("Share of page loads on this browser since install. A page load is a visit, not a handover of personal data.")}
                                    </CardDescription>
                                </div>
                                <TabsList className="w-full flex-wrap sm:w-auto">
                                    <TabsTrigger value="sites">{t("Sites")} ({siteLedger.length})</TabsTrigger>
                                    <TabsTrigger value="trackers">{t("Tracker companies")} ({report.totals.organizations})</TabsTrigger>
                                    <TabsTrigger value="traffic">{t("Traffic")} ({traffic.companies.length})</TabsTrigger>
                                </TabsList>
                            </div>
                        </CardHeader>

                        {((tab === 'sites' && siteLedger.length > 0) || (tab === 'trackers' && report.watchers.length > 0)) && (
                            <div className="border-t p-4 sm:px-6">
                                {tab === 'sites' ? (
                                    <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center">
                                        <div className="relative lg:w-56">
                                            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                                            <Input
                                                value={query}
                                                onChange={event => setQuery(event.target.value)}
                                                placeholder={t("Search sites...")}
                                                aria-label={t("Search sites")}
                                                className="h-9 pl-8"
                                            />
                                        </div>
                                        <Select value={activeFieldFilter} onValueChange={setFieldFilter}>
                                            <SelectTrigger className="lg:w-auto lg:min-w-44" aria-label={t("Filter by data type")}>
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="all">{t("All data types")}</SelectItem>
                                                {fieldTypes.map(fieldType => (
                                                    <SelectItem key={fieldType} value={fieldType}>
                                                        {t(fieldType)}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                        <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
                                            <Toggle
                                                variant="outline"
                                                size="sm"
                                                pressed={forgottenOnly}
                                                onPressedChange={setForgottenOnly}
                                                aria-label={`${t("Show only sites that might be forgotten")} (${surprisingSitesCount})`}
                                                className="min-h-9 px-3 text-sm font-medium"
                                            >
                                                {t("Might be forgotten")}
                                                <Badge variant="secondary" className="px-1.5 py-0 text-xs">
                                                    {surprisingSitesCount}
                                                </Badge>
                                            </Toggle>
                                            <Toggle
                                                variant="outline"
                                                size="sm"
                                                pressed={allowedOnly}
                                                onPressedChange={setAllowedOnly}
                                                aria-label={t("Show only allowed sites")}
                                                className="min-h-9 px-3 text-sm font-medium"
                                            >
                                                {t("Allowed")}
                                            </Toggle>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="relative sm:w-56">
                                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                                        <Input
                                            value={trackerQuery}
                                            onChange={event => setTrackerQuery(event.target.value)}
                                            placeholder={t("Search companies...")}
                                            aria-label={t("Search tracker companies")}
                                            className="h-9 pl-8"
                                        />
                                    </div>
                                )}
                            </div>
                        )}


                        <TabsContent value="sites" className="mt-0">
                            <CardContent className="border-t p-0">
                                {siteLedger.length === 0 ? (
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
                                        <Table className="min-w-[960px]">
                                            <TableHeader>
                                                <TableRow className="hover:bg-transparent">
                                                    <TableHead
                                                        className="pl-4 sm:pl-6"
                                                        aria-sort={ariaSort(sort, 'site')}
                                                    >
                                                        <SortHeader label={t("Site")} sortKey="site" sort={sort} onSort={handleSort} />
                                                    </TableHead>
                                                    <TableHead>{t("Holds")}</TableHead>
                                                    <TableHead>{t("Flags")}</TableHead>
                                                    <TableHead aria-sort={ariaSort(sort, 'lastSeen')}>
                                                        <SortHeader label={t("Last seen")} sortKey="lastSeen" sort={sort} onSort={handleSort} />
                                                    </TableHead>
                                                    <TableHead className="text-right" aria-sort={ariaSort(sort, 'score')}>
                                                        <SortHeader label={t("Grades")} sortKey="score" sort={sort} onSort={handleSort} />
                                                    </TableHead>
                                                    <TableHead className="text-right">{t("Close account")}</TableHead>
                                                    <TableHead className="pr-4 text-right sm:pr-6">{t("Allow")}</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {sortedSites.map(site => {
                                                    const closeLabel = t("Close account: {{domain}}", { domain: site.domain })
                                                    return (
                                                    <TableRow key={site.domain}>
                                                        <TableCell className="py-3 pl-4 sm:pl-6">
                                                            <SiteLink
                                                                domain={site.domain}
                                                                onOpen={openSiteDetails}
                                                                className="max-w-[220px]"
                                                            />
                                                            <p className="mt-0.5 text-xs text-muted-foreground">
                                                                {site.visitCount === 1
                                                                    ? t("{{count}} visit", { count: site.visitCount })
                                                                    : t("{{count}} visits", { count: site.visitCount })}
                                                                {' · '}
                                                                {site.trackerCount === 1
                                                                    ? t("{{count}} tracker company", { count: site.trackerCount })
                                                                    : t("{{count}} tracker companies", { count: site.trackerCount })}
                                                            </p>
                                                            {closures[site.domain]?.closedAt ? (
                                                                <p className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                                                                    {t("Marked done by you")}
                                                                </p>
                                                            ) : closures[site.domain]?.requestSentAt ? (
                                                                <p className="mt-0.5 text-[11px] text-muted-foreground">
                                                                    {t("Request marked sent")}
                                                                </p>
                                                            ) : null}
                                                        </TableCell>
                                                        <TableCell className="py-3">
                                                            <div className="flex max-w-[240px] flex-wrap gap-1">
                                                                {site.fields.map(fieldType => (
                                                                    <DataBadge key={fieldType} fieldType={fieldType} />
                                                                ))}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="py-3">
                                                            {site.reasons.length === 0 ? (
                                                                <span className="text-xs text-muted-foreground">{t("None")}</span>
                                                            ) : (
                                                                <div className="flex flex-wrap gap-1">
                                                                    {site.reasons.map(reason => (
                                                                        <ReasonBadge key={reason} label={reasonLabel(reason)} />
                                                                    ))}
                                                                </div>
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="whitespace-nowrap py-3 text-sm text-muted-foreground">
                                                            {formatDisplayDate(site.lastSeen, i18n.language) ?? t("Unknown")}
                                                        </TableCell>
                                                        <TableCell className="py-3 text-right">
                                                            <div className="flex flex-col items-end gap-1">
                                                                <div className="flex items-center justify-end gap-1.5" title={t("Safe from scams")}>
                                                                    <span className="text-[11px] text-muted-foreground">{t("Safety")}</span>
                                                                    {site.safetyGrade != null
                                                                        ? <ScoreBadge wss={site.safetyGrade} />
                                                                        : <span className="text-xs text-muted-foreground">{t("No score")}</span>}
                                                                </div>
                                                                <div className="flex items-center justify-end gap-1.5" title={t("Respects your data")}>
                                                                    <span className="text-[11px] text-muted-foreground">{t("Data")}</span>
                                                                    {site.dataGrade != null
                                                                        ? <ScoreBadge wss={site.dataGrade} />
                                                                        : <span className="text-xs text-muted-foreground">{t("No score")}</span>}
                                                                </div>
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="py-3 text-right">
                                                            {deletionState.status !== 'loading' && (
                                                                <Button
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    className="h-8 w-8 text-muted-foreground"
                                                                    aria-label={closeLabel}
                                                                    title={closeLabel}
                                                                    onClick={event => openDeletion(event, site.domain)}
                                                                >
                                                                    <UserX className="h-4 w-4" aria-hidden="true" />
                                                                </Button>
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="py-3 pr-4 text-right sm:pr-6">
                                                            <AllowControl
                                                                domain={site.domain}
                                                                allowed={isAllowed(site.domain)}
                                                                saving={isSaving}
                                                                ready={ready}
                                                                onToggle={toggleAllow}
                                                            />
                                                        </TableCell>
                                                    </TableRow>
                                                    )
                                                })}
                                            </TableBody>
                                        </Table>
                                        <div className="flex flex-col gap-1 border-t px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
                                            <span>
                                                {t("Showing {{shown}} of {{total}} sites", {
                                                    shown: sortedSites.length,
                                                    total: siteLedger.length,
                                                })}
                                            </span>
                                            <AllowNote />
                                        </div>
                                    </>
                                )}
                            </CardContent>
                        </TabsContent>

                        <TabsContent value="trackers" className="mt-0">
                            <CardContent className="border-t p-0">
                                {report.watchers.length === 0 ? (
                                    <p className="px-4 py-10 text-center text-sm text-muted-foreground sm:px-6">
                                        {t("No tracker organizations recorded yet.")}
                                    </p>
                                ) : filteredWatchers.length === 0 ? (
                                    <EmptyFilterState
                                        title={t("No companies match this search")}
                                        description={t("Try a different company name.")}
                                    />
                                ) : (
                                    <>
                                        <Table className="min-w-[640px]">
                                            <TableHeader>
                                                <TableRow className="hover:bg-transparent">
                                                    <TableHead className="pl-4 sm:pl-6">{t("Company")}</TableHead>
                                                    <TableHead>{t("Coverage")}</TableHead>
                                                    <TableHead>{t("Categories")}</TableHead>
                                                    <TableHead className="text-right">{t("Trackers")}</TableHead>
                                                    <TableHead className="pr-4 text-right sm:pr-6">
                                                        <span className="sr-only">{t("Show sites")}</span>
                                                    </TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {filteredWatchers.map((watcher, index) => {
                                                    const share = report.totals.sitesVisited > 0
                                                        ? Math.round((watcher.siteCount / report.totals.sitesVisited) * 100)
                                                        : 0
                                                    const isOpen = expandedTracker === watcher.organization
                                                    const hasDomains = watcher.domains.length > 0
                                                    const panelId = `tracker-sites-${index}`
                                                    return (
                                                        <React.Fragment key={watcher.organization}>
                                                            <TableRow>
                                                                <TableCell className="py-3 pl-4 sm:pl-6">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setExpandedTracker(isOpen ? null : watcher.organization)}
                                                                        aria-expanded={isOpen}
                                                                        aria-controls={isOpen ? panelId : undefined}
                                                                        disabled={!hasDomains}
                                                                        className={cn(
                                                                            "rounded-md text-left text-sm font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                                                                            hasDomains && "hover:underline"
                                                                        )}
                                                                    >
                                                                        {watcher.organization}
                                                                    </button>
                                                                </TableCell>
                                                                <TableCell className="min-w-[200px] py-3">
                                                                    <div className="flex items-center gap-3">
                                                                        <Progress
                                                                            value={share}
                                                                            aria-hidden="true"
                                                                            className="h-1.5 w-24 sm:w-36"
                                                                        />
                                                                        <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                                                                            {t("{{count}} of {{total}} ({{percent}}%)", {
                                                                                count: watcher.siteCount,
                                                                                total: report.totals.sitesVisited,
                                                                                percent: share,
                                                                            })}
                                                                        </span>
                                                                    </div>
                                                                </TableCell>
                                                                <TableCell className="py-3">
                                                                    <div className="flex flex-wrap gap-1">
                                                                        {watcher.categories.map(category => (
                                                                            <Badge
                                                                                key={category}
                                                                                variant="outline"
                                                                                className="font-normal text-muted-foreground shadow-none"
                                                                            >
                                                                                {t(categoryLabelKey(category))}
                                                                            </Badge>
                                                                        ))}
                                                                    </div>
                                                                </TableCell>
                                                                <TableCell className="py-3 text-right text-sm tabular-nums">
                                                                    {watcher.trackerCount}
                                                                </TableCell>
                                                                <TableCell className="py-3 pr-4 text-right sm:pr-6">
                                                                    <Button
                                                                        variant="ghost"
                                                                        size="icon"
                                                                        className="h-8 w-8"
                                                                        aria-label={isOpen
                                                                            ? t("Hide sites for {{company}}", { company: watcher.organization })
                                                                            : t("Show sites for {{company}}", { company: watcher.organization })}
                                                                        title={isOpen
                                                                            ? t("Hide sites for {{company}}", { company: watcher.organization })
                                                                            : t("Show sites for {{company}}", { company: watcher.organization })}
                                                                        aria-expanded={isOpen}
                                                                        aria-controls={isOpen ? panelId : undefined}
                                                                        disabled={!hasDomains}
                                                                        onClick={() => setExpandedTracker(isOpen ? null : watcher.organization)}
                                                                    >
                                                                        <ChevronDown
                                                                            className={cn("h-4 w-4 transition-transform", isOpen && "rotate-180")}
                                                                            aria-hidden="true"
                                                                        />
                                                                    </Button>
                                                                </TableCell>
                                                            </TableRow>
                                                            {isOpen && (
                                                                <TableRow id={panelId} className="bg-muted/30 hover:bg-muted/30">
                                                                    <TableCell colSpan={5} className="px-4 py-3 sm:px-6">
                                                                        <p className="text-xs font-medium text-muted-foreground">
                                                                            {t("Sites it was seen on")}
                                                                        </p>
                                                                        <div className="mt-2 flex flex-wrap gap-1.5">
                                                                            {watcher.domains.map(domain => (
                                                                                <SiteLink
                                                                                    key={domain}
                                                                                    domain={domain}
                                                                                    onOpen={openSiteDetails}
                                                                                    variant="chip"
                                                                                />
                                                                            ))}
                                                                        </div>
                                                                    </TableCell>
                                                                </TableRow>
                                                            )}
                                                        </React.Fragment>
                                                    )
                                                })}
                                            </TableBody>
                                        </Table>
                                        <div className="border-t px-4 py-3 text-xs text-muted-foreground sm:px-6">
                                            {t("Showing {{shown}} of {{total}} tracker companies", {
                                                shown: filteredWatchers.length,
                                                total: report.totals.organizations,
                                            })}
                                        </div>
                                    </>
                                )}
                            </CardContent>
                        </TabsContent>
                        <TabsContent value="traffic" className="mt-0">
                            <CardContent className="border-t p-0">
                                {!traffic.hasData ? (
                                    <p className="px-4 py-10 text-center text-sm text-muted-foreground sm:px-6">
                                        {t("No page loads recorded yet.")}
                                    </p>
                                ) : (
                                    <>
                                        <ul className="divide-y">
                                            {traffic.companies.slice(0, 12).map(company => {
                                                // Every row has at least one site. The heading is the
                                                // busiest site and names exactly the site it opens.
                                                // The remaining sites sit below as links, and the
                                                // company domain stays visible in the metadata line
                                                // when the company owns more than one site.
                                                const primarySite = company.sites[0]
                                                return (
                                                <li key={company.company} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-6">
                                                    <div className="min-w-0 flex-1">
                                                        <SiteLink domain={primarySite} onOpen={openSiteDetails} />
                                                        <p className="mt-0.5 text-xs text-muted-foreground">
                                                            {company.sites.length > 1 && (
                                                                <>
                                                                    {company.company}
                                                                    {' · '}
                                                                </>
                                                            )}
                                                            {company.siteCount === 1
                                                                ? t("{{count}} site", { count: company.siteCount })
                                                                : t("{{count}} sites", { count: company.siteCount })}
                                                            {' · '}
                                                            {company.visits === 1
                                                                ? t("{{count}} page load", { count: company.visits })
                                                                : t("{{count}} page loads", { count: company.visits })}
                                                        </p>
                                                        <p className="mt-0.5 text-xs text-muted-foreground">
                                                            {company.receivedData
                                                                ? t("Handed over: {{fields}}", {
                                                                    fields: company.handoverFields.map(field => t(field)).join(", "),
                                                                })
                                                                : t("Visited, no handover recorded")}
                                                        </p>
                                                        {company.sites.length > 1 && (
                                                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                                                                {company.sites.slice(1).map(domain => (
                                                                    <SiteLink
                                                                        key={domain}
                                                                        domain={domain}
                                                                        onOpen={openSiteDetails}
                                                                        variant="chip"
                                                                    />
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                    <div className="w-full sm:w-40">
                                                        <Progress value={company.share} className="h-1.5" aria-label={t("{{percent}}% of page loads", { percent: company.share })} />
                                                    </div>
                                                    <div className="flex items-center gap-2 text-right text-xs text-muted-foreground sm:w-40 sm:justify-end">
                                                        <span className="tabular-nums">{t("{{percent}}%", { percent: company.share })}</span>
                                                        <span
                                                            className="rounded-full border px-2 py-0.5 font-medium text-foreground"
                                                            title={t("Respects your data: weakest data grade among this company's sites")}
                                                        >
                                                            {company.dataGrade === null ? t("Data grade unknown") : t("Data {{score}}", { score: company.dataGrade })}
                                                        </span>
                                                    </div>
                                                </li>
                                                )
                                            })}
                                        </ul>
                                        <div className="border-t px-4 py-3 text-xs text-muted-foreground sm:px-6">
                                            {t("Based on {{count}} page loads recorded on this browser since install. Visits are not handovers.", { count: traffic.totalVisits })}
                                        </div>
                                    </>
                                )}
                            </CardContent>
                        </TabsContent>
                    </Tabs>
                </Card>
            )}
            <AccountDeletionDialog
                open={deletionOpen}
                onOpenChange={setDeletionOpen}
                domain={deletionTarget?.domain ?? ''}
                guide={deletionTarget?.guide ?? null}
                directoryFailed={deletionFailed}
                directoryCapturedAt={deletionDirectory?.capturedAt ?? null}
                policyUrl={deletionTarget?.policyUrl ?? null}
                closed={Boolean(deletionTarget && closures[deletionTarget.domain]?.closedAt)}
                requestSent={Boolean(deletionTarget && closures[deletionTarget.domain]?.requestSentAt)}
                onSetClosure={deletionTarget ? (action) => setClosure(deletionTarget.domain, action) : undefined}
                returnFocusTo={() => deletionOpenerRef.current}
            />
        </>
    )
}
