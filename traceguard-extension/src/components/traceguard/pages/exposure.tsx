import React from "react"
import { Link } from "react-router-dom"
import { useTranslation } from "react-i18next"
import {
    AlertCircle,
    Building2,
    Check,
    ChevronRight,
    Key,
    Plus,
    Search,
    ShieldCheck,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { EmptyState } from "@/components/traceguard/empty-state"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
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
 * The page reads as a ledger sheet, not a tile dashboard. Under the header the
 * weekly window is one compact band with three plain columns. Below it, the
 * sites that received data are numbered rows in a single list card, and the
 * tracker companies sit beside them in a narrow ranked column on wide screens
 * (below the sites on narrow ones). Every count sits in the section or filter
 * that uses it, so the page has no separate metric row.
 */

/** How many tracker companies show before the "Show all" control. */
export const WATCHER_PREVIEW_COUNT = 8
/** How many site rows show before the "Show all" control. */
export const SITE_PREVIEW_COUNT = 6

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
 * readers, and the label flips between Allow and Allowed so the current state
 * is readable without hovering. The label stays visible at every width.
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
                "h-7 min-w-0 shrink-0 px-2 text-xs font-medium shadow-none",
                allowed
                    ? "text-foreground data-[state=on]:hover:text-destructive"
                    : "text-muted-foreground"
            )}
        >
            {allowed
                ? <Check className="size-3.5" aria-hidden="true" />
                : <Plus className="size-3.5" aria-hidden="true" />}
            <span>{allowed ? t("Allowed") : t("Allow")}</span>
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
    surprising: boolean
    reasons: SurpriseReason[]
}

/**
 * One site, with every kind of data it holds.
 *
 * The exposure report groups by data type, which answers "who has my email?"
 * but hides the site-level question: "what does this one site have, and is it
 * worth trusting?" This flattens the same records by domain so the ranked list
 * can answer that without a second aggregation pass in the component.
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
 * THE WEEK'S DIGEST, AS ONE COMPACT BAND
 *
 * It shows the same records as the rows below, limited to seven days. The
 * window is stated in the band header: the rows are all-time and the two must
 * not blur together. Plain columns divided by rules, with no stat tiles: the
 * digest is a note above the ledger, not a second dashboard.
 */
function WeeklyDigestSection({ digest, threshold }: { digest: WeeklyDigest; threshold: number }) {
    const { t } = useTranslation()
    const { openSiteDetails } = useSiteDetails()
    const plural = usePlural()
    // The digest is a summary, not the site list. Three sites and four companies
    // are enough to recognise the week; the rest are counted, not listed.
    const lowScoreSites = digest.lowScoreSiteList.slice(0, 3)
    const trackerOrganizations = digest.trackerOrganizations.slice(0, 4)
    const columnLabel = "text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"

    return (
        <section aria-label={t("Weekly digest")} className="border-y">
            <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <h2 className="text-lg font-semibold leading-none tracking-tight">{t("Weekly digest")}</h2>
                <span className="text-xs text-muted-foreground">{t("Last 7 days")}</span>
            </div>
            <div className="grid grid-cols-1 divide-y border-t @[640px]/footprint:grid-cols-3 @[640px]/footprint:divide-x @[640px]/footprint:divide-y-0">
                <div className="py-3 @[640px]/footprint:pr-4">
                    <p className={columnLabel}>{t("Personal information you entered")}</p>
                    {digest.handovers === 0 ? (
                        <p className="mt-1.5 text-xs text-muted-foreground">
                            {t("No personal information entered this week.")}
                        </p>
                    ) : (
                        <>
                            <p className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 text-sm">
                                <span className="font-semibold tabular-nums">{digest.handovers}</span>
                                <span className="text-xs text-muted-foreground">
                                    {plural(digest.handovers, "entry", "entries")}
                                </span>
                                <span className="text-muted-foreground/60" aria-hidden="true">·</span>
                                <span className="font-semibold tabular-nums">{digest.handoverSites}</span>
                                <span className="text-xs text-muted-foreground">
                                    {plural(digest.handoverSites, "site", "sites")}
                                </span>
                            </p>
                            {digest.fields.length > 0 && (
                                <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                                    {digest.fields.map((field, index) => (
                                        <React.Fragment key={field}>
                                            {index > 0 && ", "}
                                            <span>{t(field)}</span>
                                        </React.Fragment>
                                    ))}
                                </p>
                            )}
                            <p className="mt-1 text-[11px] text-muted-foreground/80">
                                {t("Up to the last 100 entries.")}
                            </p>
                        </>
                    )}
                </div>

                <div className="py-3 @[640px]/footprint:px-4">
                    <p className={columnLabel}>{t("Sites below {{threshold}}", { threshold })}</p>
                    {lowScoreSites.length === 0 ? (
                        <p className="mt-1.5 text-xs text-muted-foreground">
                            {t("No site scored below {{threshold}} this week.", { threshold })}
                        </p>
                    ) : (
                        <ul className="mt-1.5 space-y-1">
                            {lowScoreSites.map((site) => (
                                <li key={site.domain} className="flex items-start justify-between gap-2">
                                    <button
                                        type="button"
                                        title={site.domain}
                                        aria-label={`${t("View details")}: ${site.domain}`}
                                        onClick={() => openSiteDetails(site.domain)}
                                        className="min-w-0 break-words rounded-sm text-left text-xs font-medium hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                    >
                                        {site.domain}
                                    </button>
                                    <SafetyBadge score={site.wss} className="shrink-0 px-1.5 py-0 text-[11px]" />
                                </li>
                            ))}
                            {digest.lowScoreSites > lowScoreSites.length && (
                                <li className="text-xs text-muted-foreground">
                                    {t("and {{count}} more", { count: digest.lowScoreSites - lowScoreSites.length })}
                                </li>
                            )}
                        </ul>
                    )}
                </div>

                <div className="py-3 @[640px]/footprint:pl-4">
                    <p className={columnLabel}>{t("Tracker companies seen")}</p>
                    {trackerOrganizations.length === 0 ? (
                        <p className="mt-1.5 text-xs text-muted-foreground">
                            {t("No tracker companies were recorded this week.")}
                        </p>
                    ) : (
                        <ul className="mt-1.5 space-y-1">
                            {trackerOrganizations.map((organization) => (
                                <li key={organization} className="break-words text-xs font-medium" title={organization}>
                                    {organization}
                                </li>
                            ))}
                            {digest.trackerOrganizations.length > trackerOrganizations.length && (
                                <li className="text-xs text-muted-foreground">
                                    {t("and {{count}} more", { count: digest.trackerOrganizations.length - trackerOrganizations.length })}
                                </li>
                            )}
                        </ul>
                    )}
                </div>
            </div>
        </section>
    )
}

/**
 * One row in the site ledger.
 *
 * The row answers the site-level question in one place: which site, how safe
 * it is now, what data it holds, why it is flagged, when it was last seen, and
 * whether it is on the allow list. The domain opens the full details panel.
 * The row number is the reading order: sites that need a look come first, then
 * the lowest safety score.
 */
function SiteRow({
    site,
    index,
    allowed,
    allowSaving,
    allowReady,
    onToggleAllow,
    reasonLabel,
    onOpen,
}: {
    site: SiteSummary
    index: number
    allowed: boolean
    allowSaving: boolean
    allowReady: boolean
    onToggleAllow: (domain: string) => void
    reasonLabel: (reason: SurpriseReason) => string
    onOpen: (domain: string) => void
}) {
    const { t } = useTranslation()
    const lastSeen = formatDate(site.lastSeen)

    return (
        <li className="flex items-start gap-2.5 px-4 py-3.5 sm:gap-3 sm:px-5">
            <span
                aria-hidden="true"
                className="w-5 shrink-0 pt-1 text-right text-[11px] tabular-nums text-muted-foreground"
            >
                {String(index + 1).padStart(2, "0")}
            </span>
            <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-start justify-between gap-2">
                    <button
                        type="button"
                        title={site.domain}
                        aria-label={`${t("View details")}: ${site.domain}`}
                        onClick={() => onOpen(site.domain)}
                        className="inline min-w-0 max-w-full break-words rounded-sm text-left text-base font-semibold tracking-tight hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                        {site.domain}
                    </button>
                    {site.wss !== null ? (
                        <SafetyBadge score={site.wss} className="shrink-0" />
                    ) : (
                        <span className="shrink-0 text-xs text-muted-foreground">{t("Not analyzed")}</span>
                    )}
                </div>
                <p className="text-sm text-foreground">
                    <FieldTypeList fieldTypes={site.fieldTypes} />
                </p>
                {site.reasons.length > 0 && (
                    <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
                        <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        <span>{site.reasons.map(reasonLabel).join(" · ")}</span>
                    </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-1.5">
                    <span className="min-w-0 text-xs leading-tight text-muted-foreground">
                        {t("Last seen {{date}}", { date: lastSeen ?? "—" })}
                    </span>
                    <AllowControl
                        domain={site.domain}
                        allowed={allowed}
                        saving={allowSaving}
                        ready={allowReady}
                        onToggle={onToggleAllow}
                    />
                </div>
            </div>
        </li>
    )
}

/**
 * The tracker companies, ranked by how many of your sites they covered.
 *
 * Coverage is the meaningful fact ("on 5 of your 8 sites"), not tracker volume.
 * Opening a row names the sites, because a list you can open is a list you can
 * act on; a bare count is not. The whole row is one link to the company page,
 * so the row and its chevron cannot disagree about where they go, and the link
 * label carries the company, its categories, and its coverage.
 */
function WatcherList({
    watchers,
    totalSites,
}: {
    watchers: Watcher[]
    totalSites: number
}) {
    const { t } = useTranslation()

    return (
        <ul className="divide-y border-t">
            {watchers.map((watcher) => {
                const percent = totalSites > 0
                    ? Math.min(100, Math.round((watcher.siteCount / totalSites) * 100))
                    : 0
                const categories = watcher.categories
                    .map(category => t(categoryLabelKey(category)))
                    .join(", ")
                const coverage = t("{{count}} of {{total}}", { count: watcher.siteCount, total: totalSites })
                // The visual bar is hidden from assistive tech because the same
                // fact is in the label as a number.
                const label = categories
                    ? `${t("View company")}: ${watcher.organization}, ${categories}, ${coverage}`
                    : `${t("View company")}: ${watcher.organization}, ${coverage}`

                return (
                    <li key={watcher.organization}>
                        <Link
                            to={`/company/${encodeURIComponent(watcher.organization)}`}
                            title={watcher.organization}
                            aria-label={label}
                            className="block px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                        >
                            <span className="flex items-start justify-between gap-2">
                                <span className="min-w-0 break-words text-sm font-medium">{watcher.organization}</span>
                                <ChevronRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            </span>
                            {categories && (
                                <span className="mt-0.5 block break-words text-xs text-muted-foreground">
                                    {categories}
                                </span>
                            )}
                            <span className="mt-2 flex items-center gap-2">
                                <Progress value={percent} className="h-1 flex-1" aria-hidden="true" />
                                <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                                    {coverage}
                                </span>
                            </span>
                        </Link>
                    </li>
                )
            })}
        </ul>
    )
}

export default function ExposurePage() {
    const { t } = useTranslation()
    const { report, siteCache, piiEvents, isLoading } = useExposureReport()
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

    // One allow list for the whole page rather than a subscription per row.
    const { isAllowed, toggleAllow, isSaving, ready } = useAllowList()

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
    const [showAllSites, setShowAllSites] = React.useState(false)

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
    const visibleSites = showAllSites ? filteredSites : filteredSites.slice(0, SITE_PREVIEW_COUNT)

    const visibleWatchers = showAllWatchers
        ? report.watchers
        : report.watchers.slice(0, WATCHER_PREVIEW_COUNT)

    return (
        <div className="@container/footprint flex flex-col gap-4 md:gap-6">
            <div>
                <h1 className="text-3xl font-bold tracking-tight">{t("Your Footprint")}</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                    {t("What you entered, which sites hold it, and which tracker companies loaded alongside. Built from your own browsing, stored only on this device.")}
                </p>
                {report.totals.sitesVisited > 0 && (
                    <p className="mt-1 text-sm text-muted-foreground/80">
                        {report.totals.sitesVisited === 1
                            ? t("Based on one site analyzed on this device.")
                            : t("Based on {{count}} sites analyzed on this device.", { count: report.totals.sitesVisited })}
                    </p>
                )}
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
                    {digest.hasActivity && (
                        <WeeklyDigestSection digest={digest} threshold={threshold} />
                    )}

                    <div className="grid grid-cols-1 items-start gap-4 md:gap-6 @[860px]/footprint:grid-cols-[minmax(0,1fr)_20rem]">
                        <section aria-label={t("Sites holding your data")} className="min-w-0 space-y-3">
                            <div className="min-w-0 space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <h2 className="text-lg font-semibold leading-none tracking-tight">
                                        {t("Sites holding your data")}
                                    </h2>
                                    <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                                        {plural(filteredSites.length, "{{count}} site", "{{count}} sites")}
                                    </Badge>
                                </div>
                                <p className="text-sm text-muted-foreground">
                                    {t("Every site that received data you entered, with its current safety score. Open a site for details.")}
                                </p>
                            </div>

                            {report.handedOver.length === 0 ? (
                                <Card>
                                    <CardContent>
                                        <EmptyState
                                            icon={Key}
                                            title={t("Nothing handed over yet")}
                                            description={t("No personal data recorded yet.")}
                                        />
                                    </CardContent>
                                </Card>
                            ) : (
                                <>
                                    <div className="flex flex-col gap-2">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <div className="relative min-w-0 flex-1 basis-44">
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
                                                <SelectTrigger className="h-8 w-full sm:w-40" aria-label={t("Filter by data type")}>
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
                                        </div>
                                        <ToggleGroup
                                            type="single"
                                            value={reviewFilter}
                                            onValueChange={(value) => value && setReviewFilter(value as "all" | "review" | "not-review")}
                                            variant="outline"
                                            aria-label={t("Filter sites")}
                                            className="flex-wrap self-start"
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
                                        <Card>
                                            <CardContent>
                                                <EmptyState
                                                    icon={Search}
                                                    title={t("No matching sites")}
                                                    description={t("Try another search term or clear the filters.")}
                                                />
                                            </CardContent>
                                        </Card>
                                    ) : (
                                        <Card>
                                            <CardContent className="p-0">
                                                <ol className="divide-y">
                                                    {visibleSites.map((site, index) => (
                                                        <SiteRow
                                                            key={site.domain}
                                                            site={site}
                                                            index={index}
                                                            allowed={isAllowed(site.domain)}
                                                            allowSaving={isSaving}
                                                            allowReady={ready}
                                                            onToggleAllow={toggleAllow}
                                                            reasonLabel={reasonLabel}
                                                            onOpen={openSiteDetails}
                                                        />
                                                    ))}
                                                </ol>
                                            </CardContent>
                                            {filteredSites.length > SITE_PREVIEW_COUNT && (
                                                <CardFooter className="border-t p-0">
                                                    <Button
                                                        variant="ghost"
                                                        className="h-10 w-full rounded-none"
                                                        onClick={() => setShowAllSites(value => !value)}
                                                    >
                                                        {showAllSites
                                                            ? t("Show fewer")
                                                            : t("Show all {{count}} sites", { count: filteredSites.length })}
                                                    </Button>
                                                </CardFooter>
                                            )}
                                        </Card>
                                    )}
                                </>
                            )}
                        </section>

                        <Card role="region" aria-label={t("Tracker companies on your sites")} className="min-w-0">
                            <CardHeader className="space-y-1.5 p-4 pb-3">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <CardTitle className="text-base">{t("Tracker companies")}</CardTitle>
                                    <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                                        {plural(report.totals.organizations, "{{count}} company", "{{count}} companies")}
                                    </Badge>
                                </div>
                                <CardDescription className="text-xs leading-relaxed">
                                    {t("Companies whose code loaded on the sites you visited, ranked by how many of your sites they covered.")}
                                </CardDescription>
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
                                    <WatcherList
                                        watchers={visibleWatchers}
                                        totalSites={report.totals.sitesVisited}
                                    />
                                )}
                            </CardContent>
                            {report.watchers.length > WATCHER_PREVIEW_COUNT && (
                                <CardFooter className="border-t p-0">
                                    <Button
                                        variant="ghost"
                                        className="h-10 w-full rounded-none"
                                        onClick={() => setShowAllWatchers(value => !value)}
                                    >
                                        {showAllWatchers
                                            ? t("Show fewer")
                                            : t("Show all {{count}} companies", { count: report.watchers.length })}
                                    </Button>
                                </CardFooter>
                            )}
                        </Card>
                    </div>
                </>
            )}
        </div>
    )
}
