import type { ComponentType, ReactNode } from "react"
import { cn } from "@/lib/utils"

/**
 * The one empty state used by the dashboard pages.
 *
 * A page should not carry its own copy of this: the icon, spacing, and text
 * sizes are the same wherever a list has nothing to show yet.
 */
export function EmptyState({
    icon: Icon,
    title,
    description,
    action,
    className,
}: {
    icon: ComponentType<{ className?: string }>
    title: string
    description: string
    action?: ReactNode
    className?: string
}) {
    return (
        <div className={cn("flex flex-col items-center justify-center gap-3 px-4 py-10 text-center", className)}>
            <div className="flex size-10 items-center justify-center rounded-full bg-muted">
                <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
            </div>
            <div className="space-y-1">
                <p className="text-sm font-medium">{title}</p>
                <p className="mx-auto max-w-sm text-xs text-muted-foreground">{description}</p>
            </div>
            {action && <div className="pt-1">{action}</div>}
        </div>
    )
}
