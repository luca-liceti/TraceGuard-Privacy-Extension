import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { ExposureReport, SiteLedgerEntry } from "@/lib/exposure"
import { PrivacyPlanCard } from "./footprint-plan"
import "@/lib/i18n"

const LEDGER: SiteLedgerEntry[] = [
  {
    domain: "shop.example",
    wss: 42,
    visitCount: 4,
    lastSeen: 1000,
    fields: ["email", "credit card"],
    reasons: ["low-trust"],
    surprising: true,
    trackerCount: 2,
  },
  {
    domain: "travel.example",
    wss: 75,
    visitCount: 4,
    lastSeen: 1000,
    fields: ["email", "credit card"],
    reasons: [],
    surprising: false,
    trackerCount: 1,
  },
  {
    domain: "old.example",
    wss: 80,
    visitCount: 3,
    lastSeen: 1000,
    fields: ["email"],
    reasons: ["dormant"],
    surprising: true,
    trackerCount: 1,
  },
  {
    domain: "once.example",
    wss: 70,
    visitCount: 1,
    lastSeen: 1000,
    fields: ["email", "password"],
    reasons: ["single-visit"],
    surprising: true,
    trackerCount: 1,
  },
  {
    domain: "notes.example",
    wss: 88,
    visitCount: 9,
    lastSeen: 1000,
    fields: ["email", "password"],
    reasons: [],
    surprising: false,
    trackerCount: 1,
  },
]

const REPORT = {
  handedOver: [
    {
      fieldType: "credit card",
      siteCount: 2,
      surprisingCount: 1,
      sites: [
        {
          domain: "shop.example",
          firstSeen: 1000,
          lastSeen: 1000,
          visitCount: 4,
          wss: 42,
          surprising: true,
          reasons: ["low-trust"],
        },
        {
          domain: "travel.example",
          firstSeen: 1000,
          lastSeen: 1000,
          visitCount: 4,
          wss: 75,
          surprising: false,
          reasons: [],
        },
      ],
    },
  ],
  watchers: [
    {
      organization: "Google",
      siteCount: 5,
      trackerCount: 5,
      categories: ["advertising", "analytics"],
      domains: LEDGER.map(site => site.domain),
    },
  ],
  totals: {
    fieldTypes: 2,
    domains: 5,
    organizations: 1,
    trackers: 5,
    sitesVisited: 5,
    surprising: 3,
    highTrustShare: 40,
  },
  hasData: true,
} as ExposureReport

function renderPlan(overrides: Partial<React.ComponentProps<typeof PrivacyPlanCard>> = {}) {
  const props = {
    report: REPORT,
    ledger: LEDGER,
    onOpenSite: vi.fn(),
    onReviewSites: vi.fn(),
    onShowField: vi.fn(),
    onShowCompany: vi.fn(),
    ...overrides,
  }
  render(<PrivacyPlanCard {...props} />)
  return props
}

describe("PrivacyPlanCard", () => {
  beforeEach(() => {
    // happy-dom has no localStorage without an origin, so provide a small
    // in-memory store for the component's saved-plan behavior.
    const store = new Map<string, string>()
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, String(value))
        },
        removeItem: (key: string) => {
          store.delete(key)
        },
        clear: () => {
          store.clear()
        },
      },
    })
  })

  it("shows patterns and steps, tracks done state, and hides and restores a step", () => {
    renderPlan()

    expect(screen.getByRole("heading", { name: "Your privacy plan" })).toBeInTheDocument()
    expect(screen.getByText("Card details on 2 sites")).toBeInTheDocument()
    expect(screen.getByText("2 sites may be forgotten")).toBeInTheDocument()
    expect(screen.getByText("Google on 5 of 5 sites")).toBeInTheDocument()
    expect(screen.getByText("Passwords on 2 sites")).toBeInTheDocument()
    expect(screen.getByText("0 of 4 done")).toBeInTheDocument()
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0")

    fireEvent.click(
      screen.getByRole("button", {
        name: "Mark done: Keep card details off low-score sites",
      })
    )
    expect(screen.getByText("1 of 4 done")).toBeInTheDocument()
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "25")
    expect(
      screen.getByRole("button", {
        name: "Mark as not done: Keep card details off low-score sites",
      })
    ).toHaveAttribute("aria-pressed", "true")

    fireEvent.click(
      screen.getByRole("button", {
        name: "Hide step: Remove your data from sites you no longer use",
      })
    )
    expect(
      screen.queryByRole("heading", {
        name: "Remove your data from sites you no longer use",
      })
    ).not.toBeInTheDocument()
    expect(screen.getByText("1 of 3 done")).toBeInTheDocument()

    const showHidden = screen.getByRole("button", { name: "Show hidden step" })
    expect(showHidden).toHaveFocus()
    fireEvent.click(showHidden)
    expect(
      screen.getByRole("heading", {
        name: "Remove your data from sites you no longer use",
      })
    ).toBeInTheDocument()
    expect(screen.getByText("1 of 4 done")).toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "Mark done: Remove your data from sites you no longer use",
      })
    ).toHaveFocus()

    fireEvent.click(screen.getByRole("radio", { name: "Deeper changes" }))
    expect(screen.getByText("0 of 4 done")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("radio", { name: "Small steps" }))
    expect(screen.getByText("1 of 4 done")).toBeInTheDocument()
  })

  it("runs the matching explorer action from each step", () => {
    const props = renderPlan()

    fireEvent.click(screen.getByRole("button", { name: "Open shop.example" }))
    expect(props.onOpenSite).toHaveBeenCalledWith("shop.example")

    fireEvent.click(screen.getByRole("button", { name: "Review flagged sites" }))
    expect(props.onReviewSites).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole("button", { name: "See Google's sites" }))
    expect(props.onShowCompany).toHaveBeenCalledWith("Google")

    fireEvent.click(screen.getByRole("button", { name: "Show password sites" }))
    expect(props.onShowField).toHaveBeenCalledWith("password")
  })

  it("switches to setup steps and skips steps for tools already in use", () => {
    renderPlan()

    fireEvent.click(screen.getByRole("radio", { name: "Deeper changes" }))
    expect(
      screen.getByRole("heading", {
        name: "Use a masked card for shops you do not fully trust",
      })
    ).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Add a content blocker" })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Set up a password manager" })).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Content blocker" }))
    expect(screen.getByText("Email on 5 sites")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Set up an email alias service" })).toBeInTheDocument()
    expect(
      screen.queryByRole("heading", { name: "Add a content blocker" })
    ).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Email alias" }))
    expect(
      screen.queryByRole("heading", { name: "Set up an email alias service" })
    ).not.toBeInTheDocument()
    expect(screen.getByText("0 of 3 done")).toBeInTheDocument()
  })

  it("saves progress and choices locally and resets the plan", () => {
    const props = {
      report: REPORT,
      ledger: LEDGER,
      onOpenSite: vi.fn(),
      onReviewSites: vi.fn(),
      onShowField: vi.fn(),
      onShowCompany: vi.fn(),
    }
    const view = render(<PrivacyPlanCard {...props} />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "Mark done: Keep card details off low-score sites",
      })
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "Hide step: Remove your data from sites you no longer use",
      })
    )
    fireEvent.click(screen.getByRole("button", { name: "Content blocker" }))
    expect(screen.getByText("1 of 3 done")).toBeInTheDocument()
    view.unmount()

    render(<PrivacyPlanCard {...props} />)
    expect(screen.getByText("1 of 3 done")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Content blocker" })).toHaveAttribute(
      "aria-pressed",
      "true"
    )
    expect(
      screen.queryByRole("heading", {
        name: "Remove your data from sites you no longer use",
      })
    ).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Show hidden step" })).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Reset plan" }))
    expect(screen.getByText("0 of 4 done")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Content blocker" })).toHaveAttribute(
      "aria-pressed",
      "false"
    )
    expect(
      screen.getByRole("heading", {
        name: "Remove your data from sites you no longer use",
      })
    ).toBeInTheDocument()
  })
})
