import { categoryLabelKey, LOW_TRUST_WSS } from "@/lib/exposure"
import type { ExposureReport, SiteLedgerEntry, SurpriseReason, Watcher } from "@/lib/exposure"
import { getBasePenalty } from "@/lib/pii"

/**
 * Pure aggregation and advice helpers for the Your Footprint prototypes.
 *
 * No React and no chrome.* calls, so the ordering, factor counts, and copy
 * rules can be tested on their own. Every number comes from the footprint
 * report and site ledger built by `src/lib/exposure.ts`.
 */

export type LedgerSortKey = "site" | "fields" | "lastSeen" | "score"
export type LedgerSort = { key: LedgerSortKey; dir: "asc" | "desc" }
export type SiteSortOption = "recent" | "lowScore" | "site" | "mostFields"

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

export function totalHandovers(report: ExposureReport): number {
  return report.handedOver.reduce((sum, group) => sum + group.siteCount, 0)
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
  sensitiveFields: string[]
  needsAttention: boolean
}

/**
 * Order sites by the urgency of their warning signs: flagged and low-scoring
 * sites first, then more reasons, lower scores, and unscored sites near the top.
 */
export function buildSiteInsights(ledger: SiteLedgerEntry[]): SiteInsight[] {
  const insights: SiteInsight[] = ledger.map(site => ({
    site,
    lowScore: isLowScore(site),
    sensitiveFields: site.fields.filter(isSensitiveField),
    needsAttention: siteNeedsAttention(site),
  }))

  insights.sort((a, b) => {
    if (a.needsAttention !== b.needsAttention) return a.needsAttention ? -1 : 1
    if (a.lowScore !== b.lowScore) return a.lowScore ? -1 : 1
    if (a.site.reasons.length !== b.site.reasons.length) {
      return b.site.reasons.length - a.site.reasons.length
    }
    const aScore = a.site.wss ?? LOW_TRUST_WSS - 1
    const bScore = b.site.wss ?? LOW_TRUST_WSS - 1
    if (aScore !== bScore) return aScore - bScore
    return a.site.domain.localeCompare(b.site.domain)
  })

  return insights
}

export interface CompanyInsight {
  watcher: Watcher
  share: number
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
      flaggedSites: sites.filter(site => site.surprising).map(site => site.domain),
      lowScoreSites: sites.filter(isLowScore).map(site => site.domain),
      sensitiveSites: sites.filter(site => site.fields.some(isSensitiveField)).map(site => site.domain),
    }
  })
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
