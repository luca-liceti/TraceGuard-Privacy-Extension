/**
 * =============================================================================
 * RANKINGS & STATS PAGE
 * =============================================================================
 *
 * These tests pin what the page says about the stored data:
 *
 * 1. The summary strip, ranked rows, finding counts, tracker counts, and data
 *    types come from the site cache, the detector journal, and the footprint
 *    report, and the default order is lowest safety score first.
 * 2. Search, the safety band filter, and the sortable column headers change
 *    the rows, and the empty state clears every filter.
 * 3. The detector breakdown averages each detector, leaves unrated policies
 *    out, and opens the details panel from the lowest-scoring sites.
 * 4. Selecting a score driver filters and sorts the table by that driver,
 *    keeps unrated policies out, and lets the user flip to best scores first.
 * =============================================================================
 */
import { render, screen, fireEvent, within, cleanup } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import RankingsPage from "./rankings"

const { openSiteDetails } = vi.hoisted(() => ({ openSiteDetails: vi.fn() }))

vi.mock("@/components/traceguard/site-details-context", () => ({
  useSiteDetails: () => ({ openSiteDetails, closeSiteDetails: vi.fn() }),
}))

const DAY = 24 * 60 * 60 * 1000

function makeSite(domain: string, overrides: Record<string, unknown> = {}) {
  return {
    domain,
    wss: 80,
    breakdown: { reputation: 100, tracking: 100, cookies: 100, input: 100, fingerprinting: 90, policy: 90 },
    lastAnalyzed: Date.now() - DAY,
    visitCount: 3,
    ...overrides,
  }
}

function trackerDetails(organizations: string[]) {
  return {
    enrichedDetails: {
      trackers: {
        items: organizations.map(organization => ({ organization })),
        summary: {
          total: organizations.length,
          active: organizations.length,
          blockedByBrowser: 0,
          byCategory: {},
        },
      },
    },
  }
}

function makeLog(domain: string, detector: string, score: number, details: Record<string, unknown> = {}) {
  return {
    id: `${domain}-${detector}-${score}-${Math.random()}`,
    timestamp: Date.now(),
    detector,
    domain,
    score,
    details,
    message: "",
  }
}

async function seed(options: {
  siteCache: Record<string, unknown>
  logs?: unknown[]
  exposure?: Record<string, string[]>
  threshold?: number
}) {
  await chrome.storage.local.set({
    crossSiteExposure: options.exposure ?? {},
    piiDetections: [],
    // The cache is read from its shards. The shard number only picks a bucket,
    // so one shard is enough for the fixture.
    "siteCache:v1:00": options.siteCache,
    detectorLogs: options.logs ?? [],
    settings: options.threshold === undefined ? {} : { wssThreshold: options.threshold },
  })
}

function domainOrder(): string[] {
  return within(screen.getByRole("table"))
    .getAllByRole("row")
    .slice(1)
    .map(row => within(row).getByRole("button", { name: /^View details: / }).textContent ?? "")
}

function summaryValue(label: string): string {
  return screen.getByText(label).nextElementSibling?.textContent ?? ""
}

function detectorBlock(label: string): HTMLElement {
  const block = screen.getByText(label).closest("div.space-y-4 > div")
  if (!block) throw new Error(`No detector row found for ${label}`)
  return block as HTMLElement
}

beforeEach(async () => {
  openSiteDetails.mockClear()
  await chrome.storage.local.clear()
})

afterEach(() => {
  cleanup()
})

describe("ranked site table", () => {
  it("shows the summary strip and one row per site with its findings and data types", async () => {
    const now = Date.now()
    await seed({
      threshold: 60,
      siteCache: {
        "low.test": makeSite("low.test", {
          wss: 35,
          breakdown: { reputation: 100, tracking: 85, cookies: 60, input: 90, fingerprinting: 76, policy: 55 },
          visitCount: 4,
          lastAnalyzed: now - 2 * DAY,
          detectionDetails: { tracking: { count: 2, known: 2, suspicious: 0 } },
          ...trackerDetails(["Google LLC", "Google", "Meta"]),
        }),
        "high.test": makeSite("high.test", {
          wss: 92,
          visitCount: 1,
          lastAnalyzed: now - 10 * DAY,
        }),
      },
      exposure: { email: ["low.test"], password: ["low.test", "high.test"] },
      logs: [
        makeLog("low.test", "tracking", 85, { trackerCount: 2 }),
        makeLog("low.test", "cookies", 60),
        makeLog("low.test", "tracking", 100, { trackerCount: 0 }),
        makeLog("low.test", "policy", 50),
        makeLog("low.test", "reputation", 100),
        makeLog("high.test", "reputation", 100),
      ],
    })

    render(<RankingsPage />)
    await screen.findByText("low.test")

    expect(
      screen.getByText("Based on 2 sites analyzed on this device. Scores and findings stay on this device.")
    ).toBeInTheDocument()

    // Summary strip: counts come from sites, the threshold, findings, and data.
    expect(summaryValue("Sites analyzed")).toBe("2")
    expect(summaryValue("Below 60")).toBe("1")
    expect(summaryValue("Findings recorded")).toBe("2")
    expect(summaryValue("Tracker companies")).toBe("2")
    expect(summaryValue("Sites holding personal data")).toBe("2")

    // Lowest score first by default.
    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1)
    expect(rows).toHaveLength(2)

    const lowCells = within(rows[0]).getAllByRole("cell")
    expect(lowCells[1].textContent).toContain("low.test")
    expect(lowCells[1].textContent).toContain("4 visits · holds ")
    expect(lowCells[1].textContent).toMatch(/holds (email, password|password, email)/)
    expect(lowCells[2].textContent).toContain("35")
    expect(lowCells[2].textContent).toContain("Poor")
    expect(lowCells[3].textContent).toBe("2") // findings: the clean tracking log and policy 50 do not count
    expect(lowCells[4].textContent).toBe("2") // Google LLC and Google count once, Meta once
    expect(lowCells[5].textContent).toBe("2 days ago")

    const highCells = within(rows[1]).getAllByRole("cell")
    expect(highCells[1].textContent).toContain("high.test")
    expect(highCells[1].textContent).toContain("1 visit · holds password")
    expect(highCells[2].textContent).toContain("92")
    expect(highCells[2].textContent).toContain("Excellent")
    expect(highCells[3].textContent).toBe("0")
    expect(highCells[4].textContent).toBe("0")
    expect(highCells[5].textContent).toBe("10 days ago")

    // Clicking a domain opens the shared details panel.
    fireEvent.click(screen.getByRole("button", { name: "View details: low.test" }))
    expect(openSiteDetails).toHaveBeenCalledWith("low.test")
  })

  it("sorts, searches, and filters by safety band, and clears back to the full table", async () => {
    const now = Date.now()
    await seed({
      siteCache: {
        "alpha.test": makeSite("alpha.test", {
          wss: 90,
          visitCount: 2,
          lastAnalyzed: now - 1 * DAY,
        }),
        "beta.test": makeSite("beta.test", {
          wss: 30,
          visitCount: 4,
          lastAnalyzed: now - 5 * DAY,
          ...trackerDetails(["Google"]),
        }),
        "gamma.test": makeSite("gamma.test", {
          wss: 65,
          visitCount: 3,
          lastAnalyzed: now - 20 * DAY,
        }),
      },
      logs: [
        makeLog("beta.test", "tracking", 39, { trackerCount: 1 }),
        makeLog("beta.test", "cookies", 60),
        makeLog("gamma.test", "reputation", 0),
      ],
    })

    render(<RankingsPage />)
    await screen.findByText("alpha.test")

    // Default order: lowest safety score first.
    expect(domainOrder()).toEqual(["beta.test", "gamma.test", "alpha.test"])
    expect(screen.getByRole("columnheader", { name: "Score" })).toHaveAttribute("aria-sort", "ascending")

    // Sort by name, both directions.
    fireEvent.click(screen.getByRole("button", { name: "Site" }))
    expect(domainOrder()).toEqual(["alpha.test", "beta.test", "gamma.test"])
    fireEvent.click(screen.getByRole("button", { name: "Site" }))
    expect(domainOrder()).toEqual(["gamma.test", "beta.test", "alpha.test"])

    // Most findings first, then fewest first.
    fireEvent.click(screen.getByRole("button", { name: "Findings" }))
    expect(screen.getByRole("columnheader", { name: "Findings" })).toHaveAttribute("aria-sort", "descending")
    expect(domainOrder()).toEqual(["beta.test", "gamma.test", "alpha.test"])
    fireEvent.click(screen.getByRole("button", { name: "Findings" }))
    expect(domainOrder()).toEqual(["alpha.test", "gamma.test", "beta.test"])

    // Most recent analysis first, then oldest first.
    fireEvent.click(screen.getByRole("button", { name: "Last analyzed" }))
    expect(domainOrder()).toEqual(["alpha.test", "beta.test", "gamma.test"])
    fireEvent.click(screen.getByRole("button", { name: "Last analyzed" }))
    expect(domainOrder()).toEqual(["gamma.test", "beta.test", "alpha.test"])

    // Search narrows by domain.
    const search = screen.getByRole("textbox", { name: "Search sites" })
    fireEvent.change(search, { target: { value: "beta" } })
    expect(domainOrder()).toEqual(["beta.test"])
    expect(screen.getByText(/Showing 1 of 3 sites/)).toBeInTheDocument()

    // No matches: one clear button, and it brings the table back.
    fireEvent.change(search, { target: { value: "nothing" } })
    expect(screen.getByText("No sites match these filters")).toBeInTheDocument()
    expect(screen.getAllByRole("button", { name: "Clear filters" })).toHaveLength(1)
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }))
    expect(search).toHaveValue("")
    expect(domainOrder()).toHaveLength(3)

    // Distribution bands filter the table and toggle off on a second click.
    const poorBand = screen.getByRole("button", { name: /^Poor / })
    fireEvent.click(poorBand)
    expect(poorBand).toHaveAttribute("aria-pressed", "true")
    expect(domainOrder()).toEqual(["beta.test"])
    fireEvent.click(poorBand)
    expect(poorBand).toHaveAttribute("aria-pressed", "false")
    expect(domainOrder()).toHaveLength(3)

    // A band with no sites shows the empty state; Clear filters resets it.
    fireEvent.click(screen.getByRole("button", { name: /^Critical / }))
    expect(screen.getByText("No sites match these filters")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }))
    expect(domainOrder()).toHaveLength(3)
  })
})

describe("detector breakdown", () => {
  it("averages each detector, leaves unrated policies out, and opens the lowest site", async () => {
    await seed({
      siteCache: {
        "unrated.test": makeSite("unrated.test", {
          wss: 75,
          breakdown: { reputation: 100, tracking: 100, cookies: 100, input: 100, fingerprinting: 100, policy: 50 },
        }),
        "rated.test": makeSite("rated.test", {
          wss: 92,
          breakdown: { reputation: 100, tracking: 100, cookies: 100, input: 100, fingerprinting: 100, policy: 90 },
        }),
        "tracked.test": makeSite("tracked.test", {
          wss: 40,
          breakdown: { reputation: 100, tracking: 39, cookies: 75, input: 70, fingerprinting: 64, policy: 50 },
          ...trackerDetails(["Google", "Meta"]),
        }),
      },
    })

    render(<RankingsPage />)
    await screen.findByText("tracked.test")

    expect(screen.getByText("What drives the scores")).toBeInTheDocument()
    expect(screen.getByText("Average score per detector across 3 sites.")).toBeInTheDocument()

    // Policy average uses the one rated policy (90). Counting the two 50s would
    // give 63 and treat "no rating" as a middling policy.
    const policy = detectorBlock("Privacy Policy")
    expect(within(policy).getByText("0 of 3 affected")).toBeInTheDocument()
    expect(within(policy).getByText("90")).toBeInTheDocument()
    expect(within(policy).queryByText("No data")).toBeNull()
    // The detector button keeps its stats in the accessible name.
    expect(within(policy).getByRole("button", { name: /Privacy Policy 0 of 3 affected 90/ })).toBeInTheDocument()

    // Tracking average is (100 + 100 + 39) / 3 = 80, with one affected site.
    const tracking = detectorBlock("Tracking")
    expect(within(tracking).getByText("1 of 3 affected")).toBeInTheDocument()
    expect(within(tracking).getByText("80")).toBeInTheDocument()
    expect(within(tracking).getByText("Lowest:")).toBeInTheDocument()

    const lowest = within(tracking).getByRole("button", {
      name: "View details: tracked.test (Tracking 39)",
    })
    fireEvent.click(lowest)
    expect(openSiteDetails).toHaveBeenCalledWith("tracked.test")

    // Fingerprinting is the sixth detector: 64 counts as an attempt, so the
    // average is (100 + 100 + 64) / 3 = 88 with one affected site.
    const fingerprinting = detectorBlock("Fingerprinting")
    expect(within(fingerprinting).getByText("1 of 3 affected")).toBeInTheDocument()
    expect(within(fingerprinting).getByText("88")).toBeInTheDocument()
  })

  it("shows No data for the policy average when every policy is unrated", async () => {
    await seed({
      siteCache: {
        "a.test": makeSite("a.test", {
          breakdown: { reputation: 100, tracking: 100, cookies: 100, input: 100, fingerprinting: 100, policy: 50 },
        }),
        "b.test": makeSite("b.test", {
          breakdown: { reputation: 100, tracking: 100, cookies: 100, input: 100, fingerprinting: 100, policy: 50 },
        }),
      },
    })

    render(<RankingsPage />)
    await screen.findByText("a.test")

    const policy = detectorBlock("Privacy Policy")
    expect(within(policy).getByText("No data")).toBeInTheDocument()
    expect(within(policy).getByText("0 of 2 affected")).toBeInTheDocument()
  })
})

describe("score driver filter", () => {
  it("filters and sorts by a driver, including best scores first", async () => {
    await seed({
      siteCache: {
        "badpolicy.test": makeSite("badpolicy.test", {
          wss: 40,
          breakdown: { reputation: 100, tracking: 100, cookies: 100, input: 100, fingerprinting: 100, policy: 25 },
        }),
        "midpolicy.test": makeSite("midpolicy.test", {
          wss: 60,
          breakdown: { reputation: 100, tracking: 100, cookies: 100, input: 100, fingerprinting: 100, policy: 65 },
        }),
        "goodpolicy.test": makeSite("goodpolicy.test", {
          wss: 85,
          breakdown: { reputation: 100, tracking: 100, cookies: 100, input: 100, fingerprinting: 100, policy: 90 },
        }),
        "unrated.test": makeSite("unrated.test", {
          wss: 75,
          breakdown: { reputation: 100, tracking: 100, cookies: 100, input: 100, fingerprinting: 100, policy: 50 },
        }),
      },
    })

    render(<RankingsPage />)
    await screen.findByText("badpolicy.test")
    expect(screen.getByRole("combobox", { name: "Filter by score driver" })).toBeInTheDocument()

    const policy = detectorBlock("Privacy Policy")
    const tracking = detectorBlock("Tracking")

    // Clicking a detector filters to sites with a score for it, worst first.
    const policyButton = within(policy).getByRole("button", { name: /^Privacy Policy/ })
    fireEvent.click(policyButton)
    expect(policyButton).toHaveAttribute("aria-pressed", "true")
    expect(domainOrder()).toEqual(["badpolicy.test", "midpolicy.test", "goodpolicy.test"])
    expect(screen.queryByText("unrated.test")).toBeNull()
    expect(screen.getByRole("columnheader", { name: "Privacy Policy" })).toHaveAttribute("aria-sort", "ascending")
    expect(screen.getByText(/Sorted by Privacy Policy, lowest first/)).toBeInTheDocument()

    const firstRow = within(screen.getByRole("table")).getAllByRole("row")[1]
    expect(within(firstRow).getByText("25")).toBeInTheDocument()

    // Clicking the driver column header flips the order to best scores first.
    fireEvent.click(screen.getByRole("button", { name: "Privacy Policy" }))
    expect(domainOrder()).toEqual(["goodpolicy.test", "midpolicy.test", "badpolicy.test"])
    expect(screen.getByRole("columnheader", { name: "Privacy Policy" })).toHaveAttribute("aria-sort", "descending")
    expect(screen.getByText(/Sorted by Privacy Policy, highest first/)).toBeInTheDocument()

    // The All sites link in another detector switches the driver filter.
    fireEvent.click(within(tracking).getByRole("button", { name: "Show all sites sorted by Tracking" }))
    expect(screen.getByRole("columnheader", { name: "Tracking" })).toHaveAttribute("aria-sort", "ascending")
    expect(domainOrder()).toHaveLength(4)

    // Clear filters resets the driver and returns to the overall score order.
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }))
    expect(screen.queryByRole("columnheader", { name: "Tracking" })).toBeNull()
    expect(domainOrder()).toEqual(["badpolicy.test", "midpolicy.test", "unrated.test", "goodpolicy.test"])
  })

  it("selects a driver from the toolbar menu and returns to all drivers", async () => {
    const breakdown = (policy: number) => ({
      reputation: 100, tracking: 100, cookies: 100, input: 100, fingerprinting: 100, policy,
    })
    await seed({
      siteCache: {
        "badpolicy.test": makeSite("badpolicy.test", { wss: 40, breakdown: breakdown(25) }),
        "midpolicy.test": makeSite("midpolicy.test", { wss: 60, breakdown: breakdown(65) }),
        "goodpolicy.test": makeSite("goodpolicy.test", { wss: 85, breakdown: breakdown(90) }),
        "unrated.test": makeSite("unrated.test", { wss: 75, breakdown: breakdown(50) }),
      },
    })

    render(<RankingsPage />)
    await screen.findByText("badpolicy.test")
    const select = screen.getByRole("combobox", { name: "Filter by score driver" })

    fireEvent.keyDown(select, { key: "ArrowDown" })
    fireEvent.click(await screen.findByRole("option", { name: "Privacy Policy" }))
    expect(screen.getByRole("columnheader", { name: "Privacy Policy" })).toHaveAttribute("aria-sort", "ascending")
    expect(domainOrder()).toEqual(["badpolicy.test", "midpolicy.test", "goodpolicy.test"])

    fireEvent.keyDown(select, { key: "ArrowDown" })
    fireEvent.click(await screen.findByRole("option", { name: "All drivers" }))
    expect(screen.queryByRole("columnheader", { name: "Privacy Policy" })).toBeNull()
    expect(domainOrder()).toHaveLength(4)
  })

  it("shows the empty filter state when no site has a rated privacy policy", async () => {
    const unratedBreakdown = {
      reputation: 100, tracking: 100, cookies: 100, input: 100, fingerprinting: 100, policy: 50,
    }
    await seed({
      siteCache: {
        "a.test": makeSite("a.test", { wss: 80, breakdown: unratedBreakdown }),
        "b.test": makeSite("b.test", { wss: 80, breakdown: unratedBreakdown }),
      },
    })

    render(<RankingsPage />)
    await screen.findByText("a.test")

    const policy = detectorBlock("Privacy Policy")
    fireEvent.click(within(policy).getByRole("button", { name: /^Privacy Policy/ }))
    expect(screen.getByText("No sites match these filters")).toBeInTheDocument()
    expect(screen.queryByRole("table")).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }))
    expect(domainOrder()).toHaveLength(2)
  })
})

describe("summary strip", () => {
  it("uses the safety threshold stored in settings", async () => {
    await seed({
      threshold: 55,
      siteCache: {
        "below.test": makeSite("below.test", { wss: 50 }),
        "above.test": makeSite("above.test", { wss: 70 }),
      },
    })

    render(<RankingsPage />)
    await screen.findByText("below.test")

    expect(summaryValue("Below 55")).toBe("1")
  })
})

describe("large site caches", () => {
  it("renders 50 rows at first and shows the rest on request", async () => {
    const siteCache: Record<string, unknown> = {}
    for (let i = 0; i < 52; i++) {
      const domain = `site-${String(i).padStart(2, "0")}.test`
      siteCache[domain] = makeSite(domain, { wss: 50 })
    }
    await seed({ siteCache })

    render(<RankingsPage />)
    await screen.findByText("site-00.test")

    // Header plus the first 50 rows.
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(51)
    expect(screen.getByText(/Showing 50 of 52 sites/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Show all 52 sites" }))
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(53)
    expect(screen.getByText(/Showing 52 of 52 sites/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Show all 52 sites" })).toBeNull()
  })
})

describe("empty state", () => {
  it("explains the page when no sites have been analyzed yet", async () => {
    await seed({ siteCache: {} })

    render(<RankingsPage />)
    expect(await screen.findByText("No sites analyzed yet")).toBeInTheDocument()
    expect(screen.getByText("Visit some websites and TraceGuard will score them here.")).toBeInTheDocument()
    expect(screen.queryByRole("table")).toBeNull()
  })
})
