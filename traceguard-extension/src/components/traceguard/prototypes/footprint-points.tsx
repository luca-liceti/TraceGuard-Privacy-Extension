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
 */
export function PrivacySetupPointsCard({
  initialMarked = ["contentBlocker", "passwordManager"],
  className,
}: {
  initialMarked?: SetupActionId[]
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
      example: t("NextDNS or Pi-hole"),
    },
    thirdPartyCookies: {
      title: t("Turn off third-party cookies"),
      example: t("In your browser's privacy settings"),
    },
    emailAlias: {
      title: t("Use an email alias"),
      example: t("SimpleLogin or your email provider"),
    },
    maskedCard: {
      title: t("Use a masked card"),
      example: t("A virtual card from your bank"),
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

  return (
    <Card className={cn("min-w-0", className)}>
      <CardHeader className="flex flex-col gap-3 space-y-0 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-6">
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
        <div className="w-full shrink-0 sm:w-56" aria-live="polite">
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
      </CardHeader>
      <CardContent className="space-y-4 p-4 pt-0 sm:p-6 sm:pt-0">
        <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {SETUP_POINTS.map(item => {
            const Icon = item.icon
            const done = marked.has(item.id)
            const { title, example } = copy[item.id]
            return (
              <li key={item.id} className="min-w-0">
                <Toggle
                  variant="outline"
                  pressed={done}
                  onPressedChange={() => toggle(item.id)}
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
                    <span className="block text-xs leading-snug text-muted-foreground">
                      {example}
                    </span>
                    <span
                      className={cn(
                        "flex items-center gap-1.5 text-xs",
                        done ? getIndicatorTextColor("success") : "text-muted-foreground"
                      )}
                    >
                      {done && <CircleCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                      {done ? t("Marked by you") : t("Not marked yet")}
                    </span>
                  </span>
                </Toggle>
              </li>
            )
          })}
        </ul>
        <div className="flex flex-col gap-1 border-t pt-4 text-xs text-muted-foreground sm:flex-row sm:justify-between sm:gap-4">
          <p>{t("Marked by you. Select a marked tile again to undo it.")}</p>
          <p>{t("Not part of your Privacy Score or site grades. No reminders or streaks.")}</p>
        </div>
      </CardContent>
    </Card>
  )
}
