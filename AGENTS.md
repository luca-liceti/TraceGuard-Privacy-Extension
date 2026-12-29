# AGENTS.md

The project's conventions live in [`.agents/AGENTS.md`](.agents/AGENTS.md). Read that file
before making changes: it covers diagnostics, commits, versioning, releasing, UI, and writing
style.

This file is deliberately a pointer. Rules are not duplicated here, because a second copy
drifts out of date and any agent that loads only this file silently misses the real ones.
Edit `.agents/AGENTS.md` instead.

## UI learnings

- For copy actions attached to visible commands, use an icon-only button with an accessible label and title; do not repeat “Copy command” as visible button text.
- Settings switches sit beside their label, description, and note at every window size through `SettingItem`'s `controlOnMobileTop` layout, and single select controls sit beside their text at 640px and wider through `controlBeside` and stack below the text on phones. Action buttons, compound controls, and rows with wide controls stack at every width through `stacked`. Every settings control row, including Storage Used and Diagnostics, renders through `SettingItem`; only `SettingItem` and the About info box use the inline row shell.

- Icons name the exact object or action. The shield mark (`ShieldUser`) is used only for TraceGuard itself on the sidebar, vault screens, and side-panel header. Help, Privacy Policy, Settings, empty states, and detectors use distinct icons, and detector icons come from `DETECTOR_ICONS` in `src/components/traceguard/detector-icons.ts`.
- The dashboard sidebar keeps its inner column at the expanded width and clips it while the outer width animates, and `SidebarMenuButton` has no width or height transition, so labels do not re-wrap and stack while the sidebar opens or closes.
- In settings, keep icons on tab navigation, but do not use icons beside individual settings or controls. The one exception is removing a row from a list, such as a domain under Domain Lists: that is an icon-only trash button with an `aria-label` and a `title` naming the row, because a **Delete** text button on every row crowds the domain out.
- Keep score and rank presentation context-specific: search/log rows may show a rank-only badge, while site detail headers retain their existing separate score and rank layout. Do not replace those layouts with `SafetyRating` without an explicit request.
- Keep the Activity Log search field at its compact width and align its Export button at the right edge with space-between. Do not stretch the search field to push the button right.
- `SearchCommand` filters only rendered `CommandItem`s, so render every cached site for search; exclude suggested domains from the full list to avoid duplicate cmdk values.
