import * as React from "react"
import { Link } from "react-router-dom"
import { TrendingDown, TrendingUp } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"

/**
 * One metric tile, built from the shadcn dashboard section card.
 *
 * The label is a muted description, the number is the title, and the icon sits
 * in the top right corner. The supporting line goes in the footer. This is the
 * same arrangement on every dashboard page, so a metric never changes shape
 * from one route to the next.
 */
export interface TrendIndicator {
    direction: 'up' | 'down' | 'stable'
    /** Display value like "+5%", "-3 pts". */
    value: string
    /** Override: is this trend good or bad? Default: up is bad, down is good. */
    isPositive?: boolean
}

export interface StatCardProps {
    /** The metric label, shown above the value. */
    title: string
    /** The main value to display. */
    value: string | number
    /** Optional descriptive text below the value. */
    subtitle?: string
    /** Optional icon component, shown in the corner. */
    icon?: React.ComponentType<{ className?: string }>
    /** Color class for the icon (e.g. "text-primary"). */
    iconColor?: string
    /** Color class for the value text. */
    valueColor?: string
    /** If provided, wraps the card in a Link to this path. */
    href?: string
    /** Optional trend indicator, shown as an outline badge. */
    trend?: TrendIndicator
    /** Additional className for the card. */
    className?: string
}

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
    const card = (
        <Card className={cn("@container/card flex h-full flex-col", href && "transition-colors hover:border-primary/60", className)}>
            <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
                <div className="min-w-0 space-y-1.5">
                    <CardDescription>{title}</CardDescription>
                    <CardTitle
                        className={cn(
                            "text-2xl font-semibold tracking-tight tabular-nums @[250px]/card:text-3xl",
                            valueColor
                        )}
                    >
                        {value}
                    </CardTitle>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    {trend && (
                        <Badge variant="outline" className="gap-1 text-xs font-medium text-muted-foreground">
                            {trend.direction === 'up'
                                ? <TrendingUp className="size-3" aria-hidden="true" />
                                : trend.direction === 'down'
                                    ? <TrendingDown className="size-3" aria-hidden="true" />
                                    : null}
                            {trend.value}
                        </Badge>
                    )}
                    {Icon && (
                        <Icon
                            className={cn("size-4", iconColor ?? "text-muted-foreground")}
                            aria-hidden="true"
                        />
                    )}
                </div>
            </CardHeader>
            {subtitle && (
                <CardFooter className="mt-auto text-sm text-muted-foreground">
                    <p className="line-clamp-2">{subtitle}</p>
                </CardFooter>
            )}
        </Card>
    )

    return href
        ? (
            <Link
                to={href}
                className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                {card}
            </Link>
        )
        : card
}
