import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { TablePagination, pageCountFor, pageSlice } from "./table-pagination"

describe("pageSlice", () => {
  it("returns the rows for the requested page and clamps a stale page", () => {
    const rows = Array.from({ length: 12 }, (_, index) => index)

    expect(pageSlice(rows, 0, 10)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(pageSlice(rows, 1, 10)).toEqual([10, 11])
    expect(pageSlice(rows, 9, 10)).toEqual([10, 11])
    expect(pageCountFor(0, 10)).toBe(1)
  })
})

describe("TablePagination", () => {
  it("states the visible range and moves to the next page", () => {
    const onPageChange = vi.fn()
    render(
      <TablePagination
        page={0}
        pageSize={10}
        total={12}
        onPageChange={onPageChange}
        onPageSizeChange={() => {}}
        itemLabel="sites"
      />
    )

    expect(screen.getByText("Showing 1-10 of 12 sites")).toBeInTheDocument()
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Go to next page" }))
    expect(onPageChange).toHaveBeenCalledWith(1)
  })

  it("disables the first and previous controls on the first page", () => {
    render(
      <TablePagination
        page={0}
        pageSize={10}
        total={12}
        onPageChange={() => {}}
        onPageSizeChange={() => {}}
        itemLabel="sites"
      />
    )

    expect(screen.getByRole("button", { name: "Go to first page" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Go to previous page" })).toBeDisabled()
  })
})
