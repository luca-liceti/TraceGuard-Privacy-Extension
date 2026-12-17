import type * as React from "react"

type IconComponent = React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>

/**
 * Shared page header, used at the top of every dashboard page.
 *
 * One owner keeps the title, subtitle and meta line at the same size, weight
 * and spacing across Overview, Your Footprint, Rankings & Stats, Help and the
 * Privacy Policy.
 */
export function PageHeader({
  title,
  description,
  meta,
}: {
  title: React.ReactNode
  description?: React.ReactNode
  meta?: React.ReactNode
}) {
  return (
    <header>
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      {description && <p className="mt-2 text-muted-foreground">{description}</p>}
      {meta && <p className="mt-1 text-sm text-muted-foreground/80">{meta}</p>}
    </header>
  )
}

/**
 * Section heading that sits above a group of cards on a page. Matches the
 * heading style used inside the Help page so every section reads the same.
 */
export function PageSectionHeading({
  icon: Icon,
  title,
  description,
}: {
  icon?: IconComponent
  title: React.ReactNode
  description?: React.ReactNode
}) {
  return (
    <div>
      <h2 className="flex items-center gap-2 text-xl font-semibold">
        {Icon && <Icon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />}
        {title}
      </h2>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
    </div>
  )
}
