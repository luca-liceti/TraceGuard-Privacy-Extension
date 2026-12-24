import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import { describe, expect, it } from "vitest"

// The test runs from traceguard-extension/ through npm, but allow running it
// from the repository root as well.
const projectRoot = existsSync(resolve(process.cwd(), "src/components"))
    ? process.cwd()
    : resolve(process.cwd(), "traceguard-extension")

function collect(dir: string, extension: string): string[] {
    return readdirSync(dir).flatMap((entry) => {
        const fullPath = join(dir, entry)
        if (statSync(fullPath).isDirectory()) return collect(fullPath, extension)
        return fullPath.endsWith(extension) && !fullPath.endsWith(`.test${extension}`) ? [fullPath] : []
    })
}

const allUiFiles = collect(resolve(projectRoot, "src"), ".tsx")
const rel = (file: string) => relative(projectRoot, file).split("\\").join("/")
const read = (relativePath: string) => readFileSync(resolve(projectRoot, relativePath), "utf8")

// Scan by directory, not by a hand-maintained file list, so a new page or
// component is covered automatically. Preview-only prototypes are excluded.
const uiFiles = allUiFiles.filter((file) => {
    const path = rel(file)
    return path.startsWith("src/components/") || path.startsWith("src/dashboard/")
})
const shippedUiFiles = uiFiles.filter((file) => !rel(file).startsWith("src/components/traceguard/prototypes/"))
const pageFiles = shippedUiFiles.filter((file) => rel(file).startsWith("src/components/traceguard/pages/"))
const tableFiles = shippedUiFiles.filter((file) => {
    const path = rel(file)
    if (path === "src/components/data-table.tsx") return true
    return path.startsWith("src/components/traceguard/pages/") && /<Table\b/.test(read(path))
})

describe("design consistency guards", () => {
    it("uses the standard font scale instead of arbitrary pixel sizes", () => {
        const offenders = allUiFiles
            .filter((file) => /text-\[\d+px\]/.test(readFileSync(file, "utf8")))
            .map((file) => rel(file))
        expect(offenders).toEqual([])
    })

    it("uses semantic theme tokens instead of raw Tailwind palette colors", () => {
        const rawPalette = /\b(?:bg|text|border)-(?:red|amber|emerald|orange|green|yellow|blue|slate|gray|zinc|neutral)-\d{2,3}\b/
        const offenders = uiFiles
            .filter((file) => rawPalette.test(readFileSync(file, "utf8")))
            .map((file) => rel(file))
        expect(offenders).toEqual([])
    })

    it("uses the shared badge primitives for status pills", () => {
        const ownerFiles = new Set([
            "src/components/ui/badge.tsx",
            "src/components/traceguard/status-badge.tsx",
        ])
        expect(shippedUiFiles.length).toBeGreaterThan(10)

        for (const file of shippedUiFiles) {
            const relativePath = rel(file)
            if (ownerFiles.has(relativePath)) continue
            const code = read(relativePath)

            // Old per-page badge and color helpers must not come back.
            expect(code, relativePath).not.toMatch(
                /getSafetyBgColor|getSafetyTextColor|getCategoryBadge|getRiskLevelBadge|getHeaderRatingBadge|getStatusBadgeClass/
            )
            // A pill is never a hand-built span or div with a border and radius.
            expect(code, relativePath).not.toMatch(/rounded-full border[^"`\n]*px-2/)

            // A direct Badge is only for simple counters. Tone, color, size,
            // weight, and shadow belong to StatusBadge, SafetyLevelBadge, or ScoreBadge.
            const badges = code.match(/<Badge\b[\s\S]*?>/g) ?? []
            for (const badge of badges) {
                expect(badge, `${relativePath} badge styling`).not.toMatch(
                    /shadow-none|font-normal|font-semibold|getStatusBadgeClass|getSafety|text-\[|rounded-full|bg-(?:success|warning|alert|destructive|muted|primary|secondary)|border-(?:success|warning|alert|destructive)|text-(?:emerald|amber|orange|red)|leading-/
                )
            }
        }
    })

    it("uses shared table chrome on every dashboard table", () => {
        expect(tableFiles.length).toBeGreaterThanOrEqual(3)

        for (const file of tableFiles) {
            const relativePath = rel(file)
            const code = read(relativePath)
            expect(code, relativePath).toContain("TableToolbar")
            expect(code, relativePath).toContain("TableFooter")
            expect(code, relativePath).toContain("TableSearch")
            expect(code, relativePath).toContain("TABLE_EDGE_CLASS")
            expect(code, relativePath).not.toMatch(/<Input\b/)

            const tables = code.match(/<Table\b[^>]*>/g) ?? []
            expect(tables.length, `${relativePath} should render a Table`).toBeGreaterThan(0)
            for (const table of tables) {
                expect(table, `${relativePath} table edge padding`).toContain("TABLE_EDGE_CLASS")
            }

            // Pages own alignment and wrapping; base primitives own type size
            // and cell padding.
            const cells = code.match(/<(?:TableHead|TableCell)\b[^>]*>/g) ?? []
            for (const cell of cells) {
                expect(cell, `${relativePath} cell overrides`).not.toMatch(
                    /\btext-(?:xs|sm|base|lg|xl|2xl)\b|\b(?:py|px|pl|pr|pt|pb)-\d/
                )
            }
        }
    })

    it("keeps tiles and summary metrics on the shared metric primitive", () => {
        expect(read("src/components/ui/stat-card.tsx")).toContain("MetricItem")
        for (const relativePath of [
            "src/components/traceguard/pages/exposure.tsx",
            "src/components/traceguard/pages/rankings.tsx",
        ]) {
            const code = read(relativePath)
            expect(code, relativePath).toContain("MetricGrid")
            expect(code, relativePath).toContain("MetricItem")
        }

        // Metric numbers come from MetricItem; raw text-2xl in a shipped
        // component would let a new tile drift from the shared scale.
        const rawMetricSizes = shippedUiFiles
            .filter((file) => /text-2xl/.test(readFileSync(file, "utf8")))
            .map((file) => rel(file))
        expect(rawMetricSizes).toEqual([])
    })

    it("keeps dashboard pages on the shared header and table structure", () => {
        expect(pageFiles.length).toBeGreaterThanOrEqual(3)
        for (const file of pageFiles) {
            const relativePath = rel(file)
            const code = read(relativePath)
            expect(code, relativePath).toContain("PageHeader")
            expect(code, relativePath).not.toMatch(/<h1\b/)
        }
        expect(read("src/components/traceguard/pages/overview.tsx")).toContain("<DataTable")
    })
})
