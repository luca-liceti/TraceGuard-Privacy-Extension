import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react"
import { useTranslation } from "react-i18next"

import { getSafetyConfig, getSafetyLevel } from "@/lib/risk-utils"
import { safetyTone, StatusBadge } from "@/components/traceguard/status-badge"
import { cn } from "@/lib/utils"

/**
 * Small presentation pieces shared by the site tables on Your Footprint and
 * Rankings & Stats: the score pill, the sortable column header, its aria-sort
 * value, and the short date used in table cells. Keeping one owner means the
 * two tables cannot drift on score colors or sort behavior.
 */

/** Score pill. Renders "No score" when a site is outside the recent cache. */
export function ScoreBadge({ wss }: { wss: number | null }) {
    const { t } = useTranslation()

    if (wss === null) {
        return (
            <span
                className="whitespace-nowrap text-xs text-muted-foreground"
                title={t("This site is not in your recent site cache, so there is no score.")}
            >
                {t("No score")}
            </span>
        )
    }

    const config = getSafetyConfig(wss)
    return (
        <StatusBadge
            tone={safetyTone(getSafetyLevel(wss))}
            title={t("Site score {{score}} of 100 ({{label}})", { score: wss, label: t(config.label) })}
            className="min-w-7 justify-center px-2 font-semibold tabular-nums"
        >
            {wss}
        </StatusBadge>
    )
}

/**
 * Clickable domain that opens the shared site details panel.
 *
 * One owner keeps every domain control on Your Footprint and Rankings & Stats
 * on the same accessible label, title, focus ring, and hover style. `text`
 * matches a table cell trigger; `chip` matches the compact links under a
 * company or tracker row.
 */
export function SiteLink({
    domain,
    onOpen,
    variant = "text",
    className,
    stopPropagation = false,
}: {
    domain: string
    onOpen: (domain: string) => void
    variant?: "text" | "chip"
    className?: string
    stopPropagation?: boolean
}) {
    const { t } = useTranslation()
    const label = `${t("View details")}: ${domain}`
    return (
        <button
            type="button"
            onClick={(event) => {
                if (stopPropagation) event.stopPropagation()
                onOpen(domain)
            }}
            onKeyDown={(event) => {
                if (stopPropagation) event.stopPropagation()
            }}
            title={label}
            aria-label={label}
            className={cn(
                "rounded-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                variant === "text"
                    ? "block max-w-full truncate text-left text-sm font-medium hover:underline"
                    : "border border-border bg-background px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                className
            )}
        >
            {domain}
        </button>
    )
}

export interface TableSortState<K extends string> {
    key: K
    dir: "asc" | "desc"
}

/** aria-sort value for a sortable column, matching a { key, dir } sort state. */
export function ariaSort<K extends string>(
    sort: TableSortState<K>,
    key: K
): "ascending" | "descending" | "none" {
    if (sort.key !== key) return "none"
    return sort.dir === "asc" ? "ascending" : "descending"
}

/** Sortable column header button. The label names the column; the icon shows direction. */
export function SortHeader<K extends string>({
    label,
    sortKey,
    sort,
    onSort,
}: {
    label: string
    sortKey: K
    sort: TableSortState<K>
    onSort: (key: K) => void
}) {
    const active = sort.key === sortKey
    const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown
    return (
        <button
            type="button"
            onClick={() => onSort(sortKey)}
            className={cn(
                "-ml-1 inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1 py-0.5 text-xs font-medium transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                active ? "text-foreground" : "text-muted-foreground"
            )}
        >
            {label}
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
    )
}

/** Locale-aware short date for a timestamp, or null when there is no valid date. */
export function formatDisplayDate(ts: number | null, language?: string): string | null {
    // A null or non-finite timestamp has no date to show. `toLocaleDateString`
    // returns the string "Invalid Date" instead of throwing, so this guard is
    // what keeps that text out of the UI. No catch is needed, and a silent one
    // would have hidden a bad timestamp rather than showing nothing.
    if (ts === null || !Number.isFinite(ts)) return null
    return new Date(ts).toLocaleDateString(language || undefined, { year: "numeric", month: "short", day: "numeric" })
}

/** Locale-aware date and time for a timestamp, following the selected language. */
export function formatDateTime(ts: number, language?: string): string {
    return new Date(ts).toLocaleString(language || undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
    })
}
