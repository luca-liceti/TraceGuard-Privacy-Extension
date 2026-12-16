import React from "react"
import { Link, useLocation } from "react-router-dom"
import { useTranslation } from "react-i18next"
import {
    AlertCircle,
    Building2,
    Check,
    ChevronRight,
    Eye,
    Flag,
    Key,
    MoreHorizontal,
    Plus,
    Search,
    ShieldCheck,
    X,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { EmptyState } from "@/components/traceguard/empty-state"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Toggle } from "@/components/ui/toggle"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { LoadingSpinner } from "@/components/ui/pending"
import { useExposureReport, useSettingsState } from "@/lib/useStorage"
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

function formatDate(ts: number | null, language: string): string | null {
    // A null or non-finite timestamp has no date to show. `toLocaleDateString`
    // returns the string "Invalid Date" instead of throwing, so this guard is
    // what keeps that text out of the UI. No catch is needed, and a silent one
    // would have hidden a bad timestamp rather than showing nothing.
    if (ts === null || !Number.isFinite(ts)) return null
    return new Date(ts).toLocaleDateString(language, { year: "numeric", month: "short", day: "numeric" })
}

/** Every flag is explainable; the UI must show the reason, not just the flag. */
function useReasonLabel() {
    const { t } = useTranslation()
    return (reason: SurpriseReason): string => {
        switch (reason) {
            case 'single-visit': return t("Visited once")
            case 'dormant': return t("Not visited in a long time")
            case 'low-trust': return t("Entered while the site scored low")
            case 'scores-low-now': return t("Site now scores low")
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

function normalizeHost(domain: string): string {
    return domain.toLowerCase().replace(/^www\./, "")
}

/**
 * Allow, review, and flag state on site rows.
 *
 * Uses serialized storage.updateSettings writes so concurrent row actions never
 * overwrite each other, and keeps allow-list and flag-list mutually exclusive.
 */
function useSiteActions(settings: { whitelist?: string[]; blacklist?: string[]; reviewedDomains?: string[] } | null) {
    const { t } = useTranslation()
    const [savingDomains, setSavingDomains] = React.useState<Set<string>>(() => new Set())
    const savingRef = React.useRef<Set<string>>(new Set())

    const whitelist = React.useMemo(() => settings?.whitelist ?? [], [settings])
    const blacklist = React.useMemo(() => settings?.blacklist ?? [], [settings])
    const reviewedDomains = React.useMemo(() => settings?.reviewedDomains ?? [], [settings])
    const ready = Boolean(settings)

    const isAllowed = React.useCallback(
        (domain: string) => allowEntryFor(domain, whitelist) !== undefined,
        [whitelist]
    )
    const isFlagged = React.useCallback(
        (domain: string) => {
            const host = domain.toLowerCase()
            const bare = normalizeHost(domain)
            return blacklist.some(entry => entryCovers(host, entry) || entryCovers(bare, entry))
        },
        [blacklist]
    )
    const isReviewed = React.useCallback(
        (domain: string) => {
            const bare = normalizeHost(domain)
            return reviewedDomains.some(entry => normalizeHost(entry) === bare)
        },
        [reviewedDomains]
    )

    const runAction = React.useCallback(async (
        host: string,
        fn: () => Promise<void>,
        errorEvent: string,
        errorTitle: string,
        domainLabel: string
    ) => {
        if (savingRef.current.has(host)) return
        savingRef.current.add(host)
        setSavingDomains(prev => new Set(prev).add(host))
        try {
            await fn()
        } catch (error) {
            captureError('dashboard', error, errorEvent)
            toast.add({
                type: 'error',
                title: errorTitle,
                description: domainLabel,
                priority: 'high',
            })
        } finally {
            savingRef.current.delete(host)
            setSavingDomains(prev => {
                const nextSaving = new Set(prev)
                nextSaving.delete(host)
                return nextSaving
            })
        }
    }, [])

    const toggleAllow = React.useCallback(async (domain: string) => {
        const host = domain.toLowerCase()
        const bare = normalizeHost(domain)
        const adding = allowEntryFor(host, whitelist) === undefined

        await runAction(host, async () => {
            await storage.updateSettings(current => {
                const list = current.whitelist ?? []
                const blocked = current.blacklist ?? []
                if (adding) {
                    const alreadyCovered = list.some(entry => entryCovers(host, entry))
                    const nextBlacklist = blocked.filter(entry => !entryCovers(host, entry) && !entryCovers(bare, entry))
                    return {
                        ...(alreadyCovered ? {} : { whitelist: [...list, host] }),
                        ...(nextBlacklist.length !== blocked.length ? { blacklist: nextBlacklist } : {}),
                    }
                }
                return { whitelist: list.filter(entry => !entryCovers(host, entry)) }
            })
            toast.add({
                type: 'success',
                title: adding ? t('Added to allow list') : t('Removed from allow list'),
                description: domain,
            })
        }, 'whitelist_save_failed', t('Could not update the allow list'), domain)
    }, [whitelist, runAction, t])

    const toggleReviewed = React.useCallback(async (domain: string) => {
        const bare = normalizeHost(domain)
        const adding = !reviewedDomains.some(entry => normalizeHost(entry) === bare)

        await runAction(bare, async () => {
            await storage.updateSettings(current => {
                const list = current.reviewedDomains ?? []
                if (adding) {
                    if (list.some(entry => normalizeHost(entry) === bare)) return {}
                    return { reviewedDomains: [...list, bare] }
                }
                return { reviewedDomains: list.filter(entry => normalizeHost(entry) !== bare) }
            })
            toast.add({
                type: 'success',
                title: adding ? t('Marked as reviewed') : t('Returned to review queue'),
                description: domain,
            })
        }, 'reviewed_domains_save_failed', t('Could not update review status'), domain)
    }, [reviewedDomains, runAction, t])

    const toggleFlagged = React.useCallback(async (domain: string) => {
        const host = domain.toLowerCase()
        const bare = normalizeHost(domain)
        const adding = !blacklist.some(entry => entryCovers(host, entry) || entryCovers(bare, entry))

        await runAction(bare, async () => {
            await storage.updateSettings(current => {
                const list = current.blacklist ?? []
                const allowed = current.whitelist ?? []
                if (adding) {
                    const alreadyBlocked = list.some(entry => entryCovers(host, entry) || entryCovers(bare, entry))
                    const nextWhitelist = allowed.filter(entry => !entryCovers(host, entry))
                    return {
                        ...(alreadyBlocked ? {} : { blacklist: [...list, bare] }),
                        ...(nextWhitelist.length !== allowed.length ? { whitelist: nextWhitelist } : {}),
                    }
                }
                return { blacklist: list.filter(entry => !entryCovers(host, entry) && !entryCovers(bare, entry)) }
            })
            toast.add({
                type: 'success',
                title: adding ? t('Added to flagged sites') : t('Removed from flagged sites'),
                description: domain,
            })
        }, 'blacklist_save_failed', t('Could not update flagged sites'), domain)
    }, [blacklist, runAction, t])

    return {
        isAllowed,
        isFlagged,
        isReviewed,
        toggleAllow,
        toggleReviewed,
        toggleFlagged,
        isSaving: (domain: string) => savingDomains.has(domain.toLowerCase()) || savingDomains.has(normalizeHost(domain)),
        ready,
    }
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
    describedBy,
    onToggle,
}: {
    domain: string
    allowed: boolean
    saving: boolean
    ready: boolean
    describedBy?: string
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
            aria-describedby={describedBy}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
            className={cn(
                "h-7 min-w-0 shrink-0 px-2 text-xs font-medium shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                allowed
                    ? "text-foreground data-[state=on]:hover:text-destructive-text"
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
            const key = normalizeHost(site.domain)
            const existing = byDomain.get(key)
            if (!existing) {
                byDomain.set(key, {
                    domain: site.domain,
                    fieldTypes: [group.fieldType],
                    wss: site.wss,
                    lastSeen: site.lastSeen,
                    surprising: site.surprising,
                    reasons: [...site.reasons],
                })
                continue
            }
            if (existing.domain.toLowerCase().startsWith('www.') && !site.domain.toLowerCase().startsWith('www.')) {
                existing.domain = site.domain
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
    // are enough to recognise the week; the rest open on demand instead of
    // sitting behind dead "and N more" text.
    const [showAllLowScores, setShowAllLowScores] = React.useState(false)
    const [showAllTrackers, setShowAllTrackers] = React.useState(false)
    const lowScoreSites = showAllLowScores ? digest.lowScoreSiteList : digest.lowScoreSiteList.slice(0, 3)
    const trackerOrganizations = showAllTrackers ? digest.trackerOrganizations : digest.trackerOrganizations.slice(0, 4)
    const columnLabel = "text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"

    return (
        <section id="weekly-digest" aria-label={t("Weekly digest")} className="border-y">
            <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <h2 className="text-lg font-semibold leading-none tracking-tight">{t("Weekly digest")}</h2>
                <span className="text-xs text-muted-foreground">{t("Last 7 days")}</span>
            </div>
            <div className="grid grid-cols-1 divide-y border-t @[640px]/footprint:grid-cols-3 @[640px]/footprint:divide-x @[640px]/footprint:divide-y-0">
                <div className="py-3 @[640px]/footprint:pr-4">
                    <p className={columnLabel}>{t("Form entries recorded")}</p>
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
                                <p className="mt-1 text-xs text-muted-foreground">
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
                                        className="min-w-0 break-words rounded-sm text-left text-xs font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        {site.domain}
                                    </button>
                                    <SafetyBadge score={site.wss} className="shrink-0 px-1.5 py-0 text-[11px]" />
                                </li>
                            ))}
                            {digest.lowScoreSiteList.length > 3 && (
                                <li>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-6 px-0 text-xs text-muted-foreground hover:bg-transparent"
                                        aria-expanded={showAllLowScores}
                                        onClick={() => setShowAllLowScores(value => !value)}
                                    >
                                        {showAllLowScores
                                            ? t("Show fewer")
                                            : t("Show {{count}} more", { count: digest.lowScoreSiteList.length - 3 })}
                                    </Button>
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
                                    <Link
                                        to={`/company/${encodeURIComponent(organization)}`}
                                        className="rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        {organization}
                                    </Link>
                                </li>
                            ))}
                            {digest.trackerOrganizations.length > 4 && (
                                <li>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-6 px-0 text-xs text-muted-foreground hover:bg-transparent"
                                        aria-expanded={showAllTrackers}
                                        onClick={() => setShowAllTrackers(value => !value)}
                                    >
                                        {showAllTrackers
                                            ? t("Show fewer")
                                            : t("Show {{count}} more", { count: digest.trackerOrganizations.length - 4 })}
                                    </Button>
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
    rank,
    allowed,
    flagged,
    reviewed,
    actionSaving,
    actionReady,
    onToggleAllow,
    onToggleReviewed,
    onToggleFlagged,
    reasonLabel,
    onOpen,
}: {
    site: SiteSummary
    rank: number
    allowed: boolean
    flagged: boolean
    reviewed: boolean
    actionSaving: boolean
    actionReady: boolean
    onToggleAllow: (domain: string) => void
    onToggleReviewed: (domain: string) => void
    onToggleFlagged: (domain: string) => void
    reasonLabel: (reason: SurpriseReason) => string
    onOpen: (domain: string) => void
}) {
    const { t, i18n } = useTranslation()
    const lastSeen = formatDate(site.lastSeen, i18n.language)

    return (
        <li className="flex items-start gap-2.5 px-4 py-3.5 sm:gap-3 sm:px-5">
            <span
                aria-hidden="true"
                className="w-5 shrink-0 pt-1 text-right text-[11px] tabular-nums text-muted-foreground"
            >
                {String(rank).padStart(2, "0")}
            </span>
            <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <button
                            type="button"
                            title={site.domain}
                            aria-label={`${t("View details")}: ${site.domain}`}
                            onClick={() => onOpen(site.domain)}
                            className="inline min-w-0 max-w-full break-words rounded-sm text-left text-base font-semibold tracking-tight hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            {site.domain}
                        </button>
                        {reviewed && (
                            <Badge variant="secondary" className="px-1.5 py-0 text-[11px] font-normal shadow-none">
                                {t("Reviewed")}
                            </Badge>
                        )}
                        {flagged && (
                            <Badge variant="outline" className="border-alert/30 bg-alert/10 px-1.5 py-0 text-[11px] font-normal text-alert-text shadow-none">
                                {t("Flagged")}
                            </Badge>
                        )}
                    </div>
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
                        {lastSeen
                            ? t("Last entry {{date}}", { date: lastSeen })
                            : t("Last entry older than last 100 entries")}
                    </span>
                    <div className="flex items-center gap-1.5">
                        <AllowControl
                            domain={site.domain}
                            allowed={allowed}
                            saving={actionSaving}
                            ready={actionReady}
                            describedBy="allow-help"
                            onToggle={onToggleAllow}
                        />
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    disabled={actionSaving || !actionReady}
                                    aria-label={`${t("More actions")}: ${site.domain}`}
                                    title={`${t("More actions")}: ${site.domain}`}
                                    className="size-7 text-muted-foreground hover:text-foreground"
                                >
                                    <MoreHorizontal className="size-4" aria-hidden="true" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-48">
                                <DropdownMenuItem onSelect={() => onOpen(site.domain)}>
                                    <Eye className="mr-2 size-4 text-muted-foreground" aria-hidden="true" />
                                    <span>{t("View details")}</span>
                                </DropdownMenuItem>
                                {(site.surprising || reviewed) && (
                                    <DropdownMenuItem onSelect={() => void onToggleReviewed(site.domain)}>
                                        <Check className="mr-2 size-4 text-muted-foreground" aria-hidden="true" />
                                        <span>{reviewed ? t("Needs review again") : t("Mark reviewed")}</span>
                                    </DropdownMenuItem>
                                )}
                                <DropdownMenuItem onSelect={() => void onToggleFlagged(site.domain)}>
                                    <Flag className="mr-2 size-4 text-muted-foreground" aria-hidden="true" />
                                    <span>{flagged ? t("Remove flag") : t("Flag site")}</span>
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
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
                const coverage = t("{{count}} of {{total}} sites", { count: watcher.siteCount, total: totalSites })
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
                            className="block px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5"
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
    const location = useLocation()
    const settingsState = useSettingsState()
    const settings = settingsState.settings
    const threshold = settings?.wssThreshold ?? 60
    const { report, siteCache, piiEvents, isLoading, error, reload } = useExposureReport(threshold)
    const reasonLabel = useReasonLabel()
    const pageLoading = isLoading || settingsState.isLoading
    const pageError = error ?? settingsState.error
    const retryPage = () => {
        reload()
        settingsState.reload()
    }
    const plural = usePlural()
    const { openSiteDetails } = useSiteDetails()

    // Scroll to #typed-data or #tracker-companies when navigated from Overview stat cards.
    React.useEffect(() => {
        const targetId = location.hash.replace(/^#/, "")
        if (!targetId || pageLoading) return
        const el = document.getElementById(targetId)
        if (el && typeof el.scrollIntoView === "function") {
            el.scrollIntoView({ block: "start" })
        }
    }, [location.hash, pageLoading])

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

    // One serialized action handler set for the whole page.
    const {
        isAllowed,
        isFlagged,
        isReviewed,
        toggleAllow,
        toggleReviewed,
        toggleFlagged,
        isSaving,
        ready,
    } = useSiteActions(settings)

    const siteSummaries = React.useMemo(() => buildSiteSummaries(report), [report])
    const rankByDomain = React.useMemo(
        () => new Map(siteSummaries.map((site, index) => [site.domain, index + 1])),
        [siteSummaries]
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
    const [showAllSites, setShowAllSites] = React.useState(false)

    const baseSites = React.useMemo(() => {
        const query = search.trim().toLowerCase()
        return siteSummaries.filter(site => {
            if (query && !site.domain.toLowerCase().includes(query)) return false
            if (dataTypeFilter !== "all" && !site.fieldTypes.includes(dataTypeFilter)) return false
            return true
        })
    }, [siteSummaries, search, dataTypeFilter])

    const needsReview = React.useCallback(
        (site: SiteSummary) => site.surprising && !isReviewed(site.domain),
        [isReviewed]
    )
    const reviewCount = baseSites.filter(needsReview).length
    const notReviewCount = baseSites.length - reviewCount
    const filteredSites = reviewFilter === "review"
        ? baseSites.filter(needsReview)
        : reviewFilter === "not-review"
            ? baseSites.filter(site => !needsReview(site))
            : baseSites
    const visibleSites = showAllSites ? filteredSites : filteredSites.slice(0, SITE_PREVIEW_COUNT)

    const visibleWatchers = showAllWatchers
        ? report.watchers
        : report.watchers.slice(0, WATCHER_PREVIEW_COUNT)

    const handleSearchChange = (value: string) => {
        setSearch(value)
        setReviewFilter("all")
        setShowAllSites(false)
    }

    const handleDataTypeChange = (value: string) => {
        setDataTypeFilter(value)
        setReviewFilter("all")
        setShowAllSites(false)
    }

    const clearFilters = () => {
        setSearch("")
        setDataTypeFilter("all")
        setReviewFilter("all")
        setShowAllSites(false)
    }

    const isFiltered = search.trim().length > 0 || dataTypeFilter !== "all" || reviewFilter !== "all"
    const countLabel = isFiltered
        ? t("{{shown}} of {{total}} sites", { shown: filteredSites.length, total: siteSummaries.length })
        : plural(siteSummaries.length, "{{count}} site", "{{count}} sites")

    return (
        <div className="@container/footprint flex flex-col gap-4 md:gap-6">
            <div>
                <h1 className="text-3xl font-bold tracking-tight">{t("Your Footprint")}</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                    {t("Sites where you typed personal data, what field types were recorded, and which tracker companies loaded alongside. Built from your own browsing, stored only on this device.")}
                </p>
                {report.totals.sitesVisited > 0 && (
                    <p className="mt-1 text-sm text-muted-foreground">
                        {report.totals.sitesVisited === 1
                            ? t("Based on one site analyzed on this device.")
                            : t("Based on {{count}} sites analyzed on this device.", { count: report.totals.sitesVisited })}
                    </p>
                )}
            </div>

            {pageLoading ? (
                <Card>
                    <CardContent className="flex items-center justify-center py-12">
                        <LoadingSpinner label={t("Loading...")} />
                    </CardContent>
                </Card>
            ) : pageError ? (
                <Card role="alert">
                    <CardContent className="flex flex-col items-center justify-center gap-3 py-10 text-center">
                        <AlertCircle className="size-5 text-muted-foreground" aria-hidden="true" />
                        <div className="space-y-1">
                            <p className="text-sm font-medium">{t("Could not load your footprint")}</p>
                            <p className="mx-auto max-w-sm text-xs text-muted-foreground">
                                {t("Your data is still on this device. Try again to reload it.")}
                            </p>
                        </div>
                        <Button variant="outline" size="sm" onClick={retryPage}>
                            {t("Try again")}
                        </Button>
                    </CardContent>
                </Card>
            ) : !report.hasData && !digest.hasActivity ? (
                <Card>
                    <CardContent>
                        <EmptyState
                            icon={ShieldCheck}
                            title={t("Nothing to show yet")}
                            description={t("This page fills in as you browse. It lists the personal data you enter, the sites where you typed it, and the companies whose trackers loaded alongside.")}
                        />
                    </CardContent>
                </Card>
            ) : (
                <>
                    <WeeklyDigestSection digest={digest} threshold={threshold} />

                    <div className="grid grid-cols-1 items-start gap-4 md:gap-6 @[860px]/footprint:grid-cols-[minmax(0,1fr)_20rem]">
                        <section id="typed-data" aria-label={t("Sites where you typed data")} className="min-w-0 space-y-3">
                            <div className="min-w-0 space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <h2 className="text-lg font-semibold leading-none tracking-tight">
                                        {t("Sites where you typed data")}
                                    </h2>
                                    <div className="flex items-center gap-1.5">
                                        <span className="text-xs text-muted-foreground">{t("All time")}</span>
                                        <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                                            {countLabel}
                                        </Badge>
                                    </div>
                                </div>
                                <p className="text-sm text-muted-foreground">
                                    {t("Every site where you typed personal data, with its current safety score. Open a site for details.")}
                                </p>
                                <p id="allow-help" className="text-xs leading-relaxed text-muted-foreground">
                                    {t("Allowing a site exempts it from the handover penalty. Nothing is deleted.")}
                                </p>
                            </div>

                            {report.handedOver.length === 0 ? (
                                <Card>
                                    <CardContent>
                                        <EmptyState
                                            icon={Key}
                                            title={t("No form entries recorded")}
                                            description={t("No fields where you typed personal data are recorded yet. Tracker companies still appear when they load on sites you visit.")}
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
                                                    onChange={(event) => handleSearchChange(event.target.value)}
                                                    placeholder={t("Search domains...")}
                                                    aria-label={t("Search domains")}
                                                    className="h-8 pl-8 pr-8 text-sm"
                                                />
                                                {search && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleSearchChange("")}
                                                        aria-label={t("Clear search field")}
                                                        title={t("Clear search field")}
                                                        className="absolute right-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                    >
                                                        <X className="size-3.5" aria-hidden="true" />
                                                    </button>
                                                )}
                                            </div>
                                            <Select value={dataTypeFilter} onValueChange={handleDataTypeChange}>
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
                                            onValueChange={(value) => {
                                                if (!value) return
                                                setReviewFilter(value as "all" | "review" | "not-review")
                                                setShowAllSites(false)
                                            }}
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
                                                    action={(
                                                        <Button variant="outline" size="sm" onClick={clearFilters}>
                                                            {t("Clear filters")}
                                                        </Button>
                                                    )}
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
                                                            rank={rankByDomain.get(site.domain) ?? index + 1}
                                                            allowed={isAllowed(site.domain)}
                                                            flagged={isFlagged(site.domain)}
                                                            reviewed={isReviewed(site.domain)}
                                                            actionSaving={isSaving(site.domain)}
                                                            actionReady={ready}
                                                            onToggleAllow={toggleAllow}
                                                            onToggleReviewed={toggleReviewed}
                                                            onToggleFlagged={toggleFlagged}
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

                        <Card id="tracker-companies" role="region" aria-label={t("Tracker companies on your sites")} className="min-w-0">
                            <CardHeader className="space-y-1.5 p-4 pb-3 sm:px-5">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <CardTitle className="text-base">{t("Tracker companies")}</CardTitle>
                                    <div className="flex items-center gap-1.5">
                                        <span className="text-xs text-muted-foreground">{t("All time")}</span>
                                        <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                                            {plural(report.totals.organizations, "{{count}} company", "{{count}} companies")}
                                        </Badge>
                                    </div>
                                </div>
                                <CardDescription className="text-sm leading-relaxed">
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
