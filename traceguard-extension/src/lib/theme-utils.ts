import { SAFETY_CONFIGS } from "@/lib/risk-utils"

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
 * Standardized badge styles for risk levels
 */
export function getRiskLevelBadge(riskLevel: string | undefined | null): { variant: "outline" | "secondary", extra: string } {
    switch (riskLevel?.toLowerCase()) {
        case "high":   return { variant: "outline", extra: "border-destructive/40 bg-destructive/10 text-destructive-text" }
        case "medium": return { variant: "outline", extra: "border-warning/40 bg-warning/10 text-warning-text" }
        case "low":    return { variant: "outline", extra: "border-success/40 bg-success/10 text-success-text" }
        default:       return { variant: "outline", extra: "border-success/40 bg-success/10 text-success-text" }
    }
}

/**
 * Standardized colors for status indicators/icons
 */
export function getIndicatorTextColor(type: 'success' | 'warning' | 'error'): string {
    switch (type) {
        case 'success': return "text-success-text"
        case 'warning': return "text-warning-text"
        case 'error': return "text-destructive-text"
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
            return { variant: "outline", extra: "border-destructive/40 bg-destructive/10 text-destructive-text" }
        case "analytics":
            return { variant: "outline", extra: "border-warning/40 bg-warning/10 text-warning-text" }
        case "social":
            return { variant: "outline", extra: "border-success/40 bg-success/10 text-success-text" }
        case "functional":
        case "necessary":
        case "content":
        case "cdn":
            return { variant: "outline", extra: "border-success/40 bg-success/10 text-success-text" }
        case "fingerprinting":
        case "cryptomining":
            return { variant: "outline", extra: "border-destructive/40 bg-destructive/10 text-destructive-text" }
        default:
            return { variant: "secondary", extra: "" }
    }
}

/**
 * Standardized badge styles for header rating
 */
export function getHeaderRatingBadge(rating: string | undefined | null): { variant: "outline" | "secondary", extra: string } {
    switch (rating?.toLowerCase()) {
        case "good":    return { variant: "outline", extra: "border-success/40 bg-success/10 text-success-text" }
        case "fair":    return { variant: "outline", extra: "border-warning/40 bg-warning/10 text-warning-text" }
        case "poor":    return { variant: "outline", extra: "border-alert/40 bg-alert/10 text-alert-text" }
        case "missing": return { variant: "outline", extra: "border-destructive/40 bg-destructive/10 text-destructive-text" }
        default:        return { variant: "secondary", extra: "" }
    }
}

