# AGENTS.md

The project's conventions live in [`.agents/AGENTS.md`](.agents/AGENTS.md). Read that file
before making changes: it covers diagnostics, commits, versioning, releasing, UI, and writing
style.

This file is deliberately a pointer. Rules are not duplicated here, because a second copy
drifts out of date and any agent that loads only this file silently misses the real ones.
Edit `.agents/AGENTS.md` instead.

## UI learnings

- For copy actions attached to visible commands, use an icon-only button with an accessible label and title; do not repeat “Copy command” as visible button text.
- Settings with long descriptions and wide controls should stack at desktop widths too; the default side-by-side `SettingItem` layout can squeeze the description into a narrow column.

- In settings, keep icons on tab navigation, but do not use icons beside individual settings or controls. The one exception is removing a row from a list, such as a domain under Domain Lists: that is an icon-only trash button with an `aria-label` and a `title` naming the row, because a **Delete** text button on every row crowds the domain out.
- Keep score and rank presentation context-specific: search/log rows may show a rank-only badge, while site detail headers retain their existing separate score and rank layout. Do not replace those layouts with `SafetyRating` without an explicit request.
- `SearchCommand` filters only rendered `CommandItem`s, so render every cached site for search; exclude suggested domains from the full list to avoid duplicate cmdk values.
- Metric tiles use the shared `StatCard`, which renders the shadcn dashboard section card: a muted label, a 2xl value, the icon in the corner, and the supporting line in the card footer, pinned to the bottom. Do not hand-build a stat card on a page. A metric row is three or four equal tiles in one grid (`grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4`, or `sm:grid-cols-3` for three tiles), never one full-width tile.
- On Overview, the metric row sits below the privacy score and privacy score history charts. Do not move it above them.
- A table inside a card runs to the card edges: `CardContent className="p-0"`, the first and last cells use `px-6`, and the filter and pagination strips use `border-t px-6`. Do not wrap the table in a second rounded border.
- The weekly digest on Your Footprint is one compact band labelled Weekly digest: `border-y` with three plain columns divided by rules (stacked under 640px), showing the personal-information entries and sites, the sites below the threshold with `SafetyBadge`, and the tracker companies seen. It has no `StatCard` tiles and no icons. The band is a note above the ledger, not a second dashboard.
- Your Footprint is a ledger sheet, not a tile dashboard. The header states the analyzed-site basis. Under the digest band, a `@container/footprint` grid holds the sites section and the tracker card: one column on narrow widths, `minmax(0,1fr) 20rem` from 860px. The sites section has a heading with an `All time` label, a two-row toolbar (domain search with the data-type select, then the review `ToggleGroup`), and one list `Card` whose numbered rows (`<ol>`, `divide-y`) hold the domain button that opens the site details, `SafetyBadge`, the data types, the review reasons, the last seen date, the allow toggle with its visible Allow/Allowed label at every width, and a More actions menu (`View details`, `Mark reviewed`, `Flag site`). Six rows show first with a Show all control. Tracker companies sit beside the sites in one `Card` with a coverage `Progress` bar and site count per row; the whole row is a `Link` to `/company/:organization` with the company, categories, and coverage in its label. Do not add a summary metric-tile row, a grid of site cards, an outer card around the site list, a data-type chart card, or a review status card. Long domains and company names wrap; do not truncate them.
- A chart inside a card grows with the card: use `aspect-auto` with `flex-1` and a `min-h-[...]` class. `ChartContainer` defaults to `aspect-video`, which sets the height from the width and leaves a blank half when the card beside it is taller.
- Your Footprint and Sites use the shared `EmptyState`. Sites uses the shadcn `Table`; Your Footprint uses one numbered site list card and a ranked tracker list card. Do not add a page-local empty state or a hand-built bar row.
- Dashboard charts use grayscale (`var(--primary)` with stepped opacity), like the Overview. Reserve semantic color for safety badges and detector score bars.
- A tracker company name opens `/company/:organization`, a full company page with the analyzed sites table first, loaded resources, and local form-entry context. Do not replace that page with an inline expansion or duplicate `StatCard` tiles.
- On Sites (`/sites`), the analyzed sites table leads the page with search, sort, and a `?below=1` threshold toggle, and `/rankings` redirects there preserving query params. The detector scores table and the 30-day findings breakdown remain read-only: a row must not filter a table on another card.
- A safety badge in a table, list, or summary shows the band word only, in the band colour. Use `SafetyBadge` from `src/components/traceguard/safety-badge.tsx`, which puts the score in the `title` as "Safety score: 45/100". Never print the number and the word in the same pill, and never show a bare score number in a badge. A grouped row must pass the score that matches its worst band, not an average. The weekly digest's low-score list uses `SafetyBadge` too; never show a bare score number there. The site details header keeps its separate score and badge pair.

