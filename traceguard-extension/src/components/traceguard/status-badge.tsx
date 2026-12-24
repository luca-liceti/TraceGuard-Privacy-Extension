import type { ComponentType, ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Badge } from "@/components/ui/badge"
import { getSafetyLabel } from "@/lib/risk-utils"
import { getStatusBadgeClass, type StatusTone } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"

type BadgeIcon = ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>

/**
 * One pill style for every semantic status label in the extension.
 *
 * The shared Badge primitive owns the size, shape, and text size. This wrapper
 * owns the semantic color pair so a warning badge reads the same on every page.
 */
export function StatusBadge({
    tone = "neutral",
    icon: Icon,
    children,
    className,
    title,
}: {
    tone?: StatusTone
    icon?: BadgeIcon
    children: ReactNode
    className?: string
    title?: string
}) {
    return (
        <Badge
            variant="outline"
            title={title}
            className={cn(getStatusBadgeClass(tone), className)}
        >
            {Icon && <Icon className="h-3 w-3" aria-hidden="true" />}
            {children}
        </Badge>
    )
}

/** Maps a safety level name, in any casing, to the shared semantic tone. */
export function safetyTone(level: string | null | undefined): StatusTone {
    switch (level?.toLowerCase()) {
        case "excellent":
        case "good":
            return "success"
        case "fair":
            return "warning"
        case "poor":
            return "alert"
        case "critical":
            return "destructive"
        default:
            return "neutral"
    }
}

/** Maps a tracker category to the shared semantic tone. */
export function categoryTone(category: string | null | undefined): StatusTone {
    switch (category?.toLowerCase()) {
        case "marketing":
        case "advertising":
        case "fingerprinting":
        case "cryptomining":
            return "destructive"
        case "analytics":
            return "warning"
        case "social":
        case "functional":
        case "necessary":
        case "content":
        case "cdn":
            return "success"
        default:
            return "neutral"
    }
}

/** Maps a fingerprinting risk level to the shared semantic tone. */
export function riskTone(risk: string | null | undefined): StatusTone {
    switch (risk?.toLowerCase()) {
        case "high":
            return "destructive"
        case "medium":
            return "warning"
        case "low":
        default:
            return "success"
    }
}

/** Maps a header analysis rating to the shared semantic tone. */
export function headerRatingTone(rating: string | null | undefined): StatusTone {
    switch (rating?.toLowerCase()) {
        case "good":
            return "success"
        case "fair":
            return "warning"
        case "poor":
            return "alert"
        case "missing":
            return "destructive"
        default:
            return "neutral"
    }
}

/** Safety level pill, used wherever a site's band is named. */
export function SafetyLevelBadge({
    level,
    label,
    className,
}: {
    level: string | null | undefined
    label?: ReactNode
    className?: string
}) {
    const { t } = useTranslation()
    return (
        <StatusBadge tone={safetyTone(level)} className={className}>
            {label ?? t(getSafetyLabel(level))}
        </StatusBadge>
    )
}
