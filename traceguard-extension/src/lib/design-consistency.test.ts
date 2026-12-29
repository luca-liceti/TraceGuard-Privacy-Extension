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
const tableUsageFiles = shippedUiFiles.filter((file) => /<Table\b/.test(read(rel(file))))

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
            // A pill is never a hand-built span or div with border, padding, and radius.
            expect(code, relativePath).not.toMatch(/rounded-full border[^"`\n]*px-2/)
            expect(code, `${relativePath} hand-built pill`).not.toMatch(
                /<(?:span|div)\b[^>]*className=["'`][^"'`]*rounded-full[^"'`]*\bpx-/
            )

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

    it("keeps the Activity Log toolbar search compact and its Export button right-aligned", () => {
        const code = read("src/components/data-table.tsx")
        const toolbarTag = code.match(/<TableToolbar\b[^>]*>/)?.[0] ?? ""
        const searchTag = code.match(/<TableSearch\b[\s\S]*?\/>/)?.[0] ?? ""
        expect(toolbarTag).toContain("justify-between")
        expect(searchTag).toContain("min-w-0")
        expect(searchTag).toContain("max-w-56")
        expect(searchTag).not.toMatch(/\bflex-1\b/)
    })

    it("keeps every shipped table on the shared cell type and padding", () => {
        expect(tableUsageFiles.length).toBeGreaterThanOrEqual(4)

        for (const file of tableUsageFiles) {
            const relativePath = rel(file)
            const code = read(relativePath)
            expect(code, `${relativePath} raw table`).not.toMatch(/<table\b/)

            const cells = code.match(/<(?:TableHead|TableCell)\b[^>]*>/g) ?? []
            for (const cell of cells) {
                expect(cell, `${relativePath} cell overrides`).not.toMatch(
                    /\btext-(?:xs|sm|base|lg|xl|2xl)\b|\b(?:py|px|pl|pr|pt|pb)-\d/
                )
            }

            // Primary cell content stays on the body scale; only secondary
            // metadata lines may step down to text-xs.
            const cellBodies = code.match(/<TableCell\b[^>]*>[\s\S]*?<\/TableCell>/g) ?? []
            for (const body of cellBodies) {
                expect(body, `${relativePath} primary cell type`).not.toMatch(
                    /font-(?:medium|semibold)[^"`\n]*\btext-xs\b(?![^"`\n]*text-muted-foreground)/
                )
            }
        }
    })

    it("keeps settings rows on the shared SettingItem shell", () => {
        const settings = read("src/components/traceguard/settings-modal.tsx")
        expect(settings).toContain("function SettingItem")
        // Three layout branches in SettingItem, the About version info box, and
        // the Diagnostics error panel. Any other inline row shell means a
        // settings row bypassed SettingItem.
        expect(settings.match(/rounded-lg border bg-card p-4/g) ?? []).toHaveLength(5)
        expect(settings.match(/<Label\b/g) ?? []).toHaveLength(1)
    })

    it("keeps tiles and summary metrics on the shared metric primitive", () => {
        expect(read("src/components/ui/stat-card.tsx")).toContain("MetricItem")
        for (const relativePath of [
            "src/components/traceguard/site-grades.tsx",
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

    it("keeps page empty placeholders on shared empty-state primitives", () => {
        const offenders = pageFiles
            .filter((file) => /<p className="[^"]*(?:py-10|py-12)[^"]*text-center|<p className="[^"]*text-center[^"]*(?:py-10|py-12)/.test(read(rel(file))))
            .map((file) => rel(file))
        expect(offenders).toEqual([])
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

    it("keeps shield icons on the brand and shares one detector icon map", () => {
        const brandMarkFiles = new Set([
            "src/components/app-sidebar.tsx",
            "src/components/traceguard/auth-provider.tsx",
            "src/sidepanel/App.tsx",
        ])
        const iconFiles = allUiFiles.map(rel).filter((path) =>
            !path.startsWith("src/components/traceguard/prototypes/") && !path.endsWith("-preview.tsx")
        )

        for (const path of iconFiles) {
            const imports = (read(path).match(/import\s*\{[^}]*\}\s*from\s*["']lucide-react["']/g) ?? []).join(" ")
            const shieldIcons = [...imports.matchAll(/\bShield\w*\b/g)].map((match) => match[0])
            if (brandMarkFiles.has(path)) {
                expect(shieldIcons.every((name) => name === "ShieldUser"), `${path} shield import`).toBe(true)
            } else {
                expect(shieldIcons, `${path} shield import`).toEqual([])
            }
        }

        for (const path of [
            "src/components/traceguard/pages/rankings.tsx",
            "src/components/traceguard/site-details-panel.tsx",
            "src/components/sidepanel/site-details.tsx",
        ]) {
            const code = read(path)
            expect(code, path).toContain("DETECTOR_ICONS")
            expect(code, `${path} local detector icons`).not.toMatch(/const\s+DETECTOR_ICONS\b/)
        }
    })

    it("keeps the animated sidebar content clipped at its expanded width", () => {
        const sidebar = read("src/components/ui/sidebar.tsx")
        // A positioned clip wrapper would become the containing block for the
        // absolute SidebarRail and cut off its hover line and resize strip.
        expect(sidebar).toContain('<div className="h-full w-full overflow-hidden">')
        expect(sidebar).toContain("w-[calc(var(--sidebar-width)-1px)]")
        expect(sidebar).toContain("w-[calc(var(--sidebar-width)-theme(spacing.4))]")
        expect(sidebar, "sidebar menu button width transition").not.toContain(
            "transition-[width,height,padding]"
        )
    })
})
