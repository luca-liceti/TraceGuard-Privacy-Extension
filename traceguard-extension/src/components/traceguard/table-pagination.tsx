import * as React from "react"
import { useTranslation } from "react-i18next"
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

export const DEFAULT_PAGE_SIZE = 10
export const PAGE_SIZE_OPTIONS = [10, 20, 30, 40, 50]

/** The number of pages, never less than one so the controls stay readable. */
export function pageCountFor(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize))
}

/** The rows on one page, clamped so a stale page number cannot show nothing. */
export function pageSlice<T>(items: T[], page: number, pageSize: number): T[] {
  const count = pageCountFor(items.length, pageSize)
  const safePage = Math.min(Math.max(page, 0), count - 1)
  return items.slice(safePage * pageSize, (safePage + 1) * pageSize)
}

interface TablePaginationProps {
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
  onPageSizeChange: (pageSize: number) => void
  /** The plural noun for the rows, for example "sites" or "companies". */
  itemLabel: string
  pageSizeOptions?: number[]
}

/**
 * The pagination strip from the Overview data table.
 *
 * It states the visible range and the total, then offers the same rows-per-page
 * and first/previous/next/last controls. Every page that shows a long table
 * uses this one strip, so the controls cannot drift apart.
 */
export function TablePagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  itemLabel,
  pageSizeOptions = PAGE_SIZE_OPTIONS,
}: TablePaginationProps) {
  const { t } = useTranslation()
  const id = React.useId()
  const pageCount = pageCountFor(total, pageSize)
  const safePage = Math.min(Math.max(page, 0), pageCount - 1)
  const start = total === 0 ? 0 : safePage * pageSize + 1
  const end = Math.min(total, (safePage + 1) * pageSize)

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-muted-foreground">
        {t("Showing {{start}}-{{end}} of {{total}} {{items}}", {
          start,
          end,
          total,
          items: t(itemLabel),
        })}
      </p>
      <div className="flex flex-wrap items-center gap-4">
        <div className="hidden items-center gap-2 sm:flex">
          <Label htmlFor={id} className="text-sm font-medium">
            {t("Rows per page")}
          </Label>
          <Select value={`${pageSize}`} onValueChange={(value) => onPageSizeChange(Number(value))}>
            <SelectTrigger className="h-8 w-20" id={id}>
              <SelectValue placeholder={pageSize} />
            </SelectTrigger>
            <SelectContent side="top">
              {pageSizeOptions.map((size) => (
                <SelectItem key={size} value={`${size}`}>{size}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="text-sm font-medium">
          {t("Page {{page}} of {{count}}", { page: safePage + 1, count: pageCount })}
        </p>
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            className="size-8"
            onClick={() => onPageChange(0)}
            disabled={safePage === 0}
            aria-label={t("Go to first page")}
          >
            <ChevronsLeft className="size-4" aria-hidden="true" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="size-8"
            onClick={() => onPageChange(Math.max(0, safePage - 1))}
            disabled={safePage === 0}
            aria-label={t("Go to previous page")}
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="size-8"
            onClick={() => onPageChange(Math.min(pageCount - 1, safePage + 1))}
            disabled={safePage >= pageCount - 1}
            aria-label={t("Go to next page")}
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="size-8"
            onClick={() => onPageChange(pageCount - 1)}
            disabled={safePage >= pageCount - 1}
            aria-label={t("Go to last page")}
          >
            <ChevronsRight className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  )
}
