import type { ReactNode } from "react"

import { UI } from "@/lib/design-tokens"
import { cn } from "@/lib/utils"

/**
 * One owner for summary tile labels, values, and detail text.
 *
 * Every summary grid on the dashboard (StatCard, Rankings summary, Footprint
 * digest) renders through these pieces, so label size, number size, baseline
 * spacing, and detail text size cannot drift between pages.
 */
export function MetricGrid({ children, className }: { children: ReactNode; className?: string }) {
    return <dl className={cn("grid gap-4", className)}>{children}</dl>
}

export function MetricItem({
    label,
    value,
    detail,
    className,
    valueClassName,
}: {
    label: ReactNode
    value: ReactNode
    detail?: ReactNode
    className?: string
    valueClassName?: string
}) {
    return (
        <div className={cn("min-w-0", className)}>
            <dt className={UI.mutedText}>{label}</dt>
            <dd className="mt-1">
                <div className={cn("flex flex-wrap items-baseline gap-x-2 gap-y-1", valueClassName ?? UI.metricValue)}>
                    {value}
                </div>
                {detail && <div className={cn("mt-1.5 flex flex-wrap items-center gap-1.5", UI.mutedText)}>{detail}</div>}
            </dd>
        </div>
    )
}
