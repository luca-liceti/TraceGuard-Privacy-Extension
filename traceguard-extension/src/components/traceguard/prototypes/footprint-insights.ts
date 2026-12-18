import { categoryLabelKey, LOW_TRUST_WSS } from "@/lib/exposure"
import type { ExposureReport, SiteLedgerEntry, SurpriseReason, Watcher } from "@/lib/exposure"
import { getBasePenalty } from "@/lib/pii"
import type { PIIDetectionEvent, UserSettings } from "@/lib/types"

/**
 * Pure aggregation and advice helpers for the Your Footprint prototypes.
 *
 * No React and no chrome.* calls, so the ordering, factor counts, and copy
 * rules can be tested on their own. Every number comes from the footprint
 * report and site ledger built by `src/lib/exposure.ts`.
 */

export type LedgerSortKey = "attention" | "site" | "fields" | "lastSeen" | "score"
export type LedgerSort = { key: LedgerSortKey; dir: "asc" | "desc" }
export type SiteSortOption = "attention" | "recent" | "lowScore" | "site" | "mostFields"

export function reasonLabelKey(reason: SurpriseReason): string {
  switch (reason) {
    case "single-visit":
      return "Visited once"
    case "dormant":
      return "Not visited in a long time"
    case "low-trust":
      return "Entered while the site scored low"
    case "not-recently-visited":
      return "Not in your recent sites"
  }
}

export function watcherShare(watcher: Watcher, sitesVisited: number): number {
  if (sitesVisited <= 0) return 0
  return Math.round((watcher.siteCount / sitesVisited) * 100)
}

/** Passwords, card details, and ID numbers use the top tier of `getBasePenalty`. */
export function isSensitiveField(fieldType: string): boolean {
  return getBasePenalty(fieldType) >= 8
}

/** True when the cached score sits below the low-trust threshold. */
export function isLowScore(site: SiteLedgerEntry): boolean {
  return site.wss !== null && site.wss < LOW_TRUST_WSS
}

export function siteNeedsAttention(site: SiteLedgerEntry): boolean {
  return site.surprising || isLowScore(site)
}

export type SiteAdviceKey =
  | "low-trust"
  | "not-recently-visited"
  | "dormant"
  | "single-visit"
  | "none"

/** Pick the most concrete next step for a site from its own recorded facts. */
export function siteAdviceKey(site: SiteLedgerEntry): SiteAdviceKey {
  if (site.reasons.includes("not-recently-visited")) return "not-recently-visited"
  if (site.reasons.includes("low-trust") || isLowScore(site)) return "low-trust"
  if (site.reasons.includes("dormant")) return "dormant"
  if (site.reasons.includes("single-visit")) return "single-visit"
  return "none"
}

export function siteAdviceText(site: SiteLedgerEntry, t: (key: string) => string): string {
  switch (siteAdviceKey(site)) {
    case "low-trust":
      return t("Check the site's privacy settings, and avoid entering payment or password details there until you trust it.")
    case "not-recently-visited":
      return t("Look at what the site holds, and check its privacy or account settings for a way to remove your data.")
    case "dormant":
      return t("Check whether the site still needs your data, and look for a way to remove it in its privacy or account settings.")
    case "single-visit":
      return t("Check whether the site still holds your data, and look for a way to remove it in its privacy or account settings.")
    case "none":
      return t("Open the site's details to see what loaded alongside your data.")
  }
}

export interface SiteInsight {
  site: SiteLedgerEntry
  lowScore: boolean
  needsAttention: boolean
}

/**
 * Site insights in the order that `sortLedgerSites` defines for attention, so
 * the list and the insights cannot drift apart.
 */
export function buildSiteInsights(ledger: SiteLedgerEntry[]): SiteInsight[] {
  return sortLedgerSites(ledger, { key: "attention", dir: "asc" }).map(site => ({
    site,
    lowScore: isLowScore(site),
    needsAttention: siteNeedsAttention(site),
  }))
}

export interface CompanyInsight {
  watcher: Watcher
  share: number
  /** Domains from this company's list where you entered personal data. */
  dataSites: string[]
  flaggedSites: string[]
  lowScoreSites: string[]
  sensitiveSites: string[]
}

/**
 * Tie each tracker company to the user's own site records, so the page can
 * show why a company stands out: forgotten sites, low scores, or high-risk data.
 */
export function buildCompanyInsights(
  watchers: Watcher[],
  ledger: SiteLedgerEntry[],
  sitesVisited: number
): CompanyInsight[] {
  const ledgerByDomain = new Map(ledger.map(site => [site.domain, site]))
  return watchers.map(watcher => {
    const sites = watcher.domains
      .map(domain => ledgerByDomain.get(domain))
      .filter((site): site is SiteLedgerEntry => site !== undefined)
    return {
      watcher,
      share: watcherShare(watcher, sitesVisited),
      dataSites: sites.map(site => site.domain),
      flaggedSites: sites.filter(site => site.surprising).map(site => site.domain),
      lowScoreSites: sites.filter(isLowScore).map(site => site.domain),
      sensitiveSites: sites.filter(site => site.fields.some(isSensitiveField)).map(site => site.domain),
    }
  })
}

export interface DataTypeInsight {
  fieldType: string
  siteCount: number
  /** Distinct sites holding this data type that carry a warning sign. */
  warningCount: number
}

/**
 * One row per data type with the number of sites that hold it and how many of
 * those sites need a look. The bar in the Explorer picker is built from this,
 * so the bar and the site list always agree.
 */
export function buildDataTypeInsights(
  report: ExposureReport,
  ledger: SiteLedgerEntry[]
): DataTypeInsight[] {
  return report.handedOver.map(group => {
    const holding = ledger.filter(site => site.fields.includes(group.fieldType))
    return {
      fieldType: group.fieldType,
      siteCount: group.siteCount,
      warningCount: holding.filter(siteNeedsAttention).length,
    }
  })
}

export interface WeekActivityDay {
  /** Local midnight at the start of the day. */
  start: number
  total: number
  risky: number
}

/**
 * Bucket personal-data handovers into local days that overlap the trailing
 * window `[since, now]`. The window is seven days long, so when it does not
 * start at midnight the first and last days are partial and the chart has
 * eight bars. Every event the digest counts lands in a bar.
 *
 * An event counts as risky when the site score at entry was below `threshold`,
 * the same threshold the weekly digest uses for its low-score list.
 */
export function buildWeekActivity(
  events: PIIDetectionEvent[],
  since: number,
  now: number,
  threshold: number = LOW_TRUST_WSS
): WeekActivityDay[] {
  const startDay = new Date(since)
  startDay.setHours(0, 0, 0, 0)
  const endDay = new Date(now)
  endDay.setHours(0, 0, 0, 0)

  const days: WeekActivityDay[] = []
  for (let day = new Date(startDay); day.getTime() <= endDay.getTime(); day.setDate(day.getDate() + 1)) {
    days.push({ start: day.getTime(), total: 0, risky: 0 })
  }

  for (const event of events) {
    if (!Number.isFinite(event.timestamp) || event.timestamp < since || event.timestamp > now) {
      continue
    }
    const eventDay = new Date(event.timestamp)
    eventDay.setHours(0, 0, 0, 0)
    const bucket = days.find(day => day.start === eventDay.getTime())
    if (!bucket) continue
    bucket.total += 1
    if (typeof event.siteWSS === "number" && event.siteWSS < threshold) {
      bucket.risky += 1
    }
  }

  return days
}

/** Distinct sites where a company appeared that also carry a forgotten flag or a low score. */
export function warningSiteCount(insight: CompanyInsight): number {
  return new Set([...insight.flaggedSites, ...insight.lowScoreSites]).size
}

export type CompanyOrder = "warnings" | "sites"

/**
 * Sort companies by coverage (the top repetitive offenders) or by the number
 * of distinct warning-sign sites (the least trustworthy by observed factors).
 * Ties fall back to wider coverage.
 */
export function sortCompanyInsights(
  insights: CompanyInsight[],
  order: CompanyOrder
): CompanyInsight[] {
  return [...insights].sort((a, b) => {
    if (order === "warnings") {
      const aWarnings = warningSiteCount(a)
      const bWarnings = warningSiteCount(b)
      if (aWarnings !== bWarnings) return bWarnings - aWarnings
    }
    if (a.watcher.siteCount !== b.watcher.siteCount) {
      return b.watcher.siteCount - a.watcher.siteCount
    }
    if (order === "warnings" && a.sensitiveSites.length !== b.sensitiveSites.length) {
      return b.sensitiveSites.length - a.sensitiveSites.length
    }
    if (a.watcher.trackerCount !== b.watcher.trackerCount) {
      return b.watcher.trackerCount - a.watcher.trackerCount
    }
    return a.watcher.organization.localeCompare(b.watcher.organization)
  })
}

/** The company to highlight first: most warning-sign sites, then wider coverage and more sensitive-data sites. */
export function topCompanyToLookInto(insights: CompanyInsight[]): CompanyInsight | null {
  return sortCompanyInsights(insights, "warnings")[0] ?? null
}

export function companyAdviceText(insight: CompanyInsight, t: (key: string) => string): string {
  const labels = insight.watcher.categories.map(category => categoryLabelKey(category).toLowerCase())
  if (labels.includes("advertising") || labels.includes("fingerprinting")) {
    return t("Limit ad tracking on the sites where it appears: decline optional cookies, opt out of personalized ads where a site asks, and clear cookies for sites you no longer use.")
  }
  if (labels.includes("social")) {
    return t("Limit social tracking on the sites where it appears: decline optional cookies, and check each site's privacy settings for embedded social plugins.")
  }
  if (labels.includes("analytics")) {
    return t("Decline optional analytics cookies on the sites where it appears.")
  }
  return t("Review the sites' privacy settings and decline optional cookies.")
}

export type PlanStyle = "small" | "deeper"
export type PlanTool = "contentBlocker" | "passwordManager" | "maskedCard" | "emailAlias"
export type PlanTopic = "card" | "forgotten" | "tracking" | "passwords" | "email"
export type PlanVariant = "habit" | "setup"

/**
 * TraceGuard settings that the plan's automatic setup maps to in the
 * extension. The preview saves the applied choice locally; dashboard wiring
 * should write these keys through storage.updateSettings and restore saved
 * values on undo.
 */
export const PLAN_PRIVACY_DEFAULTS: Readonly<Partial<UserSettings>> = {
  enablePIIDetection: true,
  notifications: true,
  enableCloudTosdr: false,
  enableLocalSummaries: false,
  enableLocalPolicyReports: false,
  logRetentionDays: 7,
}

interface PlanStepBase {
  variant: PlanVariant
  /** Domains the step points at, for inline site links. */
  sites: string[]
  /** Low-score domains the plan can add to TraceGuard's Flagged sites list. */
  guardSites: string[]
}

export interface CardPlanStep extends PlanStepBase {
  topic: "card"
  cardSites: number
  lowScoreSites: string[]
  threshold: number
  action: { kind: "open-site"; domain: string }
}

export interface ForgottenPlanStep extends PlanStepBase {
  topic: "forgotten"
  variant: "habit"
  action: { kind: "review-sites" }
}

export interface TrackingPlanStep extends PlanStepBase {
  topic: "tracking"
  organization: string
  siteCount: number
  sitesVisited: number
  categories: string[]
  action: { kind: "open-company"; organization: string }
}

export interface PasswordsPlanStep extends PlanStepBase {
  topic: "passwords"
  siteCount: number
  flaggedSites: string[]
  action: { kind: "show-field"; fieldType: "password" }
}

export interface EmailPlanStep extends PlanStepBase {
  topic: "email"
  siteCount: number
  flaggedSites: string[]
  action: { kind: "show-field"; fieldType: "email" }
}

export type PlanStep =
  | CardPlanStep
  | ForgottenPlanStep
  | TrackingPlanStep
  | PasswordsPlanStep
  | EmailPlanStep

export interface PrivacyPlan {
  steps: PlanStep[]
}

export interface PlanAutoSetupWork {
  guardSites: string[]
  draftSites: string[]
}

/** Sites and drafts that automatic setup can produce for the visible steps. */
export function planAutoSetupWork(steps: PlanStep[]): PlanAutoSetupWork {
  return {
    guardSites: Array.from(new Set(steps.flatMap(step => step.guardSites))),
    draftSites: Array.from(
      new Set(
        steps
          .filter(step => step.topic === "forgotten")
          .flatMap(step => step.sites)
      )
    ),
  }
}

export interface PendingPlanAutoSetup extends PlanAutoSetupWork {
  settings: boolean
}

/** Automatic fixes that are still missing for the visible steps. */
export function pendingPlanAutoSetup(
  steps: PlanStep[],
  state: { flaggedSites: string[]; preparedRequests: string[]; autoConfig: boolean }
): PendingPlanAutoSetup {
  const work = planAutoSetupWork(steps)
  return {
    guardSites: work.guardSites.filter(domain => !state.flaggedSites.includes(domain)),
    draftSites: work.draftSites.filter(domain => !state.preparedRequests.includes(domain)),
    settings: !state.autoConfig,
  }
}

/**
 * Build the short privacy plan from recorded browsing facts. The plan is
 * derived only from the footprint data and the user's chosen style and tools,
 * so the same inputs always produce the same steps. At most four steps are
 * returned so the plan stays a short set of actions, not an endless checklist.
 */
export function buildPrivacyPlan({
  report,
  ledger,
  style,
  tools,
}: {
  report: ExposureReport
  ledger: SiteLedgerEntry[]
  style: PlanStyle
  tools: PlanTool[]
}): PrivacyPlan {
  const toolSet = new Set(tools)
  const variant: PlanVariant = style === "deeper" ? "setup" : "habit"
  const normalizeField = (fieldType: string) => fieldType.toLowerCase().replace(/\s+/g, "")
  const hasField = (site: SiteLedgerEntry, names: string[]) =>
    site.fields.some(field => names.includes(normalizeField(field)))
  const candidates: Array<{ priority: number; step: PlanStep }> = []

  const cardFieldNames = ["creditcard", "card", "cvv"]
  const cardSites = ledger.filter(site => hasField(site, cardFieldNames))
  const cardDomains = new Set(cardSites.map(site => site.domain))
  // The card group carries reasons for the card handover itself. A low-trust
  // reason on another field at the same site must not make this claim.
  const lowScoreCardSites = [
    ...new Set(
      report.handedOver
        .filter(group => cardFieldNames.includes(normalizeField(group.fieldType)))
        .flatMap(group => group.sites)
        .filter(site => site.reasons.includes("low-trust"))
        .map(site => site.domain)
    ),
  ].filter(domain => cardDomains.has(domain))
  if (lowScoreCardSites.length > 0 && !toolSet.has("maskedCard")) {
    candidates.push({
      priority: 100,
      step: {
        topic: "card",
        variant,
        cardSites: cardSites.length,
        lowScoreSites: lowScoreCardSites,
        threshold: LOW_TRUST_WSS,
        sites: [],
        guardSites: lowScoreCardSites,
        action: { kind: "open-site", domain: lowScoreCardSites[0] },
      },
    })
  }

  const forgottenReasons = new Set<SurpriseReason>([
    "single-visit",
    "dormant",
    "not-recently-visited",
  ])
  const forgottenLedgerSites = ledger.filter(site =>
    site.reasons.some(reason => forgottenReasons.has(reason))
  )
  const forgottenSites = forgottenLedgerSites.map(site => site.domain)
  if (forgottenSites.length > 0) {
    candidates.push({
      priority: 95,
      step: {
        topic: "forgotten",
        variant: "habit",
        sites: forgottenSites,
        guardSites: forgottenLedgerSites.filter(isLowScore).map(site => site.domain),
        action: { kind: "review-sites" },
      },
    })
  }

  const sitesVisited = report.totals.sitesVisited
  const topCompany = topCompanyToLookInto(
    buildCompanyInsights(report.watchers, ledger, sitesVisited)
  )
  if (
    topCompany &&
    sitesVisited >= 2 &&
    topCompany.watcher.siteCount >= 2 &&
    topCompany.watcher.siteCount * 2 >= sitesVisited &&
    !toolSet.has("contentBlocker")
  ) {
    candidates.push({
      priority: 90,
      step: {
        topic: "tracking",
        variant,
        organization: topCompany.watcher.organization,
        siteCount: topCompany.watcher.siteCount,
        sitesVisited,
        categories: topCompany.watcher.categories,
        sites: [],
        guardSites: [],
        action: {
          kind: "open-company",
          organization: topCompany.watcher.organization,
        },
      },
    })
  }

  const passwordSites = ledger.filter(site => hasField(site, ["password"]))
  const flaggedPasswordSites = passwordSites
    .filter(siteNeedsAttention)
    .map(site => site.domain)
  if (passwordSites.length >= 2 && !toolSet.has("passwordManager")) {
    candidates.push({
      priority: 85,
      step: {
        topic: "passwords",
        variant,
        siteCount: passwordSites.length,
        flaggedSites: flaggedPasswordSites,
        sites: flaggedPasswordSites,
        guardSites: passwordSites.filter(isLowScore).map(site => site.domain),
        action: { kind: "show-field", fieldType: "password" },
      },
    })
  }

  const emailSites = ledger.filter(site => hasField(site, ["email"]))
  const flaggedEmailSites = emailSites.filter(siteNeedsAttention).map(site => site.domain)
  if (emailSites.length >= 3 && !toolSet.has("emailAlias")) {
    candidates.push({
      priority: 75,
      step: {
        topic: "email",
        variant,
        siteCount: emailSites.length,
        flaggedSites: flaggedEmailSites,
        sites: flaggedEmailSites,
        guardSites: emailSites.filter(isLowScore).map(site => site.domain),
        action: { kind: "show-field", fieldType: "email" },
      },
    })
  }

  candidates.sort((a, b) => b.priority - a.priority)
  return { steps: candidates.slice(0, 4).map(candidate => candidate.step) }
}

export function filterLedgerSites({
  ledger,
  query,
  fieldType,
  reviewOnly,
  allowedOnly,
  isAllowed,
}: {
  ledger: SiteLedgerEntry[]
  query: string
  fieldType: string
  reviewOnly: boolean
  allowedOnly: boolean
  isAllowed: (domain: string) => boolean
}): SiteLedgerEntry[] {
  const q = query.trim().toLowerCase()
  return ledger.filter(site => {
    if (reviewOnly && !site.surprising) return false
    if (allowedOnly && !isAllowed(site.domain)) return false
    if (fieldType !== "all" && !site.fields.includes(fieldType)) return false
    if (q && !site.domain.toLowerCase().includes(q)) return false
    return true
  })
}

export function sortLedgerSites(sites: SiteLedgerEntry[], sort: LedgerSort): SiteLedgerEntry[] {
  const direction = sort.dir === "asc" ? 1 : -1
  return [...sites].sort((a, b) => {
    switch (sort.key) {
      case "attention": {
        if (siteNeedsAttention(a) !== siteNeedsAttention(b)) {
          return siteNeedsAttention(a) ? -1 : 1
        }
        if (isLowScore(a) !== isLowScore(b)) return isLowScore(a) ? -1 : 1
        if (a.reasons.length !== b.reasons.length) return b.reasons.length - a.reasons.length
        const aScore = a.wss ?? LOW_TRUST_WSS - 1
        const bScore = b.wss ?? LOW_TRUST_WSS - 1
        if (aScore !== bScore) return aScore - bScore
        return a.domain.localeCompare(b.domain)
      }
      case "site":
        return a.domain.localeCompare(b.domain) * direction
      case "fields":
        return (a.fields.length - b.fields.length) * direction || a.domain.localeCompare(b.domain)
      case "lastSeen": {
        if (a.lastSeen === null && b.lastSeen === null) return a.domain.localeCompare(b.domain)
        if (a.lastSeen === null) return 1
        if (b.lastSeen === null) return -1
        return (a.lastSeen - b.lastSeen) * direction || a.domain.localeCompare(b.domain)
      }
      case "score": {
        if (a.wss === null && b.wss === null) return a.domain.localeCompare(b.domain)
        if (a.wss === null) return 1
        if (b.wss === null) return -1
        return (a.wss - b.wss) * direction || a.domain.localeCompare(b.domain)
      }
    }
  })
}
