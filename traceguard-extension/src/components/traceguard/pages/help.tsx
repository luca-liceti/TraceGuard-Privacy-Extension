import React, { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { useLocation } from "react-router-dom"
import {
  BookOpen,
  Database,
  Eye,
  ScanEye,
  ClipboardX,
  FileText,
  Lock,
  MessageSquare,
  Search,
  Shield,
  ShieldCheck,
  Wrench,
  ExternalLink,
  PanelRight,
  Sparkles,
} from "lucide-react"

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { PageHeader, PageSectionHeading } from "@/components/traceguard/page-header"
import { EmptyFilterState } from "@/components/traceguard/empty-state"

const ISSUE_URL = "https://github.com/luca-liceti/TraceGuard-Privacy-Extension/issues"

export default function HelpPage() {
  const { t } = useTranslation()
  const helpText: Record<string, any> = {
    intro: "Guides to TraceGuard's scores, settings, local data, and optional network features.",
    search: "Search help",
    searchPlaceholder: "Search help, scores, settings, or troubleshooting",
    topics: "Help topics",
    guides: "Guides & FAQs",
    guidesDescription: "Understand scores, detection, settings, and stored data.",
    troubleshootingDescription: "Find steps for common display, data, and model issues.",
    issueDescription: "Open the project's issue tracker in a new tab.",
    learn: "Learn what TraceGuard checks and what its results do and do not mean.",
    practical: "Practical checks for common problems.",
    permissionsDescription: "What the browser permissions are used for.",
    websiteAccess: "Website access",
    websiteAccessDescription: "Page access is used to inspect visible site signals, identify form field types, and observe resources needed for local analysis. TraceGuard does not save the text you enter.",
    tabs: "Tabs and side panel",
    tabsDescription: "Tab access follows the active site and opens the dashboard for setup or when you choose it. A local policy report may briefly open one inactive tab only when a page needs browser rendering. The sidePanel permission lets the extension show its side panel when selected.",
    localStorage: "Local storage",
    localStorageDescription: "Storage keeps settings, site analysis, activity records, and score history on this device. Vault data is encrypted after you set a Master Password.",
    optionalRequests: "Optional requests",
    optionalRequestsDescription: "Live Rating Lookup sends a site domain to ToS;DR when enabled. When Local Policy Reports is enabled, viewing an unrated site starts a report automatically if no saved report exists and a capable Ollama model is loaded. It fetches up to four policy pages without cookies or site credentials; those hosts receive ordinary requests and can observe network metadata. If browser rendering is needed, one inactive tab may open as a fallback using your normal session and may send applicable cookies. Policy text goes only to Ollama on your device.",
    moreHelp: "Need more help?",
    reportDescription: "Report a reproducible problem or suggest an improvement.",
    searchEmpty: "Try another search term or clear your search.",
    questions: {
      analyze: "What does TraceGuard analyze?",
      dashboard: "What is the difference between the dashboard and the side panel?",
      blocking: "Does TraceGuard block trackers or websites?",
      ups: "What is the Privacy Score (UPS)?",
      wss: "What is a site's safety score (WSS)?",
      scoreChange: "Why did my Privacy Score change?",
      missingRating: "Why is a site's privacy rating missing?",
      trackers: "What does tracker detection show?",
      pii: "What does personal information detection show?",
      vault: "What does the Privacy Vault protect?",
      stored: "What is stored on this device?",
      network: "Does TraceGuard send my browsing data to a server?",
      ai: "What is a local AI summary?",
      report: "How is a local policy report different from a rating?",
      blank: "The side panel or popup is blank",
      update: "My Privacy Score is not updating",
      wrong: "A site or tracker result looks wrong",
      liveLookup: "Live Rating Lookup cannot find a rating",
      model: "My local AI model is not available",
      password: "I forgot my Master Password",
    },
    answers: {
      analyze: "TraceGuard checks sites you visit for known trackers, cookies, form fields, browser security signals, and available community privacy-policy ratings. Results are estimates based on the signals available to the extension.",
      dashboard: "The side panel shows your current privacy score and the active site's details. The dashboard shows your history, trends, site rankings, and footprint summary. You can choose whether the extension icon opens the side panel or popup in Settings → Appearance.",
      blocking: "TraceGuard reports detected privacy and safety signals. It does not block trackers, requests, or websites.",
      ups: "The User Privacy Score (UPS) is about personal data you enter. It starts at 100. Entering data at a site that is weak on data or safety adds cost and lowers the score. Marking a closed account or deleted data as done removes that site's cost and raises the score. Time alone does not change it. The score covers this browser since you installed TraceGuard.",
      wss: "Each site has two separate grades, never averaged. Safe from scams uses blacklist reputation and sensitive forms. Respects your data uses trackers, cookies, fingerprinting, and privacy policy. The older combined score still appears in detector details. These grades describe signals in the checks available; they are not a guarantee that a site is safe.",
      scoreChange: "The score falls when PII Detection identifies personal data entered at a site with a weak grade. It rises when you mark a closed account or deleted data as done in Your Footprint. A sent request does not change it. Visiting a site alone does not lower it. The score never reaches zero.",
      missingRating: "Community ratings are available only for services in the bundled ToS;DR data. You can enable Live Rating Lookup in Settings → Privacy to request a current rating by sending that site's domain to ToS;DR.",
      trackers: "TraceGuard matches observed scripts and resources against locally available tracker data. A detection is a signal that a resource is associated with tracking, not proof of what data it collected.",
      pii: "PII means personally identifiable information. Detection checks recognized form fields and can warn when sensitive information is entered on a site with a low safety score. TraceGuard does not read or save the text you type into a field.",
      vault: "Your master password encrypts private logs and other vault data stored by TraceGuard. The encryption key stays in temporary browser session storage while the vault is unlocked. If you forget the password, it cannot be recovered.",
      stored: "TraceGuard stores your settings, site analysis cache, detector logs, score history, and any enabled activity records in browser extension storage. Vault data is encrypted when the vault is set up. You can review, export, or delete stored data in Settings.",
      network: "Most checks run on this device using bundled data. Optional Live Rating Lookup sends a site's domain to ToS;DR. Optional local AI summaries send selected analysis facts to Ollama on your device. When Local Policy Reports is enabled, viewing an unrated site in the popup or side panel starts a report automatically if no saved report exists and a capable Ollama model is loaded. TraceGuard fetches up to four policy pages without cookies or site credentials; those policy hosts receive ordinary requests and can observe network metadata. If static HTML cannot be read, one inactive tab may open as a fallback using your browser's normal session, possibly sending applicable cookies and appearing in history. Policy text and its page address go only to Ollama on your device.",
      ai: "When enabled, a summary request sends selected site analysis facts to an Ollama service on your device. Overview summaries use aggregate counts and a limited list of site domains, visits, and scores. They do not send page text or sensitive field types. Ollama must be running and allow the extension origin.",
      report: "When Local Policy Reports is enabled, TraceGuard automatically starts a provisional estimate for unrated sites shown in the popup or side panel if no saved report exists and a capable Ollama model is loaded. It fetches policy pages without cookies or site credentials when possible, then sends the selected text to Ollama on your device. If browser rendering is needed, one inactive tab may open as a fallback using your normal session. The model picks from a fixed list of cases and points at the sentence that supports each one; the score and grade come from those cases. The report is not a ToS;DR rating and never changes the site's score.",
      blank: "Reload the extension from the browser's Extensions page, then reopen the panel. If it stays blank, open Settings → About and copy diagnostics to help find the error.",
      update: "The score changes when you enter recognized personal data at a weak site and when you mark an account closed or data deleted. Visiting sites alone does not change it. Check that PII Detection is enabled in Settings → Privacy.",
      wrong: "Detection depends on locally bundled lists and the signals visible to the extension. A missing tracker or rating does not prove there is no risk. Check when the site's analysis was last updated, and use Settings → About to copy diagnostics if the issue persists.",
      liveLookup: "Live Rating Lookup is optional and sends the site's domain to ToS;DR. Confirm it is enabled in Settings → Privacy, then retry on a service with a ToS;DR listing. A service without a community rating may still have no result.",
      model: "Start Ollama on this device, confirm the selected model is installed, and allow this extension's origin with OLLAMA_ORIGINS=chrome-extension://*, then restart Ollama. Open Settings → Privacy and use the refresh button beside the model list. For policy reports, use a model sized for the job: qwen3.5:9b is functional from 10 GB of GPU memory, gemma4:12b is better from 12 GB, and gemma4:26b is outstanding from 24 GB. The summary default qwen3.5:0.8b cannot do policy reports.",
      password: "The Master Password cannot be recovered. The reset option on the vault screen deletes the encrypted vault data so you can create a new one. Export anything you still need before resetting, if you can unlock the vault.",
    },      categories: {
      trackers: "Trackers & Personal Information",
      vault: "Privacy Vault & Stored Data",
      ai: "Optional Local AI",
    },
  }

  const [searchQuery, setSearchQuery] = useState("")
  const query = searchQuery.trim().toLocaleLowerCase()
  const location = useLocation()

  // The closure dialog links here with ?topic=report-company. Scroll the guide
  // into view after the page has rendered.
  useEffect(() => {
    const topic = new URLSearchParams(location.search).get("topic")
    if (topic !== "report-company") return
    const timer = window.setTimeout(() => {
      document.getElementById("report-company")?.scrollIntoView({ behavior: "smooth", block: "start" })
    }, 50)
    return () => window.clearTimeout(timer)
  }, [location.search])

  const faqData = useMemo(() => [
    {
      category: t("Getting Started"),
      icon: BookOpen,
      items: [
        {
          question: t(helpText.questions.analyze),
          answer: t(helpText.answers.analyze)
        },
        {
          question: t(helpText.questions.dashboard),
          answer: t(helpText.answers.dashboard)
        },
        {
          question: t(helpText.questions.blocking),
          answer: t(helpText.answers.blocking)
        }
      ]
    },
    {
      category: t("Privacy Scores"),
      icon: ShieldCheck,
      items: [
        {
          question: t(helpText.questions.ups),
          answer: t(helpText.answers.ups)
        },
        {
          question: t(helpText.questions.wss),
          answer: t(helpText.answers.wss)
        },
        {
          question: t(helpText.questions.scoreChange),
          answer: t(helpText.answers.scoreChange)
        },
        {
          question: t(helpText.questions.missingRating),
          answer: t(helpText.answers.missingRating)
        }
      ]
    },
    {
      category: t(helpText.categories.trackers),
      icon: ClipboardX,
      items: [
        {
          question: t(helpText.questions.trackers),
          answer: t(helpText.answers.trackers)
        },
        {
          question: t(helpText.questions.pii),
          answer: t(helpText.answers.pii)
        }
      ]
    },
    {
      category: t(helpText.categories.vault),
      icon: Lock,
      items: [
        {
          question: t(helpText.questions.vault),
          answer: t(helpText.answers.vault)
        },
        {
          question: t(helpText.questions.stored),
          answer: t(helpText.answers.stored)
        },
        {
          question: t(helpText.questions.network),
          answer: t(helpText.answers.network)
        }
      ]
    },
    {
      category: t(helpText.categories.ai),
      icon: Sparkles,
      items: [
        {
          question: t(helpText.questions.ai),
          answer: t(helpText.answers.ai)
        },
        {
          question: t(helpText.questions.report),
          answer: t(helpText.answers.report)
        }
      ]
    }
  ], [t])

  const troubleshootingData = useMemo(() => [
    {
      problem: t(helpText.questions.blank),
      solution: t(helpText.answers.blank)
    },
    {
      problem: t(helpText.questions.update),
      solution: t(helpText.answers.update)
    },
    {
      problem: t(helpText.questions.wrong),
      solution: t(helpText.answers.wrong)
    },
    {
      problem: t(helpText.questions.liveLookup),
      solution: t(helpText.answers.liveLookup)
    },
    {
      problem: t(helpText.questions.model),
      solution: t(helpText.answers.model)
    },
    {
      problem: t(helpText.questions.password),
      solution: t(helpText.answers.password)
    }
  ], [t])

  const filteredFaq = faqData.map(category => ({
    ...category,
    items: category.items.filter(item =>
      `${item.question} ${item.answer} ${category.category}`.toLocaleLowerCase().includes(query)
    )
  })).filter(category => category.items.length > 0)

  const filteredTroubleshooting = troubleshootingData.filter(item =>
    `${item.problem} ${item.solution}`.toLocaleLowerCase().includes(query)
  )

  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })

  return (
    <>
      <PageHeader
        title={t("Help & Documentation")}
        description={t(helpText.intro)}
      />
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          aria-label={t(helpText.search)}
          placeholder={t(helpText.searchPlaceholder)}
          className="h-9 pl-8"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
        />
      </div>

      {!query && (
        <section aria-label={t(helpText.topics)} className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <button type="button" onClick={() => scrollTo("faq-section")} className="group rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Card className="h-full transition-colors group-hover:bg-muted/40">
              <CardContent className="flex gap-4 p-6">
                <FileText className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                <div className="min-w-0 space-y-1">
                  <CardTitle>{t(helpText.guides)}</CardTitle>
                  <CardDescription>{t(helpText.guidesDescription)}</CardDescription>
                </div>
              </CardContent>
            </Card>
          </button>
          <button type="button" onClick={() => scrollTo("troubleshooting-section")} className="group rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Card className="h-full transition-colors group-hover:bg-muted/40">
              <CardContent className="flex gap-4 p-6">
                <Wrench className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                <div className="min-w-0 space-y-1">
                  <CardTitle>{t("Troubleshooting")}</CardTitle>
                  <CardDescription>{t(helpText.troubleshootingDescription)}</CardDescription>
                </div>
              </CardContent>
            </Card>
          </button>
          <a href={ISSUE_URL} target="_blank" rel="noopener noreferrer" className="group rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Card className="h-full transition-colors group-hover:bg-muted/40">
              <CardContent className="flex gap-4 p-6">
                <MessageSquare className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                <div className="min-w-0 space-y-1">
                  <CardTitle>{t("Report an Issue")}</CardTitle>
                  <CardDescription>{t(helpText.issueDescription)}</CardDescription>
                </div>
              </CardContent>
            </Card>
          </a>
        </section>
      )}

      {(filteredFaq.length > 0 || !query) && (
        <section id="faq-section" className="scroll-mt-6 space-y-4">
          <PageSectionHeading icon={FileText} title={t(helpText.guides)} description={t(helpText.learn)} />
          <div className="grid gap-4">
            {filteredFaq.map((category) => {
              const Icon = category.icon
              return (
                <Card key={category.category}>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2"><Icon className="h-5 w-5 text-primary" aria-hidden="true" />{category.category}</CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <Accordion type="single" collapsible className="w-full">
                      {category.items.map((item) => (
                        <AccordionItem key={item.question} value={item.question} className="last:border-b-0">
                          <AccordionTrigger className="text-left font-medium">{item.question}</AccordionTrigger>
                          <AccordionContent className="leading-relaxed text-muted-foreground">{item.answer}</AccordionContent>
                        </AccordionItem>
                      ))}
                    </Accordion>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </section>
      )}

      {(filteredTroubleshooting.length > 0 || !query) && (
        <section id="troubleshooting-section" className="scroll-mt-6 space-y-4">
          <PageSectionHeading icon={Wrench} title={t("Troubleshooting")} description={t(helpText.practical)} />
          <Card>
            <CardContent className="px-6 pb-6 pt-2">
              <Accordion type="single" collapsible className="w-full">
                {filteredTroubleshooting.map((item) => (
                  <AccordionItem key={item.problem} value={item.problem} className="last:border-b-0">
                    <AccordionTrigger className="text-left font-medium">{item.problem}</AccordionTrigger>
                    <AccordionContent className="leading-relaxed text-muted-foreground">{item.solution}</AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </CardContent>
          </Card>
        </section>
      )}

      {!query && (
        <section id="report-company" className="scroll-mt-6 space-y-4">
          <PageSectionHeading
            icon={Shield}
            title={t("Report a company that ignores your deletion request")}
            description={t("TraceGuard cannot contact a site for you. These steps help you escalate a request you already sent.")}
          />
          <Card>
            <CardContent className="space-y-3 p-6 text-sm leading-relaxed text-muted-foreground">
              <ol className="list-decimal space-y-2 pl-5">
                <li>{t("Keep your request and any reply or ticket number. Send the request again from the email address on the account if you can.")}</li>
                <li>{t("In the EU or UK, you can complain to your country's data protection authority. In the US, you can report to the Federal Trade Commission or your state attorney general. Elsewhere, contact your local privacy or consumer authority.")}</li>
                <li>{t("Include the site name, the date you asked, and what you asked them to delete. Do not send passwords, one-time codes, or full card numbers.")}</li>
                <li>{t("The site's handovers stay in your open cost and your score stays down until you mark the account done. That is honest: TraceGuard cannot verify a deletion.")}</li>
              </ol>
            </CardContent>
          </Card>
        </section>
      )}

      {!query && (
        <section className="space-y-4">
          <PageSectionHeading icon={Shield} title={t("Permission Transparency")} description={t(helpText.permissionsDescription)} />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[
              { icon: ScanEye, title: t(helpText.websiteAccess), description: t(helpText.websiteAccessDescription) },
              { icon: PanelRight, title: t(helpText.tabs), description: t(helpText.tabsDescription) },
              { icon: Database, title: t(helpText.localStorage), description: t(helpText.localStorageDescription) },
              { icon: ShieldCheck, title: t(helpText.optionalRequests), description: t(helpText.optionalRequestsDescription) },
            ].map(({ icon: Icon, title, description }) => (
              <Card key={title}>
                <CardContent className="flex gap-4 p-6">
                  <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                  <div className="min-w-0 space-y-1">
                    <CardTitle>{title}</CardTitle>
                    <CardDescription>{description}</CardDescription>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}

      {!query && (
        <Card>
          <CardHeader className="flex flex-col gap-4 space-y-0 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1.5">
              <CardTitle className="flex items-center gap-2"><MessageSquare className="h-5 w-5 text-muted-foreground" aria-hidden="true" />{t(helpText.moreHelp)}</CardTitle>
              <CardDescription>{t(helpText.reportDescription)}</CardDescription>
            </div>
            <Button asChild variant="outline">
              <a href={ISSUE_URL} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" />{t("Report an Issue")}</a>
            </Button>
          </CardHeader>
        </Card>
      )}

      {query && filteredFaq.length === 0 && filteredTroubleshooting.length === 0 && (
        <Card>
          <CardContent className="p-0">
            <EmptyFilterState
              title={t("No results found")}
              description={t(helpText.searchEmpty)}
              actionLabel={t("Clear Search")}
              onAction={() => setSearchQuery("")}
            />
          </CardContent>
        </Card>
      )}
    </>
  )
}
