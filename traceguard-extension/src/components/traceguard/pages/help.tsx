import React, { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  Activity,
  Bell,
  BookOpen,
  Clock,
  Cpu,
  Database,
  Download,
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
  X,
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
import { ISSUES_URL } from "@/lib/support"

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
    tabsDescription: "Tab access follows the active site and opens the dashboard for setup or when you choose it. A local policy report fetches policy pages without opening a tab. The sidePanel permission lets the extension show its side panel when selected.",
    localStorage: "Local storage",
    localStorageDescription: "Storage keeps settings, site analysis, activity records, and score history on this device. Unlimited storage ensures bundled threat and policy databases fit cleanly. Vault data is encrypted after you set a Master Password.",
    webRequest: "Network request observation",
    webRequestDescription: "Observed in read-only mode to see which third-party hosts, trackers, and security headers are involved when loading a page. TraceGuard never modifies or blocks network traffic.",
    downloads: "Downloads",
    downloadsDescription: "Used when you explicitly export your dashboard data or activity logs to a local JSON backup file.",
    alarms: "Alarms",
    alarmsDescription: "Runs periodic auto-lock checks and scheduled public ratings or threat-feed refreshes in the background.",
    notifications: "System notifications",
    notificationsDescription: "Displays optional OS alerts when you enter sensitive data on a low-scoring site or hit your safety threshold (respecting your Silent/Balanced/Aggressive alert level).",
    offscreen: "Offscreen document",
    offscreenDescription: "Helps inspect audio or scriptable canvas/audio signals reliably without disrupting open tabs.",
    optionalRequests: "Optional requests",
    optionalRequestsDescription: "Live Rating Lookup sends a site domain to ToS;DR when enabled. When Local Policy Reports is enabled, viewing an unrated site starts a report automatically if no saved report exists and a capable Ollama model is loaded. It fetches up to four policy pages without cookies or site credentials; those hosts receive ordinary requests and can observe network metadata. If the static HTML cannot be read, no report is created. Policy text goes only to Ollama on your device.",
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
      fingerprinting: "What is browser fingerprinting detection?",
      headers: "What does Connection Security check?",
      footprint: "What do Your Footprint and the Weekly digest show?",
      lists: "What happens when I allow or flag a site?",
      vault: "What does the Privacy Vault encrypt?",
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
      analyze: "TraceGuard checks sites you visit for known trackers, cookies, form fields, browser fingerprinting attempts, connection security headers, and available community privacy-policy ratings. Results are estimates based on the signals available to the extension.",
      dashboard: "The side panel shows your current privacy score and the active site's details. The dashboard shows your history, trends, analyzed sites, and footprint summary. You can choose whether the extension icon opens the side panel or popup in Settings → Appearance.",
      blocking: "TraceGuard reports detected privacy and safety signals. It does not block trackers, requests, or websites.",
      ups: "The User Privacy Score (UPS) is about personal information you enter, not the safety of one website. It starts at 100, can drop when you enter sensitive data on a risky site, and recovers gradually as older events age.",
      wss: "The Website Safety Score (WSS) summarizes signals found for one site, such as trackers, cookies, form fields, fingerprinting, reputation, and available privacy-policy ratings. Higher scores mean fewer risk signals in the checks available; it is not a guarantee that a site is safe.",
      scoreChange: "The score can fall when PII Detection identifies personal information entered on a site with a low safety score. Visiting a site alone does not lower the score. Older events gradually have less effect.",
      missingRating: "Community ratings are available only for services in the bundled ToS;DR data. You can enable Live Rating Lookup in Settings → Privacy to request a current rating by sending that site's domain to ToS;DR.",
      trackers: "TraceGuard matches observed scripts and resources against locally available tracker data. A detection is a signal that a resource is associated with tracking, not proof of what data it collected.",
      pii: "PII means personally identifiable information. Detection checks recognized form fields and can warn when sensitive information is entered on a site with a low safety score. TraceGuard does not read or save the text you type into a field.",
      fingerprinting: "Fingerprinting detection watches for scripts reading browser canvas, WebGL, audio, or font signals often used to identify your device without cookies.",
      headers: "Connection Security inspects HTTP headers such as Strict-Transport-Security and Content-Security-Policy shown inside a site's technical details for context. It does not change the site's score.",
      footprint: "Your Footprint tracks sites where you entered sensitive fields all time, plus the tracker companies seen on those visits. The Weekly digest summarizes activity from the last 7 days.",
      lists: "Allowing a site sets its reputation to clean and exempts future form entries there from Privacy Score penalties. Marking a site reviewed clears it from the Needs review filter without whitelisting it. Flagging a site lowers its reputation score to critical.",
      vault: "Your master password encrypts private logs and other vault data stored by TraceGuard. The encryption key stays in temporary browser session storage while the vault is unlocked. If you forget the password, it cannot be recovered.",
      stored: "TraceGuard stores your settings, site analysis cache, detector logs, score history, and any enabled activity records in browser extension storage. Vault data is encrypted when the vault is set up. You can review, export, or delete stored data in Settings.",
      network: "Most checks run on this device using bundled data. Optional Live Rating Lookup sends a site's domain to ToS;DR. Optional local AI summaries send selected analysis facts to Ollama on your device. When Local Policy Reports is enabled, viewing an unrated site in the popup or side panel starts a report automatically if no saved report exists and a capable Ollama model is loaded. TraceGuard fetches up to four policy pages without cookies or site credentials; those policy hosts receive ordinary requests and can observe network metadata. If static HTML cannot be read, no report is created. Policy text and its page address go only to Ollama on your device.",
      ai: "When enabled, a summary request sends selected site analysis facts to an Ollama service on your device. Overview summaries use aggregate counts and a limited list of site domains, visits, and scores. They do not send page text or sensitive field types. Ollama must be running and allow the extension origin.",
      report: "When Local Policy Reports is enabled, TraceGuard automatically starts a provisional estimate for unrated sites shown in the popup or side panel if no saved report exists and a capable Ollama model is loaded. It fetches policy pages without cookies or site credentials when possible, then sends the selected text to Ollama on your device. If the static HTML cannot be read, no report is created. The model picks from a fixed list of cases and points at the sentence that supports each one; the score and grade come from those cases. The report is not a ToS;DR rating and never changes the site's score.",
      blank: "Reload the extension from the browser's Extensions page, then reopen the panel. If it stays blank, open Settings → About and turn on Diagnostics to see the recorded error.",
      update: "The score changes in response to recognized personal information entered on a risky site, and recovers gradually as older events age. Visiting sites alone does not change it. Check that PII Detection is enabled in Settings → Privacy.",
      wrong: "Detection depends on locally bundled lists and the signals visible to the extension. A missing tracker or rating does not prove there is no risk. Check when the site's analysis was last updated, and if the issue persists, open Settings → About and turn on Diagnostics to see the recorded error.",
      liveLookup: "Live Rating Lookup is optional and sends the site's domain to ToS;DR. Confirm it is enabled in Settings → Privacy, then retry on a service with a ToS;DR listing. A service without a community rating may still have no result.",
      model: "Start Ollama on this device, confirm the selected model is installed, and allow this extension's origin with OLLAMA_ORIGINS=chrome-extension://*, then restart Ollama. Open Settings → Privacy and use the refresh button beside the model list. For policy reports, use a model sized for the job: qwen3.5:9b is functional from 10 GB of GPU memory, gemma4:12b is better from 12 GB, and gemma4:26b is outstanding from 24 GB. The summary default qwen3.5:0.8b can run a policy report, but the report may be less reliable.",
      password: "The Master Password cannot be recovered. The reset option on the vault screen deletes the encrypted vault data so you can create a new one. Export anything you still need before resetting, if you can unlock the vault.",
    },
    categories: {
      trackers: "Trackers & Personal Information",
      vault: "Privacy Vault & Stored Data",
      ai: "Optional Local AI",
    },
  }

  const [searchQuery, setSearchQuery] = useState("")
  const query = searchQuery.trim().toLocaleLowerCase()

  const faqData = useMemo(() => [
    {
      category: t("Getting Started"),
      icon: BookOpen,
      items: [
        { question: t(helpText.questions.analyze), answer: t(helpText.answers.analyze) },
        { question: t(helpText.questions.dashboard), answer: t(helpText.answers.dashboard) },
        { question: t(helpText.questions.blocking), answer: t(helpText.answers.blocking) },
        { question: t(helpText.questions.footprint), answer: t(helpText.answers.footprint) },
        { question: t(helpText.questions.lists), answer: t(helpText.answers.lists) },
      ]
    },
    {
      category: t("Privacy Scores"),
      icon: ShieldCheck,
      items: [
        { question: t(helpText.questions.ups), answer: t(helpText.answers.ups) },
        { question: t(helpText.questions.wss), answer: t(helpText.answers.wss) },
        { question: t(helpText.questions.scoreChange), answer: t(helpText.answers.scoreChange) },
        { question: t(helpText.questions.missingRating), answer: t(helpText.answers.missingRating) },
      ]
    },
    {
      category: t(helpText.categories.trackers),
      icon: ClipboardX,
      items: [
        { question: t(helpText.questions.trackers), answer: t(helpText.answers.trackers) },
        { question: t(helpText.questions.pii), answer: t(helpText.answers.pii) },
        { question: t(helpText.questions.fingerprinting), answer: t(helpText.answers.fingerprinting) },
        { question: t(helpText.questions.headers), answer: t(helpText.answers.headers) },
      ]
    },
    {
      category: t(helpText.categories.vault),
      icon: Lock,
      items: [
        { question: t(helpText.questions.vault), answer: t(helpText.answers.vault) },
        { question: t(helpText.questions.stored), answer: t(helpText.answers.stored) },
        { question: t(helpText.questions.network), answer: t(helpText.answers.network) },
      ]
    },
    {
      category: t(helpText.categories.ai),
      icon: Sparkles,
      items: [
        { question: t(helpText.questions.ai), answer: t(helpText.answers.ai) },
        { question: t(helpText.questions.report), answer: t(helpText.answers.report) },
      ]
    }
  ], [t])

  const troubleshootingData = useMemo(() => [
    { problem: t(helpText.questions.blank), solution: t(helpText.answers.blank) },
    { problem: t(helpText.questions.update), solution: t(helpText.answers.update) },
    { problem: t(helpText.questions.wrong), solution: t(helpText.answers.wrong) },
    { problem: t(helpText.questions.liveLookup), solution: t(helpText.answers.liveLookup) },
    { problem: t(helpText.questions.model), solution: t(helpText.answers.model) },
    { problem: t(helpText.questions.password), solution: t(helpText.answers.password) },
  ], [t])

  const permissionItems = useMemo(() => [
    { id: "website-access", icon: ScanEye, title: t(helpText.websiteAccess), description: t(helpText.websiteAccessDescription) },
    { id: "tabs-side-panel", icon: PanelRight, title: t(helpText.tabs), description: t(helpText.tabsDescription) },
    { id: "local-storage", icon: Database, title: t(helpText.localStorage), description: t(helpText.localStorageDescription) },
    { id: "web-request", icon: Activity, title: t(helpText.webRequest), description: t(helpText.webRequestDescription) },
    { id: "downloads", icon: Download, title: t(helpText.downloads), description: t(helpText.downloadsDescription) },
    { id: "alarms", icon: Clock, title: t(helpText.alarms), description: t(helpText.alarmsDescription) },
    { id: "notifications", icon: Bell, title: t(helpText.notifications), description: t(helpText.notificationsDescription) },
    { id: "offscreen", icon: Cpu, title: t(helpText.offscreen), description: t(helpText.offscreenDescription) },
    { id: "optional-requests", icon: ShieldCheck, title: t(helpText.optionalRequests), description: t(helpText.optionalRequestsDescription) },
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

  const permissionSectionMatches = `${t("Permission Transparency")} ${t(helpText.permissionsDescription)}`
    .toLocaleLowerCase()
    .includes(query)
  const matchedPermissionItems = permissionItems.filter(item =>
    `${item.title} ${item.description}`.toLocaleLowerCase().includes(query)
  )
  const visiblePermissionItems = !query || permissionSectionMatches
    ? permissionItems
    : matchedPermissionItems
  const showPermissionSection = !query || permissionSectionMatches || matchedPermissionItems.length > 0
  const hasNoResults = Boolean(query)
    && filteredFaq.length === 0
    && filteredTroubleshooting.length === 0
    && !showPermissionSection

  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8">
      <section className="rounded-xl border bg-card p-6 md:p-8">
        <div className="mx-auto max-w-2xl space-y-4 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-muted text-foreground">
            <BookOpen className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight">{t("Help & Documentation")}</h1>
          <p className="text-muted-foreground">{t(helpText.intro)}</p>
          <div className="relative mx-auto max-w-xl">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              aria-label={t(helpText.search)}
              placeholder={t(helpText.searchPlaceholder)}
              className="pl-9 pr-9"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label={t("Clear search field")}
                title={t("Clear search field")}
                className="absolute right-2 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </section>

      {!query && (
        <section aria-label={t(helpText.topics)} className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <button type="button" onClick={() => scrollTo("faq-section")} className="rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Card className="h-full transition-colors hover:bg-muted/40">
              <CardHeader>
                <FileText className="mb-1 h-6 w-6 text-primary" aria-hidden="true" />
                <CardTitle className="text-base">{t(helpText.guides)}</CardTitle>
                <CardDescription>{t(helpText.guidesDescription)}</CardDescription>
              </CardHeader>
            </Card>
          </button>
          <button type="button" onClick={() => scrollTo("troubleshooting-section")} className="rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Card className="h-full transition-colors hover:bg-muted/40">
              <CardHeader>
                <Wrench className="mb-1 h-6 w-6 text-primary" aria-hidden="true" />
                <CardTitle className="text-base">{t("Troubleshooting")}</CardTitle>
                <CardDescription>{t(helpText.troubleshootingDescription)}</CardDescription>
              </CardHeader>
            </Card>
          </button>
          <a href={ISSUES_URL} target="_blank" rel="noopener noreferrer" className="rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Card className="h-full transition-colors hover:bg-muted/40">
              <CardHeader>
                <MessageSquare className="mb-1 h-6 w-6 text-primary" aria-hidden="true" />
                <CardTitle className="text-base">{t("Report an Issue")}</CardTitle>
                <CardDescription>{t(helpText.issueDescription)}</CardDescription>
              </CardHeader>
            </Card>
          </a>
        </section>
      )}

      {(filteredFaq.length > 0 || !query) && (
        <section id="faq-section" className="scroll-mt-6 space-y-4">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-semibold"><FileText className="h-5 w-5 text-muted-foreground" aria-hidden="true" />{t(helpText.guides)}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t(helpText.learn)}</p>
          </div>
          <div className="grid gap-4">
            {filteredFaq.map((category) => {
              const Icon = category.icon
              return (
                <Card key={category.category}>
                  <CardHeader className="border-b pb-3">
                    <CardTitle className="flex items-center gap-2 text-base"><Icon className="h-5 w-5 text-primary" aria-hidden="true" />{category.category}</CardTitle>
                  </CardHeader>
                  <CardContent className="pt-2">
                    <Accordion type="single" collapsible className="w-full">
                      {category.items.map((item) => (
                        <AccordionItem key={item.question} value={item.question}>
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
          <div>
            <h2 className="flex items-center gap-2 text-xl font-semibold"><Wrench className="h-5 w-5 text-muted-foreground" aria-hidden="true" />{t("Troubleshooting")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t(helpText.practical)}</p>
          </div>
          <Card>
            <CardContent className="px-6 py-2">
              <Accordion type="single" collapsible className="w-full">
                {filteredTroubleshooting.map((item) => (
                  <AccordionItem key={item.problem} value={item.problem}>
                    <AccordionTrigger className="text-left font-medium">{item.problem}</AccordionTrigger>
                    <AccordionContent className="leading-relaxed text-muted-foreground">{item.solution}</AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </CardContent>
          </Card>
        </section>
      )}

      {showPermissionSection && (
        <section id="permission-section" aria-label={t("Permission Transparency")} className="scroll-mt-6 space-y-4">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-semibold"><Shield className="h-5 w-5 text-muted-foreground" aria-hidden="true" />{t("Permission Transparency")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t(helpText.permissionsDescription)}</p>
          </div>
          <Card>
            <CardContent className="grid gap-6 p-6 md:grid-cols-2">
              {visiblePermissionItems.map(item => {
                const Icon = item.icon
                return (
                  <div key={item.id} className="flex gap-3">
                    <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                    <div>
                      <h3 className="font-medium">{item.title}</h3>
                      <p className="mt-1 text-sm text-muted-foreground">{item.description}</p>
                    </div>
                  </div>
                )
              })}
            </CardContent>
          </Card>
        </section>
      )}

      {!query && (
        <Card className="bg-muted/40">
          <CardContent className="flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center">
            <div>
              <h2 className="flex items-center gap-2 font-semibold"><MessageSquare className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{t(helpText.moreHelp)}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t(helpText.reportDescription)}</p>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <a href="#/overview?openSettings=about" className="underline underline-offset-4 hover:text-primary">{t("Open Diagnostics in Settings")}</a>
                <a href="#/privacy-policy" className="underline underline-offset-4 hover:text-primary">{t("Read Privacy Policy")}</a>
              </div>
            </div>
            <Button asChild variant="outline">
              <a href={ISSUES_URL} target="_blank" rel="noopener noreferrer"><ExternalLink className="mr-2 h-4 w-4" aria-hidden="true" />{t("Report an Issue")}</a>
            </Button>
          </CardContent>
        </Card>
      )}

      {hasNoResults && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
            <Search className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
            <div><h2 className="font-medium">{t("No results found")}</h2><p className="mt-1 text-sm text-muted-foreground">{t(helpText.searchEmpty)}</p></div>
            <Button variant="outline" onClick={() => setSearchQuery("")}>{t("Clear Search")}</Button>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
