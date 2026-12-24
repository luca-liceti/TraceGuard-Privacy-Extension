import { describe, expect, it } from "vitest"

import type { ExposureReport, SiteLedgerEntry, Watcher } from "@/lib/exposure"
import type { PIIDetectionEvent } from "@/lib/types"
import {
  PLAN_PRIVACY_DEFAULTS,
  buildCompanyInsights,
  buildDataTypeInsights,
  buildPrivacyPlan,
  buildSiteInsights,
  buildWeekActivity,
  filterLedgerSites,
  isLowScore,
  isSensitiveField,
  pendingPlanAutoSetup,
  planAutoSetupWork,
  siteAdviceKey,
  sortCompanyInsights,
  sortLedgerSites,
  topCompanyToLookInto,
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

  it("puts sites that need attention first, matching the site insights order", () => {
    const byAttention = sortLedgerSites(LEDGER, { key: "attention", dir: "asc" })
    expect(byAttention.map(entry => entry.domain)).toEqual(
      buildSiteInsights(LEDGER).map(insight => insight.site.domain)
    )
  })
})

describe("data type insights", () => {
  it("reports flagged and warning-sign counts for each data type", () => {
    const report = {
      handedOver: [
        { fieldType: "email", siteCount: 2, surprisingCount: 1 },
        { fieldType: "password", siteCount: 1, surprisingCount: 0 },
        { fieldType: "phone", siteCount: 1, surprisingCount: 0 },
      ],
    } as ExposureReport
    const insights = buildDataTypeInsights(report, LEDGER)
    expect(insights).toEqual([
      { fieldType: "email", siteCount: 2, warningCount: 1 },
      { fieldType: "password", siteCount: 1, warningCount: 0 },
      { fieldType: "phone", siteCount: 1, warningCount: 0 },
    ])
  })
})

describe("weekly activity", () => {
  const DAY = 24 * 60 * 60 * 1000
  function event(timestamp: number, siteWSS: number): PIIDetectionEvent {
    return {
      timestamp,
      site: "site.example",
      fieldType: "email",
      sensitivity: "MEDIUM",
      siteWSS,
      scoreImpact: -2,
    }
  }

  it("keeps every handover in the trailing window, including the partial first day", () => {
    const now = new Date(2026, 11, 17, 12, 0, 0).getTime()
    const since = now - 7 * DAY
    const events = [
      event(new Date(2026, 11, 10, 15, 0, 0).getTime(), 40),
      event(new Date(2026, 11, 17, 10, 0, 0).getTime(), 80),
      event(new Date(2026, 11, 16, 10, 0, 0).getTime(), 40),
      event(new Date(2026, 11, 16, 11, 0, 0).getTime(), 55),
      event(new Date(2026, 11, 10, 10, 0, 0).getTime(), 40),
      event(new Date(2026, 11, 17, 14, 0, 0).getTime(), 80),
    ]
    const days = buildWeekActivity(events, since, now, 50)
    expect(days).toHaveLength(8)
    expect(days[0].start).toBe(new Date(2026, 11, 10, 0, 0, 0, 0).getTime())
    expect(days[0].total).toBe(1)
    expect(days[0].risky).toBe(1)
    expect(days[6].total).toBe(2)
    expect(days[6].risky).toBe(1)
    expect(days[7].total).toBe(1)
    expect(days[7].risky).toBe(0)
    expect(days.reduce((sum, day) => sum + day.total, 0)).toBe(4)
  })
})

describe("summary helpers", () => {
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
    expect(insight.dataSites).toEqual([
      "cloudnotes.example",
      "oldshop.example",
      "uncached.example",
    ])
    expect(insight.flaggedSites).toEqual(["oldshop.example"])
    expect(insight.lowScoreSites).toEqual(["oldshop.example"])
    expect(insight.sensitiveSites).toEqual(["oldshop.example"])
  })

  it("ignores watched domains that hold no personal data in the site counts", () => {
    const other = watcher("Quiet", ["visited-only.example"], 1)
    const [insight] = buildCompanyInsights([other], LEDGER, 4)
    expect(insight.dataSites).toEqual([])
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

describe("privacy plan", () => {
  const report = {
    handedOver: [
      {
        fieldType: "credit card",
        siteCount: 2,
        surprisingCount: 1,
        sites: [
          {
            domain: "shop.example",
            firstSeen: 1000,
            lastSeen: 1000,
            visitCount: 4,
            wss: 42,
            surprising: true,
            reasons: ["low-trust"],
          },
          {
            domain: "travel.example",
            firstSeen: 1000,
            lastSeen: 1000,
            visitCount: 4,
            wss: 75,
            surprising: false,
            reasons: [],
          },
        ],
      },
    ],
    watchers: [watcher("Google", [
      "shop.example",
      "travel.example",
      "old.example",
      "once.example",
      "notes.example",
    ], 5)],
    totals: {
      fieldTypes: 2,
      domains: 5,
      organizations: 1,
      trackers: 5,
      sitesVisited: 5,
      surprising: 3,
      highTrustShare: 40,
    },
    closedSites: [],
    hasData: true,
  } as ExposureReport
  const ledger = [
    site("shop.example", {
      fields: ["email", "credit card"],
      wss: 42,
      surprising: true,
      reasons: ["low-trust"],
    }),
    site("travel.example", { fields: ["email", "credit card"], wss: 75, visitCount: 4 }),
    site("old.example", {
      fields: ["email"],
      wss: 80,
      surprising: true,
      reasons: ["dormant"],
    }),
    site("once.example", {
      fields: ["email", "password"],
      wss: 70,
      visitCount: 1,
      surprising: true,
      reasons: ["single-visit"],
    }),
    site("notes.example", { fields: ["email", "password"], wss: 88, visitCount: 9 }),
  ]

  it("builds up to four steps from the strongest patterns", () => {
    const { steps } = buildPrivacyPlan({ report, ledger, style: "small", tools: [] })
    expect(steps.map(step => step.topic)).toEqual([
      "card",
      "forgotten",
      "tracking",
      "passwords",
    ])
    expect(steps[0]).toMatchObject({
      variant: "habit",
      cardSites: 2,
      lowScoreSites: ["shop.example"],
      guardSites: ["shop.example"],
      threshold: 50,
      action: { kind: "open-site", domain: "shop.example" },
    })
    expect(steps[1]).toMatchObject({
      sites: ["old.example", "once.example"],
      guardSites: [],
      action: { kind: "review-sites" },
    })
    expect(steps[2]).toMatchObject({
      organization: "Google",
      siteCount: 5,
      sitesVisited: 5,
      guardSites: [],
      action: { kind: "open-company", organization: "Google" },
    })
    expect(steps[3]).toMatchObject({
      siteCount: 2,
      flaggedSites: ["once.example"],
      guardSites: [],
      action: { kind: "show-field", fieldType: "password" },
    })
  })

  it("lists only low-score sites for automatic Flagged sites setup", () => {
    const ledgerWithLow = [
      ...ledger,
      site("low-notes.example", {
        fields: ["email", "password"],
        wss: 42,
        surprising: true,
        reasons: ["dormant"],
      }),
    ]
    const { steps } = buildPrivacyPlan({
      report,
      ledger: ledgerWithLow,
      style: "small",
      tools: ["contentBlocker"],
    })
    expect(steps.map(step => step.topic)).toEqual([
      "card",
      "forgotten",
      "passwords",
      "email",
    ])
    expect(steps.find(step => step.topic === "card")?.guardSites).toEqual([
      "shop.example",
    ])
    expect(steps.find(step => step.topic === "forgotten")?.guardSites).toEqual([
      "low-notes.example",
    ])
    expect(steps.find(step => step.topic === "passwords")?.guardSites).toEqual([
      "low-notes.example",
    ])
    expect(steps.find(step => step.topic === "email")?.guardSites).toEqual([
      "shop.example",
      "low-notes.example",
    ])
  })

  it("collects guard sites and drafts and reports pending automatic fixes", () => {
    const steps = buildPrivacyPlan({ report, ledger, style: "small", tools: [] }).steps
    expect(planAutoSetupWork(steps)).toEqual({
      guardSites: ["shop.example"],
      draftSites: ["old.example", "once.example"],
    })
    expect(
      planAutoSetupWork(steps.filter(step => step.topic !== "forgotten"))
    ).toEqual({
      guardSites: ["shop.example"],
      draftSites: [],
    })
    expect(
      pendingPlanAutoSetup(steps, {
        flaggedSites: [],
        preparedRequests: [],
        autoConfig: false,
      })
    ).toEqual({
      guardSites: ["shop.example"],
      draftSites: ["old.example", "once.example"],
      settings: true,
    })
    expect(
      pendingPlanAutoSetup(steps, {
        flaggedSites: ["shop.example"],
        preparedRequests: [],
        autoConfig: true,
      })
    ).toEqual({
      guardSites: [],
      draftSites: ["old.example", "once.example"],
      settings: false,
    })
    expect(
      pendingPlanAutoSetup(steps, {
        flaggedSites: ["shop.example"],
        preparedRequests: ["old.example", "once.example"],
        autoConfig: true,
      })
    ).toEqual({ guardSites: [], draftSites: [], settings: false })
  })

  it("maps automatic privacy defaults to TraceGuard settings keys", () => {
    expect(PLAN_PRIVACY_DEFAULTS).toEqual({
      enablePIIDetection: true,
      notifications: true,
      enableCloudTosdr: false,
      enableLocalSummaries: false,
      enableLocalPolicyReports: false,
      logRetentionDays: 7,
    })
  })

  it("skips steps for tools the user already uses", () => {
    const topicsFor = (tools: Parameters<typeof buildPrivacyPlan>[0]["tools"]) =>
      buildPrivacyPlan({ report, ledger, style: "small", tools }).steps.map(step => step.topic)

    expect(topicsFor(["contentBlocker"])).toEqual(["card", "forgotten", "passwords", "email"])
    expect(topicsFor(["passwordManager"])).toEqual(["card", "forgotten", "tracking", "email"])
    expect(topicsFor(["maskedCard"])).toEqual(["forgotten", "tracking", "passwords", "email"])
    expect(topicsFor(["maskedCard", "emailAlias"])).toEqual([
      "forgotten",
      "tracking",
      "passwords",
    ])
    expect(topicsFor(["contentBlocker", "passwordManager", "maskedCard", "emailAlias"])).toEqual([
      "forgotten",
    ])
  })

  it("uses card-handover reasons for the card claim, not another field's warning", () => {
    const reportWithoutCardWarning = {
      ...report,
      handedOver: [
        {
          fieldType: "credit card",
          siteCount: 2,
          surprisingCount: 0,
          sites: [
            {
              domain: "shop.example",
              firstSeen: 1000,
              lastSeen: 1000,
              visitCount: 4,
              wss: 42,
              surprising: false,
              reasons: [],
            },
            {
              domain: "travel.example",
              firstSeen: 1000,
              lastSeen: 1000,
              visitCount: 4,
              wss: 75,
              surprising: false,
              reasons: [],
            },
          ],
        },
      ],
    } as ExposureReport
    const { steps } = buildPrivacyPlan({
      report: reportWithoutCardWarning,
      ledger,
      style: "small",
      tools: [],
    })
    expect(steps.some(step => step.topic === "card")).toBe(false)
  })

  it("switches setup steps on and keeps forgotten-sites cleanup a habit", () => {
    const { steps } = buildPrivacyPlan({ report, ledger, style: "deeper", tools: [] })
    expect(steps.map(step => `${step.topic}:${step.variant}`)).toEqual([
      "card:setup",
      "forgotten:habit",
      "tracking:setup",
      "passwords:setup",
    ])
  })

  it("returns no steps when there is no plan-worthy pattern", () => {
    const plain = {
      handedOver: [],
      watchers: [],
      totals: {
        fieldTypes: 1,
        domains: 1,
        organizations: 0,
        trackers: 0,
        sitesVisited: 1,
        surprising: 0,
        highTrustShare: null,
      },
      closedSites: [],
      hasData: true,
    } as ExposureReport
    expect(
      buildPrivacyPlan({
        report: plain,
        ledger: [site("plain.example", { fields: ["name"] })],
        style: "small",
        tools: [],
      }).steps
    ).toEqual([])
  })
})
