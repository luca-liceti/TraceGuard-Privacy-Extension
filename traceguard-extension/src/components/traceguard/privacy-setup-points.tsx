import * as React from "react"
import { useTranslation } from "react-i18next"
import type { LucideIcon } from "lucide-react"
import {
  AtSign,
  Award,
  Ban,
  CircleCheck,
  Cookie,
  CreditCard,
  KeyRound,
  Network,
  Search,
  SlidersHorizontal,
  UserX,
} from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Toggle } from "@/components/ui/toggle"
import { MetricGrid, MetricItem } from "@/components/traceguard/metric-tile"
import { UI } from "@/lib/design-tokens"
import { captureError, logEvent } from "@/lib/diagnostics"
import {
  SETUP_POINTS_STORAGE_KEY,
  SETUP_POINTS_TOTAL,
  SETUP_POINT_GROUPS,
  normalizeSetupPointMarks,
  setupGroupItems,
  setupPointsEarned,
  type SetupActionId,
  type SetupGroupId,
  type SetupPointItem,
} from "@/lib/setup-points"
import { storage } from "@/lib/storage"
import { getIndicatorTextColor } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"

const ACTION_ICONS: Record<SetupActionId, LucideIcon> = {
  contentBlocker: Ban,
  browserLimits: SlidersHorizontal,
  passwordManager: KeyRound,
  filteredDns: Network,
  thirdPartyCookies: Cookie,
  emailAlias: AtSign,
  maskedCard: CreditCard,
  closeAccount: UserX,
  privateSearch: Search,
}

/**
 * PRIVACY SETUP POINTS
 *
 * A one-time, self-reported setup checklist at the bottom of Your Footprint.
 * Marks are honest self-reports ("Marked by you"): the extension has no
 * management permission and cannot see tools or browser settings. Points are
 * separate from the Privacy Score and site grades, stay on this device under
 * `setupPointMarks`, and never repeat, reset on a schedule, or award streaks.
 * Selecting a marked tile again undoes it.
 *
 * The grouped layout names the three areas of setup and shows progress for
 * each group. Classification: the total and progress bar are Persuasion on a
 * dashboard, marks and undo are Entitlement, and the score-separation line is
 * Context. See record 0019.
 */
export function PrivacySetupPointsCard({ className }: { className?: string } = {}) {
  const { t } = useTranslation()
  const [marked, setMarked] = React.useState<SetupActionId[]>([])
  const markedRef = React.useRef<SetupActionId[]>([])
  const saveChainRef = React.useRef<Promise<void>>(Promise.resolve())
  const [isLoading, setIsLoading] = React.useState(true)
  const groupIdPrefix = React.useId()

  React.useEffect(() => {
    let active = true

    const apply = (raw: unknown) => {
      const next = normalizeSetupPointMarks(raw)
      markedRef.current = next
      setMarked(next)
      setIsLoading(false)
    }

    storage
      .getSetupPointMarks()
      .then(next => {
        if (active) apply(next)
      })
      .catch(error => {
        logEvent("storage", "warn", "setup_point_marks_read_failed", "Could not read privacy setup marks", {
          error: error instanceof Error ? error.message : String(error),
        })
        if (active) setIsLoading(false)
      })

    const listener = (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
      if (!active || areaName !== "local") return
      const change = changes[SETUP_POINTS_STORAGE_KEY]
      if (change) apply(change.newValue)
    }
    chrome.storage.onChanged.addListener(listener)

    return () => {
      active = false
      chrome.storage.onChanged.removeListener(listener)
    }
  }, [])

  const toggle = React.useCallback((id: SetupActionId) => {
    const previous = markedRef.current
    const next = previous.includes(id)
      ? previous.filter(mark => mark !== id)
      : normalizeSetupPointMarks([...previous, id])
    markedRef.current = next
    setMarked(next)

    // Writes run in click order, so a quick second click cannot be overwritten
    // by the first write landing late. A failed write puts the tile back.
    saveChainRef.current = saveChainRef.current
      .then(async () => {
        await storage.setSetupPointMarks(next)
      })
      .catch(error => {
        captureError("storage", error, "setup_point_marks_save_failed")
        if (markedRef.current === next) {
          markedRef.current = previous
          setMarked(previous)
        }
      })
  }, [])

  const copy: Record<SetupActionId, { title: string; example: string }> = {
    contentBlocker: {
      title: t("Use a content blocker"),
      example: t("uBlock Origin or AdGuard"),
    },
    browserLimits: {
      title: t("Turn on tracker limits in your browser"),
      example: t("Brave Shields"),
    },
    passwordManager: {
      title: t("Set up a password manager"),
      example: t("Bitwarden or 1Password"),
    },
    filteredDns: {
      title: t("Use a filtered DNS service"),
      example: t("NextDNS or Pi-hole blocks ads before pages load"),
    },
    thirdPartyCookies: {
      title: t("Turn off third-party cookies"),
      example: t("In your browser's privacy settings"),
    },
    emailAlias: {
      title: t("Use an email alias"),
      example: t("A forwarding address from SimpleLogin or your email provider"),
    },
    maskedCard: {
      title: t("Use a masked card"),
      example: t("A virtual card from your bank that hides your card number"),
    },
    closeAccount: {
      title: t("Close an old account"),
      example: t("Start with a site you no longer use"),
    },
    privateSearch: {
      title: t("Switch to a private search engine"),
      example: t("DuckDuckGo or Startpage"),
    },
  }

  const groupTitles: Record<SetupGroupId, string> = {
    trackers: t("Block trackers"),
    accounts: t("Protect your accounts"),
    exposure: t("Reduce your exposure"),
  }

  const total = setupPointsEarned(marked)

  return (
    <Card className={cn("min-w-0", className)}>
      <CardHeader className="flex flex-col gap-3 space-y-0 p-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <CardTitle>
            <h2 className="flex items-center gap-2">
              <Award className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              {t("Privacy setup points")}
            </h2>
          </CardTitle>
          <CardDescription>
            {t("Points for one-time setup steps you have done. Mark them yourself.")}
          </CardDescription>
        </div>
        <PointsSummary total={total} />
      </CardHeader>
      <CardContent className="space-y-5 p-6 pt-0">
        {SETUP_POINT_GROUPS.map(group => {
          const items = setupGroupItems(group.id)
          const groupTotal = items.reduce((sum, item) => sum + item.points, 0)
          const groupMarked = items.reduce(
            (sum, item) => sum + (marked.includes(item.id) ? item.points : 0),
            0
          )
          const complete = groupMarked === groupTotal
          const headingId = `${groupIdPrefix}-${group.id}`
          return (
            <section key={group.id} className="space-y-2.5" aria-labelledby={headingId}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 id={headingId} className="text-sm font-semibold">
                  {groupTitles[group.id]}
                </h3>
                <span
                  className={cn(
                    "text-xs tabular-nums",
                    complete ? getIndicatorTextColor("success") : "text-muted-foreground"
                  )}
                >
                  {complete
                    ? t("All marked")
                    : t("{{points}} of {{total}} points", {
                        points: groupMarked,
                        total: groupTotal,
                      })}
                </span>
              </div>
              <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {items.map(item => (
                  <li key={item.id} className="min-w-0">
                    <SetupPointTile
                      item={item}
                      title={copy[item.id].title}
                      example={copy[item.id].example}
                      done={marked.includes(item.id)}
                      disabled={isLoading}
                      onToggle={() => toggle(item.id)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
        <PointsNotes />
      </CardContent>
    </Card>
  )
}

function PointsSummary({ total }: { total: number }) {
  const { t } = useTranslation()
  return (
    <div className="w-full shrink-0 sm:w-56" aria-live="polite">
      <MetricGrid className="grid-cols-1 gap-0">
        <MetricItem
          label={t("Your total")}
          value={
            <>
              {total}
              <span className={cn("text-xs font-normal", UI.mutedText)}>
                {t("of {{total}} points", { total: SETUP_POINTS_TOTAL })}
              </span>
            </>
          }
        />
      </MetricGrid>
      <Progress
        value={total}
        aria-label={t("Setup points: {{points}} of {{total}}", {
          points: total,
          total: SETUP_POINTS_TOTAL,
        })}
        className="mt-2 h-1.5"
      />
    </div>
  )
}

function PointsNotes() {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-1 border-t pt-4 text-xs text-muted-foreground sm:flex-row sm:justify-between sm:gap-4">
      <p>{t("Marked by you. Select a marked tile again to undo it.")}</p>
      <p>{t("Not part of your Privacy Score or site grades. No reminders or streaks.")}</p>
    </div>
  )
}

function SetupPointTile({
  item,
  title,
  example,
  done,
  disabled,
  onToggle,
}: {
  item: SetupPointItem
  title: string
  example: string
  done: boolean
  disabled: boolean
  onToggle: () => void
}) {
  const { t } = useTranslation()
  const Icon = ACTION_ICONS[item.id]
  return (
    <Toggle
      variant="outline"
      pressed={done}
      disabled={disabled}
      onPressedChange={onToggle}
      aria-label={t("{{action}}: {{points}} points", {
        action: title,
        points: item.points,
      })}
      title={
        done
          ? t("Select to mark this step as not done.")
          : t("Mark this setup step as done.")
      }
      className="h-full w-full items-start justify-start gap-3 rounded-lg p-3 text-left align-top data-[state=on]:border-primary/40 data-[state=on]:bg-muted/50"
    >
      <Icon
        className={cn(
          "mt-0.5 h-4 w-4 shrink-0",
          done ? getIndicatorTextColor("success") : "text-muted-foreground"
        )}
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex items-start justify-between gap-x-2">
          <span className="min-w-0 flex-1 text-sm font-medium leading-snug">{title}</span>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {t("+{{points}} points", { points: item.points })}
          </span>
        </span>
        {done ? (
          <span
            className={cn(
              "flex items-center gap-1.5 text-xs",
              getIndicatorTextColor("success")
            )}
          >
            <CircleCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {t("Marked by you")}
          </span>
        ) : (
          <span className="block text-xs leading-snug text-muted-foreground">{example}</span>
        )}
      </span>
    </Toggle>
  )
}
