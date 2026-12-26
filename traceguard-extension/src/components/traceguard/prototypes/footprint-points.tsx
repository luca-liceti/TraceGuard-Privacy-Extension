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
  Shield,
  UserX,
} from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Toggle } from "@/components/ui/toggle"
import { getIndicatorTextColor } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"

export type SetupActionId =
  | "contentBlocker"
  | "browserLimits"
  | "passwordManager"
  | "filteredDns"
  | "thirdPartyCookies"
  | "emailAlias"
  | "maskedCard"
  | "closeAccount"
  | "privateSearch"

export type SetupPointsDesign = "tiles" | "grouped" | "rail"

interface SetupPointItem {
  id: SetupActionId
  icon: LucideIcon
  points: number
}

/** Fixed one-time actions and their points, in display order. Total: 100. */
export const SETUP_POINTS: readonly SetupPointItem[] = [
  { id: "contentBlocker", icon: Ban, points: 20 },
  { id: "browserLimits", icon: Shield, points: 15 },
  { id: "passwordManager", icon: KeyRound, points: 15 },
  { id: "filteredDns", icon: Network, points: 10 },
  { id: "thirdPartyCookies", icon: Cookie, points: 10 },
  { id: "emailAlias", icon: AtSign, points: 10 },
  { id: "maskedCard", icon: CreditCard, points: 10 },
  { id: "closeAccount", icon: UserX, points: 5 },
  { id: "privateSearch", icon: Search, points: 5 },
]

export const SETUP_POINTS_TOTAL = SETUP_POINTS.reduce((sum, item) => sum + item.points, 0)

type SetupGroupId = "trackers" | "accounts" | "exposure"

const SETUP_POINT_GROUPS: readonly { id: SetupGroupId; ids: readonly SetupActionId[] }[] = [
  { id: "trackers", ids: ["contentBlocker", "browserLimits", "filteredDns"] },
  { id: "accounts", ids: ["passwordManager", "emailAlias", "maskedCard"] },
  { id: "exposure", ids: ["thirdPartyCookies", "closeAccount", "privateSearch"] },
]

/**
 * PROTOTYPE C: PRIVACY SETUP POINTS
 *
 * A one-time, self-reported setup checklist for the bottom of Your Footprint.
 * Marks are honest self-reports ("Marked by you"): the extension has no
 * management permission and cannot see tools or browser settings. Points are
 * separate from the Privacy Score and site grades, stay on this device, and
 * never repeat, reset, or award streaks. Selecting a marked tile again undoes
 * it. Preview-only: marks live in component state and this file is not wired
 * into `/exposure` yet.
 *
 * Three design options share the same actions, marks, and total:
 * - tiles: detailed 3 by 3 tile grid (default)
 * - grouped: three labelled rows of compact tiles with group progress
 * - rail: summary on the left, compact 3 by 3 grid on the right
 */
export function PrivacySetupPointsCard({
  initialMarked = ["contentBlocker", "passwordManager"],
  design = "tiles",
  className,
}: {
  initialMarked?: SetupActionId[]
  design?: SetupPointsDesign
  className?: string
} = {}) {
  const { t } = useTranslation()
  const [marked, setMarked] = React.useState<Set<SetupActionId>>(
    () => new Set(initialMarked)
  )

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

  const total = SETUP_POINTS.reduce(
    (sum, item) => sum + (marked.has(item.id) ? item.points : 0),
    0
  )

  const toggle = (id: SetupActionId) => {
    setMarked(previous => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const renderTile = (item: SetupPointItem, compact: boolean) => (
    <li key={item.id} className="min-w-0">
      <SetupPointTile
        item={item}
        title={copy[item.id].title}
        example={copy[item.id].example}
        done={marked.has(item.id)}
        onToggle={() => toggle(item.id)}
        compact={compact}
      />
    </li>
  )

  if (design === "grouped") {
    return (
      <Card className={cn("min-w-0", className)}>
        <CardHeader className="flex flex-col gap-3 space-y-0 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-6">
          <PointsHeading />
          <PointsSummary total={total} />
        </CardHeader>
        <CardContent className="space-y-5 p-4 pt-0 sm:p-6 sm:pt-0">
          {SETUP_POINT_GROUPS.map(group => {
            const groupItems = group.ids.flatMap(id => {
              const item = SETUP_POINTS.find(candidate => candidate.id === id)
              return item ? [item] : []
            })
            const groupTotal = groupItems.reduce((sum, item) => sum + item.points, 0)
            const groupMarked = groupItems.reduce(
              (sum, item) => sum + (marked.has(item.id) ? item.points : 0),
              0
            )
            const complete = groupMarked === groupTotal
            return (
              <section
                key={group.id}
                className="space-y-2.5"
                aria-labelledby={`setup-points-${group.id}`}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h3 id={`setup-points-${group.id}`} className="text-sm font-semibold">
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
                  {groupItems.map(item => renderTile(item, true))}
                </ul>
              </section>
            )
          })}
          <PointsNotes />
        </CardContent>
      </Card>
    )
  }

  if (design === "rail") {
    return (
      <Card className={cn("min-w-0", className)}>
        <CardContent className="p-4 sm:p-6">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] lg:gap-6">
            <div className="flex min-w-0 flex-col gap-4 lg:border-r lg:pr-6">
              <PointsHeading />
              <PointsSummary total={total} className="sm:w-full" />
            </div>
            <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {SETUP_POINTS.map(item => renderTile(item, true))}
            </ul>
          </div>
          <div className="mt-5">
            <PointsNotes />
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className={cn("min-w-0", className)}>
      <CardHeader className="flex flex-col gap-3 space-y-0 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <PointsHeading />
        <PointsSummary total={total} />
      </CardHeader>
      <CardContent className="space-y-4 p-4 pt-0 sm:p-6 sm:pt-0">
        <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {SETUP_POINTS.map(item => renderTile(item, false))}
        </ul>
        <PointsNotes />
      </CardContent>
    </Card>
  )
}

function PointsHeading() {
  const { t } = useTranslation()
  return (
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
  )
}

function PointsSummary({ total, className }: { total: number; className?: string }) {
  const { t } = useTranslation()
  return (
    <div className={cn("w-full shrink-0 sm:w-56", className)} aria-live="polite">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-2xl font-semibold leading-none tabular-nums">{total}</span>
        <span className="text-xs text-muted-foreground">
          {t("of {{total}} points", { total: SETUP_POINTS_TOTAL })}
        </span>
      </div>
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
  onToggle,
  compact = false,
}: {
  item: SetupPointItem
  title: string
  example: string
  done: boolean
  onToggle: () => void
  compact?: boolean
}) {
  const { t } = useTranslation()
  const Icon = item.icon
  return (
    <Toggle
      variant="outline"
      pressed={done}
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
        <span className="flex flex-wrap items-start justify-between gap-x-2 gap-y-0.5">
          <span className="text-sm font-medium leading-snug">{title}</span>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {t("+{{points}} points", { points: item.points })}
          </span>
        </span>
        {compact ? (
          done ? (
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
          )
        ) : (
          <>
            <span className="block text-xs leading-snug text-muted-foreground">{example}</span>
            <span
              className={cn(
                "flex items-center gap-1.5 text-xs",
                done ? getIndicatorTextColor("success") : "text-muted-foreground"
              )}
            >
              {done && <CircleCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              {done ? t("Marked by you") : t("Not marked yet")}
            </span>
          </>
        )}
      </span>
    </Toggle>
  )
}
