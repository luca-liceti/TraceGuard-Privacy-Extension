import type { ReactNode } from "react"
import { Search } from "lucide-react"

import { Input } from "@/components/ui/input"
import { UI } from "@/lib/design-tokens"
import { cn } from "@/lib/utils"

/** Apply to every data table so its edge cells line up with the card padding. */
export const TABLE_EDGE_CLASS = UI.tableEdge

export function TableToolbar({ children, className }: { children: ReactNode; className?: string }) {
    return <div className={cn(UI.tableToolbar, className)}>{children}</div>
}

export function TableFooter({ children, className }: { children: ReactNode; className?: string }) {
    return <div className={cn(UI.tableFooter, className)}>{children}</div>
}

/** The standard search field shown in a table toolbar. */
export function TableSearch({
    value,
    onChange,
    placeholder,
    ariaLabel,
    className,
}: {
    value: string
    onChange: (value: string) => void
    placeholder: string
    ariaLabel: string
    className?: string
}) {
    return (
        <div className={cn("relative w-full sm:w-56", className)}>
            <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
            />
            <Input
                value={value}
                onChange={(event) => onChange(event.target.value)}
                placeholder={placeholder}
                aria-label={ariaLabel}
                className="h-9 pl-8"
            />
        </div>
    )
}
