import * as React from "react"
import { useTranslation } from "react-i18next"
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
import { logEvent } from "@/lib/diagnostics"
import type { DeletionDifficulty, DeletionGuide } from "@/lib/deletion-directory"
import { removalMailtoUrl, removalRequestText } from "@/lib/removal-request"
import { sanitizeURL } from "@/lib/sanitize"
import { getIndicatorTextColor, getStatusBadgeClass, type StatusTone } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"
import { InsightRow } from "./site-details-helpers"

export interface AccountDeletionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The host as the ledger records it, e.g. www.whatsapp.com. */
  domain: string
  guide: DeletionGuide | null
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
 * address. It is opened only from a row on Your Footprint and never prompts.
 * It makes no claim that a site deleted anything; TraceGuard can open a page
 * and write a message, and the user sends it.
 */
export function AccountDeletionDialog({
  open,
  onOpenChange,
  domain,
  guide,
  returnFocusTo,
}: AccountDeletionDialogProps) {
  const { t } = useTranslation()
  const [copied, setCopied] = React.useState(false)
  const [copyFailed, setCopyFailed] = React.useState(false)

  React.useEffect(() => {
    if (!open) {
      setCopied(false)
      setCopyFailed(false)
    }
  }, [open])

  if (!guide) return null

  const safeUrl = sanitizeURL(guide.url)
  const mailto = guide.email ? removalMailtoUrl(guide.email, domain, t) : null
  const presentation = difficultyPresentation(guide.difficulty, t)
  const pageLabel =
    guide.difficulty === "easy" || guide.difficulty === "medium"
      ? t("Open deletion page")
      : t("Open help page")
  const copiedLabel = t("Copied removal request for {{domain}}", { domain })
  const copyLabel = copied
    ? copiedLabel
    : t("Copy removal request for {{domain}}", { domain })
  const emailLabel = guide.email
    ? t("Open a ready-made email to {{email}} in your email app.", { email: guide.email })
    : ""

  const copyRequest = async () => {
    setCopyFailed(false)
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard API unavailable")
      }
      await navigator.clipboard.writeText(removalRequestText(domain, t))
      setCopied(true)
    } catch (error) {
      logEvent(
        "ui",
        "warn",
        "deletion_request_copy_failed",
        "Could not copy the removal request",
        { error: String(error) }
      )
      setCopied(false)
      setCopyFailed(true)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        onOpenChange(next)
        if (!next) {
          setCopied(false)
          setCopyFailed(false)
        }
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
          <DialogTitle>{t("Close your account on {{name}}", { name: guide.name })}</DialogTitle>
          <DialogDescription>
            {t(
              "If you have an account on {{domain}}, here is what the JustDeleteMe directory lists for closing it.",
              { domain }
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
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

          {guide.notes && (
            <p className="whitespace-pre-line break-words rounded-md border bg-muted/30 p-3 text-sm leading-relaxed text-muted-foreground">
              {guide.notes}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {safeUrl && (
              <Button asChild size="sm" className="h-9">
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
            {guide.email && mailto && (
              <Button asChild variant="outline" size="sm" className="h-9">
                <a href={mailto} title={emailLabel} aria-label={emailLabel}>
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  {t("Email the request")}
                </a>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-9 w-9"
              aria-label={copyLabel}
              title={copyLabel}
              onClick={() => void copyRequest()}
            >
              {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            </Button>
          </div>

          {copied && (
            <p role="status" className="text-sm text-muted-foreground">
              {copiedLabel}.
            </p>
          )}
          {copyFailed && (
            <div role="alert" className="space-y-2 text-sm text-destructive">
              <p>
                {t("Could not copy the removal request. You can select the message and copy it by hand.")}
              </p>
              <p className="whitespace-pre-wrap break-words rounded-md border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
                {removalRequestText(domain, t)}
              </p>
            </div>
          )}

          <p className="text-xs leading-relaxed text-muted-foreground">
            {t(
              "Copy the request and send it yourself from your email or the site's contact form. TraceGuard cannot close the account or check what the site deletes."
            )}
          </p>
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
            .
          </p>
        </div>
      </DialogContent>
    </Dialog>
  )
}
