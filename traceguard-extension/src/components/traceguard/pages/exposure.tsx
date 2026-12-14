import React from "react"
import { useTranslation } from "react-i18next"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { EmptyState } from "@/components/traceguard/empty-state"
import { StatCard } from "@/components/ui/stat-card"
import { useExposureReport, useSettings } from "@/lib/useStorage"
import { cn } from "@/lib/utils"
import { getSafetyConfig } from "@/lib/risk-utils"
import { storage } from "@/lib/storage"
import { captureError } from "@/lib/diagnostics"
import { toast } from "@/components/ui/toast"
import { Toggle } from "@/components/ui/toggle"
import { useSiteDetails } from "@/components/traceguard/site-details-context"
import { categoryLabelKey } from "@/lib/exposure"
import type { ExposureSite, HandoverGroup, SurpriseReason, Watcher } from "@/lib/exposure"
import { buildWeeklyDigest } from "@/lib/digest"
import type { WeeklyDigest } from "@/lib/digest"
import { AlertTriangle, Building2, ChevronDown, Clock, Globe, Key, ShieldCheck } from "lucide-react"
import { LoadingSpinner } from "@/components/ui/pending"

/**
 * YOUR FOOTPRINT - what you handed over, and who has seen you.
 *
 * Read-only by design: this page states what TraceGuard recorded and nothing
 * more. It cannot see the values typed into a form (only the field type), and it
 * does not claim to stop a site from keeping what it already has. Keeping that
 * honest is the whole point of the page.
 */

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
function allowEntryFor(domain: string, whitelist: string[]): string | undefined {
    const host = domain.toLowerCase()
    return whitelist.find(entry => host === entry || host.endsWith(`.${entry}`))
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
        // Removing the covering entry is what actually un-allows the row: dropping
        // the bare host would leave a parent entry vouching for it.
        const next = covering === undefined
            ? [...whitelist, host]
            : whitelist.filter(entry => entry !== covering)

        setIsSaving(true)
        try {
            await storage.updateSettings({ whitelist: next })
            toast.add({
                type: 'success',
                title: covering === undefined ? t('Added to allow list') : t('Removed from whitelist'),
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
            // The row itself is a button that expands on click, so this control has
            // to stop the event. Keyboard needs the same treatment, or Enter here
            // would also toggle the row. The domain button beside it does the same.
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
            // An allowed site fills with the theme's accent and is written in the
            // theme's foreground. Hovering an allowed site turns the label red,
            // the same cue the settings list uses for a control that removes.
            className={cn(
                "h-6 min-w-0 px-2 text-xs font-medium shadow-none",
                allowed
                    ? "text-foreground data-[state=on]:hover:text-destructive"
                    : "text-muted-foreground"
            )}
        >
            {allowed ? t("Allowed") : t("Allow")}
        </Toggle>
    )
}

/**
 * One site under one kind of data.
 *
 * Tapping it answers the question the row raises and cannot: a site that holds
 * your email usually holds more than that, and the same site reached through a
 * different card was the only place that was visible before.
 */
function SiteRow({
    site,
    reasonLabel,
    alsoHolds,
    allow,
}: {
    site: ExposureSite
    reasonLabel: (r: SurpriseReason) => string
    alsoHolds: string[]
    allow: {
        isAllowed: (domain: string) => boolean
        onToggle: (domain: string) => void
        saving: boolean
        ready: boolean
    }
}) {
    const { t } = useTranslation()
    const { openSiteDetails } = useSiteDetails()
    const [expanded, setExpanded] = React.useState(false)
    const lastSeen = formatDate(site.lastSeen)
    const canExpand = alsoHolds.length > 0

    return (
        <div className="px-4 py-3">
            {/* The row expands what else the site holds; the domain label
                inside it opens the full details panel instead. A div with
                role="button" (not a button element) so a real button can sit
                inside without nesting interactive elements. */}
            <div
                role={canExpand ? "button" : undefined}
                tabIndex={canExpand ? 0 : undefined}
                aria-expanded={canExpand ? expanded : undefined}
                onClick={() => canExpand && setExpanded(value => !value)}
                onKeyDown={(e) => {
                    if (canExpand && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault()
                        setExpanded(value => !value)
                    }
                }}
                className={cn(
                    "flex w-full items-start justify-between gap-3 text-left",
                    canExpand && "cursor-pointer hover:opacity-80"
                )}
            >
                <div className="min-w-0">
                    <button
                        type="button"
                        title={t("View details")}
                        aria-label={`${t("View details")}: ${site.domain}`}
                        onClick={(e) => {
                            e.stopPropagation()
                            openSiteDetails(site.domain)
                        }}
                        onKeyDown={(e) => e.stopPropagation()}
                        className="block max-w-full truncate text-left text-sm font-medium hover:underline focus-visible:underline focus-visible:outline-none"
                    >
                        {site.domain}
                    </button>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                        {site.reasons.map(reason => (
                            <Badge
                                key={reason}
                                variant="outline"
                                className={cn(
                                    "text-xs font-medium shadow-none",
                                    "border-warning/30 bg-warning/10 text-warning-text"
                                )}
                            >
                                {reasonLabel(reason)}
                            </Badge>
                        ))}
                        {lastSeen && (
                            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                <Clock className="size-3" aria-hidden="true" />
                                {t("Last seen {{date}}", { date: lastSeen })}
                            </span>
                        )}
                    </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    <AllowControl
                        domain={site.domain}
                        allowed={allow.isAllowed(site.domain)}
                        saving={allow.saving}
                        ready={allow.ready}
                        onToggle={allow.onToggle}
                    />
                    {site.wss !== null && (
                        <span className={cn("min-w-6 text-right text-sm font-semibold tabular-nums", getSafetyConfig(site.wss).color)}>
                            {site.wss}
                        </span>
                    )}
                    {alsoHolds.length > 0 && (
                        <ChevronDown
                            className={cn(
                                "size-3.5 text-muted-foreground transition-transform",
                                expanded && "rotate-180"
                            )}
                            aria-hidden="true"
                        />
                    )}
                </div>
            </div>
            {expanded && (
                <p className="mt-2 text-xs text-muted-foreground">
                    {t("This site also holds: {{types}}", {
                        types: alsoHolds.map(fieldType => t(fieldType)).join(", "),
                    })}
                </p>
            )}
        </div>
    )
}

function HandoverCard({
    group,
    reasonLabel,
    alsoHoldsByDomain,
    allow,
}: {
    group: HandoverGroup
    reasonLabel: (r: SurpriseReason) => string
    alsoHoldsByDomain: Record<string, string[]>
    allow: {
        isAllowed: (domain: string) => boolean
        onToggle: (domain: string) => void
        saving: boolean
        ready: boolean
    }
}) {
    const { t } = useTranslation()
    const plural = usePlural()

    return (
        <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-3">
                <div className="min-w-0 space-y-1">
                    <CardTitle className="text-base capitalize">{t(group.fieldType)}</CardTitle>
                    {group.surprisingCount > 0 && (
                        <CardDescription className="text-xs">
                            {t("{{count}} of these look like ones you may have forgotten", { count: group.surprisingCount })}
                        </CardDescription>
                    )}
                </div>
                <CardAction className="ml-auto">
                    <Badge variant="secondary" className="whitespace-nowrap font-medium">
                        {plural(group.siteCount, "{{count}} site", "{{count}} sites")}
                    </Badge>
                </CardAction>
            </CardHeader>
            <CardContent className="p-0">
                <div className="divide-y divide-border border-t">
                    {group.sites.map(site => (
                        <SiteRow
                            key={site.domain}
                            site={site}
                            reasonLabel={reasonLabel}
                            allow={allow}
                            alsoHolds={(alsoHoldsByDomain[site.domain] ?? []).filter(
                                fieldType => fieldType !== group.fieldType
                            )}
                        />
                    ))}
                </div>
            </CardContent>
        </Card>
    )
}

/**
 * One tracker company.
 *
 * Expanding it names the sites it was seen on. That is the difference between
 * "Google covers 18 of 30 sites", which you cannot act on, and a list you can
 * paste into a blocker, which you can.
 */
function WatcherRow({ watcher, totalSites }: { watcher: Watcher; totalSites: number }) {
    const { t } = useTranslation()
    const { openSiteDetails } = useSiteDetails()
    const plural = usePlural()
    const [expanded, setExpanded] = React.useState(false)
    const hasDomains = watcher.domains.length > 0

    return (
        <div className="px-4 py-3">
            <button
                type="button"
                onClick={() => setExpanded(value => !value)}
                aria-expanded={expanded}
                disabled={!hasDomains}
                className={cn(
                    "flex w-full items-start justify-between gap-3 text-left",
                    hasDomains && "cursor-pointer hover:opacity-80"
                )}
            >
                <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{watcher.organization}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span className="text-xs text-muted-foreground">
                            {t("On {{count}} of {{total}} sites you visited", {
                                count: watcher.siteCount,
                                total: totalSites,
                            })}
                        </span>
                        {watcher.categories.map(category => (
                            <Badge key={category} variant="outline" className="text-xs shadow-none">
                                {t(categoryLabelKey(category))}
                            </Badge>
                        ))}
                    </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    <span className="text-xs text-muted-foreground">
                        {plural(watcher.trackerCount, "{{count}} tracker", "{{count}} trackers")}
                    </span>
                    {hasDomains && (
                        <ChevronDown
                            className={cn(
                                "size-3.5 text-muted-foreground transition-transform",
                                expanded && "rotate-180"
                            )}
                            aria-hidden="true"
                        />
                    )}
                </div>
            </button>
            {expanded && (
                <div className="mt-2 space-y-1">
                    <p className="text-xs font-medium text-muted-foreground">
                        {t("Sites it was seen on")}
                    </p>
                    <div className="flex flex-wrap gap-1">
                        {watcher.domains.map(domain => (
                            <button
                                key={domain}
                                type="button"
                                title={t("View details")}
                                aria-label={`${t("View details")}: ${domain}`}
                                onClick={() => openSiteDetails(domain)}
                                className="rounded border border-border/60 px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            >
                                {domain}
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </div>
    )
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
        <Card role="region" aria-label={t("Weekly digest")}>
            <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
                <div className="min-w-0 space-y-1">
                    <CardTitle className="text-base">{t("Weekly digest")}</CardTitle>
                    <CardDescription className="text-xs">
                        {t("What TraceGuard recorded this week, from data stored on this device.")}
                    </CardDescription>
                </div>
                <CardAction className="ml-auto">
                    <Badge variant="secondary" className="whitespace-nowrap font-medium">{t("Last 7 days")}</Badge>
                </CardAction>
            </CardHeader>
            <CardContent className="grid gap-6 md:grid-cols-3">
                <div className="space-y-2">
                    <p className="text-sm font-medium">{t("Personal information you entered")}</p>
                    <p className="text-3xl font-semibold tracking-tight tabular-nums">{digest.handovers}</p>
                    <p className="text-xs text-muted-foreground">
                        {plural(digest.handoverSites, "{{count}} site", "{{count}} sites")}
                    </p>
                    <p className="text-xs text-muted-foreground">
                        {t('Up to the last 100 entries.')}
                    </p>
                    {digest.fields.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                            {digest.fields.map((fieldType) => (
                                <Badge key={fieldType} variant="outline" className="text-xs shadow-none">
                                    {t(fieldType)}
                                </Badge>
                            ))}
                        </div>
                    )}
                </div>

                <div className="space-y-2">
                    <p className="text-sm font-medium">{t("Sites below {{threshold}}", { threshold })}</p>
                    <p className="text-3xl font-semibold tracking-tight tabular-nums">{digest.lowScoreSites}</p>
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
                                        className="inline-flex max-w-full items-center gap-2 text-left text-xs hover:opacity-80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                    >
                                        <span className="truncate">{site.domain}</span>
                                        <span className={cn("shrink-0 font-bold tabular-nums", getSafetyConfig(site.wss).color)}>
                                            {site.wss}
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>

                <div className="space-y-2">
                    <p className="text-sm font-medium">{t("Tracker companies seen")}</p>
                    <p className="text-3xl font-semibold tracking-tight tabular-nums">{digest.trackerOrganizations.length}</p>
                    {digest.trackerOrganizations.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                            {t("No tracker companies were recorded this week.")}
                        </p>
                    ) : (
                        <div className="flex flex-wrap gap-1">
                            {digest.trackerOrganizations.map((organization) => (
                                <Badge key={organization} variant="outline" className="text-xs shadow-none">
                                    {organization}
                                </Badge>
                            ))}
                        </div>
                    )}
                </div>
            </CardContent>
        </Card>
    )
}

export default function ExposurePage() {
    const { t } = useTranslation()
    const { report, siteCache, piiEvents, isLoading } = useExposureReport()
    const reasonLabel = useReasonLabel()
    const settings = useSettings()
    const threshold = settings?.wssThreshold ?? 60
    const plural = usePlural()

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

    // Domain to every kind of data recorded there, so a site row can say what
    // else the site holds without a second aggregation pass in the ledger.
    const alsoHoldsByDomain = React.useMemo(() => {
        const map: Record<string, string[]> = {}
        for (const group of report.handedOver) {
            for (const site of group.sites) {
                if (!map[site.domain]) map[site.domain] = []
                map[site.domain].push(group.fieldType)
            }
        }
        return map
    }, [report.handedOver])

    return (
        <div className="flex flex-col gap-6">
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
                    <section aria-label={t("Footprint summary")} className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
                        <StatCard
                            title={t("Sites that received data")}
                            value={report.totals.domains.toLocaleString()}
                            subtitle={t("Domains that hold data you entered")}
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
                            title={t("Entries to review")}
                            value={report.totals.surprising.toLocaleString()}
                            subtitle={t("Flagged for a closer look")}
                            icon={AlertTriangle}
                            iconColor="text-warning-text"
                        />
                    </section>

                    {digest.hasActivity && (
                        <WeeklyDigestSection digest={digest} threshold={threshold} />
                    )}

                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                        <section className="space-y-3" aria-label={t("What you have handed over")}>
                            <div className="flex items-center justify-between gap-3">
                                <h2 className="text-base font-semibold">{t("What you have handed over")}</h2>
                                <Badge variant="secondary" className="whitespace-nowrap font-medium">
                                    {plural(report.handedOver.length, "{{count}} type", "{{count}} types")}
                                </Badge>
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
                                report.handedOver.map(group => (
                                    <HandoverCard
                                        key={group.fieldType}
                                        group={group}
                                        reasonLabel={reasonLabel}
                                        alsoHoldsByDomain={alsoHoldsByDomain}
                                        allow={allow}
                                    />
                                ))
                            )}
                        </section>

                        <section className="space-y-3" aria-label={t("Tracker companies on your sites")}>
                            <div className="flex items-center justify-between gap-3">
                                <h2 className="text-base font-semibold">{t("Tracker companies on your sites")}</h2>
                                <Badge variant="secondary" className="whitespace-nowrap font-medium">
                                    {plural(report.watchers.length, "{{count}} company", "{{count}} companies")}
                                </Badge>
                            </div>
                            <Card>
                                <CardHeader className="pb-2">
                                    <CardDescription className="text-xs">
                                        {t("Tracker companies whose code loaded on the sites you visited, ranked by how much of your browsing they covered.")}
                                    </CardDescription>
                                </CardHeader>
                                <CardContent className="p-0">
                                    <div className="divide-y divide-border border-t">
                                        {report.watchers.length === 0 ? (
                                            <EmptyState
                                                icon={Building2}
                                                title={t("No tracker companies yet")}
                                                description={t("Tracker companies appear here after their code loads on a site you visit.")}
                                            />
                                        ) : (
                                            report.watchers.map(watcher => (
                                                <WatcherRow
                                                    key={watcher.organization}
                                                    watcher={watcher}
                                                    totalSites={report.totals.sitesVisited}
                                                />
                                            ))
                                        )}
                                    </div>
                                </CardContent>
                            </Card>
                        </section>
                    </div>
                </>
            )}
        </div>
    )
}
