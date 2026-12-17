import { describe, expect, it } from "vitest"

import type { ExposureReport, SiteLedgerEntry, Watcher } from "@/lib/exposure"
import {
  buildCompanyInsights,
  buildSiteInsights,
  filterLedgerSites,
  isLowScore,
  isSensitiveField,
  siteAdviceKey,
  sortCompanyInsights,
  sortLedgerSites,
  topCompanyToLookInto,
  totalHandovers,
  warningSiteCount,
  watcherShare,
} from "./footprint-insights"

function site(domain: string, overrides: Partial<SiteLedgerEntry> = {}): SiteLedgerEntry {
  return {
    domain,
    wss: 80,
    visitCount: 1,
    lastSeen: 1000,
    fields: ["email"],
    reasons: [],
    surprising: false,
    trackerCount: 0,
    ...overrides,
  }
}

function watcher(organization: string, domains: string[], siteCount = domains.length): Watcher {
  return {
    organization,
    siteCount,
    trackerCount: siteCount,
    categories: ["analytics"],
    domains,
  }
}

const LEDGER = [
  site("cloudnotes.example", { fields: ["email", "name"], lastSeen: 3000, wss: 82 }),
  site("oldshop.example", {
    fields: ["email", "credit card"],
    lastSeen: 1000,
    wss: 42,
    surprising: true,
    reasons: ["dormant"],
  }),
  site("uncached.example", { fields: ["phone"], lastSeen: null, wss: null }),
]

describe("filterLedgerSites", () => {
  const none = () => false

  it("returns every site when no filter is active", () => {
    const result = filterLedgerSites({
      ledger: LEDGER,
      query: "",
      fieldType: "all",
      reviewOnly: false,
      allowedOnly: false,
      isAllowed: none,
    })
    expect(result).toHaveLength(3)
  })

  it("combines search, data type, review, and allow filters", () => {
    const bySearch = filterLedgerSites({
      ledger: LEDGER,
      query: "SHOP",
      fieldType: "all",
      reviewOnly: false,
      allowedOnly: false,
      isAllowed: none,
    })
    expect(bySearch.map(entry => entry.domain)).toEqual(["oldshop.example"])

    const byField = filterLedgerSites({
      ledger: LEDGER,
      query: "",
      fieldType: "email",
      reviewOnly: false,
      allowedOnly: false,
      isAllowed: none,
    })
    expect(byField.map(entry => entry.domain)).toEqual([
      "cloudnotes.example",
      "oldshop.example",
    ])

    const combined = filterLedgerSites({
      ledger: LEDGER,
      query: "old",
      fieldType: "credit card",
      reviewOnly: true,
      allowedOnly: false,
      isAllowed: none,
    })
    expect(combined.map(entry => entry.domain)).toEqual(["oldshop.example"])

    const allowed = filterLedgerSites({
      ledger: LEDGER,
      query: "",
      fieldType: "all",
      reviewOnly: false,
      allowedOnly: true,
      isAllowed: domain => domain === "cloudnotes.example",
    })
    expect(allowed.map(entry => entry.domain)).toEqual(["cloudnotes.example"])
  })
})

describe("sortLedgerSites", () => {
  it("sorts by score ascending and keeps unscored sites last", () => {
    const result = sortLedgerSites(LEDGER, { key: "score", dir: "asc" })
    expect(result.map(entry => entry.domain)).toEqual([
      "oldshop.example",
      "cloudnotes.example",
      "uncached.example",
    ])
  })

  it("sorts by last seen descending and keeps unknown dates last", () => {
    const result = sortLedgerSites(LEDGER, { key: "lastSeen", dir: "desc" })
    expect(result.map(entry => entry.domain)).toEqual([
      "cloudnotes.example",
      "oldshop.example",
      "uncached.example",
    ])
  })

  it("sorts by site name and data type count", () => {
    const byName = sortLedgerSites(LEDGER, { key: "site", dir: "asc" })
    expect(byName.map(entry => entry.domain)).toEqual([
      "cloudnotes.example",
      "oldshop.example",
      "uncached.example",
    ])

    const byFields = sortLedgerSites(LEDGER, { key: "fields", dir: "desc" })
    expect(byFields.map(entry => entry.domain)).toEqual([
      "cloudnotes.example",
      "oldshop.example",
      "uncached.example",
    ])
  })
})

describe("summary helpers", () => {
  it("sums site counts for handover totals", () => {
    const report = {
      handedOver: [
        { fieldType: "email", siteCount: 2, surprisingCount: 1 },
        { fieldType: "phone", siteCount: 3, surprisingCount: 0 },
      ],
    } as ExposureReport
    expect(totalHandovers(report)).toBe(5)
  })

  it("computes watcher share and guards a zero site count", () => {
    expect(watcherShare(watcher("tracker.example", ["a.example", "b.example"]), 8)).toBe(25)
    expect(watcherShare(watcher("tracker.example", ["a.example", "b.example"]), 0)).toBe(0)
  })
})

describe("site insights", () => {
  it("treats passwords, card details, and ID numbers as sensitive fields", () => {
    expect(isSensitiveField("password")).toBe(true)
    expect(isSensitiveField("credit card")).toBe(true)
    expect(isSensitiveField("ssn")).toBe(true)
    expect(isSensitiveField("email")).toBe(false)
    expect(isSensitiveField("name")).toBe(false)
  })

  it("flags low scores below the low-trust threshold and ignores missing scores", () => {
    expect(isLowScore(site("low.example", { wss: 42 }))).toBe(true)
    expect(isLowScore(site("edge.example", { wss: 50 }))).toBe(false)
    expect(isLowScore(site("unknown.example", { wss: null }))).toBe(false)
  })

  it("orders sites with warning signs first, then lower scores", () => {
    const insights = buildSiteInsights(LEDGER)
    expect(insights.map(insight => insight.site.domain)).toEqual([
      "oldshop.example",
      "uncached.example",
      "cloudnotes.example",
    ])
    expect(insights[0].needsAttention).toBe(true)
    expect(insights[0].sensitiveFields).toEqual(["credit card"])
    expect(insights[1].needsAttention).toBe(false)
  })

  it("picks a concrete next step from the site record", () => {
    expect(siteAdviceKey(site("a.example", { wss: 42 }))).toBe("low-trust")
    expect(
      siteAdviceKey(
        site("b.example", {
          surprising: true,
          wss: null,
          reasons: ["not-recently-visited", "low-trust"],
        })
      )
    ).toBe("not-recently-visited")
    expect(siteAdviceKey(site("c.example", { surprising: true, reasons: ["dormant"] }))).toBe("dormant")
    expect(siteAdviceKey(site("d.example", { surprising: true, reasons: ["single-visit"] }))).toBe(
      "single-visit"
    )
    expect(siteAdviceKey(site("e.example"))).toBe("none")
  })
})

describe("company insights", () => {
  const mixed = watcher("Mixed", [
    "cloudnotes.example",
    "oldshop.example",
    "uncached.example",
  ])

  it("ties a company to flagged, low-scoring, and sensitive-data sites", () => {
    const [insight] = buildCompanyInsights([mixed], LEDGER, 4)
    expect(insight.share).toBe(75)
    expect(insight.flaggedSites).toEqual(["oldshop.example"])
    expect(insight.lowScoreSites).toEqual(["oldshop.example"])
    expect(insight.sensitiveSites).toEqual(["oldshop.example"])
  })

  it("ignores watched domains that hold no personal data in the site counts", () => {
    const other = watcher("Quiet", ["visited-only.example"], 1)
    const [insight] = buildCompanyInsights([other], LEDGER, 4)
    expect(insight.flaggedSites).toEqual([])
    expect(insight.lowScoreSites).toEqual([])
    expect(insight.sensitiveSites).toEqual([])
  })

  it("puts the company with the most warning-sign sites first", () => {
    const wide = watcher("Wide", ["cloudnotes.example"], 3)
    const flagged = watcher("Flagged", ["oldshop.example"])
    const insights = buildCompanyInsights([wide, flagged], LEDGER, 4)
    expect(topCompanyToLookInto(insights)?.watcher.organization).toBe("Flagged")
    expect(topCompanyToLookInto([])).toBeNull()
  })

  it("breaks a warning-site tie by sensitive sites, then coverage", () => {
    const spread = watcher("Spread", ["cloudnotes.example", "uncached.example"], 2)
    const sensitive = watcher("Sensitive", ["oldshop.example"], 1)
    const insights = buildCompanyInsights([spread, sensitive], LEDGER, 4)
    expect(topCompanyToLookInto(insights)?.watcher.organization).toBe("Sensitive")

    const wide = watcher("Wide", ["oldshop.example"], 3)
    const tie = buildCompanyInsights([sensitive, wide], LEDGER, 4)
    expect(topCompanyToLookInto(tie)?.watcher.organization).toBe("Wide")
  })

  it("sorts companies by coverage or by warning-sign sites", () => {
    const flaggedTwice = [...LEDGER, site("flag2.example", { wss: 40, surprising: true, reasons: ["single-visit"] })]
    const wide = watcher("Wide", ["cloudnotes.example", "uncached.example", "oldshop.example"], 8)
    const risky = watcher("Risky", ["oldshop.example", "flag2.example"], 2)
    const insights = buildCompanyInsights([wide, risky], flaggedTwice, 10)

    expect(sortCompanyInsights(insights, "sites").map(entry => entry.watcher.organization)).toEqual([
      "Wide",
      "Risky",
    ])
    expect(
      sortCompanyInsights(insights, "warnings").map(entry => entry.watcher.organization)
    ).toEqual(["Risky", "Wide"])
    expect(warningSiteCount(insights.find(entry => entry.watcher.organization === "Risky")!)).toBe(2)
  })
})
