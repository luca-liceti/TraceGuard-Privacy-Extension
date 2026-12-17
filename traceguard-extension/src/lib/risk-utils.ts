/**
 * =============================================================================
 * SAFETY UTILITIES - Unified Score and Safety Evaluation Functions
 * =============================================================================
 * 
 * WHAT THIS FILE DOES:
 * This file provides a SINGLE SOURCE OF TRUTH for how we evaluate and display
 * safety scores throughout the TraceGuard dashboard. Before this file existed,
 * each page had its own slightly different version of these functions!
 * 
 * SCORING TERMINOLOGY (STANDARDIZED):
 * - WSS (Website Safety Score): 0-100 where HIGHER = SAFER (PRIMARY METRIC)
 * - UPS (User Privacy Score): 0-100 where HIGHER = BETTER privacy habits
 * 
 * NOTE: WRS (Website Risk Score) is DEPRECATED. Use WSS exclusively.
 * 
 * STANDARDIZED WSS THRESHOLDS (higher = safer):
 * - Excellent: 80-100 - Very safe, trustworthy site
 * - Good:      60-79  - Generally safe
 * - Fair:      40-59  - Some concerns, be cautious
 * - Poor:      20-39  - Significant risks
 * - Critical:  0-19   - Major security concerns, avoid PII
 * 
 * For UPS (higher = better):
 * - Excellent: 90-100
 * - Good:      70-89
 * - Fair:      50-69
 * - Poor:      30-49
 * - Critical:  0-29
 * =============================================================================
 */

// =============================================================================
// TYPE DEFINITIONS
// =============================================================================

/**
 * Safety levels for WSS-based evaluations (higher = safer)
 */
export type SafetyLevel = 'excellent' | 'good' | 'fair' | 'poor' | 'critical';

/**
 * Status levels for UPS/positive scores (higher = better)
 */
export type ScoreStatus = 'excellent' | 'good' | 'fair' | 'poor' | 'critical';

/**
 * Configuration for a safety level including colors and labels
 */
export interface SafetyConfig {
    level: SafetyLevel;
    label: string;
    description: string;
    color: string;      // Text color class
    bgColor: string;    // Background color class
    borderColor: string; // Border color class
}

/**
 * Configuration for a score status (for positive scores like UPS)
 */
export interface StatusConfig {
    status: ScoreStatus;
    label: string;
    description: string;
    color: string;
    bgColor: string;
}


// =============================================================================
// SEMANTIC TONE COLORS
// One owner for the readable light and dark tone classes used by badges,
// indicators, and the safety/status configs below.
// =============================================================================

export const TONE_TEXT = {
    success: 'text-emerald-700 dark:text-success',
    warning: 'text-amber-700 dark:text-warning',
    alert: 'text-orange-700 dark:text-alert',
    destructive: 'text-red-700 dark:text-destructive',
} as const;

export const TONE_BADGE = {
    success: 'border-success/40 bg-success/10 ' + TONE_TEXT.success,
    warning: 'border-warning/40 bg-warning/10 ' + TONE_TEXT.warning,
    alert: 'border-alert/40 bg-alert/10 ' + TONE_TEXT.alert,
    destructive: 'border-destructive/40 bg-destructive/10 ' + TONE_TEXT.destructive,
    neutral: 'border-border bg-muted/50 text-muted-foreground',
} as const;

// =============================================================================
// SAFETY LEVEL CONFIGURATIONS
// Used for WSS (higher = safer)
// =============================================================================

export const SAFETY_CONFIGS: Record<SafetyLevel, SafetyConfig> = {
    excellent: {
        level: 'excellent',
        label: 'Excellent',
        description: 'Very safe and trustworthy site',
        color: TONE_TEXT.success,
        bgColor: 'bg-success/15',
        borderColor: 'border-success/30',
    },
    good: {
        level: 'good',
        label: 'Good',
        description: 'Generally safe browsing',
        color: TONE_TEXT.success,
        bgColor: 'bg-success/15',
        borderColor: 'border-success/30',
    },
    fair: {
        level: 'fair',
        label: 'Fair',
        description: 'Some concerns found - be cautious',
        color: TONE_TEXT.warning,
        bgColor: 'bg-warning/15',
        borderColor: 'border-warning/30',
    },
    poor: {
        level: 'poor',
        label: 'Poor',
        description: 'Significant risks detected - proceed with caution',
        color: TONE_TEXT.alert,
        bgColor: 'bg-alert/15',
        borderColor: 'border-alert/30',
    },
    critical: {
        level: 'critical',
        label: 'Critical',
        description: 'Major security concerns - avoid entering personal information',
        color: TONE_TEXT.destructive,
        bgColor: 'bg-destructive/15',
        borderColor: 'border-destructive/30',
    },
};

// =============================================================================
// SCORE STATUS CONFIGURATIONS
// Used for UPS and similar "higher = better" scores
// =============================================================================

export const STATUS_CONFIGS: Record<ScoreStatus, StatusConfig> = {
    excellent: {
        status: 'excellent',
        label: 'Excellent',
        description: 'Your browsing habits are excellent!',
        color: TONE_TEXT.success,
        bgColor: 'bg-success/10',
    },
    good: {
        status: 'good',
        label: 'Good',
        description: 'Good privacy practices, keep it up!',
        color: TONE_TEXT.success,
        bgColor: 'bg-success/10',
    },
    fair: {
        status: 'fair',
        label: 'Fair',
        description: 'Room for improvement in privacy.',
        color: TONE_TEXT.warning,
        bgColor: 'bg-warning/10',
    },
    poor: {
        status: 'poor',
        label: 'Poor',
        description: 'Consider reviewing your browsing habits.',
        color: TONE_TEXT.alert,
        bgColor: 'bg-alert/10',
    },
    critical: {
        status: 'critical',
        label: 'Critical',
        description: 'Immediate attention recommended.',
        color: TONE_TEXT.destructive,
        bgColor: 'bg-destructive/10',
    },
};

// =============================================================================
// WSS EVALUATION FUNCTIONS (Website Safety Score - higher = safer)
// =============================================================================

/**
 * Get the safety level for a WSS score.
 * WSS ranges from 0-100 where higher = safer.
 * 
 * @param wss - Website Safety Score (0-100)
 * @returns The safety level key
 */
export function getSafetyLevel(wss: number): SafetyLevel {
    if (wss >= 80) return 'excellent';
    if (wss >= 60) return 'good';
    if (wss >= 40) return 'fair';
    if (wss >= 20) return 'poor';
    return 'critical';
}

/**
 * Get the full safety configuration for a WSS score.
 * This includes label, colors, and description.
 * 
 * @param wss - Website Safety Score (0-100)
 * @returns Complete safety configuration object
 */
export function getSafetyConfig(wss: number): SafetyConfig {
    return SAFETY_CONFIGS[getSafetyLevel(wss)];
}

/**
 * Display label for a safety level, whatever casing the caller passes.
 *
 * `getSafetyLevel()` returns lowercase keys ('excellent') while the table and
 * the cache pass capitalised ones ('Excellent'). A badge that printed its input
 * verbatim showed "excellent" on some paths and "Excellent" on others, so
 * normalise to the configured label here rather than trusting the caller.
 *
 * @param level - A safety level in any casing (e.g. 'excellent' or 'Excellent')
 * @returns The display label, or the input unchanged if it is not a level
 */
export function getSafetyLabel(level: string | null | undefined): string {
    const key = level?.toLowerCase() as SafetyLevel | undefined;
    return (key && SAFETY_CONFIGS[key]?.label) || (level ?? '');
}

// =============================================================================
// SCORE STATUS FUNCTIONS (for UPS - higher = better)
// =============================================================================

/**
 * Get the status level for a UPS score.
 * UPS ranges from 0-100 where higher = better privacy.
 * 
 * @param ups - User Privacy Score (0-100)
 * @returns The status level key
 */
export function getScoreStatus(ups: number): ScoreStatus {
    if (ups >= 90) return 'excellent';
    if (ups >= 70) return 'good';
    if (ups >= 50) return 'fair';
    if (ups >= 30) return 'poor';
    return 'critical';
}

/**
 * Get the full status configuration for a UPS score.
 * This includes label, colors, and description.
 * 
 * @param ups - User Privacy Score (0-100)
 * @returns Complete status configuration object
 */
export function getStatusConfig(ups: number): StatusConfig {
    return STATUS_CONFIGS[getScoreStatus(ups)];
}

/**
 * Convert a 0-100 score to a letter grade (A-F).
 * Uses the same WSS/UPS thresholds as getSafetyLevel / getScoreStatus.
 *
 * @param score - Any 0-100 score
 * @returns Letter grade string
 */
export function scoreToGrade(score: number): string {
    if (score >= 80) return 'A';
    if (score >= 60) return 'B';
    if (score >= 40) return 'C';
    if (score >= 20) return 'D';
    return 'F';
}

/**
 * Get just the color class for a UPS score.
 *
 * @param ups - User Privacy Score (0-100)
 * @returns Tailwind text color class
 */
export function getScoreColor(ups: number): string {
    return getStatusConfig(ups).color;
}

// =============================================================================
// CONVERSION UTILITIES (DEPRECATED - WSS is now the only metric)
// =============================================================================

// =============================================================================
// DETECTOR LOG UTILITIES
// =============================================================================

/**
 * True when a detector log entry represents an actual privacy finding, as
 * opposed to a routine "all clear" scan. Every page visit produces one log per
 * detector (clean or not), so the Rankings statistics must filter on this to
 * avoid counting benign scans as threats.
 *
 * Thresholds mirror the background worker's detector messages: reputation is
 * clean only at 100, tracking is a finding when any tracker was counted,
 * cookies/inputs are findings below 80 (sensitive fields/scripts present), and
 * policy is a finding below 80 except the neutral 50 ("link found, no rating").
 */
export function isThreatLog(log: { detector: string; score: number; details?: any }): boolean {
    switch (log.detector) {
        case 'reputation':
            return log.score < 100;
        case 'tracking':
            return (log.details?.trackerCount ?? 0) > 0;
        case 'cookies':
            return log.score < 80;
        case 'inputs':
            return log.score < 80;
        case 'policy':
            return log.score < 80 && log.score !== 50;
        default:
            return false;
    }
}
