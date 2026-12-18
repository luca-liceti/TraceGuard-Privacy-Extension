import * as React from "react"
import { useTranslation } from "react-i18next"
import type { LucideIcon } from "lucide-react"
import {
  Building2,
  CalendarDays,
  Check,
  CircleCheck,
  CreditCard,
  KeyRound,
  ListChecks,
  Mail,
  Sparkles,
  Undo2,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Toggle } from "@/components/ui/toggle"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { logEvent } from "@/lib/diagnostics"
import { categoryLabelKey } from "@/lib/exposure"
import type { ExposureReport, SiteLedgerEntry } from "@/lib/exposure"
import { getIndicatorTextColor } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"
import {
  buildPrivacyPlan,
  pendingPlanAutoSetup,
  planAutoSetupWork,
  type PlanStyle,
  type PlanStep,
  type PlanTool,
  type PlanTopic,
} from "./footprint-insights"
import { RemovalDraftsDialog } from "./footprint-plan-drafts"
import { SiteDomainButton } from "./footprint-shared"

export interface PrivacyPlanCardProps {
  report: ExposureReport
  ledger: SiteLedgerEntry[]
  onOpenSite?: (domain: string) => void
  onReviewSites: () => void
  onShowField: (fieldType: string) => void
  onShowCompany: (organization: string) => void
  className?: string
}

const PLAN_TOPIC_ICONS: Record<PlanTopic, LucideIcon> = {
  card: CreditCard,
  forgotten: CalendarDays,
  tracking: Building2,
  passwords: KeyRound,
  email: Mail,
}

const PLAN_STORAGE_KEY = "traceguard-footprint-plan-v2"
const LEGACY_PLAN_STORAGE_KEY = "traceguard-footprint-plan-v1"
const PLAN_TOOL_VALUES: readonly PlanTool[] = [
  "contentBlocker",
  "passwordManager",
  "maskedCard",
  "emailAlias",
]
const PLAN_TOPIC_VALUES: readonly PlanTopic[] = [
  "card",
  "forgotten",
  "tracking",
  "passwords",
  "email",
]

interface StoredPlanState {
  version: 2
  style: PlanStyle
  tools: PlanTool[]
  doneKeys: string[]
  hiddenTopics: PlanTopic[]
  flaggedSites: string[]
  preparedRequests: string[]
  autoConfig: boolean
}

type PersistedPlanState = Omit<StoredPlanState, "version"> & { version?: number }

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return Array.from(
    new Set(value.filter((item): item is string => typeof item === "string"))
  )
}

// Expected storage failures (private windows, full storage) fall back to
// in-memory state for the page session and report through diagnostics.
function readStoredPlan(): StoredPlanState | null {
  if (typeof window === "undefined") return null
  try {
    // Read the older key too so saved plan choices survive the schema change.
    const raw =
      window.localStorage.getItem(PLAN_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_PLAN_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PersistedPlanState> | null
    if (
      !parsed ||
      typeof parsed !== "object" ||
      (parsed.version !== 1 && parsed.version !== 2)
    ) {
      return null
    }
    const tools = Array.isArray(parsed.tools)
      ? parsed.tools.filter((value): value is PlanTool =>
          PLAN_TOOL_VALUES.includes(value as PlanTool)
        )
      : []
    const hiddenTopics = Array.isArray(parsed.hiddenTopics)
      ? parsed.hiddenTopics.filter((value): value is PlanTopic =>
          PLAN_TOPIC_VALUES.includes(value as PlanTopic)
        )
      : []
    return {
      version: 2,
      style: parsed.style === "deeper" ? "deeper" : "small",
      tools: Array.from(new Set(tools)),
      doneKeys: stringList(parsed.doneKeys),
      hiddenTopics: Array.from(new Set(hiddenTopics)),
      flaggedSites: stringList(parsed.flaggedSites),
      preparedRequests: stringList(parsed.preparedRequests),
      autoConfig: parsed.autoConfig === true,
    }
  } catch (error) {
    logEvent(
      "ui",
      "warn",
      "footprint_plan_storage_read_failed",
      "Could not read the saved privacy plan",
      { error: String(error) }
    )
    return null
  }
}

function writeStoredPlan(state: StoredPlanState): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(state))
  } catch (error) {
    logEvent(
      "ui",
      "warn",
      "footprint_plan_storage_write_failed",
      "Could not save the privacy plan on this device",
      { error: String(error) }
    )
  }
}

/**
 * Classification:
 * - Patterns are Context: true statements about recorded browsing, with no
 *   claim on the user's next decision.
 * - Plan steps are Persuasion. Each names one behaviour and appears on the
 *   dashboard, so it informs a decision made later on the site. It does not
 *   interrupt the risky action itself.
 * - Automatic setup and its controls are Entitlement: adding low-score sites
 *   to Flagged sites, applying privacy defaults, drafting removal requests,
 *   and undoing all of it happen only after the user selects the action. The
 *   effect stays visible and reversible. Automatic setup does not change
 *   browser settings, install tools, or contact a site for the user.
 * - Done, hide, plan style, and tool controls are Entitlement too.
 *
 * The plan is capped at four steps. It uses no streaks, popups, or reminders,
 * and a hidden step stays out of the plan until the user brings it back.
 * Progress and automatic setup choices are saved locally on this device and
 * can be reset in one click.
 */
function planStepKey(step: PlanStep): string {
  return `${step.topic}:${step.variant}`
}

function PlanStatusItem({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <CircleCheck
        className={cn("mt-0.5 h-4 w-4 shrink-0", getIndicatorTextColor("success"))}
        aria-hidden="true"
      />
      <span>{children}</span>
    </li>
  )
}

export function PrivacyPlanCard({
  report,
  ledger,
  onOpenSite,
  onReviewSites,
  onShowField,
  onShowCompany,
  className,
}: PrivacyPlanCardProps) {
  const { t } = useTranslation()
  const idPrefix = React.useId().replace(/:/g, "")
  const styleLabelId = `${idPrefix}-style`
  const toolsLabelId = `${idPrefix}-tools`
  const patternsHeadingId = `${idPrefix}-patterns`
  const stepsHeadingId = `${idPrefix}-steps`
  const autoHeadingId = `${idPrefix}-auto`
  const autoSummaryId = `${idPrefix}-auto-summary`

  const [initialPlan] = React.useState<StoredPlanState | null>(() => readStoredPlan())
  const [style, setStyle] = React.useState<PlanStyle>(initialPlan?.style ?? "small")
  const [tools, setTools] = React.useState<PlanTool[]>(initialPlan?.tools ?? [])
  const [doneKeys, setDoneKeys] = React.useState<Set<string>>(
    () => new Set(initialPlan?.doneKeys ?? [])
  )
  const [hiddenTopics, setHiddenTopics] = React.useState<Set<PlanTopic>>(
    () => new Set(initialPlan?.hiddenTopics ?? [])
  )
  const [flaggedSites, setFlaggedSites] = React.useState<string[]>(
    () => initialPlan?.flaggedSites ?? []
  )
  const [preparedRequests, setPreparedRequests] = React.useState<string[]>(
    () => initialPlan?.preparedRequests ?? []
  )
  const [autoConfig, setAutoConfig] = React.useState<boolean>(
    () => initialPlan?.autoConfig ?? false
  )
  const [draftDialogOpen, setDraftDialogOpen] = React.useState(false)
  const [autoFocusRequest, setAutoFocusRequest] = React.useState(0)

  const doneToggleRefs = React.useRef(new Map<string, HTMLButtonElement>())
  const showHiddenRef = React.useRef<HTMLButtonElement>(null)
  const autoHeadingRef = React.useRef<HTMLHeadingElement>(null)
  const autoApplyRef = React.useRef<HTMLButtonElement>(null)
  const draftOpenerRef = React.useRef<HTMLElement | null>(null)
  const pendingHiddenFocusRef = React.useRef(false)
  const pendingRestoreKeyRef = React.useRef<string | null>(null)
  const pendingUndoFocusRef = React.useRef(false)

  const plan = React.useMemo(
    () => buildPrivacyPlan({ report, ledger, style, tools }),
    [report, ledger, style, tools]
  )
  const visibleSteps = plan.steps.filter(step => !hiddenTopics.has(step.topic))
  const hiddenCount = plan.steps.length - visibleSteps.length
  const firstHiddenStep = plan.steps.find(step => hiddenTopics.has(step.topic))
  const doneCount = visibleSteps.filter(step => doneKeys.has(planStepKey(step))).length
  const progressValue =
    visibleSteps.length > 0 ? Math.round((doneCount / visibleSteps.length) * 100) : 0
  const autoApplied = autoConfig || flaggedSites.length > 0 || preparedRequests.length > 0
  const pendingAuto = pendingPlanAutoSetup(visibleSteps, {
    flaggedSites,
    preparedRequests,
    autoConfig,
  })
  const hasPendingAuto =
    pendingAuto.settings ||
    pendingAuto.guardSites.length > 0 ||
    pendingAuto.draftSites.length > 0
  const preparedDraftSites = React.useMemo(() => {
    const forgottenSites = plan.steps
      .filter(step => step.topic === "forgotten")
      .flatMap(step => step.sites)
    const ordered = forgottenSites.filter(domain => preparedRequests.includes(domain))
    const extras = preparedRequests.filter(domain => !ordered.includes(domain))
    return [...ordered, ...extras]
  }, [plan.steps, preparedRequests])

  React.useEffect(() => {
    writeStoredPlan({
      version: 2,
      style,
      tools,
      doneKeys: Array.from(doneKeys),
      hiddenTopics: Array.from(hiddenTopics),
      flaggedSites,
      preparedRequests,
      autoConfig,
    })
  }, [style, tools, doneKeys, hiddenTopics, flaggedSites, preparedRequests, autoConfig])

  React.useEffect(() => {
    if (autoFocusRequest === 0) return
    autoHeadingRef.current?.focus({ preventScroll: true })
  }, [autoFocusRequest])

  React.useEffect(() => {
    if (!pendingUndoFocusRef.current || autoApplied) return
    pendingUndoFocusRef.current = false
    autoApplyRef.current?.focus()
  }, [autoApplied])

  React.useEffect(() => {
    if (!pendingHiddenFocusRef.current || hiddenCount === 0) return
    pendingHiddenFocusRef.current = false
    showHiddenRef.current?.focus()
  }, [hiddenTopics, hiddenCount])

  React.useEffect(() => {
    const key = pendingRestoreKeyRef.current
    if (!key) return
    pendingRestoreKeyRef.current = null
    doneToggleRefs.current.get(key)?.focus()
  }, [hiddenTopics])

  const setDoneToggleRef = (key: string, node: HTMLButtonElement | null) => {
    if (node) doneToggleRefs.current.set(key, node)
    else doneToggleRefs.current.delete(key)
  }

  const toggleDone = (key: string) => {
    setDoneKeys(previous => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const hideStep = (topic: PlanTopic) => {
    pendingHiddenFocusRef.current = true
    setHiddenTopics(previous => {
      const next = new Set(previous)
      next.add(topic)
      return next
    })
  }

  const showHiddenSteps = () => {
    if (firstHiddenStep) pendingRestoreKeyRef.current = planStepKey(firstHiddenStep)
    setHiddenTopics(new Set())
  }

  const setToolValues = (values: string[]) => {
    setTools(values.filter((value): value is PlanTool => PLAN_TOOL_VALUES.includes(value as PlanTool)))
  }

  const resetPlan = () => {
    setStyle("small")
    setTools([])
    setDoneKeys(new Set())
    setHiddenTopics(new Set())
    setFlaggedSites([])
    setPreparedRequests([])
    setAutoConfig(false)
    setDraftDialogOpen(false)
    pendingUndoFocusRef.current = false
  }

  const formatDomains = (domains: string[]) => {
    const shown = domains.slice(0, 3).join(", ")
    const extra = domains.length - 3
    return extra > 0 ? `${shown} ${t("+{{count}} more", { count: extra })}` : shown
  }

  const runAutoSetup = () => {
    const { guardSites, draftSites } = planAutoSetupWork(visibleSteps)
    // In the extension this maps to TraceGuard's Flagged sites list and the
    // privacy defaults in PLAN_PRIVACY_DEFAULTS. The preview saves the applied
    // state locally so every change can be undone and tested.
    setFlaggedSites(previous => Array.from(new Set([...previous, ...guardSites])))
    setPreparedRequests(previous => Array.from(new Set([...previous, ...draftSites])))
    setAutoConfig(true)
    setAutoFocusRequest(previous => previous + 1)
  }

  const undoAutoSetup = () => {
    pendingUndoFocusRef.current = true
    setFlaggedSites([])
    setPreparedRequests([])
    setAutoConfig(false)
    setDraftDialogOpen(false)
  }

  const openDrafts = (opener?: HTMLElement | null) => {
    draftOpenerRef.current =
      opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    setDraftDialogOpen(true)
  }

  const runStepAction = (step: PlanStep) => {
    const { action } = step
    switch (action.kind) {
      case "open-site":
        onOpenSite?.(action.domain)
        break
      case "review-sites":
        onReviewSites()
        break
      case "open-company":
        onShowCompany(action.organization)
        break
      case "show-field":
        onShowField(action.fieldType)
        break
    }
  }

  const attentionDetail = (flaggedSites: number) => {
    if (flaggedSites === 0) return t("None of these sites has a warning sign.")
    if (flaggedSites === 1) return t("1 needs attention.")
    return t("{{count}} need attention.", { count: flaggedSites })
  }

  const patternCopy = (step: PlanStep): { title: string; detail: string } => {
    switch (step.topic) {
      case "card": {
        const lowCount = step.lowScoreSites.length
        return {
          title:
            step.cardSites === 1
              ? t("Card details on 1 site")
              : t("Card details on {{count}} sites", { count: step.cardSites }),
          detail:
            step.cardSites === 1
              ? t("It scored below {{threshold}} when you entered your card details.", {
                  threshold: step.threshold,
                })
              : lowCount === 1
                ? t("1 of them scored below {{threshold}} when you entered your card details.", {
                    threshold: step.threshold,
                  })
                : t("{{count}} scored below {{threshold}} when you entered your card details.", {
                    count: lowCount,
                    threshold: step.threshold,
                  }),
        }
      }
      case "forgotten": {
        const count = step.sites.length
        return {
          title:
            count === 1
              ? t("1 site may be forgotten")
              : t("{{count}} sites may be forgotten", { count }),
          detail: t(
            "Each one was visited once, not visited in a long time, or is no longer in your recent sites."
          ),
        }
      }
      case "tracking": {
        const categories = step.categories
          .slice(0, 2)
          .map(category => t(categoryLabelKey(category)))
        return {
          title: t("{{company}} on {{sites}} of {{total}} sites", {
            company: step.organization,
            sites: step.siteCount,
            total: step.sitesVisited,
          }),
          detail:
            categories.length === 0
              ? t("Seen in the trackers loaded on your sites.")
              : categories.length === 1
                ? t("Tracker type: {{categories}}.", { categories: categories[0] })
                : t("Tracker types: {{categories}}.", { categories: categories.join(", ") }),
        }
      }
      case "passwords":
        return {
          title:
            step.siteCount === 1
              ? t("Password on 1 site")
              : t("Passwords on {{count}} sites", { count: step.siteCount }),
          detail: attentionDetail(step.flaggedSites.length),
        }
      case "email":
        return {
          title: t("Email on {{count}} sites", { count: step.siteCount }),
          detail: attentionDetail(step.flaggedSites.length),
        }
    }
  }

  const stepCopy = (step: PlanStep): { title: string; tip: string } => {
    switch (step.topic) {
      case "card":
        return step.variant === "setup"
          ? {
              title: t("Use a masked card for shops you do not fully trust"),
              tip: t(
                "A masked card gives a shop a number you can limit or freeze. Check whether your bank or a card service offers one."
              ),
            }
          : {
              title: t("Keep card details off low-score sites"),
              tip: t(
                "At checkout, skip saving the card for next time. If you must pay there, use a masked card or another payment method."
              ),
            }
      case "forgotten":
        return {
          title: t("Remove your data from sites you no longer use"),
          tip: t(
            "Look for a way to delete your account or data in each site's privacy or account settings."
          ),
        }
      case "tracking":
        return step.variant === "setup"
          ? {
              title: t("Add a content blocker"),
              tip: t(
                "Choose one that works in your browser and lets you pause it on sites that stop working. It can stop many ad and tracker requests before they load."
              ),
            }
          : {
              title: t("Decline optional cookies where {{company}} loaded", {
                company: step.organization,
              }),
              tip: t(
                "If a cookie banner offers a choice, decline optional cookies and turn off personalized ads where you can."
              ),
            }
      case "passwords":
        return step.variant === "setup"
          ? {
              title: t("Set up a password manager"),
              tip: t(
                "Use it to create a unique password for every site. Start with accounts that hold your email or payment details."
              ),
            }
          : {
              title: t("Give each account its own password"),
              tip: t(
                "A password manager can create and remember a different password for every site."
              ),
            }
      case "email":
        return step.variant === "setup"
          ? {
              title: t("Set up an email alias service"),
              tip: t(
                "Use a new address for each sign-up. Turn an address off if it starts getting spam."
              ),
            }
          : {
              title: t("Use an email alias when a site asks for your email"),
              tip: t(
                "Keep one address for people you trust. Use an alias for shops and sign-ups."
              ),
            }
    }
  }

  const actionLabel = (step: PlanStep): string => {
    switch (step.action.kind) {
      case "open-site":
        return t("View {{domain}} details", { domain: step.action.domain })
      case "review-sites":
        return t("Review flagged sites")
      case "open-company":
        return t("See {{company}}'s sites", { company: step.action.organization })
      case "show-field":
        return step.topic === "passwords"
          ? t("Show password sites")
          : t("Show email sites")
    }
  }

  const allDone = visibleSteps.length > 0 && doneCount === visibleSteps.length
  const previewOnlyNote = t(
    "Preview: these choices are saved in this prototype only and do not change extension settings yet."
  )

  return (
    <>
    <Card className={cn("min-w-0", className)}>
      <CardHeader className="flex flex-col gap-3 space-y-0 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div className="min-w-0 space-y-1.5">
          <CardTitle>
            <h2 className="flex items-center gap-2">
              <ListChecks className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              {t("Your privacy plan")}
            </h2>
          </CardTitle>
          <CardDescription>
            {t(
              "What your browsing shows, and a short plan to lower your exposure. Apply the automatic setup, or take one step at a time."
            )}
          </CardDescription>
        </div>
        <div className="flex shrink-0 flex-col gap-1.5 sm:items-end">
          <span id={styleLabelId} className="text-xs text-muted-foreground">
            {t("Plan style")}
          </span>
          <ToggleGroup
            type="single"
            value={style}
            onValueChange={value => {
              if (value === "small" || value === "deeper") setStyle(value)
            }}
            aria-labelledby={styleLabelId}
            variant="outline"
            size="sm"
            className="gap-1"
          >
            <ToggleGroupItem
              value="small"
              className="h-9 px-3 text-xs sm:text-sm"
              title={t("Quick habit changes.")}
            >
              {t("Small steps")}
            </ToggleGroupItem>
            <ToggleGroupItem
              value="deeper"
              className="h-9 px-3 text-xs sm:text-sm"
              title={t("Set up tools for longer-term changes.")}
            >
              {t("Deeper changes")}
            </ToggleGroupItem>
          </ToggleGroup>
          <p className="text-[11px] text-muted-foreground sm:text-right">
            {t("Each style keeps its own progress.")}
          </p>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 p-4 pt-0 sm:p-6 sm:pt-0">
        {visibleSteps.length > 0 && (
          <section
            aria-labelledby={autoHeadingId}
            className="rounded-lg border bg-muted/30 p-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-1">
                <h3
                  id={autoHeadingId}
                  ref={autoHeadingRef}
                  tabIndex={-1}
                  aria-describedby={autoApplied ? autoSummaryId : undefined}
                  className="flex items-center gap-2 rounded-md text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
                >
                  <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
                  {autoApplied ? t("Automatic setup applied") : t("Automatic setup")}
                </h3>
                {!autoApplied && (
                  <>
                    <p className="text-sm text-muted-foreground">
                      {t(
                        "TraceGuard can add low-score sites to its Flagged sites list, apply its privacy defaults, and draft removal requests for you. You can undo this later."
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">{previewOnlyNote}</p>
                  </>
                )}
              </div>
              {!autoApplied && (
                <Button
                  ref={autoApplyRef}
                  size="sm"
                  className="h-9 shrink-0 self-start"
                  onClick={runAutoSetup}
                >
                  {t("Apply automatic setup")}
                </Button>
              )}
            </div>
            {autoApplied && (
              <div className="mt-3 space-y-3">
                <div id={autoSummaryId} className="space-y-1.5">
                  <ul className="space-y-1.5 text-sm text-muted-foreground">
                    {flaggedSites.length > 0 && (
                      <PlanStatusItem>
                        {flaggedSites.length === 1
                          ? t("1 low-score site added to Flagged sites: {{sites}}", {
                              sites: formatDomains(flaggedSites),
                            })
                          : t("{{count}} low-score sites added to Flagged sites: {{sites}}", {
                              count: flaggedSites.length,
                              sites: formatDomains(flaggedSites),
                            })}
                      </PlanStatusItem>
                    )}
                    {autoConfig && (
                      <PlanStatusItem>
                        {t(
                          "Privacy defaults set: personal-info checks and alerts on, live rating lookup and local AI off, activity logs kept 7 days."
                        )}
                      </PlanStatusItem>
                    )}
                    {preparedRequests.length > 0 && (
                      <PlanStatusItem>
                        {preparedRequests.length === 1
                          ? t("1 removal draft prepared.")
                          : t("{{count}} removal drafts prepared.", {
                              count: preparedRequests.length,
                            })}
                      </PlanStatusItem>
                    )}
                  </ul>
                  <p className="text-xs text-muted-foreground">{previewOnlyNote}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {hasPendingAuto && (
                    <Button size="sm" className="h-9" onClick={runAutoSetup}>
                      {t("Apply remaining fixes")}
                    </Button>
                  )}
                  {preparedRequests.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-9"
                      onClick={event => openDrafts(event.currentTarget)}
                    >
                      {t("Open removal drafts")}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-9 px-2 text-muted-foreground"
                    onClick={undoAutoSetup}
                  >
                    <Undo2 className="h-4 w-4" aria-hidden="true" />
                    {t("Undo automatic setup")}
                  </Button>
                </div>
              </div>
            )}
          </section>
        )}
        {visibleSteps.length > 0 && (
          <section aria-labelledby={patternsHeadingId} className="space-y-3">
            <h3 id={patternsHeadingId} className="text-sm font-semibold">
              {t("What your browsing shows")}
            </h3>
            <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
              {visibleSteps.map(step => {
                const Icon = PLAN_TOPIC_ICONS[step.topic]
                const copy = patternCopy(step)
                return (
                  <li key={step.topic} className="rounded-md border bg-muted/30 p-3">
                    <div className="flex items-start gap-2">
                      <Icon
                        className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-medium leading-snug">{copy.title}</p>
                        <p className="text-xs leading-snug text-muted-foreground">{copy.detail}</p>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        <section aria-labelledby={stepsHeadingId} className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 id={stepsHeadingId} className="text-sm font-semibold">
              {t("Steps for you")}
            </h3>
            {visibleSteps.length > 0 && (
              <span
                className="text-xs tabular-nums text-muted-foreground"
                aria-live="polite"
              >
                {t("{{done}} of {{total}} done", {
                  done: doneCount,
                  total: visibleSteps.length,
                })}
              </span>
            )}
          </div>
          {visibleSteps.length > 0 && (
            <Progress
              value={progressValue}
              aria-label={t("Plan progress: {{done}} of {{total}} done", {
                done: doneCount,
                total: visibleSteps.length,
              })}
              className="h-1.5"
            />
          )}
          {allDone && (
            <p
              className="flex items-start gap-2 text-sm text-muted-foreground"
              role="status"
            >
              <CircleCheck
                className={cn(
                  "mt-0.5 h-4 w-4 shrink-0",
                  getIndicatorTextColor("success")
                )}
                aria-hidden="true"
              />
              {t("All steps done. New patterns will show up as your browsing changes.")}
            </p>
          )}
          {visibleSteps.length > 0 ? (
            <ol className="grid gap-3 md:grid-cols-2">
              {visibleSteps.map((step, index) => {
                const key = planStepKey(step)
                const done = doneKeys.has(key)
                const copy = stepCopy(step)
                const guardedSites = step.guardSites.filter(domain =>
                  flaggedSites.includes(domain)
                )
                const draftCount =
                  step.topic === "forgotten"
                    ? step.sites.filter(domain => preparedRequests.includes(domain)).length
                    : 0
                return (
                  <li
                    key={key}
                    className={cn(
                      "flex flex-col gap-3 rounded-lg border bg-card p-4",
                      done && "bg-muted/30"
                    )}
                  >
                    <div className="space-y-1.5">
                      <h4 className="flex items-start gap-2 text-sm font-semibold leading-snug">
                        <span
                          className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-medium tabular-nums text-muted-foreground"
                          aria-hidden="true"
                        >
                          {index + 1}
                        </span>
                        <span>{copy.title}</span>
                      </h4>
                      <p className="text-sm text-muted-foreground">{copy.tip}</p>
                    </div>
                    {(guardedSites.length > 0 || draftCount > 0) && (
                      <ul className="space-y-1 text-xs text-muted-foreground">
                        {guardedSites.length > 0 && (
                          <PlanStatusItem>
                            {t("Added to Flagged sites: {{sites}}", {
                              sites: formatDomains(guardedSites),
                            })}
                          </PlanStatusItem>
                        )}
                        {draftCount > 0 && (
                          <PlanStatusItem>
                            {draftCount === 1
                              ? t("1 removal draft prepared.")
                              : t("{{count}} removal drafts prepared.", { count: draftCount })}
                          </PlanStatusItem>
                        )}
                      </ul>
                    )}
                    {step.sites.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        <span>{t("Open:")}</span>
                        {step.sites.slice(0, 3).map(domain => (
                          <SiteDomainButton
                            key={domain}
                            domain={domain}
                            onOpenSite={onOpenSite}
                            className="text-xs"
                          />
                        ))}
                        {step.sites.length > 3 && (
                          <span>
                            {t("+{{count}} more", { count: step.sites.length - 3 })}
                          </span>
                        )}
                      </div>
                    )}
                    <div className="mt-auto flex flex-wrap items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9 max-w-full"
                        title={
                          step.action.kind === "open-site"
                            ? `${t("View details")}: ${step.action.domain}`
                            : step.action.kind === "review-sites"
                              ? t("Shows the site list with Flagged to review turned on.")
                              : undefined
                        }
                        onClick={() => runStepAction(step)}
                      >
                        {actionLabel(step)}
                      </Button>
                      <div className="ml-auto flex flex-wrap items-center gap-1.5">
                        <Toggle
                          ref={node => setDoneToggleRef(key, node)}
                          variant="outline"
                          size="sm"
                          pressed={done}
                          onPressedChange={() => toggleDone(key)}
                          aria-label={
                            done
                              ? t("Mark as not done: {{title}}", { title: copy.title })
                              : t("Mark done: {{title}}", { title: copy.title })
                          }
                          title={
                            done
                              ? t("Select to mark this step as not done.")
                              : t("Mark this step as done.")
                          }
                          className="h-9 px-3 text-xs sm:text-sm"
                        >
                          {done ? (
                            <CircleCheck
                              className={cn("h-4 w-4", getIndicatorTextColor("success"))}
                              aria-hidden="true"
                            />
                          ) : (
                            <Check className="h-4 w-4" aria-hidden="true" />
                          )}
                          {done ? t("Done") : t("Mark done")}
                        </Toggle>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-9 px-2 text-muted-foreground"
                          aria-label={`${t("Hide step")}: ${copy.title}`}
                          title={t("Hide this step. You can show it again later.")}
                          onClick={() => hideStep(step.topic)}
                        >
                          {t("Hide")}
                        </Button>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ol>
          ) : plan.steps.length > 0 && hiddenCount > 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("All steps are hidden. Show them again when you want.")}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t(
                "No plan steps right now. This section updates as your browsing shows a pattern."
              )}
            </p>
          )}

          {hiddenCount > 0 && (
            <div>
              <Button
                ref={showHiddenRef}
                variant="outline"
                size="sm"
                className="h-9"
                title={t("Show steps you hid earlier.")}
                onClick={showHiddenSteps}
              >
                {hiddenCount === 1
                  ? t("Show hidden step")
                  : t("Show hidden steps ({{count}})", { count: hiddenCount })}
              </Button>
            </div>
          )}
        </section>

        <div className="rounded-md border bg-muted/30 p-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 space-y-1">
              <p id={toolsLabelId} className="text-xs font-medium">
                {t("Tools you already use")}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("Steps for tools you already use are skipped.")}
              </p>
            </div>
            <ToggleGroup
              type="multiple"
              value={tools}
              onValueChange={setToolValues}
              aria-labelledby={toolsLabelId}
              variant="outline"
              size="sm"
              className="flex flex-wrap justify-start gap-1.5"
            >
              <ToggleGroupItem
                value="contentBlocker"
                className="h-9 px-3 text-xs sm:text-sm"
                title={t("A tool that can stop many ad and tracker requests before they load.")}
              >
                {t("Content blocker")}
              </ToggleGroupItem>
              <ToggleGroupItem
                value="passwordManager"
                className="h-9 px-3 text-xs sm:text-sm"
                title={t("An app that creates and stores a different password for each site.")}
              >
                {t("Password manager")}
              </ToggleGroupItem>
              <ToggleGroupItem
                value="maskedCard"
                className="h-9 px-3 text-xs sm:text-sm"
                title={t(
                  "A card number you can limit or freeze, such as a virtual card from your bank."
                )}
              >
                {t("Masked card")}
              </ToggleGroupItem>
              <ToggleGroupItem
                value="emailAlias"
                className="h-9 px-3 text-xs sm:text-sm"
                title={t("A separate email address you can turn off if it receives spam.")}
              >
                {t("Email alias")}
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">
            {t("Your plan is saved on this device.")}
          </p>
          <Button
            variant="ghost"
            size="sm"
            className="h-9 self-start px-2 text-muted-foreground sm:self-auto"
            title={t("Clear saved plan progress and choices.")}
            onClick={resetPlan}
          >
            {t("Reset plan")}
          </Button>
        </div>
      </CardContent>
    </Card>
    <RemovalDraftsDialog
      open={draftDialogOpen && preparedDraftSites.length > 0}
      onOpenChange={setDraftDialogOpen}
      sites={preparedDraftSites}
      returnFocusTo={() => draftOpenerRef.current}
    />
    </>
  )
}
