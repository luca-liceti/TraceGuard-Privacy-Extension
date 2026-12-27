import React, { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { ChartAreaInteractive } from "@/components/chart-area-interactive"
import { DataTable, SiteVisit } from "@/components/data-table"
import { SectionCards } from "@/components/section-cards"
import { RadialChartScore } from "@/components/radial-chart-score"
import { useActivityLogs, useDetectorLogs, useLocalPolicyGrades, useSiteCache } from "@/lib/useStorage"
import { DetectorType } from "@/lib/types"
import { WSS_WEIGHTS } from "@/lib/scoring"
import { SummaryCard } from "@/components/sidepanel/summary-card"
import { PageHeader } from "@/components/traceguard/page-header"
import { SettingsGuideCard } from "@/components/traceguard/settings-guide"
import { buildLogSummaryRequest } from "@/lib/ai/facts"

export default function OverviewPage() {
  const { t } = useTranslation()
  const detectorLogs = useDetectorLogs()
  const handovers = useActivityLogs()
  const { siteCache } = useSiteCache()
  // Grades from the local policy report, for sites ToS;DR has not rated.
  const localPolicyGrades = useLocalPolicyGrades()
  const [timeRange, setTimeRange] = React.useState("1d")

  const groupedVisits = useMemo(() => {
    const groups = new Map<string, { id: string; visitId?: string; domain: string; timestamp: number; wss: number; detectors: Record<string, { score: number, details: any }> }>()

    const sortedLogs = [...detectorLogs].sort((a, b) => b.timestamp - a.timestamp)

    for (const log of sortedLogs) {
      const timeWindow = Math.floor(log.timestamp / 5000) * 5000
      // New logs share a visitId across the six detectors of one navigation.
      // Two quick revisits inside five seconds stay separate rows; older logs
      // still fall back to the time window.
      const key = log.visitId ? `visit:${log.visitId}` : `${log.domain}-${timeWindow}`

      if (!groups.has(key)) {
        groups.set(key, {
          id: key,
          visitId: log.visitId,
          domain: log.domain,
          timestamp: log.timestamp,
          wss: 0,
          detectors: {}
        })
      }

      const group = groups.get(key)!
      group.detectors[log.detector] = { score: log.score, details: log.details || {} }
    }

    // The canonical weights live in scoring.ts (explainWSS). Detector log names
    // ("inputs") are mapped onto the ScoreBreakdown keys ("input") so this
    // fallback can never disagree with the popup, the side panel, or the score
    // the background worker stored.
    const weights: Record<string, number> = {
      reputation: WSS_WEIGHTS.reputation,
      tracking: WSS_WEIGHTS.tracking,
      cookies: WSS_WEIGHTS.cookies,
      fingerprinting: WSS_WEIGHTS.fingerprinting,
      inputs: WSS_WEIGHTS.input,
      policy: WSS_WEIGHTS.policy,
      permissions: 0
    }

    const getSafetyLevel = (wss: number): string => {
      if (wss >= 80) return "Excellent"
      if (wss >= 60) return "Good"
      if (wss >= 40) return "Fair"
      if (wss >= 20) return "Poor"
      return "Critical"
    }

    const visits: SiteVisit[] = []

    for (const group of groups.values()) {
      let totalScore = 0
      let totalWeight = 0

      for (const [detector, data] of Object.entries(group.detectors)) {
        const weight = weights[detector as DetectorType] || 0
        totalScore += data.score * weight
        totalWeight += weight
      }

      // Prefer the canonical WSS from the site cache (computed by the
      // background scorer) so the table always matches the popup/side panel
      // for the same site. Fall back to a local weighted average only for
      // domains the cache no longer holds (e.g. after a cache clear).
      const wss = siteCache[group.domain]?.wss ?? (totalWeight > 0 ? Math.round(totalScore / totalWeight) : 0)
      const safetyLevel = getSafetyLevel(wss)
      
      const cachedDetails = siteCache[group.domain]?.detectionDetails || {};

      const trackingDetails = Object.keys(group.detectors.tracking?.details || {}).length > 0 
        ? group.detectors.tracking?.details 
        : cachedDetails.tracking;

      const cookiesDetails = Object.keys(group.detectors.cookies?.details || {}).length > 0 
        ? group.detectors.cookies?.details 
        : cachedDetails.cookies;
      
      // The activity journal records the page state at navigation time only;
      // forms rendered later by SPAs (e.g. a multi-step signup that asks for
      // an SSN on a later step) appear in the site cache's latest analysis
      // instead. Prefer the fresher cache when it reports sensitive fields the
      // journal missed, so a site's details stay accurate after a re-analysis.
      const journalInputs = group.detectors.inputs?.details;
      const cachedInputs = cachedDetails.input;
      const inputCount = (input: any) => Math.max(
        input?.total ?? 0,
        input?.sensitive ?? 0,
        input?.types?.length ?? 0,
      );
      const inputsDetails = inputCount(cachedInputs) >= inputCount(journalInputs)
        ? cachedInputs ?? journalInputs
        : journalInputs ?? cachedInputs;

      const policyDetails = Object.keys(group.detectors.policy?.details || {}).length > 0 
        ? group.detectors.policy?.details 
        : cachedDetails.policy;

      const reputationDetails = Object.keys(group.detectors.reputation?.details || {}).length > 0 && group.detectors.reputation?.details?.status
        ? group.detectors.reputation?.details 
        : { status: group.detectors.reputation?.score === 100 ? 'Clean' : group.detectors.reputation?.score === 0 ? 'Blacklisted' : 'Suspicious' };

      const enriched = siteCache[group.domain]?.enrichedDetails

      const trackersCount = enriched?.trackers?.summary?.total ?? trackingDetails?.trackerCount ?? trackingDetails?.count ?? 0
      const cookiesCount = enriched?.cookies?.summary?.total ?? cookiesDetails?.tracking ?? 0
      const inputFieldCount = Math.max(
        inputsDetails?.total ?? 0,
        inputsDetails?.sensitive ?? 0,
        inputsDetails?.types?.length ?? 0,
      )
      const reputationStatus = reputationDetails?.status ?? "Unknown"
      // A ToS;DR rating wins; otherwise show the grade this device generated,
      // which is what the site details panel already shows.
      const policyRatedByTosdr = policyDetails?.source === 'tosdr' && Boolean(policyDetails?.grade)
      const policyGrade = policyRatedByTosdr
        ? String(policyDetails.grade)
        : localPolicyGrades[group.domain] ?? policyDetails?.grade ?? "N/A"

      const finalDetails = {
         tracking: { details: trackingDetails },
         cookies: { details: cookiesDetails },
         inputs: { details: inputsDetails },
         policy: { details: policyDetails },
         reputation: { details: reputationDetails }
      }

      const headersGrade = enriched?.headers?.summary?.grade ?? undefined
      const fingerprintingAttempts = enriched?.fingerprinting?.summary?.totalAttempts ?? undefined

      visits.push({
        id: group.id,
        visitId: group.visitId,
        domain: group.domain,
        timestamp: group.timestamp,
        wss,
        safetyLevel,
        trackers: trackersCount,
        cookies: cookiesCount,
        inputs: inputFieldCount > 0 ? "Yes" : "No",
        reputation: reputationStatus,
        policy: policyGrade,
        headersGrade,
        fingerprintingAttempts,
        details: finalDetails
      })
    }

    return visits
  }, [detectorLogs, siteCache, localPolicyGrades])

  // The denominator behind every count on this page, stated as provenance rather
  // than shown as a metric. It lets the reader interpret a small number as "few
  // sites analyzed" instead of "low risk". Matches sitesVisited in the report.
  const sitesAnalyzed = Object.keys(siteCache).length

  return (
    <>
      <PageHeader
        title={t("Overview")}
        description={t("Your privacy score, activity trends, and the sites you have visited.")}
        meta={sitesAnalyzed > 0
          ? (sitesAnalyzed === 1
            ? t("Based on one site analyzed on this device.")
            : t("Based on {{count}} sites analyzed on this device.", { count: sitesAnalyzed }))
                    : undefined
        }
      />
      <SettingsGuideCard />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 lg:gap-6">
        <div className="md:col-span-1 h-full">
          <RadialChartScore timeRange={timeRange} />
        </div>
        <div className="md:col-span-2 h-full">
          <ChartAreaInteractive timeRange={timeRange} onTimeRangeChange={setTimeRange} />
        </div>
      </div>
      <SectionCards />
      <SummaryCard request={buildLogSummaryRequest(siteCache, handovers)} />
      <DataTable data={groupedVisits} siteCache={siteCache} />
    </>
  )
}
