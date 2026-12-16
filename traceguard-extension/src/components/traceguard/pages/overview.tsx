import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { Activity, AlertCircle } from "lucide-react"

import { ChartAreaInteractive } from "@/components/chart-area-interactive"
import { DataTable, SiteVisit } from "@/components/data-table"
import { SectionCards } from "@/components/section-cards"
import { RadialChartScore } from "@/components/radial-chart-score"
import { SummaryCard } from "@/components/sidepanel/summary-card"
import { EmptyState } from "@/components/traceguard/empty-state"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { LoadingSpinner } from "@/components/ui/pending"
import {
  useAppStateState,
  useDetectorLogsState,
  useExposureReport,
  useLocalPolicyGrades,
  useScoreHistoryState,
  useSettingsState,
} from "@/lib/useStorage"
import { DetectorType } from "@/lib/types"
import { WSS_WEIGHTS } from "@/lib/scoring"
import { buildLogSummaryRequest } from "@/lib/ai/facts"

export default function OverviewPage() {
  const { t } = useTranslation()
  const appState = useAppStateState()
  const scoreHistory = useScoreHistoryState()
  const detectorLogsState = useDetectorLogsState()
  const exposure = useExposureReport()
  const settingsState = useSettingsState()
  // Grades from the local policy report, for sites ToS;DR has not rated.
  const localPolicyGrades = useLocalPolicyGrades()

  const detectorLogs = detectorLogsState.logs
  const { siteCache, report, piiEvents, isLoading: isExposureLoading, error: exposureError, reload: reloadExposure } = exposure
  const history = scoreHistory.history ?? []
  const threshold = settingsState.settings?.wssThreshold ?? 60

  const isLoading = appState.isLoading
    || scoreHistory.isLoading
    || detectorLogsState.isLoading
    || isExposureLoading
    || settingsState.isLoading
  const error = appState.error
    || scoreHistory.error
    || detectorLogsState.error
    || exposureError
    || settingsState.error

  const retryAll = () => {
    appState.reload()
    scoreHistory.reload()
    detectorLogsState.reload()
    reloadExposure()
    settingsState.reload()
  }

  const groupedVisits = useMemo(() => {
    const groups = new Map<string, { domain: string; timestamp: number; wss: number; detectors: Record<string, { score: number, details: any }> }>()

    const sortedLogs = [...detectorLogs].sort((a, b) => b.timestamp - a.timestamp)

    for (const log of sortedLogs) {
      const timeWindow = Math.floor(log.timestamp / 5000) * 5000
      const key = `${log.domain}-${timeWindow}`

      if (!groups.has(key)) {
        groups.set(key, {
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
      const inputsDetails = (journalInputs?.sensitive ?? 0) > 0
        ? journalInputs
        : (cachedDetails.input?.sensitive ?? 0) > 0
          ? cachedDetails.input
          : journalInputs ?? cachedDetails.input;

      const policyDetails = Object.keys(group.detectors.policy?.details || {}).length > 0
        ? group.detectors.policy?.details
        : cachedDetails.policy;

      const reputationDetails = Object.keys(group.detectors.reputation?.details || {}).length > 0 && group.detectors.reputation?.details?.status
        ? group.detectors.reputation?.details
        : { status: group.detectors.reputation?.score === 100 ? 'Clean' : group.detectors.reputation?.score === 0 ? 'Blacklisted' : 'Suspicious' };

      const enriched = siteCache[group.domain]?.enrichedDetails

      const trackersCount = enriched?.trackers?.summary?.total ?? trackingDetails?.trackerCount ?? trackingDetails?.count ?? 0
      const cookiesCount = enriched?.cookies?.summary?.total ?? cookiesDetails?.tracking ?? 0
      const sensitiveInputsCount = inputsDetails?.sensitive ?? 0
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
        id: `${group.domain}-${group.timestamp}`,
        domain: group.domain,
        timestamp: group.timestamp,
        wss,
        safetyLevel,
        trackers: trackersCount,
        cookies: cookiesCount,
        inputs: sensitiveInputsCount > 0 ? "Yes" : "No",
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
  const isEmpty = !isLoading && !error
    && !report.hasData
    && groupedVisits.length === 0
    && history.length === 0

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">{t("Overview")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("Your privacy score, recent site activity, and the sites where you typed personal data.")}
        </p>
        {sitesAnalyzed > 0 && (
          <p className="mt-1 text-sm text-muted-foreground">
            {sitesAnalyzed === 1
              ? t("Based on one site analyzed on this device.")
              : t("Based on {{count}} sites analyzed on this device.", { count: sitesAnalyzed })}
          </p>
        )}
      </div>

      {error && !isLoading ? (
        <Card role="alert">
          <CardContent className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <AlertCircle className="size-5 text-muted-foreground" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-medium">{t("Could not load your overview")}</p>
              <p className="mx-auto max-w-sm text-xs text-muted-foreground">
                {t("Your data is still on this device. Try again to reload it.")}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={retryAll}>
              {t("Try again")}
            </Button>
          </CardContent>
        </Card>
      ) : isLoading ? (
        <Card>
          <CardContent className="flex items-center justify-center py-12">
            <LoadingSpinner label={t("Loading...")} />
          </CardContent>
        </Card>
      ) : isEmpty ? (
        <Card>
          <CardContent>
            <EmptyState
              icon={Activity}
              title={t("No data yet")}
              description={t("Your privacy score and recent site activity will appear here after you browse.")}
            />
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6">
            <div className="h-full lg:col-span-1">
              <RadialChartScore
                state={appState.state}
                history={history}
                piiEvents={piiEvents}
              />
            </div>
            <div className="h-full lg:col-span-2">
              <ChartAreaInteractive history={history} />
            </div>
          </div>
          <SectionCards report={report} siteCache={siteCache} threshold={threshold} />
          <SummaryCard request={buildLogSummaryRequest(siteCache, piiEvents)} />
          <DataTable data={groupedVisits} siteCache={siteCache} />
        </>
      )}
    </div>
  )
}
