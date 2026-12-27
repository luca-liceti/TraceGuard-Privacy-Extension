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
    websiteAccessDescription: "Uses page content to inspect signals, field types, and resources. TraceGuard does not save what you type.",
    tabs: "Tabs and side panel",
    tabsDescription: "Tab access follows the active site and opens the dashboard when chosen. A policy report may briefly open one inactive fallback tab.",
    localStorage: "Local storage",
    localStorageDescription: "Stores settings, site analysis, activity records, and score history on this device. Vault data is encrypted.",
    optionalRequests: "Optional requests",
    optionalRequestsDescription: "Live Rating Lookup sends a domain to ToS;DR. Domain age lookup sends domains to RDAP. Policy reports fetch pages; hosts see metadata.",
    moreHelp: "Need more help?",
    reportDescription: "Report a reproducible problem or suggest an improvement.",
    searchEmpty: "Try another search term or clear your search.",
    questions: {
      analyze: "What does TraceGuard analyze?",
      dashboard: "What is the difference between the dashboard and the side panel?",
      blocking: "Does TraceGuard block trackers or websites?",
      ups: "What is the Privacy Score (UPS)?",
      wss: "What is a site's safety score (WSS)?",
      httpCap: "Why is Safe from scams capped at 49?",
      domainAge: "What does domain age change?",
      setupPoints: "What are Privacy setup points?",
      scoreChange: "Why did my Privacy Score change?",
      handoverCost: "How do I remove a site's handover cost?",
      missingRating: "Why is a site's privacy rating missing?",
      allowList: "What does the allow list do?",
      alert: "Why did I get a site alert?",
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
      analyze: "TraceGuard checks visited sites for trackers, cookies, form fields, security headers, and privacy ratings. Results are estimates, not guarantees.",
      dashboard: "The side panel shows your score and active site. The dashboard shows history, trends, rankings, and footprint. Choose the icon action in Settings → Appearance.",
      blocking: "TraceGuard reports detected privacy and safety signals. It does not block trackers, requests, or websites.",
      ups: "The User Privacy Score (UPS) starts at 100. It falls when weak sites get personal data and rises when you mark a site done in Your Footprint. Time and visits do not change it. It never reaches zero.",
      wss: "The site shows two grades, never averaged: Safe from scams (blacklist, forms, domain age) and Respects your data (trackers, cookies, fingerprinting, policy). The combined score stays in details.",
      httpCap: "Plain HTTP is not encrypted. TraceGuard caps Safe from scams at 49 until the site loads over HTTPS.",
      domainAge: "Domain age counts only in Safe from scams and can only lower it, by at most 12 points. Unknown age changes nothing. The lookup is off by default and sends the site's domain to its RDAP registry.",
      setupPoints: "A one-time checklist on Your Footprint. Mark steps you have done to earn up to 100 points. Marks stay on this device, can be undone, and never change your Privacy Score or site grades.",
      scoreChange: "It falls when PII Detection finds personal data at a weak site. It rises when you mark a site done in Your Footprint. Sent requests do not count. Visiting alone does not change it.",
      handoverCost: "Mark the site done in Your Footprint. Its open handovers leave your score and stay listed as done until you undo it.",
      missingRating: "Community ratings cover services in bundled ToS;DR data. Enable Live Rating Lookup in Settings → Privacy to request a current rating by sending the site's domain to ToS;DR.",
      allowList: "Allowed sites skip safety penalties and personal-info warnings. A weak data grade still costs. Edit the list in Settings.",
      alert: "A site scored below your Safety Threshold, or at 20 or lower. Change the threshold in Settings.",
      trackers: "TraceGuard matches observed scripts and resources against local tracker data. A detection is a signal of tracking, not proof of what data was collected.",
      pii: "PII means personally identifiable information, like email, password, phone, or card fields. TraceGuard checks recognized form fields and can warn on weak sites. It never saves what you type.",
      vault: "Your Master Password encrypts private logs and vault data. The key stays in temporary browser session storage while unlocked. If you forget it, it cannot be recovered.",
      stored: "TraceGuard stores settings, site analysis, detector logs, score history, and activity records in browser storage. Vault data is encrypted. Review, export, or delete it in Settings.",
      network: "Most checks stay local. Live Rating Lookup sends a domain to ToS;DR; domain age lookup sends one to RDAP. Local AI and policy reports use Ollama; hosts see your IP; fallback tabs may use your session.",
      ai: "When enabled, summaries send selected analysis facts to Ollama on this device. Overviews use counts and up to five site domains. No page text or field names are sent.",
      report: "Local Policy Reports estimates unrated sites with a local Ollama model. It may fetch policy pages or use one fallback tab, cites text, never changes scores, and is not a ToS;DR rating.",
      blank: "Reload the extension from the Extensions page and reopen the panel. If it stays blank, copy diagnostics from Settings → About.",
      update: "The score changes when you enter recognized personal data at a weak site or mark a site done in Your Footprint. Visiting alone does not change it. Check that PII Detection is on.",
      wrong: "Detection depends on local lists and visible signals. A missing tracker or rating does not prove safety. Check when the site was last scanned, then copy diagnostics from Settings → About.",
      liveLookup: "Live Rating Lookup sends a site domain to ToS;DR. Enable it in Settings → Privacy, then retry a service with a ToS;DR listing.",
      model: "Start Ollama, install the model, set OLLAMA_ORIGINS=chrome-extension://*, then restart Ollama and refresh the list in Settings → Privacy. Policy reports need a 9B+ model, not 0.8B.",
      password: "The Master Password cannot be recovered. Reset from the vault screen to delete encrypted vault data and create a new one. Export what you need first if you can.",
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
          answer: t(helpText.answers.ups),
          keywords: "privacy score ups open cost handover footprint"
        },
        {
          question: t(helpText.questions.wss),
          answer: t(helpText.answers.wss),
          keywords: "website safety score wss grades combined"
        },
        {
          question: t(helpText.questions.httpCap),
          answer: t(helpText.answers.httpCap),
          keywords: "plain http https 49 cap unencrypted safe from scams"
        },
        {
          question: t(helpText.questions.domainAge),
          answer: t(helpText.answers.domainAge),
          keywords: "domain age registration rdap whois young domain safe from scams"
        },
        {
          question: t(helpText.questions.setupPoints),
          answer: t(helpText.answers.setupPoints),
          keywords: "setup points privacy setup checklist marked by you footprint 100 points"
        },
        {
          question: t(helpText.questions.scoreChange),
          answer: t(helpText.answers.scoreChange),
          keywords: "privacy score changed dropped rose mark done"
        },
        {
          question: t(helpText.questions.handoverCost),
          answer: t(helpText.answers.handoverCost),
          keywords: "close account mark done undo handover footprint cost"
        },
        {
          question: t(helpText.questions.missingRating),
          answer: t(helpText.answers.missingRating),
          keywords: "tosdr rating missing community policy"
        },
        {
          question: t(helpText.questions.allowList),
          answer: t(helpText.answers.allowList),
          keywords: "allow list whitelist allowed trusted skip penalty alert"
        },
        {
          question: t(helpText.questions.alert),
          answer: t(helpText.answers.alert),
          keywords: "alert notification warning threshold below site"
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
          answer: t(helpText.answers.pii),
          keywords: "pii personal information email password phone card form fields"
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
      `${item.question} ${item.answer} ${item.keywords ?? ''} ${category.category}`.toLocaleLowerCase().includes(query)
    )
  })).filter(category => category.items.length > 0)

  const filteredTroubleshooting = troubleshootingData.filter(item =>
    `${item.problem} ${item.solution}`.toLocaleLowerCase().includes(query)
  )

  const reportGuide = useMemo(() => ({
    title: t("Report a company that ignores your deletion request"),
    description: t("TraceGuard cannot contact sites. These steps help you escalate a request you sent."),
    steps: [
      t("Keep your request and any reply or ticket number. Retry from the account's email address if you can."),
      t("In the EU or UK, contact your data protection authority. In the US, contact the FTC or your state attorney general. Elsewhere, contact your local consumer authority."),
      t("Include the site name, date, and what you asked them to delete. Never send passwords, one-time codes, or full card numbers."),
      t("Handovers stay in your open cost until you mark the account done. TraceGuard cannot verify a deletion."),
    ],
  }), [t])
  const reportGuideMatches = !query || `${reportGuide.title} ${reportGuide.description} ${reportGuide.steps.join(' ')}`.toLocaleLowerCase().includes(query)

  const permissionCards = useMemo(() => [
    { icon: ScanEye, title: t(helpText.websiteAccess), description: t(helpText.websiteAccessDescription) },
    { icon: PanelRight, title: t(helpText.tabs), description: t(helpText.tabsDescription) },
    { icon: Database, title: t(helpText.localStorage), description: t(helpText.localStorageDescription) },
    { icon: ShieldCheck, title: t(helpText.optionalRequests), description: t(helpText.optionalRequestsDescription) },
  ], [t])
  const permissionsHeadingMatches = !query || `${t("Permission Transparency")} ${t(helpText.permissionsDescription)}`.toLocaleLowerCase().includes(query)
  const showPermissions = permissionsHeadingMatches
  const filteredPermissionCards = permissionsHeadingMatches
    ? permissionCards
    : permissionCards.filter(card => `${card.title} ${card.description}`.toLocaleLowerCase().includes(query))
  const showMoreHelp = !query || `${t(helpText.moreHelp)} ${t(helpText.reportDescription)} ${t("Report an Issue")}`.toLocaleLowerCase().includes(query)
  const noResults = Boolean(query) && filteredFaq.length === 0 && filteredTroubleshooting.length === 0
    && !reportGuideMatches && !showPermissions && !showMoreHelp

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

      {reportGuideMatches && (
        <section id="report-company" className="scroll-mt-6 space-y-4">
          <PageSectionHeading
            icon={Shield}
            title={reportGuide.title}
            description={reportGuide.description}
          />
          <Card>
            <CardContent className="space-y-3 p-6 text-sm leading-relaxed text-muted-foreground">
              <ol className="list-decimal space-y-2 pl-5">
                {reportGuide.steps.map((step) => <li key={step}>{step}</li>)}
              </ol>
            </CardContent>
          </Card>
        </section>
      )}

      {showPermissions && (
        <section className="space-y-4">
          <PageSectionHeading icon={Shield} title={t("Permission Transparency")} description={t(helpText.permissionsDescription)} />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredPermissionCards.map(({ icon: Icon, title, description }) => (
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

      {showMoreHelp && (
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

      {noResults && (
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
