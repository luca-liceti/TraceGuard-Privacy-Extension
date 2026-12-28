import * as React from "react"
import { useTranslation } from "react-i18next"
import { CalendarClock } from "lucide-react"

import { StatusBadge } from "@/components/traceguard/status-badge"
import { formatDomainAge, formatRegistrationDate } from "@/lib/domain-registration"
import { calculateDomainAgeScore, calculateSiteGrades, DOMAIN_AGE_SCORES } from "@/lib/scoring"
import type { StatusTone } from "@/lib/theme-utils"
import type { DomainRegistration, ScoreBreakdown } from "@/lib/types"

/**
 * DOMAIN REGISTRATION (site details, inline row)
 *
 * Public registry facts and the age factor inside the Reputation section.
 * Classification: Context. It states what the registry returned and how the
 * factor moved Safe from scams, with no call to action. Owner and contact
 * details are usually redacted and are never shown or inferred.
 *
 * Age can only lower Safe from scams. Unknown age is neutral, and a domain a
 * year or older changes nothing. See record 0021.
 */
export function DomainRegistrationDetails({
  registration,
  breakdown,
  secure,
  safety,
}: {
  registration: DomainRegistration
  breakdown?: ScoreBreakdown
  secure?: boolean
  safety: number | null
}) {
  const { t, i18n } = useTranslation()
  const [now, setNow] = React.useState(() => Date.now())

  // Refresh the age when a later lookup updates the stored facts.
  React.useEffect(() => {
    setNow(Date.now())
  }, [registration.createdAt, registration.checkedAt])

  const ageScore = calculateDomainAgeScore(registration.createdAt, now)
  const baseSafety = breakdown ? calculateSiteGrades(breakdown, { secure }).safety : safety
  const lowered = ageScore !== null
    && ageScore < DOMAIN_AGE_SCORES.yearOrMore
    && safety !== null
    && baseSafety !== null
    && safety < baseSafety

  let badgeLabel: string
  let badgeTone: StatusTone
  switch (ageScore) {
    case DOMAIN_AGE_SCORES.under30Days:
      badgeLabel = t("Under 30 days")
      badgeTone = "warning"
      break
    case DOMAIN_AGE_SCORES.under6Months:
      badgeLabel = t("Under 6 months")
      badgeTone = "warning"
      break
    case DOMAIN_AGE_SCORES.under12Months:
      badgeLabel = t("Under a year")
      badgeTone = "neutral"
      break
    case DOMAIN_AGE_SCORES.yearOrMore:
      badgeLabel = t("Over a year")
      badgeTone = "success"
      break
    default:
      badgeLabel = t("Not available")
      badgeTone = "neutral"
  }

  const hasDate = registration.createdAt !== null && ageScore !== null
  const registered = hasDate
    ? t("{{date}} ({{age}})", {
        date: formatRegistrationDate(registration.createdAt as number, i18n.language),
        age: formatDomainAge(registration.createdAt as number, now, i18n.language),
      })
    : null
  const registrar = registration.registrar?.trim() || null

  let factor: string
  let detail: string
  if (ageScore === null) {
    factor = t("Not counted")
    detail = t("Safe from scams uses reputation and forms only.")
  } else if (ageScore === DOMAIN_AGE_SCORES.yearOrMore) {
    factor = t("Age score {{score}} of 100", { score: ageScore })
    detail = t("A year or older adds no points and never raises the grade.")
  } else {
    factor = t("Age score {{score}} of 100", { score: ageScore })
    detail = lowered
      ? t("Younger than the rest of the score, so it lowers Safe from scams.")
      : t("Younger than the rest of the score, but Safe from scams stays the same.")
  }

  return (
    <section
      aria-label={t("Domain registration")}
      className="flex items-start gap-3 rounded-md border bg-muted/30 p-3"
    >
      <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{t("Domain registration")}</h3>
          <StatusBadge tone={badgeTone}>{badgeLabel}</StatusBadge>
        </div>
        {(registered || registrar) && (
          <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {registered && (
              <div className="flex min-w-0 gap-1">
                <dt className="shrink-0 text-muted-foreground">{t("Registered")}:</dt>
                <dd className="min-w-0 break-words text-foreground">{registered}</dd>
              </div>
            )}
            {registrar && (
              <div className="flex min-w-0 gap-1">
                <dt className="shrink-0 text-muted-foreground">{t("Registrar")}:</dt>
                <dd className="min-w-0 break-words text-foreground">{registrar}</dd>
              </div>
            )}
          </dl>
        )}
        <p className="text-xs leading-relaxed text-muted-foreground">
          <span className="font-medium text-foreground">{factor}.</span>{" "}
          {detail}
          {lowered && safety !== null && baseSafety !== null && (
            <>
              {" "}
              {t("Safe from scams: {{score}} instead of {{base}}.", {
                score: safety,
                base: baseSafety,
              })}
            </>
          )}
        </p>
      </div>
    </section>
  )
}
