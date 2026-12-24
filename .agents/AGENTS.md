# Project Rules

- Always recompile the project when finished editing.
- When dealing with colors, always ensure they respect the light and dark theme toggle.
- `<html lang>` must follow the selected language. `src/lib/i18n.ts` sets it from a `languageChanged` listener, so every entry point (dashboard, popup, side panel) must import that module, and new code must not set `document.documentElement.lang` itself.
- When adding or replacing a UI section, it must be grabbed from an existing popular shadcn template.
- **Actionable Data over Vanity Metrics:** Always prioritize actionable and highly useful information over vanity metrics when designing data visualizations, charts, or dashboards. Ensure every data point provides genuine value or understanding of privacy risks.
- Never use em dashes in writing: comments, documentation, commit messages, and chat. Use commas, colons, parentheses, or separate sentences instead. This does not apply to product UI strings: translations and dashboard copy may keep em dashes.
- Be specific and precise in all writing. Name exact files, functions, and values. Avoid vague or filler phrasing.

## Behaviour change

- The purpose of every feature is a positive change in the user's browsing habits, with as much friction as that takes and no more. Removing friction entirely is not the goal: a tool that never costs the user anything never changes what they do.
- **Spend friction only where it changes a decision, and nowhere else.** A warning at the moment of the risky action is worth more than any number on a dashboard.
- Classify every user-facing element as exactly one of four things, and label it as such when adding **or reviewing** it:
  - **Persuasion** tries to change a decision. It must name the behaviour, in one sentence, and appear where the decision is made. Name the behaviour, not the metric: "hand a card to fewer sites", not "increase engagement".
  - **Context** is true information with no claim on behaviour. It does not have to change anything, but it must not pretend to persuade.
  - **Entitlement** is transparency, control, correctness, or safety: export, delete, the vault lock, permission transparency, detector-failure notices. It is owed to the user regardless of effect and is never justified by behaviour change.
  - **Decoration** is none of the above. Cut it.
- The classification applies to what is already shipped, not only to proposals. Most of what fails the test is already on screen.
- Put the information where the decision is made. If it can only appear on a dashboard the user has to open, call it informing rather than changing, and say so in the pull request or the roadmap entry.
- The default must be safe. Doing nothing must not be a mistake, and no behaviour change may depend on configuration or setup.
- Every claim must be true. An overstated warning teaches users to dismiss the tool, which kills the real warning later. Never credit TraceGuard with an effect it does not have.
- User-facing copy must not claim TraceGuard blocks or protects anything: it has no blocking permission (see `PRIVACY.md`). `src/lib/no-overclaim.test.ts` fails the build when a `t("...")` string or either store description claims a block or calls the scoring "protection".
- Reward actions the user takes, not outcomes they stumble across. Rewarding a "safe site visit" teaches avoidance of risk signals instead of risk, and the user controls the input, so it is farmable.
- Never suppress a discouraging truth to protect motivation. If the honest picture demotivates, the user is still owed it.
- Steering must be visible and reversible. An assistant that quietly optimises the user's behaviour is a dark pattern aimed at a good end.
- When proposing or reviewing a feature, state its classification and act on it: strengthen a persuasion, label a context, leave an entitlement alone, cut a decoration. A persuasion that cannot name a behaviour does not go on the roadmap. See `adr/0010-behaviour-change-as-the-goal.md` and `adr/0011-behaviour-test-boundary.md`.

## Design consistency

- Every surface uses the shadcn/ui primitives and tokens in `src/components/ui` (see `components.json`). New sections come from shadcn blocks or templates; custom elements still follow the same tokens, spacing, radii, and variants.
- Do not hardcode Tailwind palette colors in pages or components. Use semantic tokens or the helpers in `src/lib/theme-utils.ts` (`getStatusBadgeClass`, `getSafetyBarColor`, `getIndicatorTextColor`) and `SAFETY_CONFIGS`/`STATUS_CONFIGS` in `src/lib/risk-utils.ts`, which carry their own light and dark variants.
- Compose pages from the shared primitives in `src/components/traceguard/`: `PageHeader` for the title, description, and meta line, `EmptyStateCard` for empty data, `EmptyFilterState` for filtered-to-zero lists, and `PageSectionHeading` for sub-sections. Keep page roots as fragments so `Layout` owns the `gap-4 md:gap-6` rhythm.
- Extension pages apply the saved theme before first paint with the classic script `public/early-theme.js` in each entry HTML, then `applySavedThemeClass` from `src/lib/theme-init.ts` in the entry module reconciles the class and records failures. CSP blocks inline scripts and module scripts are deferred, so the early script must stay a classic script; every shipped `ThemeProvider` passes `storageKey={THEME_STORAGE_KEY}` from `theme-init.ts` so next-themes and the early script read the same localStorage key. `earlyThemePublicDevPlugin` in `vite.config.ts` serves that public script in dev because CRXJS imports HTML scripts as modules and Vite rejects imports from `public/`; give any new classic public script in an entry HTML the same dev handling.
- Top-level cards use `Card` with `CardHeader`, `CardTitle`, `CardDescription`, and `CardContent`. Inline rows use `rounded-lg border bg-card p-4`, nested boxes use `rounded-md`, and badges and score pills use `rounded-full`. Card titles use `CardTitle` (`text-lg font-semibold leading-none tracking-tight`), card padding is `p-6`, and metric values use `tabular-nums`.
- Every badge or status pill goes through the shared primitives: `StatusBadge` or `SafetyLevelBadge` (`src/components/traceguard/status-badge.tsx`), or `ScoreBadge` (`src/components/traceguard/site-display.tsx`). Use `safetyTone`, `categoryTone`, `riskTone`, and `headerRatingTone` from `status-badge.tsx` for semantic colors. `Badge` itself is only for simple numeric counters (unread count, row count) with layout classes only. Never hand-build a pill from a raw `<span>` with border, radius, or tone classes, and never add `shadow-none`, `font-*`, or size classes to a badge at the call site.
- Every dashboard data table uses the shared chrome in `src/components/traceguard/table-chrome.tsx`: `TableToolbar`, `TableFooter`, `TableSearch`, and `TABLE_EDGE_CLASS`. `src/components/ui/table.tsx` owns the header and cell type size and padding; pages do not override per-column font sizes or vertical or horizontal padding. Table search uses `TableSearch`; do not add a raw `Input` search field to a table toolbar.
- Use only the standard type scale (`text-xs`, `text-sm`, `text-base`, `text-lg`, `text-2xl`, `text-3xl`). Never write arbitrary `text-[Npx]` classes. Summary tiles and metric grids use `MetricGrid` and `MetricItem` from `src/components/traceguard/metric-tile.tsx` (or `StatCard` for standalone KPI cards), which own label, value, detail, and baseline spacing through `UI` tokens in `src/lib/design-tokens.ts`. Never write raw `text-2xl` metric markup in a shipped component.
- `src/lib/design-consistency.test.ts` scans all shipped components under `src/components` and `src/dashboard` by directory (preview-only prototypes are excluded), so new files are covered without editing a file list. When adding a new repeated element (tiles, callouts, empty states), add a shared primitive or token, move callers onto it, and add a guard assertion instead of styling each page locally.
- Keep descriptions short and scannable. Every user-facing `t()` string in `settings-modal.tsx` stays at or below 100 characters, and setting notes at or below 90. Page, card, dialog, section, and object `description` or `note` fields stay at or below 140. No user-facing string may exceed 200 characters. Split long help or privacy text into separate short paragraphs instead of one wall of text. `src/lib/copy-length.test.ts` guards these limits in CI.
- Search toolbars use `TableSearch`, or `Input` with `h-9 pl-8` and a `Search` icon at `left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground`. Filters and toolbar buttons use `h-9`. Stack settings rows when the description is long or the control is wide instead of shrinking the text. Put icons on settings tabs only; row delete buttons are the one exception.
- Use the shadcn controls (`Button`, `Input`, `Toggle`, `Select`, `Badge`, `Switch`) before a raw HTML control. A raw `<button>` is only for inline text triggers and table cell actions, and it must carry `rounded-md`, a `focus-visible` ring, and the shared hover tokens. Every icon-only control needs an accessible label and a title.

## Branches

- `main` stays shippable and is never touched by work in progress. Releases are cut from `main` by tagging, so a tag on a commit that exists only on `dev` is not a release.
- `dev` is the integration branch: feature branches are cut from `dev` and merged back into `dev`, and `main` is merged into `dev` weekly so `dev` is tested against current code.
- Target by the kind of change, not its size: a fix or a small already-tested change goes to `main`; work in progress, and anything described in `ROADMAP.md`, goes to `dev`.
- Versions on `dev` run ahead of `main`. That is expected rather than drift, because tagging happens on `main`. Never restore the match by tagging `dev`.
- CI (`.github/workflows/ci.yml`) runs on pushes and pull requests to `main` and `dev`, so a change is tested on either branch. A pull request into `main` still needs a green run before merge.
- Full reasoning: record [0009](adr/0009-dev-branch-workflow.md).

## Commits

- Commit every change. Do not leave work uncommitted across turns: once a change is done and its typecheck, tests, and build pass, commit it before starting the next thing. You have standing permission to commit without asking each time; commit as the last step of the change, not as a separate request.
- One logical change per commit. Never bundle unrelated edits, and never sweep pre-existing dirty files into a commit for work you did not do.
- Use the repository's conventional style (`fix:`, `feat:`, `chore:`, `docs:`, `refactor:`, `test:`) and name the user-facing effect.
- Every commit and push is authored and committed as `Luca <lucaliceti+github@protonmail.com>`, with no exception and no other address. Pass it per command (`GIT_AUTHOR_NAME` / `GIT_AUTHOR_EMAIL` / `GIT_COMMITTER_NAME` / `GIT_COMMITTER_EMAIL`, or `git commit --author`), and never edit the git config to change it.
- Never credit an AI tool or assistant in this repository, in any commit message, code, comment, doc, changelog, or PR text. Every form of it is forbidden: a `Generated with ...` trailer, a `Co-Authored-By` line naming an assistant, a robot emoji used as a credit marker, and the name of the tool anywhere in a commit message. There are no exceptions, and none of it is optional because a tool produced the text: the credit is not wanted, and it is not an accurate description of work that a person reviewed and owns. This is a standing rule for every agent working in this repository, applied to every commit, without being asked.
- Include the version bump and the `CHANGELOG.md` entry in the same commit as the change they describe.
- Pushing stays explicit: commit locally every change, but run `git push` only when the user asks or when releasing (see Releasing). Never force-push and never rewrite history.
- Before any push, run every CI check locally from `traceguard-extension/`: `npm ci --legacy-peer-deps`, `npm audit --omit=dev --audit-level=high`, `npm run lint`, `npm run test:coverage`, `npm run typecheck`, and `npm run build`. These match the steps in `.github/workflows/ci.yml`. Do not push when any check fails; a targeted test run does not cover the other checks.

## Diagnostics and failure reporting

- Add, edit, or remove translation entries only while preparing a release. During feature implementation and bug fixes, write the English UI copy and defer locale translations to release preparation.
- Every failure path reports through `src/lib/diagnostics.ts`. Never ship a silent failure: no empty `catch {}`, no `.catch(() => {})`, and no `catch` that only writes to a console nobody has attached.
- Do not use `console.*` for anything worth knowing later. Signatures, cache decisions, and calculation steps belong in `logEvent`, not in a tree of `console.log` lines that dies with the devtools console. Deprecation notices are the only exception.
- Classify each `catch` when you write it. A genuine bug or broken invariant uses `captureError(area, error, eventName)`, which also lands in the error log. A transient or expected condition (worker asleep, network offline, invalid URL, optional data absent) uses `logEvent(area, 'warn', eventName, message)`, which stays in the session log.
- Pass only what is needed to reproduce the failure: host names, detector names, scores, error strings, and field types. Never log full URLs or anything the user typed.
- Keep the global `error` and `unhandledrejection` handlers installed in every context: the background service worker, the content script, the popup, the side panel, and the dashboard. Call `setDiagnosticContext(area)` beside the installation so an uncaught error names the context that raised it. Removing either is a regression.
- Browser noise is not an error. Chrome fires layout warnings such as `ResizeObserver loop completed with undelivered notifications.` as window `error` events. Record them at `debug` as `benign_browser_noise`, never through `captureError`, so the 100-entry error log keeps only real failures. Add a pattern to `BENIGN_ERROR_PATTERNS` in `src/lib/diagnostics.ts` when another known-benign warning appears in a bundle.
- Developer mode (`devMode` in settings) is off by default. Verbose events persist only to `chrome.storage.session`, are wiped when the browser closes, and are never written to disk or synced. The About tab in `settings-modal.tsx` has one Diagnostics toggle: turning it on shows the recorded errors, turning it off clears them, and `chrome.runtime.onStartup` clears the list when the browser starts. There is no separate copy or clear control.
- The bundled threat blocklist is loaded lazily by `ensureBlacklistLoaded` in `src/background/services/reputation.ts`. Never load it only at install or browser startup: Chrome wakes an idle MV3 worker for a navigation without firing `onInstalled` or `onStartup`, and the empty list makes every site read **Clean**.
- The bundled account deletion directory is loaded lazily by `loadDeletionDirectory` in `src/lib/deletion-directory.ts` from the copied asset `assets/deletion-directory.json`, never by importing the JSON into the bundle (that would add about 750 KB to the dashboard). A failed load is not cached, so the next call retries; `useDeletionDirectory` in `src/components/traceguard/use-deletion-directory.ts` owns the page state, error report, and retry. `src/lib/removal-request.ts` owns the removal message and `mailto:` link, and `src/components/traceguard/use-removal-request-copy.ts` owns clipboard copying, for both the Footprint dialog and the Explorer prototype.
- A detector that fails must never read as a clean result. When a detector returns a fallback score because it threw, record the failure so a broken detector is distinguishable from a safe site, and surface its status in the UI when you touch that path.
- Developer mode must make every number explicable. When you add or change a detector, a score, a database, or a service lookup, record its inputs and its fallback, not just the output: `detector_ran` per detector with raw counts and duration, `page_analysis_complete` with the `explainWSS` weights and contributions, `database_loaded` with entry counts, `reputation_checked` with the deciding layer and `blacklistSize`.
- A degraded component must be visible even when it produces a plausible number. An unloaded blocklist (`blacklistSize: 0`) means every site reads as clean, an empty bundled database silently detects nothing, and a neutral fallback score hides a detector that never returned. Record each through `captureError` or an explicit field (`database_empty`, `database_load_failed`, `blacklist_load_failed`, `invalid_score_fallback`).
- Keep the scoring math in `explainWSS` in `src/lib/scoring.ts`. Never reimplement the weights elsewhere; `calculateWSS` wraps it so the score and its audit trail cannot disagree.
- Every context that logs syncs developer mode itself. Each entry point calls `syncDevModeFromSettings()` on load, the content script re-syncs where it reads settings for an analysis, and the worker also re-syncs from `chrome.storage.onChanged`. A context that only reads the flag at startup drops its own verbose events until Chrome restarts it, which looks identical to "nothing is happening".
- `chrome.storage.session` stays restricted to trusted contexts: it holds the vault key (`cryptoKeyHex`) and the locked-vault buffer key (`bufferKeyHex`), so widening it with `chrome.storage.session.setAccessLevel` would expose the master key to every page a content script runs on. A content script instead batches its developer-mode events and relays them to the worker with `{ type: 'DIAGNOSTIC_EVENTS' }`; the worker is the only writer and appends them through `appendRelayedEvents` in `src/lib/diagnostics.ts`.
- The site cache is 64 encrypted shards managed by `src/lib/site-cache.ts`. Never reintroduce a single `siteCache` read-modify-write on a navigation path: use `readSiteEntry`, `writeSiteCacheEntry`, `readSiteCache`, and `mergeSiteCacheEntries`. The legacy blob is read only by the one-time migration.
- When the event buffer drops older events, `formatDiagnosticsReport` states that it did and how many. A timeline with a hidden gap must never read as "nothing happened".

## Communication

- Write for a 15-year-old by default, not only when asked. Assume a smart reader who is new to this: they can follow the logic, they just have not met the words yet. Use short sentences and everyday words, and explain any term that is not plain English the first time it appears ("the worker, the part that runs with no window"). Lead with what the change does for the user, then how it works. Never talk down to them: simple means shorter and clearer, not vaguer.
- When the user asks for a shorter or simpler answer, cut jargon, internal names, and API detail that does not change what they should do. A simpler answer is shorter, not the same answer reworded. Keep the facts that matter and drop the rest.
- Answer in short bullet points, not paragraphs. One idea per bullet, no padding.
- When reporting a problem, always give the fix options and name the recommended one, with the reason in one sentence. A problem with no proposed fix is unfinished.
- Keep the precise details. Simple is not vague: name the file, the function, and the exact behaviour, then describe it in words a reader new to the code can follow.
- When something is only partly done, say which parts are done and which are not, rather than describing it as finished.
- When presenting options or asking the user to choose, always name the option you recommend and give the reason in one sentence. A list of options with no recommendation leaves the decision unfinished.

## Keeping these rules current

- This file is the living source of project conventions. When a change establishes a new workflow, convention, or standard, add or update the rule here in the same commit as the code, so every future agent or developer inherits it.
- Rewrite or delete rules that no longer match the code. A stale rule is worse than no rule.
- Rules name exact files, functions, commands, and settings keys.

## Dependency security

- CI runs `npm audit --omit=dev --audit-level=high`, so the security gate protects dependencies that ship. Run the same command locally before a release.
- Build-only tooling belongs in `devDependencies`: Vite, `@vitejs/plugin-react`, `@crxjs/vite-plugin`, `vite-plugin-static-copy`, Tailwind, PostCSS, autoprefixer, `@tailwindcss/container-queries`, `tailwindcss-animate`, and every `@types/*` package. Runtime libraries (React, the Radix and Base UI primitives, `recharts`, `zod`, `dompurify`, `i18next`, `date-fns`) stay in `dependencies`. The split is what makes `--omit=dev` a real boundary.
- A full `npm audit` still reports build-tool advisories. `braces` carries an unfixed high-severity advisory with no patched release (CVE-2026-93687, patched versions: none) and is pulled in by Tailwind's glob chain, which is why the gate runs with `--omit=dev` rather than unscoped. Do not move a build tool back into `dependencies` to silence it.

## Versioning

- Follow SemVer (MAJOR.MINOR.PATCH). See VERSIONING.md for the full policy.
- package.json is the single source of truth for the version. Never edit the version anywhere else (manifest.json syncs automatically via the prebuild hook).
- Every change that ships counts as a new version. Bump the version in package.json for any extension change: PATCH for fixes, MINOR for features or additions, MAJOR for breaking changes or large redesigns.
- Include the version bump in the same commit as the change it describes.

## Releasing

- Every release must include a `CHANGELOG.md` entry at the top of the file (newest first) with a **What's new** and/or **What was fixed** section describing the user-facing changes. Write it before tagging: the Release workflow copies that top section into the GitHub release body, so a tag without an entry ships an empty release.
- Release by tagging: bump the version with `npm version patch|minor|major`, then `git push && git push --tags`.
- Before tagging, run `CHECK_TRANSLATION_COVERAGE=1 npm run test:run -- src/lib/translations.test.ts` from `traceguard-extension/`. The Release workflow runs the same check, so a tag with missing translations fails before the ZIP is built.
- **The bundled feeds refresh themselves at release, so no one has to remember to.** The Release workflow runs `npm run build:phishlist`, `npm run sign:phishlist`, `npm run build:tosdr`, and `npm run build:deletions` before it builds the ZIP, so a release always ships current data. The scheduled `refresh-threat-feed`, `refresh-tosdr`, and `refresh-deletion-directory` workflows commit the same refresh to `main` between releases. Do not add a manual release step that repeats this: a rule describing work the pipeline already does is a rule that rots.
- **A local data refresh is a deliberate act, not a build side effect.** `npm run build` builds only, and never rewrites `src/assets/phishlist.json`, `src/assets/tosdr-index.json`, `src/assets/tosdr/details/`, or `src/assets/deletion-directory.json`. Run `npm run data:refresh` when you want the bundled data as current as CI's, and commit the result on its own as `chore: refresh the bundled phishing blocklist`, `chore(tosdr): refresh bundled privacy-policy ratings`, or `chore: refresh the bundled account deletion directory`, never inside a feature commit. `scripts/build-phishlist.js` keeps the last snapshot when a feed is unreachable, `scripts/build-tosdr.js` reuses services whose ToS;DR record has not moved, and `scripts/build-deletion-directory.js` keeps the last snapshot when the directory cannot be fetched, so a refresh never fails for want of a network.
- The Release workflow builds `traceguard-extension-v<tag>.zip`, creates a GitHub release, and, if store credentials are configured (secrets `CHROME_WEB_STORE_CLIENT_ID`, `CHROME_WEB_STORE_CLIENT_SECRET`, `CHROME_WEB_STORE_REFRESH_TOKEN` and variables `PUBLISHER_ID`, `EXTENSION_ID`), uploads the ZIP to the Chrome Web Store and submits it for review. `DEFAULT_PUBLISH` publishes it automatically after approval.
- Store screenshots, the listing description, category, privacy answers, and visibility stay manual. The Chrome Web Store API v2 can only upload, publish, check status, roll back, and set a staged deploy percentage; it has no method for listing metadata.
- If store credentials are not configured, the upload step is skipped and the ZIP is uploaded to the store manually by downloading it from the GitHub release.
