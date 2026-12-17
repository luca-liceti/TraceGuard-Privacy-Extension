import type * as React from "react"
import { Search } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

type IconComponent = React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>

/**
 * Empty page state shown inside a card, using the shadcn Card header and
 * description. One owner keeps the icon, title and description aligned across
 * pages that have no data yet.
 */
export function EmptyStateCard({
  icon: Icon,
  title,
  description,
}: {
  icon: IconComponent
  title: React.ReactNode
  description: React.ReactNode
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center gap-2 space-y-0">
        <Icon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="pt-0">
        <CardDescription>{description}</CardDescription>
      </CardContent>
    </Card>
  )
}

/**
 * Empty state shown when a search or filter matches nothing. The optional
 * action clears the filter.
 */
export function EmptyFilterState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: React.ReactNode
  description: React.ReactNode
  actionLabel?: string
  onAction?: () => void
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <Search className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
      <p className="text-sm font-medium">{title}</p>
      <p className="text-xs text-muted-foreground">{description}</p>
      {actionLabel && onAction && (
        <Button variant="outline" size="sm" className="mt-2" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  )
}
