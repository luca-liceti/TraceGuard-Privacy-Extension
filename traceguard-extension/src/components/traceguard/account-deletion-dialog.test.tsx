import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { DeletionGuide } from "@/lib/deletion-directory"
import { AccountDeletionDialog } from "./account-deletion-dialog"
import "@/lib/i18n"

const clipboardWrite = vi.hoisted(() => vi.fn())

function renderDialog(guide: DeletionGuide | null, domain = "www.whatsapp.com") {
  return render(
    <AccountDeletionDialog
      open
      onOpenChange={() => {}}
      domain={domain}
      guide={guide}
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

  it("shows the directory entry, its steps, and an honest limit", () => {
    renderDialog(WHATSAPP)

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

    // No address is listed for WhatsApp, so no email action appears.
    expect(screen.queryByRole("link", { name: /email/i })).not.toBeInTheDocument()
    expect(
      screen.getByText(
        "Copy the request and send it yourself from your email or the site's contact form. TraceGuard cannot close the account or check what the site deletes."
      )
    ).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "JustDeleteMe" })).toHaveAttribute(
      "href",
      "https://justdeleteme.xyz/"
    )
  })

  it("opens a prepared email and calls a help page a help page", () => {
    renderDialog(CONTACT, "www.123rf.com")

    const pageLink = screen.getByRole("link", { name: "Open help page" })
    expect(pageLink).toHaveAttribute("href", CONTACT.url)

    const emailLink = screen.getByRole("link", {
      name: "Open a ready-made email to frsales@123rf.com in your email app.",
    })
    const href = emailLink.getAttribute("href") || ""
    expect(href).toContain("mailto:frsales@123rf.com?subject=Request%20to%20delete%20my%20personal%20data&body=")
    expect(decodeURIComponent(href.split("body=")[1])).toContain("www.123rf.com")
    expect(screen.queryByText(WHATSAPP.notes!)).not.toBeInTheDocument()
  })

  it("copies the removal request and confirms it", async () => {
    clipboardWrite.mockResolvedValueOnce(undefined)
    renderDialog(WHATSAPP)

    fireEvent.click(screen.getByRole("button", { name: "Copy removal request for www.whatsapp.com" }))

    await waitFor(() =>
      expect(clipboardWrite).toHaveBeenCalledWith(
        expect.stringContaining("Subject: Request to delete my personal data")
      )
    )
    expect(clipboardWrite.mock.calls[0][0]).toContain("www.whatsapp.com")
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Copied removal request for www.whatsapp.com."
    )
    expect(
      screen.getByRole("button", { name: "Copied removal request for www.whatsapp.com" })
    ).toBeInTheDocument()
  })

  it("shows the message to copy by hand when the clipboard fails", async () => {
    clipboardWrite.mockRejectedValueOnce(new Error("denied"))
    renderDialog(WHATSAPP)

    fireEvent.click(screen.getByRole("button", { name: "Copy removal request for www.whatsapp.com" }))

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent(
      "Could not copy the removal request. You can select the message and copy it by hand."
    )
    expect(alert).toHaveTextContent("Subject: Request to delete my personal data")
    expect(alert).toHaveTextContent("www.whatsapp.com")
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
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

  it("renders nothing without a guide", () => {
    const { container } = renderDialog(null)
    expect(container).toBeEmptyDOMElement()
  })
})
