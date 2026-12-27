import * as React from "react"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { useSettings } from "@/lib/useStorage"
import { StatusBadge } from "./status-badge"
import { useSettingsModal } from "./settings-context"

/**
 * Settings guide on Overview.
 *
 * Classification: the labels, defaults, current on/off states, and
 * data-sharing lines are Context. The header and footer buttons that open the
 * right Settings tab are Entitlement (direct control). The card states facts
 * about each setting and does not ask for a browsing behaviour change.
 */
function GuideItem({
  name,
  active,
  children,
}: {
  name: string
  active: boolean
  children: React.ReactNode
}) {
  const { t } = useTranslation()
  return (
    <li className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-medium">{name}</p>
        <StatusBadge tone="neutral">{active ? t("On") : t("Off")}</StatusBadge>
      </div>
      <p className="text-sm text-muted-foreground">{children}</p>
    </li>
  )
}

export function SettingsGuideCard({ className }: { className?: string } = {}) {
  const { t } = useTranslation()
  const settings = useSettings()
  const { setSettingsOpen, setActiveTab } = useSettingsModal()
  const idPrefix = React.useId().replace(/:/g, "")
  const onById = `${idPrefix}-on-by-default`
  const offById = `${idPrefix}-off-by-default`

  const enabled = settings?.enabled ?? true
  const piiDetection = settings?.enablePIIDetection ?? true
  const liveRatings = settings?.enableCloudTosdr ?? false
  const domainAge = settings?.domainAgeLookup ?? false
  const localSummaries = settings?.enableLocalSummaries ?? false
  const localPolicyReports = settings?.enableLocalPolicyReports ?? false
  const diagnostics = settings?.devMode ?? false

  const openSettings = (tab: string, trigger: HTMLElement | null) => {
    setActiveTab(tab)
    setSettingsOpen(true, trigger)
  }

  return (
    <Card className={className}>
      <CardHeader className="flex flex-col gap-3 space-y-0 p-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <CardTitle>
            <h2>{t("Settings guide")}</h2>
          </CardTitle>
          <CardDescription>
            {t("TraceGuard works with the defaults. Some optional features send data to other services or local Ollama.")}
          </CardDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          onClick={(event) => openSettings("privacy", event.currentTarget)}
        >
          {t("Open Privacy settings")}
        </Button>
      </CardHeader>
      <CardContent className="p-6 pt-0">
        <div className="grid gap-5 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <section aria-labelledby={onById} className="space-y-3">
            <h3 id={onById} className="text-sm font-semibold">
              {t("On by default")}
            </h3>
            <ul className="space-y-3">
              <GuideItem name={t("Extension Enabled")} active={enabled}>
                {t("Turns site analysis, personal-information checks, and recording on or off.")}
              </GuideItem>
              <GuideItem name={t("Personal Information Detection")} active={piiDetection}>
                {t("Detects when you enter personal information on websites.")}
              </GuideItem>
            </ul>
          </section>
          <section aria-labelledby={offById} className="space-y-3">
            <h3 id={offById} className="text-sm font-semibold">
              {t("Off by default")}
            </h3>
            <ul className="space-y-3">
              <GuideItem name={t("Live Rating Lookup")} active={liveRatings}>
                {t("Checks ToS;DR when a local rating is missing or stale. Sends the site domain to ToS;DR.")}
              </GuideItem>
              <GuideItem name={t("Look up domain age when I visit a site")} active={domainAge}>
                {t("Shows the registration date and registrar. Sends the site domain to the public registry, which sees your IP address.")}
              </GuideItem>
              <GuideItem name={t("Local AI Summaries")} active={localSummaries}>
                {t("Needs Ollama on this computer. Sends domains, scores, and counts to Ollama.")}
              </GuideItem>
              <GuideItem name={t("Local Policy Reports")} active={localPolicyReports}>
                {t("Needs Ollama with a 9B+ model such as qwen3.5:9b. Fetches policy pages, so hosts see your IP. Ollama gets the text; a fallback tab may use your session.")}
              </GuideItem>
            </ul>
          </section>
        </div>
        <div className="mt-5 flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
          <ul className="min-w-0 flex-1 space-y-3">
            <GuideItem name={t("Diagnostics")} active={diagnostics}>
              {t("Used when reporting a problem. Records local errors until the browser closes.")}
            </GuideItem>
          </ul>
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={(event) => openSettings("about", event.currentTarget)}
          >
            {t("Open About settings")}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
