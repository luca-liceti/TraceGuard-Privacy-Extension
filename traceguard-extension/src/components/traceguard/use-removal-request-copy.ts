import * as React from "react"
import { useTranslation } from "react-i18next"

import { logEvent } from "@/lib/diagnostics"
import { removalRequestText } from "@/lib/removal-request"

/**
 * One clipboard handler for the prepared removal request, shared by the
 * Footprint account dialog and the Explorer prototype's removal drafts.
 * Copy failures are reported through diagnostics and stay visible through
 * `failed`, so each surface can show the message for copying by hand.
 */
export function useRemovalRequestCopy() {
  const { t } = useTranslation()
  const [copiedDomain, setCopiedDomain] = React.useState<string | null>(null)
  const [failed, setFailed] = React.useState(false)

  const reset = React.useCallback(() => {
    setCopiedDomain(null)
    setFailed(false)
  }, [])

  const copy = React.useCallback(
    async (domain: string) => {
      setFailed(false)
      try {
        if (!navigator.clipboard?.writeText) {
          throw new Error("Clipboard API unavailable")
        }
        await navigator.clipboard.writeText(removalRequestText(domain, t))
        setCopiedDomain(domain)
      } catch (error) {
        logEvent(
          "ui",
          "warn",
          "removal_request_copy_failed",
          "Could not copy the removal request",
          { error: String(error) }
        )
        setCopiedDomain(null)
        setFailed(true)
      }
    },
    [t]
  )

  return { copiedDomain, failed, copy, reset }
}
