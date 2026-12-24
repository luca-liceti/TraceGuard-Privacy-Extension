/**
 * Shared class tokens for elements that repeat across dashboard surfaces.
 *
 * Components own the markup. These tokens own the type scale and spacing so a
 * metric tile, a table header, or a table footer cannot drift between pages.
 * `design-consistency.test.ts` fails when a page writes its own copy instead of
 * using the shared primitive or token.
 */
export const UI = {
  /** Small supporting text under a value or beside a title. */
  mutedText: "text-xs text-muted-foreground",
  /** The number on a summary tile or strip. Used by MetricItem. */
  metricValue: "text-2xl font-semibold tabular-nums",
  /** Aligns the first and last table cells with the card header and toolbar. */
  tableEdge:
    "[&_th:first-child]:pl-4 [&_td:first-child]:pl-4 sm:[&_th:first-child]:pl-6 sm:[&_td:first-child]:pl-6 [&_th:last-child]:pr-4 [&_td:last-child]:pr-4 sm:[&_th:last-child]:pr-6 sm:[&_td:last-child]:pr-6",
  /** The search and filter row between a card header and its table. */
  tableToolbar:
    "flex flex-col gap-2 border-t p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-6",
  /** The count, note, or pagination row under a table. */
  tableFooter:
    "flex flex-col gap-2 border-t px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6",
} as const
