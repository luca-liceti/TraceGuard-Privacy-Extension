"use client"

import React from "react"
import {
    Sheet,
    SheetContent,
    SheetHeader,
    SheetTitle,
} from "@/components/ui/sheet"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table"
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from "@/components/ui/tooltip"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import {
    SiteRiskData,
    CookieDetail,
    TrackerDetail,
    HeaderAnalysisDetail,
    FingerprintingDetail,
    NetworkRequestDetail,
} from "@/lib/types"
import { sanitizeURL } from "@/lib/sanitize"
import { isStoppedBeforeLoading, stoppedCount } from "@/lib/tracker-status"
import {
    CircleCheck, XCircle, AlertTriangle, ThumbsDown, ThumbsUp, Info, Server,
    Network, ChevronDown, ChevronRight, Megaphone, BarChart, Share2, Settings, ExternalLink
} from "lucide-react"
import { DETECTOR_ICONS } from "./detector-icons"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { StatusBadge, categoryTone, headerRatingTone, riskTone } from "./status-badge"
import { getGradeTextColor, getIndicatorTextColor } from "@/lib/theme-utils"
import { siteGradesFor } from "@/lib/scoring"
import { filterPolicyPoints, normalizePolicyPointClassification, type PolicyPointFilter } from "@/lib/policy-points"
import { readCachedPolicyReport } from "@/lib/ai/policy-report-cache"
import type { PolicyReportResult } from "@/lib/ai/policy-report"
import { useTranslation } from "react-i18next";
import i18n from "@/lib/i18n";
import { SectionTitle, SectionDescription, SummaryStat, InsightRow } from "./site-details-helpers";
import { formatDisplayDate } from "./site-display";
import { SiteGradesSummary } from "./site-grades";
import { DomainRegistrationDetails } from "./domain-registration-details";
import { useSettings } from "@/lib/useStorage";

// =============================================================================
// TYPE HELPERS
// =============================================================================

interface SiteDetailsPanelProps {
    siteData: SiteRiskData | null
    legacyDetails?: any
    domain: string
    timestamp: number
    wss: number
    safetyLevel: string
    open: boolean
    onOpenChange: (open: boolean) => void
    /**
     * Optional section to scroll to + highlight when the panel opens,
     * e.g. "inputs" for a PII alert. Matches the section ids rendered below.
     */
    highlightSection?: string
    /** Returns the element that opened the panel so keyboard focus can return to it. */
    onRestoreFocus?: () => HTMLElement | null
}

/**
 * Section keys rendered in this panel (also used as element id suffixes).
 */
type SectionKey = 'trackers' | 'cookies' | 'network' | 'inputs' | 'fingerprinting' | 'reputation' | 'policy' | 'headers'

// =============================================================================
// SHARED HELPER COMPONENTS
// =============================================================================

/**
 * A collapsible "Show technical details" wrapper with a standardized table inside.
 * All technical tables across every section use this same container.
 */
function TechnicalDetails({ children, itemCount }: { children: React.ReactNode; itemCount?: number }) {
    const { t } = useTranslation();
    const [open, setOpen] = React.useState(false)
    return (
        <Collapsible open={open} onOpenChange={setOpen}>
            <CollapsibleTrigger asChild>
                <Button
                    variant="ghost"
                    size="sm"
                    className="-ml-2 mt-1 gap-1.5 font-normal text-muted-foreground"
                >
                    {open ? <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
                    {open ? t("Hide") : t("Show")} {t("technical details")}{!open && itemCount !== undefined && (
                        <span className="ml-1 text-muted-foreground/60">({itemCount})</span>
                    )}
                </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
                <div className="mt-2 rounded-md border overflow-hidden">
                    {children}
                </div>
            </CollapsibleContent>
        </Collapsible>
    )
}

// =============================================================================
// FINGERPRINTING TECHNIQUE DESCRIPTIONS
// =============================================================================

const getFingerprintDescriptions = (t: any): Record<string, string> => ({
    canvas: t("Creates an invisible image in your browser to generate a unique ID"),
    webgl: t("Uses your graphics card to generate a hardware-level device fingerprint"),
    audio: t("Plays silent audio to detect subtle differences in your audio hardware"),
    font: t("Measures which fonts you have installed to build a unique profile"),
    navigator: t("Reads your browser version, OS, language, and plugin list"),
    screen: t("Collects your screen size, resolution, and color depth"),
    battery: t("Reads your battery level and charging status to identify you"),
    webrtc: t("Exposes your real IP address even when using a VPN"),
})

const getFingerprintRiskLabels = (t: any): Record<string, string> => ({
    high: t("High risk"),
    medium: t("Medium risk"),
    low: t("Low risk"),
})

// =============================================================================
// HEADER FRIENDLY NAMES
// =============================================================================

const getHeaderFriendlyNames = (t: any): Record<string, string> => ({
    "Content-Security-Policy": t("Content security policy — restricts what code can run on the page"),
    "X-Frame-Options": t("Clickjacking protection — prevents this page from being embedded elsewhere"),
    "Strict-Transport-Security": t("HTTPS enforced — your connection must be encrypted"),
    "X-Content-Type-Options": t("MIME sniffing blocked — prevents browsers from misinterpreting files"),
    "Referrer-Policy": t("Referrer privacy — limits what URL info is shared with other sites"),
    "Permissions-Policy": t("Browser permissions locked — restricts access to camera, mic, location"),
    "X-XSS-Protection": t("Cross-site scripting filter — legacy protection against script injection"),
    "Cache-Control": t("Cache control — defines how responses are stored by browsers"),
    "Cross-Origin-Opener-Policy": t("Cross-origin isolation — prevents other sites from accessing this window"),
    "Cross-Origin-Embedder-Policy": t("Cross-origin embedding blocked — restricts cross-origin resource loads"),
    "Cross-Origin-Resource-Policy": t("Cross-origin resource policy — controls who can load this site's resources"),
})

function getHeaderFriendlyName(t: any, header: string, explanation: string): string {
    return getHeaderFriendlyNames(t)[header] ?? explanation
}

// =============================================================================
// CATEGORY FRIENDLY DESCRIPTIONS
// =============================================================================

const getCookieCategoryDescriptions = (t: any): Record<string, { label: string; description: string; iconClass: string; icon: React.ComponentType<any> }> => ({
    marketing: { label: t("marketing"), description: t("help advertisers target you with personalized ads"), iconClass: getIndicatorTextColor('error'), icon: Megaphone },
    advertising: { label: t("advertising"), description: t("help advertisers target you with personalized ads"), iconClass: getIndicatorTextColor('error'), icon: Megaphone },
    analytics: { label: t("analytics"), description: t("track how you interact with this page"), iconClass: getIndicatorTextColor('warning'), icon: BarChart },
    social: { label: t("social"), description: t("enable social sharing and login features"), iconClass: getIndicatorTextColor('warning'), icon: Share2 },
    functional: { label: t("functional"), description: t("remember your preferences and settings"), iconClass: getIndicatorTextColor('success'), icon: Settings },
    necessary: { label: t("necessary"), description: t("keep the site working properly (safe)"), iconClass: getIndicatorTextColor('success'), icon: CircleCheck },
    unclassified: { label: t("unclassified"), description: t("have an unknown purpose"), iconClass: "text-muted-foreground", icon: Info },
})

const getTrackerCategoryDescriptions = (t: any): Record<string, { label: string; description: string; iconClass: string }> => ({
    advertising: { label: t("advertising"), description: t("collecting your browsing behaviour for ads"), iconClass: getIndicatorTextColor('error') },
    analytics: { label: t("analytics"), description: t("monitoring how you use this page"), iconClass: getIndicatorTextColor('warning') },
    social: { label: t("social media"), description: t("following your activity"), iconClass: getIndicatorTextColor('warning') },
    content: { label: t("content"), description: t("active on this page"), iconClass: "text-muted-foreground" },
    fingerprinting: { label: t("fingerprinting"), description: t("identifying your device"), iconClass: getIndicatorTextColor('error') },
    cryptomining: { label: t("cryptomining"), description: t("using your device's resources"), iconClass: getIndicatorTextColor('error') },
    consent: { label: t("consent managers"), description: t("asking for your permission to track you"), iconClass: "text-muted-foreground" },
    email: { label: t("email"), description: t("collecting addresses for marketing"), iconClass: getIndicatorTextColor('warning') },
    'anti-fraud': { label: t("anti-fraud"), description: t("checking whether you are a real visitor"), iconClass: getIndicatorTextColor('success') },
    functional: { label: t("functional"), description: t("providing site features"), iconClass: getIndicatorTextColor('success') },
    cdn: { label: t("content delivery"), description: t("loading assets for this page"), iconClass: getIndicatorTextColor('success') },
    unknown: { label: t("unknown"), description: t("active on this page"), iconClass: "text-muted-foreground" },
})

// =============================================================================
// MAIN COMPONENT
// =============================================================================

export function SiteDetailsPanel({
    siteData,
    legacyDetails,
    domain,
    timestamp,
    wss,
    safetyLevel,
    open,
    onOpenChange,
    highlightSection,
    onRestoreFocus,
}: SiteDetailsPanelProps) {
    const { t } = useTranslation();
    const settings = useSettings();
    const pluralize = (count: number, singularKey: string, pluralKey: string) =>
        count === 1 ? t(singularKey) : t(pluralKey)
    const [policyFilter, setPolicyFilter] = React.useState<PolicyPointFilter>("all")
    // The local model's report lives in its own per-site cache, written by the
    // side panel, so the dashboard reads it here instead of from the site record.
    const [localPolicyReport, setLocalPolicyReport] = React.useState<PolicyReportResult | null>(null)
    React.useEffect(() => {
        // Reset per-site view state before loading the next site so a filter or
        // report from the previous domain never flashes on this one.
        setPolicyFilter("all")
        setLocalPolicyReport(null)
        if (!domain) return
        let active = true
        void readCachedPolicyReport(domain).then((cached) => {
            if (active) setLocalPolicyReport(cached)
        })
        return () => {
            active = false
        }
    }, [domain])
    const enriched = siteData?.enrichedDetails
    const grades = siteGradesFor(siteData)

    // Openings from Your Footprint, Rankings, deep links, or the digest have
    // no visit-log row, so fall back to the analysis stored on the site itself.
    const detection = siteData?.detectionDetails
    const cookiesLegacy = legacyDetails?.cookies?.details ?? legacyDetails?.cookies ?? detection?.cookies
    const trackingLegacy = legacyDetails?.tracking?.details ?? legacyDetails?.tracking ?? detection?.tracking
    const inputsLegacy = legacyDetails?.inputs?.details ?? legacyDetails?.inputs ?? detection?.input
    const reputationLegacy = legacyDetails?.reputation?.details ?? legacyDetails?.reputation ?? detection?.reputation
    const policyStored = legacyDetails?.policy?.details ?? legacyDetails?.policy ?? detection?.policy
    const policyRatedByTosdr = policyStored?.source === 'tosdr' && Boolean(policyStored?.grade)
    // A ToS;DR rating wins; otherwise show the report this device generated.
    const policyLegacy = policyStored && (policyRatedByTosdr || !localPolicyReport)
        ? policyStored
        : localPolicyReport
            ? {
                grade: localPolicyReport.grade,
                source: 'local-model',
                points: localPolicyReport.points.map((point) => ({
                    title: point.title,
                    classification: point.classification,
                })),
                capturedAt: localPolicyReport.generatedAt,
                documents: policyStored?.documents,
            }
            : policyStored

    // Network requests: tracker first, then third-party, then rest, capped at 50
    const networkItems: NetworkRequestDetail[] = React.useMemo(() => {
        const items = enriched?.networkRequests?.items ?? []
        const trackers = items.filter(r => r.isTracker)
        const thirdPartyNonTracker = items.filter(r => r.isThirdParty && !r.isTracker)
        const rest = items.filter(r => !r.isThirdParty && !r.isTracker)
        return [...trackers, ...thirdPartyNonTracker, ...rest].slice(0, 50)
    }, [enriched])

    // Only show tracker + third-party in the technical table (same-site requests are noise)
    const networkTableItems = networkItems.filter(r => r.isTracker || r.isThirdParty)

    const hasNetwork = enriched?.networkRequests && enriched.networkRequests.summary.total > 0
    const hasFingerprinting = enriched?.fingerprinting && enriched.fingerprinting.summary.totalAttempts > 0
    const hasHeaders = enriched?.headers?.items && enriched.headers.items.length > 0

    // ── Deep-link to a specific section (e.g. from a notification) ──────────
    const [highlightedSection, setHighlightedSection] = React.useState<SectionKey | null>(null)
    const highlightTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)

    React.useEffect(() => {
        if (!open || !highlightSection) return
        // Wait for the sheet to mount/animate before scrolling into view
        const timer = setTimeout(() => {
            const el = document.getElementById(`details-section-${highlightSection}`)
            if (el) {
                el.scrollIntoView({ behavior: 'smooth', block: 'start' })
                setHighlightedSection(highlightSection as SectionKey)
                if (highlightTimer.current) clearTimeout(highlightTimer.current)
                highlightTimer.current = setTimeout(() => setHighlightedSection(null), 2600)
            }
        }, 350)
        return () => clearTimeout(timer)
    }, [open, highlightSection])

    // Clear the highlight whenever the panel closes
    React.useEffect(() => {
        if (!open) setHighlightedSection(null)
    }, [open])

    React.useEffect(() => () => {
        if (highlightTimer.current) clearTimeout(highlightTimer.current)
    }, [])

    const sectionClass = (key: SectionKey) =>
        highlightedSection === key
            ? "flex flex-col gap-3 rounded-lg ring-2 ring-primary/60 bg-primary/5 p-3 -mx-1 transition-all"
            : "flex flex-col gap-3"

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent
                className="w-full sm:max-w-[700px] flex flex-col gap-0 p-0"
                onCloseAutoFocus={(event) => {
                    const target = onRestoreFocus?.()
                    if (!target) return
                    event.preventDefault()
                    target.focus({ preventScroll: true })
                }}
            >
                {/* ─── Fixed Header ────────────────────────────────── */}
                <SheetHeader className="border-b px-6 py-4 pr-12">
                    <SheetTitle className="break-words">{domain}</SheetTitle>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <span className="text-sm text-muted-foreground">{timestamp ? new Date(timestamp).toLocaleString(i18n.language, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : t("Recent visit")}</span>
                    </div>
                    <SiteGradesSummary
                        safety={grades.safety}
                        data={grades.data}
                        note={siteData?.secure === false ? t("Plain HTTP caps Safe from scams at 49.") : undefined}
                    />
                </SheetHeader>

                {/* ─── Scrollable Content ───────────────────────────── */}
                <ScrollArea className="flex-1">
                    <div className="px-6 py-4 flex flex-col gap-6">

                        {/* ══════════════════════════════════════════════════════
                            TRACKERS
                        ══════════════════════════════════════════════════════ */}
                        <div id="details-section-trackers" className={sectionClass('trackers')}>
                            <SectionTitle icon={DETECTOR_ICONS.tracking}>{t("Trackers")}</SectionTitle>
                            <SectionDescription>{t("Companies that follow you across sites to build a profile.")}</SectionDescription>

                            {enriched?.trackers ? (() => {
                                const { items, summary } = enriched.trackers

                                // Build grouped insight rows
                                const activeItems = items.filter(t => !isStoppedBeforeLoading(t.status))
                                const blockedItems = items.filter(t => isStoppedBeforeLoading(t.status))

                                // Group active by category
                                const grouped: Record<string, TrackerDetail[]> = {}
                                for (const t of activeItems) {
                                    if (!grouped[t.category]) grouped[t.category] = []
                                    grouped[t.category].push(t)
                                }

                                return (
                                    <div className="space-y-2">
                                        {/* Summary stats */}
                                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                                            <SummaryStat label={t("Total")} value={summary.total} />
                                            <SummaryStat label={t("Active")} value={summary.active} highlight={summary.active > 0} />
                                            <SummaryStat label={t("Stopped by browser")} value={stoppedCount(summary)} />
                                        </div>

                                        {/* User-friendly insight rows */}
                                        <div className="flex flex-col gap-1.5">
                                            {activeItems.length === 0 && blockedItems.length === 0 && (
                                                <InsightRow icon={CircleCheck} iconClass={getIndicatorTextColor('success')}>
                                                    {t("No trackers found — this is good!")}</InsightRow>
                                            )}
                                            {Object.entries(grouped).map(([cat, trackers]) => {
                                                const cfg = getTrackerCategoryDescriptions(t)[cat] ?? { label: cat, description: t("active on this page"), iconClass: "text-muted-foreground" }
                                                const orgs = [...new Set(trackers.map(t => t.organization).filter(Boolean))]
                                                const orgLabel = orgs.length > 0 ? ` (${orgs.slice(0, 2).join(", ")}${orgs.length > 2 ? ` +${orgs.length - 2} more` : ""})` : ""
                                                return (
                                                    <InsightRow key={cat} icon={AlertTriangle} iconClass={cfg.iconClass}>
                                                        <strong>{trackers.length} × {cfg.label}</strong>{orgLabel} — {cfg.description}
                                                    </InsightRow>
                                                )
                                            })}
                                            {blockedItems.length > 0 && (
                                                <InsightRow icon={XCircle} iconClass="text-muted-foreground" faded>
                                                    <strong>{blockedItems.length} × {pluralize(blockedItems.length, "tracker blocked", "trackers blocked")}</strong> — {t("stopped by your browser or an extension before loading")}</InsightRow>
                                            )}
                                        </div>

                                        {/* Collapsible technical table */}
                                        {items.length > 0 && (
                                            <TechnicalDetails itemCount={items.length}>
                                                <div className={items.length > 5 ? "max-h-[240px] overflow-y-auto" : undefined}>
                                                    <Table>
                                                        <TableHeader>
                                                            <TableRow className="bg-muted/40">
                                                                <TableHead className="w-8" />
                                                                <TableHead>{t("Domain · Organization")}</TableHead>
                                                                <TableHead>{t("Category")}</TableHead>
                                                                <TableHead>{t("Status")}</TableHead>
                                                            </TableRow>
                                                        </TableHeader>
                                                        <TableBody>
                                                            {items.map((t: TrackerDetail) => {
                                                                const isBlocked = isStoppedBeforeLoading(t.status)
                                                                return (
                                                                    <TableRow key={t.url} className={isBlocked ? "opacity-50" : ""}>
                                                                        <TableCell className="w-8">
                                                                            {isBlocked
                                                                                ? <XCircle className="h-4 w-4 text-muted-foreground" />
                                                                                : <AlertTriangle className={`h-4 w-4 ${getIndicatorTextColor('warning')}`} />
                                                                            }
                                                                        </TableCell>
                                                                        <TableCell>
                                                                            <div className="font-medium text-foreground">{t.domain}</div>
                                                                            <div className="text-xs text-muted-foreground">{t.organization || i18n.t("Unknown org")}</div>
                                                                        </TableCell>
                                                                        <TableCell>
                                                                            <StatusBadge tone={categoryTone(t.category)} className="capitalize">{t.category}</StatusBadge>
                                                                        </TableCell>
                                                                        <TableCell className={`font-medium ${isBlocked ? "text-muted-foreground line-through" : getIndicatorTextColor('warning')}`}>
                                                                            {isBlocked ? i18n.t("Stopped by browser") : i18n.t("Tracking you")}
                                                                        </TableCell>
                                                                    </TableRow>
                                                                )
                                                            })}
                                                        </TableBody>
                                                    </Table>
                                                </div>
                                            </TechnicalDetails>
                                        )}
                                    </div>
                                )
                            })() : trackingLegacy ? (
                                <div className="flex flex-col gap-1.5">
                                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm mb-1">
                                        <SummaryStat label={t("Total detected")} value={trackingLegacy.count || 0} highlight={(trackingLegacy.count || 0) > 0} />
                                    </div>
                                    {(trackingLegacy.count || 0) > 0 ? (
                                        <InsightRow icon={AlertTriangle} iconClass={getIndicatorTextColor('warning')}>
                                            <strong>{trackingLegacy.count} {pluralize(trackingLegacy.count, "tracker detected", "trackers detected")}</strong> {t("on this page — they may be collecting data about your visit")}</InsightRow>
                                    ) : (
                                        <InsightRow icon={CircleCheck} iconClass={getIndicatorTextColor('success')}>
                                            {t("No trackers found — this is good!")}</InsightRow>
                                    )}
                                </div>
                            ) : (
                                <InsightRow icon={CircleCheck} iconClass={getIndicatorTextColor('success')}>
                                    {t("No trackers found — this is good!")}</InsightRow>
                            )}
                        </div>

                        <Separator />

                        {/* ══════════════════════════════════════════════════════
                            COOKIES
                        ══════════════════════════════════════════════════════ */}
                        <div id="details-section-cookies" className={sectionClass('cookies')}>
                            <SectionTitle icon={DETECTOR_ICONS.cookies}>{t("Cookies")}</SectionTitle>
                            <SectionDescription>{t("Files sites store on your device. Some are needed; others track you for ads.")}</SectionDescription>

                            {enriched?.cookies ? (() => {
                                const { items, summary } = enriched.cookies
                                const activeItems = items.filter(c => !isStoppedBeforeLoading(c.status))
                                const blockedItems = items.filter(c => isStoppedBeforeLoading(c.status))

                                // Group active by category
                                const grouped: Record<string, CookieDetail[]> = {}
                                for (const c of activeItems) {
                                    const cat = c.category || 'unclassified'
                                    if (!grouped[cat]) grouped[cat] = []
                                    grouped[cat].push(c)
                                }

                                // Sort: marketing/advertising first (most invasive), necessary last
                                const ORDER = ['marketing', 'advertising', 'analytics', 'social', 'unclassified', 'functional', 'necessary']
                                const sortedGroups = Object.entries(grouped).sort(([a], [b]) =>
                                    (ORDER.indexOf(a) === -1 ? 99 : ORDER.indexOf(a)) - (ORDER.indexOf(b) === -1 ? 99 : ORDER.indexOf(b))
                                )

                                return (
                                    <div className="space-y-2">
                                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                                            <SummaryStat label={t("Total")} value={summary.total} />
                                            <SummaryStat label={t("Active")} value={summary.active} highlight={summary.active > 0} />
                                            <SummaryStat label={t("Stopped by browser")} value={stoppedCount(summary)} />
                                        </div>

                                        <div className="flex flex-col gap-1.5">
                                            {activeItems.length === 0 && blockedItems.length === 0 && (
                                                <InsightRow icon={CircleCheck} iconClass={getIndicatorTextColor('success')}>
                                                    {t("No cookies detected on this page")}</InsightRow>
                                            )}
                                            {sortedGroups.map(([cat, cookies]) => {
                                                const cfg = getCookieCategoryDescriptions(t)[cat] ?? { label: cat, description: t("have an unknown purpose"), iconClass: "text-muted-foreground", icon: Info }
                                                const IconComp = cfg.icon
                                                return (
                                                    <InsightRow key={cat} icon={IconComp} iconClass={cfg.iconClass}>
                                                        <strong>{cookies.length} × {cfg.label}</strong> — {cfg.description}
                                                    </InsightRow>
                                                )
                                            })}
                                            {blockedItems.length > 0 && (
                                                <InsightRow icon={XCircle} iconClass="text-muted-foreground" faded>
                                                    <strong>{blockedItems.length} × {pluralize(blockedItems.length, "cookie blocked", "cookies blocked")}</strong> — {t("prevented from being stored by your browser or an extension")}</InsightRow>
                                            )}
                                        </div>

                                        {/* Collapsible technical table */}
                                        {items.length > 0 && (
                                            <TechnicalDetails itemCount={items.length}>
                                                <div className={items.length > 5 ? "max-h-[240px] overflow-y-auto" : undefined}>
                                                    <Table>
                                                        <TableHeader>
                                                            <TableRow className="bg-muted/40">
                                                                <TableHead className="w-8" />
                                                                <TableHead>{t("Cookie · Domain")}</TableHead>
                                                                <TableHead>{t("Category")}</TableHead>
                                                                <TableHead>{t("Status")}</TableHead>
                                                            </TableRow>
                                                        </TableHeader>
                                                        <TableBody>
                                                            {items.map((c: CookieDetail) => {
                                                                const isBlocked = isStoppedBeforeLoading(c.status)
                                                                return (
                                                                    <TableRow key={`${c.domain}-${c.name}`} className={isBlocked ? "opacity-50" : ""}>
                                                                        <TableCell className="w-8">
                                                                            {isBlocked
                                                                                ? <XCircle className="h-4 w-4 text-muted-foreground" />
                                                                                : <CircleCheck className={`h-4 w-4 ${getIndicatorTextColor('success')}`} />
                                                                            }
                                                                        </TableCell>
                                                                        <TableCell>
                                                                            <div className="font-medium text-foreground flex items-center gap-1.5">
                                                                                {c.name}
                                                                                <TooltipProvider>
                                                                                    <Tooltip>
                                                                                        <TooltipTrigger asChild>
                                                                                            <Info className="h-3 w-3 text-muted-foreground shrink-0 cursor-help" />
                                                                                        </TooltipTrigger>
                                                                                        <TooltipContent side="right" className="flex flex-col gap-1 text-xs">
                                                                                            {c.httpOnly && <span className="flex items-center gap-1.5"><CircleCheck className={`h-3 w-3 ${getIndicatorTextColor('success')}`} /> {t("HttpOnly")}</span>}
                                                                                            {c.secure && <span className="flex items-center gap-1.5"><CircleCheck className={`h-3 w-3 ${getIndicatorTextColor('success')}`} /> {t("Secure")}</span>}
                                                                                            {c.isThirdParty && <span className="flex items-center gap-1.5"><AlertTriangle className={`h-3 w-3 ${getIndicatorTextColor('warning')}`} /> {t("Third Party")}</span>}
                                                                                            {!c.httpOnly && !c.secure && !c.isThirdParty && <span>{t("No special flags")}</span>}
                                                                                        </TooltipContent>
                                                                                    </Tooltip>
                                                                                </TooltipProvider>
                                                                            </div>
                                                                            <div className="text-xs text-muted-foreground">{c.domain}{c.organization ? ` · ${c.organization}` : ""}</div>
                                                                        </TableCell>
                                                                        <TableCell>
                                                                            <StatusBadge tone={categoryTone(c.category)} className="capitalize">{c.category}</StatusBadge>
                                                                        </TableCell>
                                                                        <TableCell className={`font-medium ${isBlocked ? "text-muted-foreground line-through" : getIndicatorTextColor('success')}`}>
                                                                            {isBlocked ? t("Stopped by browser") : t("Stored")}
                                                                        </TableCell>
                                                                    </TableRow>
                                                                )
                                                            })}
                                                        </TableBody>
                                                    </Table>
                                                </div>
                                            </TechnicalDetails>
                                        )}
                                    </div>
                                )
                            })() : cookiesLegacy ? (() => {
                                // Older visit rows store category keys; the current
                                // analysis stores summary counts (total/tracking/thirdParty).
                                const legacyShape = 'cross-site-tracker' in cookiesLegacy || 'analytics' in cookiesLegacy || 'first-party' in cookiesLegacy || 'third-party' in cookiesLegacy
                                const crossSite = legacyShape ? (cookiesLegacy['cross-site-tracker'] || 0) : (cookiesLegacy.tracking || 0)
                                const analytics = legacyShape
                                    ? (cookiesLegacy.analytics || 0) + (cookiesLegacy['third-party'] || 0)
                                    : (cookiesLegacy.thirdParty || 0)
                                const firstParty = legacyShape
                                    ? (cookiesLegacy['first-party'] || 0)
                                    : Math.max(0, (cookiesLegacy.total || 0) - crossSite - analytics)
                                return (
                                    <div className="flex flex-col gap-1.5">
                                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm mb-1">
                                            <SummaryStat label={t("Total")} value={crossSite + analytics + firstParty} />
                                        </div>
                                        {crossSite > 0 && (
                                            <InsightRow icon={AlertTriangle} iconClass={getIndicatorTextColor('error')}>
                                                <strong>{crossSite} {pluralize(crossSite, "cross-site tracking cookie", "cross-site tracking cookies")}</strong> {t("— follow you across the web to build an advertising profile")}</InsightRow>
                                        )}
                                        {analytics > 0 && (
                                            <InsightRow icon={BarChart} iconClass={getIndicatorTextColor('warning')}>
                                                <strong>{analytics} {pluralize(analytics, "analytics or third-party cookie", "analytics or third-party cookies")}</strong> {t("— track how you use this site and share data with other services")}</InsightRow>
                                        )}
                                        {firstParty > 0 && (
                                            <InsightRow icon={CircleCheck} iconClass={getIndicatorTextColor('success')}>
                                                <strong>{firstParty} {pluralize(firstParty, "first-party cookie", "first-party cookies")}</strong> {t("— set by this site only, no impact on your privacy score")}</InsightRow>
                                        )}
                                        {crossSite + analytics + firstParty === 0 && (
                                            <InsightRow icon={CircleCheck} iconClass={getIndicatorTextColor('success')}>
                                                {t("No cookies detected on this page")}</InsightRow>
                                        )}
                                    </div>
                                )
                            })() : (
                                <InsightRow icon={CircleCheck} iconClass={getIndicatorTextColor('success')}>
                                    {t("No cookies detected on this page.")}</InsightRow>
                            )}
                        </div>

                        <Separator />

                        {/* ══════════════════════════════════════════════════════
                            THIRD-PARTY CONNECTIONS (formerly Network Requests)
                        ══════════════════════════════════════════════════════ */}
                        <div id="details-section-network" className={sectionClass('network')}>
                            <SectionTitle icon={Network}>{t("Third-Party Connections")}</SectionTitle>
                            <SectionDescription>{t("Other companies and servers this page shared data with.")}</SectionDescription>

                            {hasNetwork ? (() => {
                                const { summary } = enriched!.networkRequests
                                const samesite = summary.total - summary.thirdParty
                                return (
                                    <div className="space-y-2">
                                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                                            <SummaryStat label={t("Total connections")} value={summary.total} />
                                            <SummaryStat label={t("Third-party")} value={summary.thirdParty} highlight={summary.thirdParty > 0} />
                                            <SummaryStat label={t("Trackers")} value={summary.trackerRequests} highlight={summary.trackerRequests > 0} />
                                            <SummaryStat label={t("Stopped by browser")} value={stoppedCount(summary)} />
                                        </div>

                                        <div className="flex flex-col gap-1.5">
                                            {summary.trackerRequests > 0 && (
                                                <InsightRow icon={AlertTriangle} iconClass={getIndicatorTextColor('error')}>
                                                    <strong>{summary.trackerRequests} × {pluralize(summary.trackerRequests, "tracker server", "tracker servers")}</strong> — {t("received data about your visit")}</InsightRow>
                                            )}
                                            {(summary.thirdParty - summary.trackerRequests) > 0 && (
                                                <InsightRow icon={Info} iconClass={getIndicatorTextColor('warning')}>
                                                    <strong>{summary.thirdParty - summary.trackerRequests} × {pluralize(summary.thirdParty - summary.trackerRequests, "third-party service", "third-party services")}</strong> — {t("contacted (CDNs, fonts, APIs, etc.)")}</InsightRow>
                                            )}
                                            {samesite > 0 && (
                                                <InsightRow icon={CircleCheck} iconClass={getIndicatorTextColor('success')}>
                                                    <strong>{samesite} × {pluralize(samesite, "connection", "connections")}</strong> — {t("to the site itself — normal page behaviour")}</InsightRow>
                                            )}
                                            {stoppedCount(summary) > 0 && (
                                                <InsightRow icon={XCircle} iconClass="text-muted-foreground" faded>
                                                    <strong>{stoppedCount(summary)} × {pluralize(stoppedCount(summary), "request stopped", "requests stopped")}</strong> — {t("by your browser or another extension, not TraceGuard")}</InsightRow>
                                            )}
                                            {summary.total === 0 && (
                                                <InsightRow icon={CircleCheck} iconClass={getIndicatorTextColor('success')}>
                                                    {t("No network activity recorded.")}</InsightRow>
                                            )}
                                        </div>

                                        {/* Collapsible technical table, tracker + 3rd party only */}
                                        {networkTableItems.length > 0 && (
                                            <TechnicalDetails itemCount={networkTableItems.length}>
                                                <div className={networkTableItems.length > 5 ? "max-h-[240px] overflow-y-auto" : undefined}>
                                                    <Table>
                                                        <TableHeader>
                                                            <TableRow className="bg-muted/40">
                                                                <TableHead className="w-8" />
                                                                <TableHead>{t("Domain · Organization")}</TableHead>
                                                                <TableHead>{t("Type")}</TableHead>
                                                                <TableHead>{t("Status")}</TableHead>
                                                            </TableRow>
                                                        </TableHeader>
                                                        <TableBody>
                                                            {networkTableItems.map((r: NetworkRequestDetail) => {
                                                                const isBlocked = isStoppedBeforeLoading(r.status)
                                                                const rowIcon = r.isTracker
                                                                    ? <AlertTriangle className={`h-4 w-4 ${getIndicatorTextColor('error')}`} />
                                                                    : isBlocked
                                                                        ? <XCircle className="h-4 w-4 text-muted-foreground" />
                                                                        : <Info className={`h-4 w-4 ${getIndicatorTextColor('warning')}`} />
                                                                const typeTone = r.isTracker ? "destructive" : "warning"
                                                                return (
                                                                    <TableRow key={r.url} className={isBlocked ? "opacity-50" : ""}>
                                                                        <TableCell className="w-8">{rowIcon}</TableCell>
                                                                        <TableCell>
                                                                            <div className="font-medium text-foreground">{r.domain}</div>
                                                                            <div className="text-xs text-muted-foreground">{r.organization || t("Unknown org")}</div>
                                                                        </TableCell>
                                                                        <TableCell>
                                                                            <StatusBadge tone={typeTone} className="capitalize">
                                                                                {r.resourceType}{r.isTracker ? ` · ${t("Tracker")}` : ` · ${t("Third Party")}`}
                                                                            </StatusBadge>
                                                                        </TableCell>
                                                                        <TableCell className={`font-medium ${isBlocked ? "text-muted-foreground line-through" : r.status === 'completed' ? getIndicatorTextColor('success') : getIndicatorTextColor('warning')}`}>
                                                                            {r.status === 'completed' ? "OK" : isBlocked ? t("Stopped by browser") : t("Failed")}
                                                                        </TableCell>
                                                                    </TableRow>
                                                                )
                                                            })}
                                                        </TableBody>
                                                    </Table>
                                                </div>
                                                {enriched!.networkRequests.summary.total > 50 && (
                                                    <p className="text-xs text-muted-foreground text-center px-4 py-2 border-t">
                                                        {t("Showing top 50 of")}{enriched!.networkRequests.summary.total} {t("requests (trackers & third-party first).")}</p>
                                                )}
                                            </TechnicalDetails>
                                        )}
                                    </div>
                                )
                            })() : (
                                <InsightRow icon={CircleCheck} iconClass={getIndicatorTextColor('success')}>
                                    {t("No network activity recorded.")}</InsightRow>
                            )}
                        </div>

                        <Separator />

                        {/* ══════════════════════════════════════════════════════
                            PERSONAL DATA FIELDS
                        ══════════════════════════════════════════════════════ */}
                        <div id="details-section-inputs" className={sectionClass('inputs')}>
                            <SectionTitle icon={DETECTOR_ICONS.inputs}>{t("Personal Data Fields")}</SectionTitle>
                            <SectionDescription>{t("Forms that ask for sensitive info like passwords, emails, or card numbers.")}</SectionDescription>

                            {inputsLegacy ? (() => {
                                const sensitiveCount = inputsLegacy.sensitive || 0
                                const types: string[] = inputsLegacy.types || []
                                const detectedCount = Math.max(types.length, inputsLegacy.total || 0, sensitiveCount)
                                return (
                                    <div className="space-y-2">
                                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                                            <SummaryStat label={t("Detected")} value={detectedCount} highlight={detectedCount > 0} />
                                        </div>
                                        <div className="flex flex-col gap-1.5">
                                            {detectedCount === 0 && (
                                                <InsightRow icon={CircleCheck} iconClass={getIndicatorTextColor('success')}>
                                                    {t("No personal data fields detected on this site.")}</InsightRow>
                                            )}
                                            {types.map((type: string) => {
                                                const typeLabels: Record<string, string> = {
                                                    password: t("password — your login credential"),
                                                    email: t("email address"),
                                                    tel: t("phone number"),
                                                    "credit-card": t("credit card number"),
                                                    "card-number": t("credit card number"),
                                                    ssn: t("social security number"),
                                                    dob: t("date of birth"),
                                                    address: t("physical address"),
                                                    username: t("username"),
                                                    name: t("name"),
                                                }
                                                const label = typeLabels[type.toLowerCase()] ?? type
                                                return (
                                                    <InsightRow key={type} icon={AlertTriangle} iconClass={getIndicatorTextColor('warning')}>
                                                        {t("This site asks for your")}{" "}<strong>{label}</strong>
                                                    </InsightRow>
                                                )
                                            })}
                                            {detectedCount > 0 && types.length === 0 && (
                                                <InsightRow icon={AlertTriangle} iconClass={getIndicatorTextColor('warning')}>
                                                    <strong>{detectedCount} {pluralize(detectedCount, "sensitive field", "sensitive fields")}</strong> {t("detected — this site collects personal information")}</InsightRow>
                                            )}
                                        </div>
                                    </div>
                                )
                            })() : (
                                <InsightRow icon={CircleCheck} iconClass={getIndicatorTextColor('success')}>
                                    {t("No personal data fields detected on this site.")}</InsightRow>
                            )}
                        </div>

                        <Separator />

                        {/* ══════════════════════════════════════════════════════
                            FINGERPRINTING
                        ══════════════════════════════════════════════════════ */}
                        <div id="details-section-fingerprinting" className={sectionClass('fingerprinting')}>
                            <SectionTitle icon={DETECTOR_ICONS.fingerprinting}>{t("Fingerprinting")}</SectionTitle>
                            <SectionDescription>{t("Techniques that identify your device without cookies, often invisibly.")}</SectionDescription>

                            {hasFingerprinting ? (() => {
                                const { items, summary } = enriched!.fingerprinting
                                return (
                                    <div className="space-y-2">
                                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm items-center">
                                            <SummaryStat label={t("Attempts")} value={summary.totalAttempts} highlight={summary.totalAttempts > 0} />
                                            <SummaryStat
                                                label={t("Risk")}
                                                value={summary.riskLevel === 'none' ? t("None") : (getFingerprintRiskLabels(t)[summary.riskLevel] ?? summary.riskLevel)}
                                                highlight={summary.riskLevel !== 'none'}
                                            />
                                        </div>

                                        <div className="flex flex-col gap-1.5">
                                            {items.map((f: FingerprintingDetail) => {
                                                const desc = getFingerprintDescriptions(t)[f.technique] ?? f.description
                                                const riskLabel = getFingerprintRiskLabels(t)[f.risk] ?? f.risk
                                                const iconClass = f.risk === 'high'
                                                    ? getIndicatorTextColor('error')
                                                    : f.risk === 'medium'
                                                        ? getIndicatorTextColor('warning')
                                                        : "text-muted-foreground"
                                                const org = f.organization ? ` (${f.organization})` : ""
                                                return (
                                                    <InsightRow key={f.technique} icon={AlertTriangle} iconClass={iconClass}>
                                                        <strong className="capitalize">{f.technique} {t("fingerprinting")}</strong>{org} — {desc}
                                                        {" "}<span className="text-muted-foreground text-xs">· {riskLabel}</span>
                                                    </InsightRow>
                                                )
                                            })}
                                        </div>

                                        {/* Collapsible technical table */}
                                        <TechnicalDetails itemCount={items.length}>
                                            <div className={items.length > 5 ? "max-h-[240px] overflow-y-auto" : undefined}>
                                                <Table>
                                                    <TableHeader>
                                                        <TableRow className="bg-muted/40">
                                                            <TableHead className="w-8" />
                                                            <TableHead>{t("Technique · Script Domain")}</TableHead>
                                                            <TableHead>{t("Risk")}</TableHead>
                                                            <TableHead>{t("Organization")}</TableHead>
                                                        </TableRow>
                                                    </TableHeader>
                                                    <TableBody>
                                                        {items.map((f: FingerprintingDetail) => {
                                                            const riskIcon = f.risk === 'high'
                                                                ? <AlertTriangle className={`h-4 w-4 ${getIndicatorTextColor('error')}`} />
                                                                : f.risk === 'medium'
                                                                    ? <AlertTriangle className={`h-4 w-4 ${getIndicatorTextColor('warning')}`} />
                                                                    : <Info className="h-4 w-4 text-muted-foreground" />
                                                            return (
                                                                <TableRow key={`${f.scriptDomain ?? ''}-${f.technique}`}>
                                                                    <TableCell className="w-8">{riskIcon}</TableCell>
                                                                    <TableCell>
                                                                        <div className="font-medium text-foreground capitalize">{f.technique}</div>
                                                                        <div className="text-xs text-muted-foreground">{f.scriptDomain || t("Unknown domain")}</div>
                                                                    </TableCell>
                                                                    <TableCell>
                                                                        <StatusBadge tone={riskTone(f.risk)} className="capitalize">{f.risk}</StatusBadge>
                                                                    </TableCell>
                                                                    <TableCell className="text-muted-foreground">{f.organization || t("Unknown org")}</TableCell>
                                                                </TableRow>
                                                            )
                                                        })}
                                                    </TableBody>
                                                </Table>
                                            </div>
                                        </TechnicalDetails>
                                    </div>
                                )
                            })() : (
                                <InsightRow icon={CircleCheck} iconClass={getIndicatorTextColor('success')}>
                                    {t("No fingerprinting scripts were detected on this page.")}</InsightRow>
                            )}
                        </div>

                        <Separator />

                        {/* ══════════════════════════════════════════════════════
                            REPUTATION
                        ══════════════════════════════════════════════════════ */}
                        <div id="details-section-reputation" className={sectionClass('reputation')}>
                            <SectionTitle icon={DETECTOR_ICONS.reputation}>{t("Reputation")}</SectionTitle>
                            <SectionDescription>{t("Whether security databases flag this site as unsafe or deceptive.")}</SectionDescription>

                            {reputationLegacy ? (() => {
                                const isClean = reputationLegacy.status === 'Clean'
                                const checks: string[] = reputationLegacy.checks ?? []
                                return (
                                    <div className="space-y-2">
                                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                                            <SummaryStat label={t("Status")} value={reputationLegacy.status || t("Unknown")} highlight={!isClean} />
                                            {checks.length === 0
                                                ? <SummaryStat label={t("Checked")} value={t("Local blacklist")} />
                                                : <SummaryStat label={t("Checks")} value={checks.length} />}
                                        </div>

                                        <div className="flex flex-col gap-1.5">
                                            {isClean ? (
                                                checks.length === 0 ? (
                                                    <InsightRow icon={CircleCheck} iconClass={getIndicatorTextColor('success')}>
                                                        {t("No safety warnings found for this site.")}
                                                    </InsightRow>
                                                ) : (
                                                    <InsightRow icon={CircleCheck} iconClass={getIndicatorTextColor('success')}>
                                                        {t("This site has a")}{" "}<strong>{t("clean reputation")}</strong> {t("— no safety warnings found in any database")}</InsightRow>
                                                )
                                            ) : (
                                                <InsightRow icon={AlertTriangle} iconClass={getIndicatorTextColor('error')}>
                                                    {t("This site has been flagged as")}{" "}<strong>{t("suspicious or unsafe")}</strong> {t("in one or more security databases")}</InsightRow>
                                            )}
                                        </div>

                                        {/* Collapsible technical table */}
                                        {checks.length > 0 && (
                                            <TechnicalDetails itemCount={checks.length}>
                                                <div className={checks.length > 5 ? "max-h-[240px] overflow-y-auto" : undefined}>
                                                    <Table>
                                                        <TableHeader>
                                                            <TableRow className="bg-muted/40">
                                                                <TableHead className="w-8" />
                                                                <TableHead>{t("Security Check")}</TableHead>
                                                                <TableHead>{t("Result")}</TableHead>
                                                            </TableRow>
                                                        </TableHeader>
                                                        <TableBody>
                                                            {checks.map((check: string) => (
                                                                <TableRow key={check}>
                                                                    <TableCell className="w-8">
                                                                        {isClean
                                                                            ? <CircleCheck className={`h-4 w-4 ${getIndicatorTextColor('success')}`} />
                                                                            : <AlertTriangle className={`h-4 w-4 ${getIndicatorTextColor('warning')}`} />
                                                                        }
                                                                    </TableCell>
                                                                    <TableCell className="font-medium text-foreground">{check}</TableCell>
                                                                    <TableCell className={`font-medium ${isClean ? getIndicatorTextColor('success') : getIndicatorTextColor('warning')}`}>
                                                                        {isClean ? t("Clean") : t("Suspicious")}
                                                                    </TableCell>
                                                                </TableRow>
                                                            ))}
                                                        </TableBody>
                                                    </Table>
                                                </div>
                                            </TechnicalDetails>
                                        )}
                                    </div>
                                )
                                                        })() : (
                                <InsightRow icon={CircleCheck} iconClass={getIndicatorTextColor('success')}>
                                    {t("No safety warnings found for this site.")}
                                </InsightRow>
                            )}

                            {siteData?.domainRegistration && (
                                <DomainRegistrationDetails
                                    registration={siteData.domainRegistration}
                                    breakdown={siteData.breakdown}
                                    secure={siteData.secure}
                                    safety={grades.safety}
                                />
                            )}
                            {!siteData?.domainRegistration && settings && settings.domainAgeLookup !== true && (
                                <p className="text-xs text-muted-foreground">
                                    {t("Domain age lookup is off. Turn it on in Settings to see registration facts.")}
                                </p>
                            )}
                        </div>

                        <Separator />

                        {/* ══════════════════════════════════════════════════════
                            PRIVACY POLICY (unchanged, already works well)
                        ══════════════════════════════════════════════════════ */}
                        <div id="details-section-policy" className={sectionClass('policy')}>
                            <SectionTitle icon={DETECTOR_ICONS.policy}>{t("Privacy Policy")}</SectionTitle>
                            <SectionDescription>
                                {policyLegacy?.source === 'local-model'
                                    ? t("How this site says it handles your data, read on this device.")
                                    : t("How this site says it handles your data, graded by community reviewers.")}
                            </SectionDescription>
                            {policyLegacy ? (
                                <div className="space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
                                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                                            <span>
                                                <span className="text-muted-foreground mr-1">{t("Grade:")}</span>
                                                <span className={getGradeTextColor(policyLegacy.grade)}>{policyLegacy.grade || t("N/A")}</span>
                                            </span>
                                            <SummaryStat
                                                label={t("Source")}
                                                value={policyLegacy.source === 'tosdr'
                                                    ? t('ToS;DR database')
                                                    : policyLegacy.source === 'local-model'
                                                        ? t('Generated on this device')
                                                        : t('Local detection')}
                                            />
                                            <SummaryStat label={t("Points")} value={policyLegacy.points?.length || 0} />
                                            {policyLegacy.serviceId
                                                && policyLegacy.source === 'tosdr'
                                                && (policyLegacy.grade || policyLegacy.points?.length > 0) ? (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => {
                                                        if (Number.isInteger(Number(policyLegacy.serviceId))) {
                                                            window.open(`https://tosdr.org/en/service/${policyLegacy.serviceId}`, '_blank');
                                                        }
                                                    }}
                                                >
                                                    <ExternalLink className="h-3 w-3 mr-1" />
                                                    {t("ToS;DR")}
                                                </Button>
                                            ) : null}
                                        </div>
                                        {policyLegacy.points && policyLegacy.points.length > 0 && (
                                            <Select value={policyFilter} onValueChange={(value) => setPolicyFilter(value as PolicyPointFilter)}>
                                                <SelectTrigger className="min-h-9 w-auto min-w-[140px] text-xs">
                                                    <SelectValue placeholder={t("Filter points")} />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="all" className="text-xs">{t("All Points")}</SelectItem>
                                                    <SelectItem value="blocker" className="text-xs">{t("Blockers")}</SelectItem>
                                                    <SelectItem value="bad" className="text-xs">{t("Bad Points")}</SelectItem>
                                                    <SelectItem value="neutral" className="text-xs">{t("Neutral")}</SelectItem>
                                                    <SelectItem value="good" className="text-xs">{t("Good Points")}</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        )}
                                    </div>

                                    {Number.isFinite(policyLegacy.capturedAt) && (
                                        <p className="text-xs text-muted-foreground">
                                            {t("Ratings data from {{date}}", { date: formatDisplayDate(policyLegacy.capturedAt, i18n.language) ?? "" })}
                                        </p>
                                    )}
                                    {policyLegacy.source === 'local-model' && localPolicyReport && (
                                        <p className="text-xs text-muted-foreground">
                                            {t('No ToS;DR rating. Generated on this device by {{model}}.', { model: localPolicyReport.model })}
                                        </p>
                                    )}

                                    {policyLegacy.points && policyLegacy.points.length > 0 && (() => {
                                        const filtered = filterPolicyPoints(policyLegacy.points, policyFilter)
                                            .sort((a: any, b: any) => {
                                                const order: Record<string, number> = { blocker: 1, bad: 2, neutral: 3, good: 4 }
                                                return (order[a.classification] || 5) - (order[b.classification] || 5)
                                            })
                                        return (
                                            <div className="rounded-md border overflow-hidden">
                                                <div className={filtered.length > 5 ? "max-h-[240px] overflow-y-auto" : undefined}>
                                                    <Table>
                                                        <TableHeader>
                                                            <TableRow className="bg-muted/40">
                                                                <TableHead className="w-10" />
                                                                <TableHead>{t("Classification Point")}</TableHead>
                                                            </TableRow>
                                                        </TableHeader>
                                                        <TableBody>
                                                            {filtered.map((p: any, idx: number) => {
                                                                let Icon = Info
                                                                let iconClass = "text-muted-foreground"
                                                                const classification = normalizePolicyPointClassification(p.classification)
                                                                if (classification === 'blocker') { Icon = XCircle; iconClass = getIndicatorTextColor('error') }
                                                                else if (classification === 'bad') { Icon = ThumbsDown; iconClass = getIndicatorTextColor('warning') }
                                                                else if (classification === 'good') { Icon = ThumbsUp; iconClass = getIndicatorTextColor('success') }
                                                                return (
                                                                    <TableRow key={p.title ?? idx}>
                                                                        <TableCell className="w-10">
                                                                            <Icon className={`h-4 w-4 ${iconClass}`} />
                                                                        </TableCell>
                                                                        <TableCell className="font-medium text-foreground">{p.title}</TableCell>
                                                                    </TableRow>
                                                                )
                                                            })}
                                                        </TableBody>
                                                    </Table>
                                                </div>
                                            </div>
                                        )
                                    })()}

                                    {policyLegacy.documents && policyLegacy.documents.length > 0 && (
                                        <div className="mt-2 space-y-2">
                                            <h4 className="text-sm font-semibold">{t("Documents")}</h4>
                                            <div className="flex flex-wrap gap-2">
                                                {policyLegacy.documents.map((doc: any, idx: number) => {
                                                    const safeUrl = sanitizeURL(doc?.url);
                                                    if (!safeUrl) return null;
                                                    return (
                                                        <a key={doc?.url ?? idx} href={safeUrl} target="_blank" rel="noopener noreferrer">
                                                            <StatusBadge tone="neutral" className="cursor-pointer hover:bg-muted/70">
                                                                {doc.name}
                                                            </StatusBadge>
                                                        </a>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <InsightRow icon={Info} iconClass="text-muted-foreground">
                                    {t("No privacy policy found. This counts against the site's score.")}</InsightRow>
                            )}
                        </div>

                        <Separator />

                        {/* ══════════════════════════════════════════════════════
                            CONNECTION SECURITY (formerly Security Headers)
                        ══════════════════════════════════════════════════════ */}
                        <div id="details-section-headers" className={sectionClass('headers')}>
                            <SectionTitle icon={Server}>{t("Connection Security")}</SectionTitle>
                            <SectionDescription>{t("Protections this site uses against eavesdropping and tampering.")}</SectionDescription>

                            {hasHeaders ? (() => {
                                const { items, summary } = enriched!.headers
                                const presentItems = items.filter(h => h.present)
                                const missingItems = items.filter(h => !h.present)
                                return (
                                    <div className="space-y-2">
                                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                                            <span className="font-medium">
                                                <span className="text-muted-foreground mr-1">{t("Grade:")}</span>
                                                <span className={`font-semibold ${getGradeTextColor(summary.grade)}`}>{summary.grade}</span>
                                            </span>
                                            <SummaryStat label={t("Present")} value={`${summary.present}/${summary.present + summary.missing}`} />
                                        </div>

                                        <div className="flex flex-col gap-1.5">
                                            {/* Missing headers first (most actionable) */}
                                            {missingItems.map((h: HeaderAnalysisDetail, idx: number) => (
                                                <InsightRow key={`miss-${idx}`} icon={XCircle} iconClass={getIndicatorTextColor('error')}>
                                                    <strong>{getHeaderFriendlyName(t, h.header, h.explanation).split(' — ')[0]}</strong>
                                                    {h.explanation.includes(' — ') || getHeaderFriendlyName(t, h.header, h.explanation).includes(' — ')
                                                        ? ` — ${getHeaderFriendlyName(t, h.header, h.explanation).split(' — ').slice(1).join(' — ')} `
                                                        : " "
                                                    }
                                                    <span className="text-muted-foreground text-xs">{t("· missing")}</span>
                                                </InsightRow>
                                            ))}
                                            {/* Present headers */}
                                            {presentItems.map((h: HeaderAnalysisDetail, idx: number) => (
                                                <InsightRow key={`pres-${idx}`} icon={CircleCheck} iconClass={getIndicatorTextColor('success')}>
                                                    <strong>{getHeaderFriendlyName(t, h.header, h.explanation).split(' — ')[0]}</strong>
                                                    {getHeaderFriendlyName(t, h.header, h.explanation).includes(' — ')
                                                        ? ` — ${getHeaderFriendlyName(t, h.header, h.explanation).split(' — ').slice(1).join(' — ')} `
                                                        : " "
                                                    }
                                                    <span className="text-muted-foreground text-xs">{t("· active")}</span>
                                                </InsightRow>
                                            ))}
                                        </div>

                                        {/* Collapsible technical table */}
                                        <TooltipProvider>
                                            <TechnicalDetails itemCount={items.length}>
                                                <div className={items.length > 5 ? "max-h-[240px] overflow-y-auto" : undefined}>
                                                    <Table>
                                                        <TableHeader>
                                                            <TableRow className="bg-muted/40">
                                                                <TableHead className="w-8" />
                                                                <TableHead>{t("Header")}</TableHead>
                                                                <TableHead>{t("Rating")}</TableHead>
                                                                <TableHead>{t("Status")}</TableHead>
                                                                <TableHead className="w-8" />
                                                            </TableRow>
                                                        </TableHeader>
                                                        <TableBody>
                                                            {items.map((h: HeaderAnalysisDetail) => {
                                                                return (
                                                                    <TableRow key={h.header}>
                                                                        <TableCell className="w-8">
                                                                            {h.present
                                                                                ? <CircleCheck className={`h-4 w-4 ${getIndicatorTextColor('success')}`} />
                                                                                : <XCircle className={`h-4 w-4 ${getIndicatorTextColor('error')}`} />
                                                                            }
                                                                        </TableCell>
                                                                        <TableCell className="font-medium text-foreground">{h.header}</TableCell>
                                                                        <TableCell>
                                                                            <StatusBadge tone={headerRatingTone(h.rating)} className="capitalize">{h.rating}</StatusBadge>
                                                                        </TableCell>
                                                                        <TableCell className={`font-medium ${h.present ? getIndicatorTextColor('success') : getIndicatorTextColor('error')}`}>
                                                                            {h.present ? t("Present") : t("Missing")}
                                                                        </TableCell>
                                                                        <TableCell>
                                                                            <Tooltip>
                                                                                <TooltipTrigger asChild>
                                                                                    <Button
                                                                                        variant="ghost"
                                                                                        size="icon"
                                                                                        className="h-6 w-6 text-muted-foreground"
                                                                                        aria-label={t("More information")}
                                                                                        title={t("More information")}
                                                                                    >
                                                                                        <Info className="h-3.5 w-3.5" aria-hidden="true" />
                                                                                    </Button>
                                                                                </TooltipTrigger>
                                                                                <TooltipContent side="left" className="max-w-[260px]">
                                                                                    <p className="text-xs">{h.explanation}</p>
                                                                                    {h.recommendation && (
                                                                                        <p className="mt-1 text-xs text-muted-foreground">
                                                                                            {h.recommendation}
                                                                                        </p>
                                                                                    )}
                                                                                </TooltipContent>
                                                                            </Tooltip>
                                                                        </TableCell>
                                                                    </TableRow>
                                                                )
                                                            })}
                                                        </TableBody>
                                                    </Table>
                                                </div>
                                            </TechnicalDetails>
                                        </TooltipProvider>
                                    </div>
                                )
                            })() : (
                                <InsightRow icon={Info} iconClass="text-muted-foreground">
                                    {t("Couldn't check this site's connection security.")}</InsightRow>
                            )}
                        </div>

                        {/* Bottom padding */}
                        <div className="h-4" />
                    </div>
                </ScrollArea>
            </SheetContent>
        </Sheet>
    )
}
