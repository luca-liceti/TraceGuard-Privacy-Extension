import * as React from "react"
import { useTranslation } from "react-i18next"
import { formatDisplayDate } from "@/components/traceguard/site-display"
import {
  AlertTriangle,
  Check,
  CircleCheck,
  Copy,
  ExternalLink,
  Info,
  Mail,
  XCircle,
  type LucideIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { DeletionDifficulty, DeletionGuide } from "@/lib/deletion-directory"
import { removalMailtoUrl, removalRequestText } from "@/lib/removal-request"
import { sanitizeURL } from "@/lib/sanitize"
import { getIndicatorTextColor, getStatusBadgeClass, type StatusTone } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"
import { useRemovalRequestCopy } from "./use-removal-request-copy"
import { InsightRow } from "./site-details-helpers"

export interface AccountDeletionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The host as the ledger records it, e.g. www.whatsapp.com. */
  domain: string
  /** Directory entry for the host, or null when none matches or the load failed. */
  guide: DeletionGuide | null
  /** True when the bundled directory could not be loaded. */
  directoryFailed?: boolean
  /** When the bundled directory snapshot was captured (Unix ms). */
  directoryCapturedAt?: number | null
  /** The site's privacy policy, when the site record has one, for sites without a guide. */
  policyUrl?: string | null
  /** True when the user marked the account closed or the data deleted. */
  closed?: boolean
  /** True when the user marked a deletion request as sent. */
  requestSent?: boolean
  /** Saves a mark: request sent, done, or clear. The score changes only on done. */
  onSetClosure?: (action: "request" | "done" | "clear") => void | Promise<void>
  returnFocusTo?: () => HTMLElement | null
}

interface DifficultyPresentation {
  label: string
  description: string
  tone: StatusTone
  icon: LucideIcon
  indicator: "success" | "warning" | "error" | null
}

function difficultyPresentation(
  difficulty: DeletionDifficulty,
  t: (key: string) => string
): DifficultyPresentation {
  switch (difficulty) {
    case "easy":
      return {
        label: t("Easy"),
        description: t("A simple process, such as a delete account button."),
        tone: "success",
        icon: CircleCheck,
        indicator: "success",
      }
    case "medium":
      return {
        label: t("Medium"),
        description: t("Deletion is possible, but it takes extra steps."),
        tone: "neutral",
        icon: Info,
        indicator: null,
      }
    case "hard":
      return {
        label: t("Hard"),
        description: t("You may need to contact customer service."),
        tone: "warning",
        icon: AlertTriangle,
        indicator: "warning",
      }
    case "limited":
      return {
        label: t("Limited"),
        description: t("The site offers deletion only where privacy laws require it."),
        tone: "warning",
        icon: AlertTriangle,
        indicator: "warning",
      }
    case "impossible":
      return {
        label: t("Impossible"),
        description: t("The site may not fully delete your account, even if you ask."),
        tone: "destructive",
        icon: XCircle,
        indicator: "error",
      }
  }
}

/**
 * Classification: Entitlement. This is a control over data the user already
 * handed over: a direct link to the site's deletion or help page, a prepared
 * request to copy, and an email link when the directory lists a deletion
 * address. Every row on Your Footprint can open it, including sites outside
 * the directory, which still get the prepared request and their policy link
 * when one is on record. It never prompts, and makes no claim that a site
 * deleted anything: TraceGuard opens pages and writes messages, and the user
 * sends them.
 */
export function AccountDeletionDialog({
  open,
  onOpenChange,
  domain,
  guide,
  directoryFailed = false,
  directoryCapturedAt = null,
  policyUrl = null,
  closed = false,
  requestSent = false,
  onSetClosure,
  returnFocusTo,
}: AccountDeletionDialogProps) {
  const { t, i18n } = useTranslation()
  const { copiedDomain, failed, copy, reset } = useRemovalRequestCopy()
  const copied = copiedDomain !== null && copiedDomain === domain

  React.useEffect(() => {
    if (!open) reset()
  }, [open, reset])

  const safeUrl = guide ? sanitizeURL(guide.url) : null
  const mailto = guide?.email ? removalMailtoUrl(guide.email, domain, t) : null
  const safePolicyUrl = !guide && policyUrl ? sanitizeURL(policyUrl) : null
  const presentation = guide ? difficultyPresentation(guide.difficulty, t) : null
  const pageLabel =
    guide && (guide.difficulty === "easy" || guide.difficulty === "medium")
      ? t("Open deletion page")
      : t("Open help page")
  const copiedLabel = t("Copied removal request for {{domain}}", { domain })
  const copyLabel = copied
    ? copiedLabel
    : t("Copy removal request for {{domain}}", { domain })
  const emailLabel = guide?.email
    ? t("Open a ready-made email to {{email}} in your email app.", { email: guide.email })
    : ""
  const hasEmail = Boolean(guide?.email && mailto)
  const message = removalRequestText(domain, t)

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        onOpenChange(next)
        if (!next) reset()
      }}
    >
      <DialogContent
        className="max-h-[85vh] w-[calc(100vw-2rem)] overflow-y-auto sm:w-full sm:max-w-lg"
        onCloseAutoFocus={event => {
          event.preventDefault()
          returnFocusTo?.()?.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {guide
              ? t("Close your account on {{name}}", { name: guide.name })
              : t("Close your account on {{domain}}", { domain })}
          </DialogTitle>
          <DialogDescription>
            {guide
              ? t(
                  "If you have an account on {{domain}}, here is what the JustDeleteMe directory lists for closing it.",
                  { domain }
                )
              : directoryFailed
                ? t(
                    "The account deletion guide could not be loaded. You can still prepare a request and send it to the site's privacy contact."
                  )
                : t(
                    "TraceGuard has no deletion guide for this site. You can still prepare a request and send it to the site's privacy contact."
                  )}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {guide && presentation && (
            <InsightRow
              icon={presentation.icon}
              iconClass={
                presentation.indicator
                  ? getIndicatorTextColor(presentation.indicator)
                  : "text-muted-foreground"
              }
            >
              <Badge
                variant="outline"
                className={cn(
                  "mr-2 align-middle font-medium shadow-none",
                  getStatusBadgeClass(presentation.tone)
                )}
              >
                {presentation.label}
              </Badge>
              {presentation.description}
            </InsightRow>
          )}

          {guide?.notes && (
            <p className="whitespace-pre-line break-words rounded-md border bg-muted/30 p-3 text-sm leading-relaxed text-muted-foreground">
              {guide.notes}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {guide && safeUrl && (
              <Button asChild size="sm" className="min-h-9">
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={t("Opens the site's deletion or help page in a new tab.")}
                >
                  {pageLabel}
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
              </Button>
            )}
            {guide?.email && mailto && (
              <Button asChild variant="outline" size="sm" className="min-h-9">
                <a href={mailto} title={emailLabel} aria-label={emailLabel}>
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  {t("Email the request")}
                </a>
              </Button>
            )}
            {!guide && safePolicyUrl && (
              <Button asChild variant="outline" size="sm" className="min-h-9">
                <a
                  href={safePolicyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={t("Opens the privacy policy in a new tab.")}
                >
                  {t("Open privacy policy")}
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
              </Button>
            )}
            {hasEmail ? (
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-9 w-9"
                aria-label={copyLabel}
                title={copyLabel}
                onClick={() => void copy(domain)}
              >
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-9"
                title={copyLabel}
                onClick={() => void copy(domain)}
              >
                {copied ? (
                  <Check className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )}
                {copied ? t("Copied") : t("Copy request")}
              </Button>
            )}
          </div>

          {guide?.email && (
            <p className="text-xs text-muted-foreground">
              {t("Send the request to {{email}}.", { email: guide.email })}
            </p>
          )}

          {copied && (
            <p role="status" className="text-sm text-muted-foreground">
              {copiedLabel}.
            </p>
          )}
          {failed && (
            <p role="alert" className="text-sm text-destructive">
              {t("Could not copy the removal request. Select the message below and copy it by hand.")}
            </p>
          )}

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">{t("Request message")}</p>
            <p className="whitespace-pre-wrap break-words rounded-md border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
              {message}
            </p>
          </div>

          <p className="text-xs leading-relaxed text-muted-foreground">
            {t(
              "Copy the request and send it yourself from your email or the site's contact form. TraceGuard cannot close the account or check what the site deletes."
            )}
          </p>

          {onSetClosure && (
            <div className="space-y-2 rounded-md border bg-muted/20 p-3">
              <p className="text-sm font-medium">{t("Marked by you")}</p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t(
                  "TraceGuard cannot confirm what a site deletes. Closing an account also clears its handovers in your Privacy Score after you mark it done. Backups and legal records can stay."
                )}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-9"
                  disabled={closed}
                  onClick={() => void onSetClosure(requestSent ? "clear" : "request")}
                >
                  {requestSent ? <Check className="h-4 w-4" aria-hidden="true" /> : null}
                  {requestSent ? t("Request marked sent") : t("Mark request sent")}
                </Button>
                <Button
                  type="button"
                  variant={closed ? "secondary" : "default"}
                  size="sm"
                  className="min-h-9"
                  onClick={() => void onSetClosure(closed ? "clear" : "done")}
                >
                  {closed ? <Check className="h-4 w-4" aria-hidden="true" /> : null}
                  {closed ? t("Marked done by you") : t("Mark done")}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {t("A sent request does not change the score. Done is your word that the account is closed or the data is deleted.")}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("If the site ignores you, you can report it to a privacy regulator or your local consumer authority.")}{" "}
                <a
                  href="#/help?topic=report-company"
                  onClick={() => onOpenChange(false)}
                  className="rounded-md font-medium text-foreground underline underline-offset-2 hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  {t("How to report a company")}
                </a>
              </p>
            </div>
          )}
          {guide && (
            <p className="text-xs text-muted-foreground">
              {t("Link and steps from")}{" "}
              <a
                href="https://justdeleteme.xyz/"
                target="_blank"
                rel="noopener noreferrer"
                title={t("Opens JustDeleteMe in a new tab.")}
                className="rounded-md underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                JustDeleteMe
              </a>
              {directoryCapturedAt
                ? `. ${t("Directory data from {{date}}.", {
                    date: formatDisplayDate(directoryCapturedAt, i18n.language) ?? "",
                  })}`
                : "."}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
