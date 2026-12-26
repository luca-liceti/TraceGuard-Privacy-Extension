import React from "react"
import { useTranslation } from "react-i18next"
import { ChartNoAxesColumn, LaptopMinimal, ClipboardX, SlidersHorizontal } from "lucide-react"
import { Card, CardContent, CardDescription, CardTitle } from "@/components/ui/card"
import { PageHeader } from "@/components/traceguard/page-header"

const HIGHLIGHTS = [
  {
    icon: ChartNoAxesColumn,
    title: "Zero Telemetry",
    description: "No usage statistics, analytics, or behavioral data.",
  },
  {
    icon: LaptopMinimal,
    title: "Local Processing",
    description: "Tracker detection and score calculations run on your device.",
  },
  {
    icon: ClipboardX,
    title: "No PII Collection",
    description: "We detect sensitive inputs but never read or save what you type.",
  },
  {
    icon: SlidersHorizontal,
    title: "Your Data, Your Control",
    description: "Review, export, or permanently delete stored data in Settings at any time.",
  },
] as const

export default function PrivacyPolicyPage() {
  const { t } = useTranslation()

  return (
    <>
      <PageHeader
        title={t("TraceGuard Privacy Policy")}
        description={t("Effective date: December 26, 2026")}
      />

      <section className="space-y-4 leading-relaxed text-muted-foreground">
        <p>
          {t("TraceGuard analyzes the pages you visit locally in your browser to provide privacy and website-safety scores.")}
        </p>

        <p>
          {t("It stores analysis results: domain names, timestamps, detector results, score history, settings, and PII field types.")}
        </p>

        <p>
          {t("Privacy setup point marks are self-reported, stored on this device, and included in Export.")}
        </p>

        <p>
          {t("It never reads, stores, or transmits field contents, passwords, cookie values, or other entered personal data.")}
        </p>

        <p>
          {t("TraceGuard downloads public tracker, cookie-list, and ToS;DR updates plus a signed threat feed. These requests contain no browsing or account data.")}
        </p>

        <p>
          {t("Live Rating Lookup sends a site domain to ToS;DR. Local AI summaries send selected analysis facts to Ollama on this device.")}{" "}
          {t("TraceGuard has no analytics, telemetry, ads, or data sales.")}
        </p>

        <p>
          {t("Domain Age Lookup is off by default. When enabled, it sends the registrable domain of a visited site to its public RDAP registry over HTTPS.")}
        </p>

        <p>
          {t("The registry sees your IP address. No page data, cookies, or history are sent. Answers are saved locally for 30 days.")}
        </p>

        <p>
          {t("Analysis data stays in Chrome extension storage. Sensitive history is encrypted after you unlock the vault.")}
        </p>

        <p>
          {t("Local Policy Reports are off by default. When enabled, viewing an unrated site in the popup or side panel starts a report if no saved report exists and a capable Ollama model is loaded.")}
        </p>

        <p>
          {t("TraceGuard fetches up to four policy pages without cookies or site credentials. Each host sees an ordinary request, including your IP address.")}
        </p>

        <p>
          {t("If the HTML has no readable policy text, one inactive tab may open briefly using your browser session. It may send cookies and appear in history, then closes after reading.")}
        </p>

        <p>
          {t("Up to 30,000 characters of policy text and its page address go only to Ollama on this device. Reports are saved locally for seven days, are provisional, and never change the site's score.")}
        </p>

        <p>{t("Turning the feature off deletes saved reports.")}</p>

        <p>
          {t("Review, export, or clear stored data in Settings. Contact the publisher through the Chrome Web Store listing for privacy questions.")}
        </p>
      </section>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {HIGHLIGHTS.map(({ icon: Icon, title, description }) => (
          <Card key={title}>
            <CardContent className="flex gap-4 p-6">
              <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
              <div className="min-w-0 space-y-1">
                <CardTitle>{t(title)}</CardTitle>
                <CardDescription>{t(description)}</CardDescription>
              </div>
            </CardContent>
          </Card>
        ))}
      </section>
    </>
  )
}
