import * as React from "react"
import { ArrowUpRight } from "lucide-react"
import { Link } from "react-router-dom"

import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"

/**
 * One metric tile, built from the shadcn dashboard section card.
 *
 * The label is a muted description, the number is the title, and the icon sits
 * in the top right corner. The supporting line goes in the footer, pinned to
 * the bottom so every tile in a row ends on the same line. This is the same
 * arrangement on every dashboard page, so a metric never changes shape from
 * one route to the next.
 */
export interface StatCardProps {
    /** The metric label, shown above the value. */
    title: string
    /** The main value to display. */
    value: string | number
    /** Optional supporting content below the value. */
    subtitle?: React.ReactNode
    /** Optional icon component, shown in the corner. */
    icon?: React.ComponentType<{ className?: string }>
    /** Color class for the icon (e.g. "text-primary"). */
    iconColor?: string
    /** If provided, wraps the card in a Link to this path. */
    href?: string
    /** Additional className for the card. */
    className?: string
}

export function StatCard({
    title,
    value,
    subtitle,
    icon: Icon,
    iconColor,
    href,
    className,
}: StatCardProps) {
    const card = (
        <Card className={cn("@container/card flex h-full flex-col", href && "transition-colors hover:border-primary/60", className)}>
            <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 p-4 pb-3">
                <div className="min-w-0 space-y-1">
                    <CardDescription className="text-xs leading-snug">{title}</CardDescription>
                    <CardTitle className="text-2xl font-semibold tracking-tight tabular-nums">
                        {value}
                    </CardTitle>
                </div>
                {Icon && (
                    <Icon
                        className={cn("size-4 shrink-0", iconColor ?? "text-muted-foreground")}
                        aria-hidden="true"
                    />
                )}
            </CardHeader>
            {(subtitle || href) && (
                <CardFooter className="mt-auto items-start justify-between gap-2 p-4 pt-0 text-xs leading-snug text-muted-foreground">
                    {subtitle && (
                        typeof subtitle === "string"
                            ? <p className="line-clamp-2">{subtitle}</p>
                            : subtitle
                    )}
                    {href && <ArrowUpRight className="ml-auto size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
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
