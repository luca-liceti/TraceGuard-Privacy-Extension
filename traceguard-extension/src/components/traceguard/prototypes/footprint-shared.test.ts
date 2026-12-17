import { describe, expect, it } from "vitest"

import type { ExposureReport, SiteLedgerEntry, Watcher } from "@/lib/exposure"
import type { PIIDetectionEvent } from "@/lib/types"
import {
  buildWeekBuckets,
  filterLedgerSites,
  sortLedgerSites,
  totalHandovers,
  watcherShare,
} from "./footprint-shared"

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

function watcher(organization: string, siteCount: number): Watcher {
  return {
    organization,
    siteCount,
    trackerCount: siteCount,
    categories: ["analytics"],
    domains: [organization],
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

describe("chart helpers", () => {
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
    expect(watcherShare(watcher("tracker.example", 2), 8)).toBe(25)
    expect(watcherShare(watcher("tracker.example", 2), 0)).toBe(0)
  })
})

describe("buildWeekBuckets", () => {
  const DAY = 24 * 60 * 60 * 1000
  const since = 1_000_000_000
  const event = (timestamp: number, fieldType: string): PIIDetectionEvent => ({
    site: "site.example",
    fieldType,
    timestamp,
    siteWSS: 80,
    sensitivity: "MEDIUM",
    scoreImpact: -2,
  })

  it("counts events into seven day buckets and ignores events outside the window", () => {
    const events = [
      event(since - 1, "email"),
      event(since, "email"),
      event(since + 2 * DAY, "email"),
      event(since + 2 * DAY + 60_000, "password"),
      event(since + 7 * DAY, "phone"),
      event(since + 7 * DAY + 1, "email"),
    ]
    const buckets = buildWeekBuckets(since, events)
    expect(buckets).toHaveLength(7)
    expect(buckets.map(bucket => bucket.count)).toEqual([1, 0, 2, 0, 0, 0, 1])
  })
})
