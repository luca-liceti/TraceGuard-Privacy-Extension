import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react"
import { useTranslation } from "react-i18next"

import { getSafetyConfig } from "@/lib/risk-utils"
import { cn } from "@/lib/utils"

/**
 * Small presentation pieces shared by the site tables on Your Footprint and
 * Rankings & Stats: the score pill, the sortable column header, its aria-sort
 * value, and the short date used in table cells. Keeping one owner means the
 * two tables cannot drift on score colors or sort behavior.
 */

// Text colors for score badges. Light theme uses a darker shade of each
// semantic color so the number stays readable on the tinted background;
// dark theme keeps the theme tokens.
const SCORE_TEXT_COLORS: Record<string, string> = {
    excellent: "text-emerald-700 dark:text-success",
    good: "text-emerald-700 dark:text-success",
    fair: "text-amber-700 dark:text-warning",
    poor: "text-orange-700 dark:text-alert",
    critical: "text-red-700 dark:text-destructive",
}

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
        <span
            title={t("Site score {{score}} of 100 ({{label}})", { score: wss, label: t(config.label) })}
            className={cn(
                "inline-flex min-w-9 items-center justify-center rounded-md px-1.5 py-0.5 text-sm font-semibold tabular-nums",
                config.bgColor,
                SCORE_TEXT_COLORS[config.level] ?? config.color
            )}
        >
            {wss}
        </span>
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
                "-ml-1 inline-flex items-center gap-1 rounded-sm px-1 py-0.5 text-xs font-medium transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                active ? "text-foreground" : "text-muted-foreground"
            )}
        >
            {label}
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
    )
}

/** Locale-aware short date for a timestamp, or null when there is no valid date. */
export function formatDisplayDate(ts: number | null): string | null {
    // A null or non-finite timestamp has no date to show. `toLocaleDateString`
    // returns the string "Invalid Date" instead of throwing, so this guard is
    // what keeps that text out of the UI. No catch is needed, and a silent one
    // would have hidden a bad timestamp rather than showing nothing.
    if (ts === null || !Number.isFinite(ts)) return null
    return new Date(ts).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
}
