import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { format } from "date-fns"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { DeletionGuide } from "@/lib/deletion-directory"
import { AccountDeletionDialog } from "./account-deletion-dialog"
import "@/lib/i18n"

const clipboardWrite = vi.hoisted(() => vi.fn())

const CAPTURED_AT = Date.UTC(2026, 11, 22, 12)

function renderDialog(
  guide: DeletionGuide | null,
  options: {
    domain?: string
    directoryFailed?: boolean
    capturedAt?: number | null
    policyUrl?: string | null
  } = {}
) {
  return render(
    <AccountDeletionDialog
      open
      onOpenChange={() => {}}
      domain={options.domain ?? "www.whatsapp.com"}
      guide={guide}
      directoryFailed={options.directoryFailed}
      directoryCapturedAt={options.capturedAt}
      policyUrl={options.policyUrl}
    />
  )
}

const WHATSAPP: DeletionGuide = {
  name: "WhatsApp",
  domains: ["whatsapp.com", "web.whatsapp.com"],
  url: "https://faq.whatsapp.com/2138577903196467/",
  difficulty: "medium",
  notes: "From the app: Settings ⮕ Account ⮕ Delete your account.",
  email: null,
}

const CONTACT: DeletionGuide = {
  name: "123RF",
  domains: ["123rf.com"],
  url: "https://www.123rf.com/support/support-answer.php?id=8817",
  difficulty: "hard",
  notes: null,
  email: "frsales@123rf.com",
}

describe("AccountDeletionDialog", () => {
  beforeEach(() => {
    clipboardWrite.mockReset()
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: clipboardWrite },
    })
  })

  it("shows the directory entry, steps, prepared message, and an honest limit", () => {
    renderDialog(WHATSAPP, { capturedAt: CAPTURED_AT })

    expect(
      screen.getByRole("heading", { name: "Close your account on WhatsApp" })
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "If you have an account on www.whatsapp.com, here is what the JustDeleteMe directory lists for closing it."
      )
    ).toBeInTheDocument()
    expect(screen.getByText("Medium")).toBeInTheDocument()
    expect(screen.getByText("Deletion is possible, but it takes extra steps.")).toBeInTheDocument()
    expect(screen.getByText(WHATSAPP.notes!)).toBeInTheDocument()

    const link = screen.getByRole("link", { name: "Open deletion page" })
    expect(link).toHaveAttribute("href", WHATSAPP.url)
    expect(link).toHaveAttribute("target", "_blank")
    expect(link).toHaveAttribute("rel", "noopener noreferrer")

    // No address is listed for WhatsApp, so the copy action carries the label.
    expect(screen.queryByRole("link", { name: /email/i })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Copy request" })).toBeInTheDocument()

    expect(screen.getByText("Request message")).toBeInTheDocument()
    expect(screen.getByText(/I would like to delete my account/)).toHaveTextContent(
      "www.whatsapp.com"
    )

    expect(
      screen.getByText(
        "Copy the request and send it yourself from your email or the site's contact form. TraceGuard cannot close the account or check what the site deletes."
      )
    ).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "JustDeleteMe" })).toHaveAttribute(
      "href",
      "https://justdeleteme.xyz/"
    )
    expect(
      screen.getByText(new RegExp(format(new Date(CAPTURED_AT), "MMM d, yyyy")))
    ).toBeInTheDocument()
  })

  it("opens a prepared email, names its recipient, and calls a help page a help page", () => {
    renderDialog(CONTACT, { domain: "www.123rf.com" })

    const pageLink = screen.getByRole("link", { name: "Open help page" })
    expect(pageLink).toHaveAttribute("href", CONTACT.url)

    const emailLink = screen.getByRole("link", {
      name: "Open a ready-made email to frsales@123rf.com in your email app.",
    })
    const href = emailLink.getAttribute("href") || ""
    expect(href).toContain("mailto:frsales@123rf.com?subject=Request%20to%20delete%20my%20personal%20data&body=")
    expect(decodeURIComponent(href.split("body=")[1])).toContain("www.123rf.com")
    expect(screen.getByText("Send the request to frsales@123rf.com.")).toBeInTheDocument()

    // With a visible email command beside it, copy is the icon-only control.
    expect(
      screen.getByRole("button", { name: "Copy removal request for www.123rf.com" })
    ).toBeInTheDocument()
    expect(screen.queryByText(WHATSAPP.notes!)).not.toBeInTheDocument()
  })

  it("copies the removal request and confirms it", async () => {
    clipboardWrite.mockResolvedValueOnce(undefined)
    renderDialog(WHATSAPP)

    fireEvent.click(screen.getByRole("button", { name: "Copy request" }))

    await waitFor(() =>
      expect(clipboardWrite).toHaveBeenCalledWith(
        expect.stringContaining("Subject: Request to delete my personal data")
      )
    )
    expect(clipboardWrite.mock.calls[0][0]).toContain("www.whatsapp.com")
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Copied removal request for www.whatsapp.com."
    )
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument()
  })

  it("points at the visible message when the clipboard fails", async () => {
    clipboardWrite.mockRejectedValueOnce(new Error("denied"))
    renderDialog(WHATSAPP)

    fireEvent.click(screen.getByRole("button", { name: "Copy request" }))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not copy the removal request. Select the message below and copy it by hand."
    )
    expect(screen.getByText(/I would like to delete my account/)).toHaveTextContent(
      "www.whatsapp.com"
    )
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Copy request" })).toBeInTheDocument()
  })

  it("describes an impossible deletion honestly", () => {
    renderDialog({
      ...WHATSAPP,
      name: "Example",
      difficulty: "impossible",
      notes: "The site does not delete accounts.",
    })

    expect(screen.getByText("Impossible")).toBeInTheDocument()
    expect(
      screen.getByText("The site may not fully delete your account, even if you ask.")
    ).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Open help page" })).toBeInTheDocument()
  })

  it("prepares a request and a policy link for a site outside the directory", () => {
    renderDialog(null, {
      domain: "unlisted.example",
      policyUrl: "https://unlisted.example/privacy",
    })

    expect(
      screen.getByRole("heading", { name: "Close your account on unlisted.example" })
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "TraceGuard has no deletion guide for this site. You can still prepare a request and send it to the site's privacy contact."
      )
    ).toBeInTheDocument()

    const policy = screen.getByRole("link", { name: "Open privacy policy" })
    expect(policy).toHaveAttribute("href", "https://unlisted.example/privacy")
    expect(policy).toHaveAttribute("rel", "noopener noreferrer")

    expect(screen.queryByRole("link", { name: "Open deletion page" })).not.toBeInTheDocument()
    expect(screen.queryByText("Medium")).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "JustDeleteMe" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Copy request" })).toBeInTheDocument()
    expect(screen.getByText(/I would like to delete my account/)).toHaveTextContent("unlisted.example")
  })

  it("says when the directory failed to load instead of claiming no guide exists", () => {
    renderDialog(null, { domain: "unlisted.example", directoryFailed: true })

    expect(
      screen.getByText(
        "The account deletion guide could not be loaded. You can still prepare a request and send it to the site's privacy contact."
      )
    ).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Open privacy policy" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Copy request" })).toBeInTheDocument()
  })
})
