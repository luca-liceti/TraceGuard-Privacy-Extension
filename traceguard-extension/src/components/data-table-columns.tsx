"use client"

import type { TFunction } from "i18next"
import { ColumnDef } from "@tanstack/react-table"

// Type-only import, so this does not create a runtime cycle with data-table.tsx.
import type { SiteVisit } from "./data-table"

/**
 * Column headers for the Overview activity table.
 *
 * The table body renders the cells directly in `data-table.tsx` so the parent
 * and expanded visit rows share one set of responsive rules. Keeping the
 * definitions to headers avoids a second set of cell renderers drifting away
 * from the live table.
 */
export const getColumns = (t: TFunction): ColumnDef<SiteVisit>[] => [
  { accessorKey: "domain", header: t("Site") },
  { accessorKey: "timestamp", header: t("Last visit") },
  { accessorKey: "safetyLevel", header: t("Site safety") },
  { accessorKey: "trackers", header: t("Trackers") },
  { accessorKey: "cookies", header: t("Cookies") },
  { accessorKey: "inputs", header: t("Sensitive fields") },
  { id: "actions", header: t("Actions") },
]
