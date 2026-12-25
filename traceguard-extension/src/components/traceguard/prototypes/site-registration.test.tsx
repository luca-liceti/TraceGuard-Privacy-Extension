import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import {
  SiteRegistrationPrototype,
  type SiteRegistrationDesign,
} from "./site-registration"
import "@/lib/i18n"

describe("SiteRegistrationPrototype", () => {
  it.each<SiteRegistrationDesign>(["facts", "row", "scale"])(
    "shows established, new, and unknown examples in the %s design",
    design => {
      render(<SiteRegistrationPrototype design={design} />)
      expect(screen.getByText("cloudnotes.example")).toBeInTheDocument()
      expect(screen.getByText("shop.acme.example")).toBeInTheDocument()
      expect(screen.getByText("oldforum.example")).toBeInTheDocument()
      expect(screen.getAllByText("Namecheap, Inc.").length).toBeGreaterThan(0)
      expect(screen.getAllByText("Porkbun LLC").length).toBeGreaterThan(0)
      expect(screen.getAllByText(/Age score 20 of 100/).length).toBeGreaterThan(0)
      expect(screen.getAllByText(/Not counted/).length).toBeGreaterThan(0)
    }
  )
})
