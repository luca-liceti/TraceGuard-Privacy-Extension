import { useTranslation } from "react-i18next"
import { CircleCheck, Landmark } from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { StatusBadge } from "@/components/traceguard/status-badge"
import { getIndicatorTextColor, type StatusTone } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"

interface RegistrationExample {
  id: string
  domain: string
  badge: string
  tone: StatusTone
  registered: string
  registeredDetail: string
  registrar: string
  factor: string
  factorTone: StatusTone
  factorDetail: string
  safetyGrade: number
  safetyBase: number
}

/**
 * PROTOTYPE D: DOMAIN REGISTRATION IN SITE DETAILS
 *
 * Previews the "Domain registration" block planned for the Reputation section
 * of site details, and the age factor planned for the "Safe from scams" grade.
 * Age can lower the grade or leave it unchanged; it never raises it, and an
 * unknown age leaves the grade at today's value. Demo data only: this file
 * makes no network request and is not wired into the extension yet.
 */
export function SiteRegistrationPrototype({ className }: { className?: string }) {
  const { t } = useTranslation()

  const examples: RegistrationExample[] = [
    {
      id: "established",
      domain: "cloudnotes.example",
      badge: t("Over a year"),
      tone: "success",
      registered: "12 Mar 1998",
      registeredDetail: t("28 years ago"),
      registrar: t("Namecheap, Inc."),
      factor: t("Age score 100 of 100"),
      factorTone: "success",
      factorDetail: t("A year or older adds no points and never raises the grade."),
      safetyGrade: 96,
      safetyBase: 96,
    },
    {
      id: "new",
      domain: "shop.acme.example",
      badge: t("Under 30 days"),
      tone: "warning",
      registered: "3 Dec 2026",
      registeredDetail: t("14 days ago"),
      registrar: t("Porkbun LLC"),
      factor: t("Age score 20 of 100"),
      factorTone: "warning",
      factorDetail: t("Younger than the rest of the score, so it lowers Safe from scams."),
      safetyGrade: 85,
      safetyBase: 96,
    },
    {
      id: "unknown",
      domain: "oldforum.example",
      badge: t("Not available"),
      tone: "neutral",
      registered: t("Not available"),
      registeredDetail: t("No registry data"),
      registrar: t("Not available"),
      factor: t("Not counted"),
      factorTone: "neutral",
      factorDetail: t("Unknown age leaves Safe from scams unchanged."),
      safetyGrade: 96,
      safetyBase: 96,
    },
  ]

  return (
    <Card className={cn("min-w-0", className)}>
      <CardHeader className="p-4 sm:p-6">
        <CardTitle>
          <h2 className="flex items-center gap-2">
            <Landmark className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            {t("Site details: domain registration")}
          </h2>
        </CardTitle>
        <CardDescription>
          {t("Public registry facts and the age factor, shown under Reputation in site details.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 p-4 pt-0 sm:p-6 sm:pt-0">
        <ul className="grid gap-3 lg:grid-cols-3">
          {examples.map(example => (
            <li key={example.id} className="flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="break-all text-sm font-semibold">{example.domain}</p>
                <StatusBadge tone={example.tone}>{example.badge}</StatusBadge>
              </div>
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <CircleCheck
                  className={cn("mt-0.5 h-4 w-4 shrink-0", getIndicatorTextColor("success"))}
                  aria-hidden="true"
                />
                {t("No safety warnings found for this site.")}
              </p>
              <div className="space-y-3 border-t pt-3">
                <div className="space-y-1">
                  <h3 className="flex items-center gap-2 text-sm font-semibold">
                    <Landmark className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    {t("Domain registration")}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {t("Public facts from the domain registry. Owner details are usually private.")}
                  </p>
                </div>
                <dl className="grid grid-cols-2 gap-3">
                  <div className="min-w-0">
                    <dt className="text-xs text-muted-foreground">{t("Registered")}</dt>
                    <dd className="mt-0.5 text-sm font-medium">{example.registered}</dd>
                    <dd className="text-xs text-muted-foreground">{example.registeredDetail}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-muted-foreground">{t("Registrar")}</dt>
                    <dd className="mt-0.5 break-words text-sm font-medium">{example.registrar}</dd>
                  </div>
                </dl>
                <div className="space-y-1.5 rounded-md border bg-muted/30 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium">{t("Age factor")}</span>
                    <StatusBadge tone={example.factorTone}>{example.factor}</StatusBadge>
                  </div>
                  <p className="text-xs text-muted-foreground">{example.factorDetail}</p>
                  <p className="text-xs text-muted-foreground">
                    {t(
                      "Example Safe from scams: {{score}} / 100. Reputation and forms alone would give {{base}}.",
                      { score: example.safetyGrade, base: example.safetyBase }
                    )}
                  </p>
                </div>
              </div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          {t("The lookup sends only the domain to its public registry, and only when the setting is on.")}
        </p>
      </CardContent>
    </Card>
  )
}
