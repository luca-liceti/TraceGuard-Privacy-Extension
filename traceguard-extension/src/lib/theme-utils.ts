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
