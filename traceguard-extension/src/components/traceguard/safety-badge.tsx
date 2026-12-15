import { useTranslation } from "react-i18next"

import { Badge } from "@/components/ui/badge"
import { getSafetyLabel, getSafetyLevel } from "@/lib/risk-utils"
import { cn } from "@/lib/utils"

/** Badge colors for a safety level, using the contrast-checked theme tokens. */
function safetyBadgeClass(score: number): string {
    switch (getSafetyLevel(score)) {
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
 * One safety score, as a badge.
 *
 * The badge shows the band word only. The number goes in the tooltip, so the
 * same fact is never printed twice ("85 Good") and the badge stays narrow in a
 * table. Every dashboard table uses this component, so the rule cannot drift
 * from one page to the next.
 */
export function SafetyBadge({ score, className }: { score: number; className?: string }) {
    const { t } = useTranslation()

    return (
        <Badge
            variant="outline"
            title={`${t("Safety score")}: ${score}/100`}
            className={cn("px-2 py-0.5 text-xs font-medium shadow-none", safetyBadgeClass(score), className)}
        >
            {t(getSafetyLabel(getSafetyLevel(score)))}
        </Badge>
    )
}
