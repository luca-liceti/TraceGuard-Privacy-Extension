import { SAFETY_CONFIGS, TONE_BADGE, TONE_TEXT } from "@/lib/risk-utils"

export type StatusTone = keyof typeof TONE_BADGE

/** Outlined badge classes for a semantic tone. */
export function getStatusBadgeClass(tone: StatusTone): string {
    return TONE_BADGE[tone]
}

/**
 * Standardized color mappings for letter grades (A-F)
 * Palette: A=success, B=success, C=warning, D=alert, E/F=destructive
 */
export function getGradeTextColor(grade: string | undefined | null): string {
    switch (grade?.toUpperCase()) {
        case "A": return `${SAFETY_CONFIGS.excellent.color} font-bold`
        case "B": return `${SAFETY_CONFIGS.good.color} font-bold`
        case "C": return `${SAFETY_CONFIGS.fair.color} font-bold`
        case "D": return `${SAFETY_CONFIGS.poor.color} font-bold`
        case "E":
        case "F": return `${SAFETY_CONFIGS.critical.color} font-bold`
        default: return "text-muted-foreground font-bold"
    }
}

/**
 * Standardized text colors for safety levels
 */
export function getSafetyTextColor(level: string | undefined | null): string {
    switch (level?.toLowerCase()) {
        case "excellent": return SAFETY_CONFIGS.excellent.color
        case "good":      return SAFETY_CONFIGS.good.color
        case "fair":      return SAFETY_CONFIGS.fair.color
        case "poor":      return SAFETY_CONFIGS.poor.color
        case "critical":  return SAFETY_CONFIGS.critical.color
        default: return "text-muted-foreground"
    }
}

/**
 * Standardized background styles for safety levels
 */
export function getSafetyBgColor(level: string | undefined | null): string {
    switch (level?.toLowerCase()) {
        case "excellent": return "bg-success/15 border-success/30"
        case "good":      return "bg-success/15 border-success/30"
        case "fair":      return "bg-warning/15 border-warning/30"
        case "poor":      return "bg-alert/15 border-alert/30"
        case "critical":  return "bg-destructive/15 border-destructive/30"
        default: return "bg-muted/25 border-muted-foreground/20"
    }
}

/**
 * Solid fill for score bars and dots. Uses the theme tokens so both themes
 * switch together.
 */
export function getSafetyBarColor(level: string | undefined | null): string {
    switch (level?.toLowerCase()) {
        case "excellent":
        case "good":      return "bg-success"
        case "fair":      return "bg-warning"
        case "poor":      return "bg-alert"
        case "critical":  return "bg-destructive"
        default: return "bg-muted-foreground"
    }
}

/**
 * Standardized badge styles for risk levels
 */
export function getRiskLevelBadge(riskLevel: string | undefined | null): { variant: "outline" | "secondary", extra: string } {
    switch (riskLevel?.toLowerCase()) {
        case "high":   return { variant: "outline", extra: getStatusBadgeClass("destructive") }
        case "medium": return { variant: "outline", extra: getStatusBadgeClass("warning") }
        case "low":    return { variant: "outline", extra: getStatusBadgeClass("success") }
        default:       return { variant: "outline", extra: getStatusBadgeClass("success") }
    }
}

/**
 * Standardized colors for status indicators/icons
 */
export function getIndicatorTextColor(type: 'success' | 'warning' | 'error'): string {
    switch (type) {
        case 'success': return TONE_TEXT.success
        case 'warning': return TONE_TEXT.warning
        case 'error': return TONE_TEXT.destructive
        default: return "text-muted-foreground"
    }
}

/**
 * Standardized badge styles for category tags
 */
export function getCategoryBadge(category: string | undefined | null): { variant: "outline" | "secondary", extra: string } {
    switch (category?.toLowerCase()) {
        case "marketing":
        case "advertising":
            return { variant: "outline", extra: getStatusBadgeClass("destructive") }
        case "analytics":
            return { variant: "outline", extra: getStatusBadgeClass("warning") }
        case "social":
            return { variant: "outline", extra: getStatusBadgeClass("success") }
        case "functional":
        case "necessary":
        case "content":
        case "cdn":
            return { variant: "outline", extra: getStatusBadgeClass("success") }
        case "fingerprinting":
        case "cryptomining":
            return { variant: "outline", extra: getStatusBadgeClass("destructive") }
        default:
            return { variant: "secondary", extra: "" }
    }
}

/**
 * Standardized badge styles for header rating
 */
export function getHeaderRatingBadge(rating: string | undefined | null): { variant: "outline" | "secondary", extra: string } {
    switch (rating?.toLowerCase()) {
        case "good":    return { variant: "outline", extra: getStatusBadgeClass("success") }
        case "fair":    return { variant: "outline", extra: getStatusBadgeClass("warning") }
        case "poor":    return { variant: "outline", extra: getStatusBadgeClass("alert") }
        case "missing": return { variant: "outline", extra: getStatusBadgeClass("destructive") }
        default:        return { variant: "secondary", extra: "" }
    }
}
