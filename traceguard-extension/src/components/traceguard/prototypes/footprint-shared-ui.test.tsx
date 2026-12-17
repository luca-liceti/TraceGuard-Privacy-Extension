import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import type { ExposureReport } from "@/lib/exposure"
import { FootprintPageHeader, ShowingCompanies } from "./footprint-shared"
import "@/lib/i18n"

function reportWithSites(sitesVisited: number): ExposureReport {
  return {
    totals: { sitesVisited, domains: sitesVisited, organizations: 0, trackers: 0 },
  } as unknown as ExposureReport
}

describe("footprint shared copy", () => {
  it("hides the site-count meta when no site was analyzed", () => {
    const { rerender } = render(<FootprintPageHeader report={reportWithSites(0)} />)
    expect(screen.queryByText(/Based on/)).not.toBeInTheDocument()

    rerender(<FootprintPageHeader report={reportWithSites(3)} />)
    expect(screen.getByText("Based on 3 sites analyzed on this device.")).toBeInTheDocument()
  })

  it("uses singular tracker company wording", () => {
    const { rerender } = render(<ShowingCompanies shown={1} total={1} />)
    expect(screen.getByText("Showing 1 of 1 tracker company")).toBeInTheDocument()

    rerender(<ShowingCompanies shown={5} total={8} />)
    expect(screen.getByText("Showing 5 of 8 tracker companies")).toBeInTheDocument()
  })
})
