import * as React from "react"
import { useTranslation } from "react-i18next"
import { Check, Copy } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { logEvent } from "@/lib/diagnostics"

export interface RemovalDraftsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  sites: string[]
  returnFocusTo?: () => HTMLElement | null
}

type CopyState = { kind: "copied"; domain: string } | { kind: "error" }

/**
 * Prepared data removal messages for forgotten sites. The user still sends
 * each message through the site's contact form or privacy contact. Copy
 * failures stay visible and report through diagnostics.
 */
export function RemovalDraftsDialog({
  open,
  onOpenChange,
  sites,
  returnFocusTo,
}: RemovalDraftsDialogProps) {
  const { t } = useTranslation()
  const [copyState, setCopyState] = React.useState<CopyState | null>(null)

  React.useEffect(() => {
    if (!open) setCopyState(null)
  }, [open])

  const removalRequestText = (domain: string) =>
    [
      t("Subject: Request to delete my personal data"),
      "",
      t("Hello,"),
      "",
      t(
        "I would like to delete my account and the personal data you hold about me from {{domain}}. Please delete the data you are not required to keep, and tell me when this is done.",
        { domain }
      ),
      "",
      t("Thank you."),
    ].join("\n")

  const copyRemovalRequest = async (domain: string) => {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard API unavailable")
      }
      await navigator.clipboard.writeText(removalRequestText(domain))
      setCopyState({ kind: "copied", domain })
    } catch (error) {
      logEvent(
        "ui",
        "warn",
        "footprint_plan_copy_failed",
        "Could not copy the removal request",
        { error: String(error) }
      )
      setCopyState({ kind: "error" })
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        onOpenChange(next)
        if (!next) setCopyState(null)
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
          <DialogTitle>{t("Removal requests")}</DialogTitle>
          <DialogDescription>
            {t(
              "A prepared message for each site. Copy one into the site's contact form or email to its privacy contact, and add your account details if the site needs them."
            )}
          </DialogDescription>
        </DialogHeader>
        {copyState?.kind === "error" && (
          <p role="alert" className="text-sm text-destructive">
            {t("Could not copy. Select the message text and copy it by hand.")}
          </p>
        )}
        {copyState?.kind === "copied" && (
          <p role="status" className="text-sm text-muted-foreground">
            {t("Copied removal request for {{domain}}.", { domain: copyState.domain })}
          </p>
        )}
        <div className="space-y-4">
          {sites.map(domain => {
            const copied = copyState?.kind === "copied" && copyState.domain === domain
            return (
              <div key={domain} className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="min-w-0 break-all text-sm font-semibold">{domain}</h3>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-8 w-8 shrink-0"
                    aria-label={
                      copied
                        ? t("Copied removal request for {{domain}}", { domain })
                        : t("Copy removal request for {{domain}}", { domain })
                    }
                    title={
                      copied
                        ? t("Copied removal request for {{domain}}", { domain })
                        : t("Copy removal request for {{domain}}", { domain })
                    }
                    onClick={() => void copyRemovalRequest(domain)}
                  >
                    {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                  </Button>
                </div>
                <p className="whitespace-pre-wrap break-words rounded-md border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
                  {removalRequestText(domain)}
                </p>
              </div>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
  )
}
