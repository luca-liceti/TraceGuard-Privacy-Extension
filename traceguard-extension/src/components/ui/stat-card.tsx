/**
 * =============================================================================
 * STAT CARD - Reusable Statistics Display Component
 * =============================================================================
 * 
 * WHAT THIS FILE DOES:
 * This component displays a single statistic/metric in a nice card format.
 * It's used throughout the dashboard to show key numbers like:
 * - "Sites Analyzed: 42"
 * - "High Risk: 5"
 * - "Privacy Score: 85"
 * 
 * WHY THIS EXISTS:
 * Before this unified component, each page had its own StatCard with slightly
 * different props and styling. Now we have ONE component that handles all cases.
 * 
 * USAGE EXAMPLES:
 * 
 * Basic:
 * <StatCard title="Total Sites" value={42} />
 * 
 * With icon and color:
 * <StatCard 
 *     title="High Risk" 
 *     value={5} 
 *     icon={AlertTriangle} 
 *     valueColor="text-destructive"
 * />
 * 
 * With subtitle and link:
 * <StatCard 
 *     title="Trackers Detected" 
 *     value={42}
 *     subtitle="3 today"
 *     href="/sites"
 * />
 * 
 * With trend indicator:
 * <StatCard 
 *     title="Average Risk" 
 *     value={35}
 *     trend={{ direction: 'down', value: '-5%' }}
 * />
 * =============================================================================
 */

"use client"

import * as React from "react"
import { Link } from "react-router-dom"
import { TrendingUp, TrendingDown } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { getIndicatorTextColor } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"

// =============================================================================
// TYPE DEFINITIONS
// =============================================================================

/**
 * Trend indicator for showing change direction
 */
export interface TrendIndicator {
    /** Which direction the metric is trending */
    direction: 'up' | 'down' | 'stable';
    /** Display value like "+5%", "-3 pts", etc. */
    value: string;
    /** Override: is this trend good or bad? (default: up=bad for risk, down=good) */
    isPositive?: boolean;
}

/**
 * Props for the StatCard component
 */
export interface StatCardProps {
    /** The metric label */
    title: string;
    /** The main value to display */
    value: string | number;
    /** Optional descriptive text below the value */
    subtitle?: string;
    /** Optional icon component to display */
    icon?: React.ComponentType<{ className?: string }>;
    /** Color class for the icon (e.g., "text-primary") */
    iconColor?: string;
    /** Color class for the value text */
    valueColor?: string;
    /** If provided, wraps the card in a Link to this path */
    href?: string;
    /** Optional trend indicator */
    trend?: TrendIndicator;
    /** Additional className for the card */
    className?: string;
}

// =============================================================================
// COMPONENT
// =============================================================================

/**
 * A versatile statistic display card used throughout the dashboard.
 * 
 * Features:
 * - Displays a title, value, and optional subtitle
 * - Supports an optional icon with custom color
 * - Can show trend indicators (up/down arrows with values)
 * - Optionally clickable with navigation
 * - Consistent styling across all pages
 */
export function StatCard({
    title,
    value,
    subtitle,
    icon: Icon,
    iconColor,
    valueColor,
    href,
    trend,
    className,
}: StatCardProps) {
    // Build the card content
    const content = (
        <Card
            className={cn(
                "transition-colors",
                href && "cursor-pointer hover:bg-muted/40",
                className
            )}
        >
            <CardContent className="p-6">
                <div className="flex items-start justify-between">
                    {/* Main content area */}
                    <div className="min-w-0 flex-1 space-y-1">
                        {/* Title */}
                        <p className="text-xs text-muted-foreground">
                            {title}
                        </p>

                        {/* Value with optional trend */}
                        <div className="flex items-baseline gap-2">
                            {/* min-w-0 + break-words: a long value (a domain is the
                                common case) wraps inside the card instead of
                                pushing past its edge on a narrow screen. */}
                            <span className={cn("min-w-0 break-words text-2xl font-semibold tabular-nums", valueColor)}>
                                {value}
                            </span>

                            {/* Trend indicator */}
                            {trend && (
                                <span
                                    className={cn(
                                        "text-xs flex items-center",
                                        // Determine color based on direction and isPositive
                                        trend.isPositive !== undefined
                                            ? trend.isPositive
                                                ? getIndicatorTextColor('success')
                                                : getIndicatorTextColor('error')
                                            : trend.direction === 'up'
                                                ? getIndicatorTextColor('error') // Default: up is bad (increasing risk)
                                                : trend.direction === 'down'
                                                    ? getIndicatorTextColor('success') // Default: down is good
                                                    : "text-muted-foreground"
                                    )}
                                >
                                    {trend.direction === 'up' && (
                                        <TrendingUp className="mr-0.5 h-3 w-3" aria-hidden="true" />
                                    )}
                                    {trend.direction === 'down' && (
                                        <TrendingDown className="mr-0.5 h-3 w-3" aria-hidden="true" />
                                    )}
                                    {trend.value}
                                </span>
                            )}
                        </div>

                        {/* Subtitle */}
                        {subtitle && (
                            <p className="mt-1 text-xs text-muted-foreground">
                                {subtitle}
                            </p>
                        )}
                    </div>

                    {/* Icon (if provided) */}
                    {Icon && (
                        <Icon className={cn("h-5 w-5 flex-shrink-0 ml-3", iconColor || "text-muted-foreground")} />
                    )}
                </div>
            </CardContent>
        </Card>
    )

    // Wrap in Link if href is provided
    if (href) {
        return (
            <Link to={href} className="block rounded-lg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
                {content}
            </Link>
        )
    }

    return content
}

// Export as default for backward compatibility
export default StatCard
