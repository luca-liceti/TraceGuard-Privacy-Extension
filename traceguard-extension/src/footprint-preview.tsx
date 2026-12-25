import React from "react"
import ReactDOM from "react-dom/client"
import { useTranslation } from "react-i18next"
import { Award, FlaskConical, Landmark, Layers, Lightbulb, Moon, Sun } from "lucide-react"

import { ThemeProvider, useTheme } from "@/components/theme-provider"
import { StatusBadge } from "@/components/traceguard/status-badge"
import { Button } from "@/components/ui/button"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Toaster, toast } from "@/components/ui/toast"
import { FootprintExplorer } from "@/components/traceguard/prototypes/footprint-explorer"
import { FootprintAdvisor } from "@/components/traceguard/prototypes/footprint-advisor"
import {
  PrivacySetupPointsCard,
  type SetupPointsDesign,
} from "@/components/traceguard/prototypes/footprint-points"
import {
  SiteRegistrationPrototype,
  type SiteRegistrationDesign,
} from "@/components/traceguard/prototypes/site-registration"
import type { FootprintPrototypeProps } from "@/components/traceguard/prototypes/footprint-shared"
import { buildExposureReport, buildSiteLedger } from "@/lib/exposure"
import { buildWeeklyDigest } from "@/lib/digest"
import type { CrossSiteExposure, PIIDetectionEvent, SiteRiskData, TrackerDetail } from "@/lib/types"
import "@/styles/globals.css"
import "@/lib/i18n"

const NOW = new Date(2026, 11, 17, 12, 0).getTime()
const DAY = 24 * 60 * 60 * 1000

const TRACKER_CATEGORIES: Record<string, TrackerDetail["category"]> = {
  Google: "advertising",
  Meta: "social",
  "The Trade Desk": "advertising",
  LiveRamp: "advertising",
  Cloudflare: "cdn",
  OneTrust: "consent",
  Hotjar: "analytics",
  Amazon: "advertising",
}

interface DemoField {
  fieldType: string
  daysAgo?: number
  eventWss?: number
}

interface DemoSeed {
  domain: string
  wss: number
  daysAgo: number
  visitCount: number
  organizations: string[]
  fields: DemoField[]
  inCache?: boolean
}

const DEMO_SITES: DemoSeed[] = [
  {
    domain: "shop.acme.example",
    wss: 42,
    daysAgo: 2,
    visitCount: 8,
    organizations: ["Google", "Meta", "The Trade Desk", "LiveRamp"],
    fields: [
      { fieldType: "email" },
      { fieldType: "credit card" },
      { fieldType: "phone" },
      { fieldType: "address" },
    ],
  },
  {
    domain: "cloudnotes.example",
    wss: 86,
    daysAgo: 1,
    visitCount: 34,
    organizations: ["Cloudflare", "Google", "OneTrust"],
    fields: [{ fieldType: "email" }, { fieldType: "password" }, { fieldType: "name" }],
  },
  {
    domain: "pixelpost.example",
    wss: 55,
    daysAgo: 3,
    visitCount: 1,
    organizations: ["Meta", "Google", "Hotjar"],
    fields: [{ fieldType: "email" }, { fieldType: "password" }, { fieldType: "username" }],
  },
  {
    domain: "travelnest.example",
    wss: 72,
    daysAgo: 4,
    visitCount: 12,
    organizations: ["Google", "Amazon", "LiveRamp", "The Trade Desk"],
    fields: [
      { fieldType: "email" },
      { fieldType: "name" },
      { fieldType: "phone" },
      { fieldType: "address" },
      { fieldType: "credit card" },
    ],
  },
  {
    domain: "healthplus.example",
    wss: 91,
    daysAgo: 5,
    visitCount: 22,
    organizations: ["Google", "Hotjar", "OneTrust"],
    fields: [{ fieldType: "email" }, { fieldType: "password" }, { fieldType: "name" }],
  },
  {
    domain: "devcraft.example",
    wss: 78,
    daysAgo: 6,
    visitCount: 16,
    organizations: ["Cloudflare", "OneTrust", "Google"],
    fields: [{ fieldType: "email" }, { fieldType: "username" }],
  },
  {
    domain: "greenmarket.example",
    wss: 74,
    daysAgo: 8,
    visitCount: 5,
    organizations: ["Google", "LiveRamp", "Meta"],
    fields: [{ fieldType: "email" }, { fieldType: "phone" }, { fieldType: "address" }],
  },
  {
    domain: "bookclub.example",
    wss: 83,
    daysAgo: 1,
    visitCount: 3,
    organizations: ["Google", "Meta"],
    fields: [{ fieldType: "email" }, { fieldType: "name" }, { fieldType: "password" }],
  },
  {
    domain: "oldforum.example",
    wss: 74,
    daysAgo: 240,
    visitCount: 3,
    organizations: ["Google", "Amazon"],
    fields: [
      { fieldType: "email", daysAgo: 220 },
      { fieldType: "username", daysAgo: 220 },
    ],
  },
  {
    domain: "gonebook.example",
    wss: 45,
    daysAgo: 30,
    visitCount: 0,
    organizations: [],
    fields: [
      { fieldType: "email", daysAgo: 30 },
      { fieldType: "password", daysAgo: 30 },
    ],
    inCache: false,
  },
]

function makeTracker(organization: string, domain: string, index: number): TrackerDetail {
  const trackerDomain = `${domain.replace(/\./g, "-")}-tracker-${index}.example`
  return {
    url: `https://${trackerDomain}/t.js`,
    domain: trackerDomain,
    organization,
    category: TRACKER_CATEGORIES[organization] ?? "advertising",
    type: "script",
    status: "active",
    source: "dom",
    prevalence: null,
    fingerprinting: null,
  }
}

function buildDemo() {
  const siteCache: Record<string, SiteRiskData> = {}
  const exposure: CrossSiteExposure = {}
  const piiEvents: PIIDetectionEvent[] = []

  for (const seed of DEMO_SITES) {
    if (seed.inCache !== false) {
      const items = seed.organizations.map((organization, index) =>
        makeTracker(organization, seed.domain, index)
      )
      const lastActivity = NOW - seed.daysAgo * DAY
      siteCache[seed.domain] = {
        domain: seed.domain,
        wss: seed.wss,
        breakdown: {
          reputation: seed.wss,
          tracking: seed.wss,
          cookies: seed.wss,
          input: seed.wss,
          policy: seed.wss,
        },
        lastAnalyzed: lastActivity,
        lastVisit: lastActivity,
        visitCount: seed.visitCount,
        enrichedDetails: {
          trackers: {
            items,
            summary: {
              total: items.length,
              active: items.length,
              blockedByBrowser: 0,
              byCategory: {},
            },
          },
        },
      } as unknown as SiteRiskData
    }

    for (const field of seed.fields) {
      if (!exposure[field.fieldType]) exposure[field.fieldType] = []
      exposure[field.fieldType].push(seed.domain)
      piiEvents.push({
        site: seed.domain,
        fieldType: field.fieldType,
        timestamp: NOW - (field.daysAgo ?? seed.daysAgo) * DAY,
        siteWSS: field.eventWss ?? seed.wss,
        sensitivity: "MEDIUM",
        scoreImpact: -2,
      })
    }
  }

  const threshold = 60
  const report = buildExposureReport({ exposure, piiEvents, siteCache, now: NOW })
  const ledger = buildSiteLedger({ report, siteCache })
  const digest = buildWeeklyDigest({
    piiEvents,
    siteCache,
    now: NOW,
    threshold,
  })

  return { report, ledger, digest, piiEvents }
}

const DEMO = buildDemo()

function allowsDomain(whitelist: string[], domain: string): boolean {
  const host = domain.toLowerCase()
  return whitelist.some(entry => host === entry || host.endsWith(`.${entry}`))
}

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  const isDark = resolvedTheme === "dark"
  const label = isDark ? "Switch to light theme" : "Switch to dark theme"
  return (
    <Button
      variant="outline"
      size="sm"
      className="h-9 gap-2"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label={label}
      title={label}
    >
      {isDark ? (
        <Sun className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4" aria-hidden="true" />
      )}
      <span className="hidden sm:inline">{isDark ? "Light theme" : "Dark theme"}</span>
    </Button>
  )
}

type PrototypeId = "explorer" | "advisor" | "points" | "siteAge"

const POINTS_DESIGN_OPTIONS: { value: SetupPointsDesign; label: string }[] = [
  { value: "tiles", label: "1: Tile grid" },
  { value: "grouped", label: "2: Grouped grid" },
  { value: "rail", label: "3: Summary rail" },
]

const SITE_AGE_DESIGN_OPTIONS: { value: SiteRegistrationDesign; label: string }[] = [
  { value: "facts", label: "1: Facts block" },
  { value: "row", label: "2: Inline row" },
  { value: "scale", label: "3: Age scale" },
]

function PreviewApp() {
  const { t } = useTranslation()
  const [mode, setMode] = React.useState<PrototypeId>("explorer")
  const [whitelist, setWhitelist] = React.useState<string[]>(["cloudnotes.example"])
  const [pointsDesign, setPointsDesign] = React.useState<SetupPointsDesign>("tiles")
  const [siteAgeDesign, setSiteAgeDesign] = React.useState<SiteRegistrationDesign>("facts")

  const isAllowed = React.useCallback(
    (domain: string) => allowsDomain(whitelist, domain),
    [whitelist]
  )

  const toggleAllow = React.useCallback(
    (domain: string) => {
      const host = domain.toLowerCase()
      const covering = whitelist.find(entry => host === entry || host.endsWith(`.${entry}`))
      const next = covering === undefined
        ? [...whitelist, host]
        : whitelist.filter(entry => !(host === entry || host.endsWith(`.${entry}`)))
      setWhitelist(next)
      toast.add({
        type: "success",
        title: covering === undefined ? t("Added to allow list") : t("Removed from allow list"),
        description: domain,
      })
    },
    [whitelist, t]
  )

  const openSite = React.useCallback(
    (domain: string) => {
      toast.add({
        type: "info",
        title: t("Site details"),
        description: t("{{domain}} opens the shared details panel in the dashboard.", { domain }),
      })
    },
    [t]
  )

  const props: FootprintPrototypeProps = {
    report: DEMO.report,
    ledger: DEMO.ledger,
    digest: DEMO.digest,
    isAllowed,
    onToggleAllow: toggleAllow,
    onOpenSite: openSite,
    allowReady: true,
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <FlaskConical className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-semibold leading-none">
                TraceGuard
                <StatusBadge tone="neutral" className="uppercase tracking-wide">
                  Prototype lab
                </StatusBadge>
              </div>
              <p className="mt-1 hidden text-xs text-muted-foreground sm:block">
                Your Footprint, demo data
              </p>
            </div>
          </div>

          <ToggleGroup
            type="single"
            value={mode}
            onValueChange={value => {
              if (value) setMode(value as PrototypeId)
            }}
            aria-label="Prototype"
            className="gap-1 rounded-lg bg-muted p-1"
          >
            <ToggleGroupItem
              value="explorer"
              className="h-8 gap-1.5 rounded-md px-3 text-xs hover:bg-background data-[state=on]:bg-background data-[state=on]:shadow-sm sm:text-sm"
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              A: Explorer
            </ToggleGroupItem>
            <ToggleGroupItem
              value="advisor"
              className="h-8 gap-1.5 rounded-md px-3 text-xs hover:bg-background data-[state=on]:bg-background data-[state=on]:shadow-sm sm:text-sm"
            >
              <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
              B: Advisor
            </ToggleGroupItem>
            <ToggleGroupItem
              value="points"
              className="h-8 gap-1.5 rounded-md px-3 text-xs hover:bg-background data-[state=on]:bg-background data-[state=on]:shadow-sm sm:text-sm"
            >
              <Award className="h-3.5 w-3.5" aria-hidden="true" />
              C: Setup points
            </ToggleGroupItem>
            <ToggleGroupItem
              value="siteAge"
              className="h-8 gap-1.5 rounded-md px-3 text-xs hover:bg-background data-[state=on]:bg-background data-[state=on]:shadow-sm sm:text-sm"
            >
              <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
              D: Site age
            </ToggleGroupItem>
          </ToggleGroup>

          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1400px] px-4 py-6 md:px-6 md:py-8">
        <div className="flex flex-col gap-4 md:gap-6">
          {mode === "explorer" ? (
            <FootprintExplorer {...props} piiEvents={DEMO.piiEvents} />
          ) : mode === "advisor" ? (
            <FootprintAdvisor {...props} />
          ) : mode === "points" ? (
            <>
              <p className="text-sm text-muted-foreground">
                {t(
                  "Prototype: for the bottom of Your Footprint, below the Sites, Tracker companies, and Traffic card. Choose a design option. Marks stay in this tab only."
                )}
              </p>
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {t("Setup points design")}
                </span>
                <ToggleGroup
                  type="single"
                  value={pointsDesign}
                  onValueChange={value => {
                    if (value) setPointsDesign(value as SetupPointsDesign)
                  }}
                  aria-label={t("Setup points design")}
                  className="flex-wrap justify-start gap-1 rounded-lg bg-muted p-1"
                >
                  {POINTS_DESIGN_OPTIONS.map(option => (
                    <ToggleGroupItem
                      key={option.value}
                      value={option.value}
                      className="h-8 rounded-md px-3 text-xs hover:bg-background data-[state=on]:bg-background data-[state=on]:shadow-sm sm:text-sm"
                    >
                      {option.label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
              <PrivacySetupPointsCard design={pointsDesign} />
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {t(
                  "Prototype: for the Reputation section in site details. Age can lower Safe from scams, never raise it. Choose a design option."
                )}
              </p>
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {t("Site age design")}
                </span>
                <ToggleGroup
                  type="single"
                  value={siteAgeDesign}
                  onValueChange={value => {
                    if (value) setSiteAgeDesign(value as SiteRegistrationDesign)
                  }}
                  aria-label={t("Site age design")}
                  className="flex-wrap justify-start gap-1 rounded-lg bg-muted p-1"
                >
                  {SITE_AGE_DESIGN_OPTIONS.map(option => (
                    <ToggleGroupItem
                      key={option.value}
                      value={option.value}
                      className="h-8 rounded-md px-3 text-xs hover:bg-background data-[state=on]:bg-background data-[state=on]:shadow-sm sm:text-sm"
                    >
                      {option.label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
              <SiteRegistrationPrototype design={siteAgeDesign} />
            </>
          )}
        </div>
        <p className="mt-8 text-center text-xs text-muted-foreground">
          Demo data only. The Explorer and Advisor share one report. Tabs C and D preview design options for points and domain registration.
        </p>
      </main>
      <Toaster />
    </div>
  )
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} storageKey="traceguard-footprint-preview">
      <PreviewApp />
    </ThemeProvider>
  </React.StrictMode>
)
