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
- The weekly digest on Your Footprint is three small `StatCard` tiles under a section labelled Weekly digest, not one wide card.
- Your Footprint keeps two table cards under the metric row and the weekly digest: the site ledger and the tracker companies. Do not add a separate data-type chart card or a review status card. The data type filter shows the site count per type, and the review filter inside the ledger shows the flagged and not flagged counts.
- A chart inside a card grows with the card: use `aspect-auto` with `flex-1` and a `min-h-[...]` class. `ChartContainer` defaults to `aspect-video`, which sets the height from the width and leaves a blank half when the card beside it is taller.
- Your Footprint and Rankings & Stats use the shared `EmptyState` and the shadcn `Table`. Do not add a page-local empty state or a hand-built bar row.
- Dashboard charts use grayscale (`var(--primary)` with stepped opacity), like the Overview. Reserve semantic color for safety badges and detector score bars.
- A tracker company name opens `/company/:organization`, a full company page. Do not replace that page with an inline expansion.
- On Rankings & Stats, a card owns its controls and its period. The findings chart holds the only time range control, and it moves only that chart. The detector scores table and the findings by detector list are read-only: a row must not filter a table on another card.
- A safety badge in a table, list, or summary shows the band word only, in the band colour. Use `SafetyBadge` from `src/components/traceguard/safety-badge.tsx`, which puts the score in the `title` as "Safety score: 45/100". Never print the number and the word in the same pill, and never show a bare score number in a badge. A grouped row must pass the score that matches its worst band, not an average. The weekly digest's low-score list uses `SafetyBadge` too; never show a bare score number there. The site details header keeps its separate score and badge pair.
