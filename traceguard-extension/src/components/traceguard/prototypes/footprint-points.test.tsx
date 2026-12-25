import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import {
  PrivacySetupPointsCard,
  SETUP_POINTS,
  SETUP_POINTS_TOTAL,
  type SetupPointsDesign,
} from "./footprint-points"
import "@/lib/i18n"

describe("PrivacySetupPointsCard", () => {
  it("offers 100 points across the nine setup actions", () => {
    expect(SETUP_POINTS).toHaveLength(9)
    expect(SETUP_POINTS_TOTAL).toBe(100)
  })

  it.each<SetupPointsDesign>(["tiles", "grouped", "rail"])(
    "adds points for a marked tile and removes them on a second click in the %s design",
    design => {
      render(<PrivacySetupPointsCard initialMarked={[]} design={design} />)
      const tile = screen.getByRole("button", { name: "Use a content blocker: 20 points" })
      expect(tile).toHaveAttribute("aria-pressed", "false")
      expect(
        screen.getByRole("progressbar", { name: "Setup points: 0 of 100" })
      ).toBeInTheDocument()

      fireEvent.click(tile)
      expect(tile).toHaveAttribute("aria-pressed", "true")
      expect(
        screen.getByRole("progressbar", { name: "Setup points: 20 of 100" })
      ).toBeInTheDocument()
      expect(screen.getByText("Marked by you")).toBeInTheDocument()

      fireEvent.click(tile)
      expect(tile).toHaveAttribute("aria-pressed", "false")
      expect(
        screen.getByRole("progressbar", { name: "Setup points: 0 of 100" })
      ).toBeInTheDocument()
    }
  )
})
