# Working plan

This file is the task list for the current work. Read it before you start a turn,
and update a task's line in the same commit as the work it describes. The chat is
not the record: a long conversation gets shortened, and a plan that lives only
there is lost.

`ROADMAP.md` says what the product builds next. This file says what is being
worked on now, in order, and what is already done.

Last updated: December 16, 2026.

The P0 list and most of P1 to P4 were lost from this file when the conversation
was shortened. They are restored here from the user's copy, with the status of
each task checked against the code on the date above.

## Status key

- **DONE**: the code or a shipped release does what the task asks. The note names
  the release, file, or test.
- **OPEN**: not done.
- **PARTIAL**: part of it exists. The note says which part.
- **N/A**: the premise changed or the user reversed the request. The note says why.
- **UNKNOWN**: it needs a check outside this repository, such as the Chrome Web
  Store dashboard.

Last checks (December 16, 2026): `npm run build` (which runs the typecheck)
exits 0, `npm run lint` reports 0 errors, and `npm run test:run` passes 860
tests with 6 skipped. The Playwright end-to-end specs were not rerun after the
dashboard table column change.

Status counts across T1 to T114: 100 DONE, 11 PARTIAL, 0 OPEN, 3 N/A.

Runtime screenshots (draft release, not published):
https://github.com/luca-liceti/TraceGuard-Privacy-Extension/releases/tag/untagged-f9f15030b6de4d6f9d64

## Where the version stands

- `traceguard-extension/package.json` is at 2.7.1. The newest git tag is
  `v2.0.1`. The top `CHANGELOG.md` section is v2.7.1.
- So 2.7.1 is written and tested, but it is not tagged and not on the store.
  This is the same drift T9 exists to stop.

## P0: ship the current build

These block every user-visible improvement.

### T1 to T9

- `[x]` **T1. Fix the release audit.** Run `npm audit fix` in
  `traceguard-extension/`. Get `react-router-dom` to 7.18.5 or later and
  `dompurify` to 3.5.0 or later. Done when
  `npm audit --omit=dev --audit-level=high` exits 0.
  **DONE:** router is 7.18.7, `dompurify` is absent from the manifest and the lock
  file, and the audit exits 0 with "found 0 vulnerabilities".
- `[N/A]` **T2. Delete dead code.** Remove `src/lib/sanitize.ts` and the
  `dompurify` dependency if nothing imports it.
  **N/A for the file, DONE for the dependency:** the dependency is gone.
  `src/lib/sanitize.ts` is live code: it holds `sanitizeURL`, which
  `src/components/traceguard/site-details-panel.tsx` imports and
  `src/lib/sanitize.test.ts` tests. Do not delete it.
- `[x]` **T3. Run the checks.** `npm run typecheck`, `npm run test:run`,
  `npm run build`. Done when all three pass. **DONE:** all three exit 0 at
  `72ea6c2`.
- `[x]` **T4. Refresh bundled data.** Run `npm run data:refresh` and commit it
  alone as `chore: refresh bundled feeds`. **DONE:** the blocklist refresh landed
  in `38ecbe3` and the ratings refresh in `f735fa9`. Both scheduled refresh
  workflows also exist; whether they have kept the data current since is not
  recorded here.
- `[x]` **T5. Check the live store version.** **DONE:** the public listing shows
  version 1.14.3,   updated October 3, 2026, against 2.2.1 in `package.json`. The
  store is far behind the repository.
- `[x]` **T6. Write the changelog entry.** One new top section in
  `CHANGELOG.md`, naming the user-facing effect of this build. **DONE:** the
  v2.0.2 section exists and describes the lock icon, the removed button, the
  footer warning, and the browser-start reminder.
- `[PARTIAL]` **T7. Tag and release.** Tag `main` and push the tag. Done when the
  Release workflow is green and the store upload step runs or is skipped for a
  known reason. **PARTIAL:** `v2.0.1` shipped this way; 2.2.1 has no tag.
  User action: approve the release; then tag `main` at the current version and
  push the tag. No code change remains.
- `[PARTIAL]` **T8. Verify the release.** Install from the store, not from `dist`, and
  open the popup on a normal page. Done when the store version matches the tag
  and the popup shows a score. **PARTIAL:** the store build is not verified.
  User action: install the published store build in a normal Chrome profile,
  open the popup on a normal page, and confirm the score appears.
- `[PARTIAL]` **T9. Fix the release process.** Every merged fix that ships gets its own
  tag within one week. Done when `CHANGELOG.md` and `git tag` have the same
  newest version. **PARTIAL:** `CHANGELOG.md` says 2.2.1 and the newest tag says
  v2.0.1; the rule is written in `.agents/AGENTS.md`, but the drift remains
  until 2.2.1 is tagged. User action: approve and push the 2.2.1 tag; the drift
  closes when the tag matches `CHANGELOG.md`.

## P1: v2.0, the trust release

One pull request per item. Each item gets a test. This is the release that makes
the product feel finished.

### Detection and popup (T10 to T17)

- `[x]` **T10. Sync the active site on open.** Add a `SYNC_ACTIVE_SITE` message,
  send it from the popup and side panel on mount, and run `syncActiveTabSiteData`
  in the worker. Done when a restored tab shows its domain without a tab switch.
  **DONE in v1.25.9:** the popup and panel re-read the active tab when they open.
- `[x]` **T11. Sync after unlock.** Run the same reconcile after
  `flushBufferedTelemetry` finishes in `UNLOCK_VAULT`. **DONE in v1.25.9:**
  unlocking refreshes the site shown in the panel.
- `[x]` **T12. Track window changes.** Add `chrome.windows.onFocusChanged` in the
  worker. Done when switching Chrome windows updates the panel. **DONE in
  v1.25.9.**
- `[x]` **T13. Add a loading state.** `useCurrentSite` says "loading", not "no
  website", and uses the slim `state.currentSite` for the first paint. Done when
  a valid cached page never flashes "Navigate to a website". **DONE:**
  `site-sync.ts` returns `isLoading: true` while the loaded domain differs, and
  `use-current-site.test.tsx` covers both states (shipped in v1.25.9).
- `[x]` **T14. Guard stale data.** Return a site only when `site.domain === domain`,
  reset on a domain change, and show read errors. Done when switching tabs never
  shows the previous site's details. **DONE in v1.25.9.**
- `[x]` **T15. Handle every restricted scheme.** Cover `file://`,
  `view-source:`, `chrome-search://`, and `devtools://`, with a separate "cannot
  analyze this page" message. **DONE in v2.0.1** (pull request #24).
- `[x]` **T16. Give the popup its own layout.** Stop importing
  `../sidepanel/App` in `src/popup/main.tsx`. Done when the popup fits 360px and
  has one clear action. **DONE in v2.0.1** (pull request #29).
- `[x]` **T17. Move long AI jobs off the popup.** Run summaries and policy
  reports in the worker or an offscreen document, and show the stored result in
  the popup. Done when closing the popup does not cancel a running job. **DONE in
  v2.0.1** (pull request #30).

### Vault and the "I forgot" loop (T18 to T25)

- `[x]` **T18. Show the locked state on the toolbar.** Set
  `chrome.action.setTitle` and a locked badge color, updated on lock, unlock, and
  startup. Done when a locked extension never shows a score badge without a lock
  cue. **DONE in v2.0.1** (pull request #25). **v2.0.2** replaced the LOCK text
  badge with a locked shield icon.
- `[x]` **T19. Add one startup notice.** On `onStartup`, when a vault exists and
  no key is present, show one notification, at most once per browser start.
  **DONE in v2.0.1** (pull request #28), corrected in `ea078a0` so the notice
  stays on screen until dismissed.
- `[PARTIAL]` **T20. Disclose the lock cost.** One line in setup and one on the lock
  screen: the vault locks when the browser closes, and unsaved activity is lost.
  **PARTIAL:** the setup line is in place. The user asked on December 14, 2026
  to remove the lock-screen line and keep that screen's original single-card
  layout; the line and its icon are gone from `auth-provider.tsx`, and
  `auth-provider.test.tsx` asserts it stays gone. The separate "N visits not
  saved yet" line from T22 still appears when the locked buffer holds visits.
  The setup screen still states the lock cost. Do not re-add the lock-screen
  line.
- `[N/A]` **T21. Add "Open dashboard" to the lock screen**, beside Unlock as a
  secondary action. **Shipped in v2.0.1** (pull request #27), then **reversed in
  `1417197` by the user's request**: the lock screen no longer shows that button,
  because the dashboard has its own unlock screen. Do not re-add it.
- `[x]` **T22. Cap the locked buffer.** Apply the same trim policy as the
  site cache, log every trim, and show "N visits not saved yet" on the lock
  screen. **DONE:** `bufferSiteData` in `src/lib/storage.ts` trims to
  `BUFFERED_SITE_MAX` (500) and `BUFFERED_SITE_BYTES` (4 MB), oldest
  `lastAnalyzed` first, and logs `buffered_site_cache_trimmed` at warn.
  `getBufferedVisitCount` feeds the lock-screen line, covered by tests for 3
  visits, 1 visit, 0, and an unreadable buffer, which shows its own line instead
  of hiding the pending activity. The locked write path, including the trim, has
  handler tests. A Chromium check of the dashboard lock screen at 360px and
  1280px in light and dark, with 3 buffered visits, shows "3 visits not saved
  yet" under the lock warning, complete and not cut off. The popup and side
  panel show the same line at 360px in light.
- `[x]` **T23. Keep the ledger line in the PII card while locked.** Read
  buffered exposure, or say that history is unavailable. **DONE:** chose the
  honest fallback. `formatPIILedgerNote` returns "History is unavailable while
  the vault is locked. Unlock to see who else holds this." when locked, instead
  of a partial count from the buffer that would read as complete. `piiLedgerNote`
  reads a plaintext ledger on a fresh install, so only a real vault lock shows
  the fallback. Unit tests cover locked, plaintext, encrypted, and no-ledger. A
  Chromium check on a page at 360px and 1280px in light and dark shows the
  locked note inside the card, with both buttons fitting and no cut-off.
- `[x]` **T24. Make notification clicks survive the lock.** Store a pending
  target and open it after unlock. **DONE:** a locked click keeps the id in
  `pendingNotificationTarget` (session storage) and opens the lock screen; the
  `UNLOCK_VAULT` path opens the target and clears the id. Covered by tests for
  the locked click, the unlock, and a plaintext notification.
- `[x]` **T25. Measure the buffer quota.** Confirm a long locked session
  does not hit the 10 MB session limit silently. **DONE:** the detector log
  buffer now has its own bound (1,000 entries or 512 KB, newest kept, trim
  logged at warn), so the only buffer that grew with every navigation while
  locked is capped. `storage.test.ts` fills the site buffer to its 4 MB JSON
  cap, writes 5,000 detector logs through `addDetectorLogs` while locked, and
  adds the 500-event diagnostic and 100-summary caps. The whole session area
  measures 9,590,454 bytes against the 10 MB limit. Removing the log trim fails
  the test at 11,962,310 bytes.

### The PII warning (T26 to T29)

- `[x]` **T26. Stop the page from hiding the PII card.** Put the card in a
  top-layer `dialog.showModal()` inside the closed shadow root, and restore the
  host's display with a `MutationObserver`. **DONE:** the card opens in a modal
  `<dialog>` from a closed shadow, with its host beside `<body>` and every host
  style inline `!important`. The guard re-applies the style after inline or
  stylesheet tampering, puts the host back after a move, and blocks at most
  three moves. A page modal opened later is covered by re-opening the card on
  top. Hiding `<html>` cannot be fixed from inside the document, so a poll
  reports it and the worker fails safe. The audit agent rendered the card CSS in
  Chrome at 360px and 1280px in both themes and found it readable, with buttons
  fitting at 360px; there was no click-through of the live extension page.
- `[x]` **T27. Apply the same fix to the toast.** `src/content/toast.ts` has the
  same weakness. **DONE:** the toast uses the same protected host, enters the
  top layer with a manual popover when the API exists, and keeps a responsive
  `max-width` at narrow widths. Four tests cover the closed root, the style
  guard, the popover request, and the six-second dismissal.
- `[x]` **T28. Add a fallback for critical warnings.** If the page removes the
  host, use a system notification or the side panel. **DONE:** deletion, a
  repeated move, or a hidden document root sends `PII_CONFIRM_BLOCKED`. The
  worker only accepts it for a card that is actually waiting, resolves that card
  as unsafe so the penalty is applied, logs it, and shows a `requireInteraction`
  system notification. `pii-card-blocked.test.ts` proves the journal record is
  settled as not exempt with a negative score impact, not just that a notice was
  created.
- `[x]` **T29. Add a hostile-page test.** A test page hides the host with CSS and
  removes it, and the warning must still reach the user. Done when the test fails
  on today's code and passes after the fix. **DONE:** `pii-confirm.test.ts` and
  `toast.test.ts` cover inline and stylesheet `!important` hiding, a move into a
  hidden wrapper, deletion, a hidden document root, a later page modal, and
  Escape. I reverted the style and tree observers and the `showModal` call: five
  tests failed. I then reverted the root poll, the page-modal re-open, and
  `pending.resolve(false)`: three more tests failed. Restoring them made all of
  them pass.

### Summaries (T30 to T41)

- `[x]` **T30. Remove the policy sentinel from facts.** Do not emit policy 50 or
  100 in `src/lib/ai/facts.ts`. Emit "not rated by ToS;DR, excluded from the
  score", or omit it. **DONE:** facts carry the grade only.
- `[x]` **T31. Fix the Overview bands.** Count unrated sites separately, not as
  "below 60". **DONE:** the per-detector band fact is gone. The remaining score
  distribution counts sites with no policy rating separately, and an unrated
  policy is not reported as a score below 60. `facts.test.ts` pins both.
- `[x]` **T32. Rewrite the prompt.** Three sentences: the headline finding, the
  evidence, and one thing the user can check. Cut the generic implication
  sentence. **DONE:** `buildSummaryPrompt` asks for exactly three sentences and
  keeps only evidence-backed wording. `ollama.test.ts` asserts the headline,
  evidence, and check, and the absence of the old four and five sentence asks.
- `[x]` **T33. Trim the Overview input.** About eight ranked facts: three
  headline numbers, two worst sites, one positive, one pattern. **DONE:**
  `buildLogSummaryRequest` returns at most 8 facts: distinct sites, score
  distribution, form entries, entries on safer sites, two lowest sites, the
  highest site, and one form-entry pattern. `facts.test.ts` caps the count at 8.
- `[x]` **T34. Use a fresh timeout per attempt.** Create a new `AbortController`
  for each try. **DONE:** each retry gets its own controller and timeout.
  `ollama.test.ts` counts two controllers and checks that the two fetch signals
  are different.
- `[x]` **T35. Preflight the model.** Check `/api/ps` or `/api/tags` before the
  request, and map each failure to a plain message. **DONE:** both checks exist
  in `ollama.ts` and `ollama.test.ts` covers them.
- `[x]` **T36. Widen the fact guard.** Allow common nouns and the detector
  vocabulary, and keep the number, domain, and named-entity checks strict.
  **DONE:** `COMMON_NOUNS` adds 75 privacy and detector words. An invented name
  (`Acme`) still fails. `fact-guard.test.ts` proves both cases.
- `[x]` **T37. Store the last summary.** Add its age and a facts hash, show it
  until the facts change, and add Refresh. **DONE:** `summary-store.ts` keeps
  `factsKey` and `generatedAt`, and the summary card has **Refresh summary**.
- `[x]` **T38. Fix `isPolicyCapableModel`.** Stop hard-coding three tags.
  Accept a capability declaration, or warn without blocking. **DONE:** the tag
  set is a warning hint only. A qwen2.5:3b model outside the recommended set ran
  a completed policy report and the warning still showed;
  `site-details.test.tsx` asserts the `START_POLICY_REPORT` call. The Help copy
  no longer says a small model cannot run one. A real qwen3.5:0.8b attempt on a
  500+ character HTTPS policy read the page and called the model, but the support
  check discarded the estimate. The check pulled the 1.9GB qwen2.5:3b model;
  the 9B path remains unproven on this 14GB machine. A qwen2.5:3b run on a
  9-sentence policy produced the report card at
  360px and 1280px in light and dark: 0/100 E, six cases, "Read 9 of 9 numbered
  sentences", generated by qwen2.5:3b, prompt v5. The theme was set before each
  page; each dark image differs from its light image by md5. Images:
  `t38e-report-{360,1280}-{light,dark}.png` in the draft screenshot release
  linked above and `/tmp/tg-shots2` on this machine; not committed.
- `[x]` **T39. Label capped counts.** Say "up to the last 100 entries" for
  the personal-info count, or build it from `crossSiteExposure`. **DONE:**
  Your Footprint says "Up to the last 100 entries." beside the count, and
  `exposure.test.tsx` asserts it. A Chromium review at 360px and 1280px in
  light and dark shows the line fits under the count with no cut-off.
- `[x]` **T40. Translate the errors.** Keep the `OLLAMA_ORIGINS` detail
  behind a Help link. **DONE:** the origin failure shows a short line and puts
  the setup detail behind Help; `site-details.test.tsx` covers the copy. The
  other `PolicyReportError` text is still English; locale entries wait for
  release preparation under `.agents/AGENTS.md`. The runtime state was captured
  with a local stand-in: `/api/ps` reported the model loaded and `/api/chat`
  returned HTTP 403. A Chrome host-resolver rule mapped `localhost` to
  `127.0.0.2`, so the built extension kept its `http://localhost:11434`
  endpoint. The worker sent
  `Origin: chrome-extension://kpgndhjnbomkepmkpooeeligmhgbelcd`; the stand-in
  refused it. The side panel's Privacy Policy section then rendered "Ollama
  refused this extension. Allow the extension in OLLAMA_ORIGINS, then try
  again." with Help and Try again, at 360px and 1280px in light and dark, with
  the theme set before each page; the light and dark images differ by md5 at
  both widths. Images: `t40d-origin-{360,1280}-{light,dark}.png` in the draft
  screenshot release linked above and `/tmp/tg-shots2` on this machine; not
  committed.
- `[x]` **T41. Run the quality test.** 30 summaries, at most 3 discarded,
  at most 3 that add nothing new, all under 60 words. **DONE:** the same 30
  cases (15 site, 15 Overview) ran on qwen3.5:0.8b with the shipped prompt and
  fact guard in 571 seconds. After the prompt target changed from 60 to 45
  words: 1 discarded (one Overview reply over 60 words), 29 accepted and all 29
  under 60 words (28 to 59, median 49), and 0 accepted audits that added no fact
  number. Before the change: 6 discarded. The 45-word target leaves room for
  the overshoot a small model shows at the hard bound.

### Policy report (T42 to T55)

- `[PARTIAL]` **T42. Rebuild the calibration harness.** Use the shipped
  `POLICY_CASES` pipeline and ToS;DR-graded samples. Record per-grade agreement,
  blocker recall, and the rate of A/B on D/E sites. Set a pass threshold. Done
  when a committed result exists and Gate B is closed or the feature is marked
  failed. **PARTIAL:** `scripts/calibrate-policy.mjs` now bundles the shipped
  module, so it sends the same instruction, case list, parser, and sampling
  options. It records per-grade agreement, blocker recall, and the A/B rate on
  D/E samples, and returns `pass`, `fail`, or `incomplete` against its thresholds
  (30 samples, 80% usable, 50% agreement, 50% recall, at most 20% A/B on D/E).
  A smoke run returns `incomplete`. It measures the selection step only: the
  second, support-check call is not run, so the numbers compare models and
  prompts rather than the confirmed report. User action: supply or approve a committed ToS;DR-graded corpus of at least
  30 policy texts; then the harness can run and record the result. Gate B stays
  open until that exists.
- `[x]` **T43. Re-key the cache.** Use policy URL, normalized content hash,
  model, and prompt version. **DONE:** the store keeps reports under
  `policyUrl|contentHash|model|promptVersion` and domains in a separate index.
  `policy-report-cache.test.ts` shows that the model and prompt version are part
  of the match.
- `[x]` **T44. Encrypt the cache.** Store it with the vault key, or move the
  domain inside an encrypted report. **DONE:** the whole store is encrypted with
  AES-GCM under the vault key, and a locked vault skips the write. The cache
  test decrypts the stored blob and asserts that neither the domain nor the score
  is plaintext. A cache left by an older, unencrypted build is removed on the
  first read.
- `[x]` **T45. Include the cache in user data.** Add it to export, to Clear
  Activity Logs, and to the `ARCHITECTURE.md` storage table. **DONE:** export
  decrypts and includes the cache, import re-encrypts it, Clear Activity Logs
  removes it, and the storage table names it. `export.test.ts` and
  `storage.test.ts` cover all three paths.
- `[x]` **T46. Reuse reports across sites.** One report per content hash, with
  several domains pointing at it. **DONE:** saving the same text under a second
  domain keeps one report and two domain links, and each domain keeps its own
  policy address for the evidence link. The cache and background-job tests cover
  it.
- `[x]` **T47. Refetch at the TTL and compare hashes.** Re-run the model only
  when the content changed. **DONE:** a normal read ignores an expired report,
  but the worker hashes the freshly captured text and finds the expired report
  by content, then saves it as fresh without the model. A changed text runs the
  model again. `background-jobs.test.ts` and the cache test cover both paths.
- `[x]` **T48. Show the limits.** Age, policy URL, "read X of Y sentences",
  computed score, case weights, model, and prompt version. **DONE:** the report
  card shows the score and grade, the weight rule, the policy URL, the read X of
  Y line, the model, the date, and the prompt version.
- `[x]` **T49. Remove the free-text summary.** It is unvalidated and never
  shown. **DONE:** the prompt, response schema, parser, and result no longer
  contain a summary. `policy-report.test.ts` asserts the schema and result have
  no summary.
- `[x]` **T50. Fix the case cap.** Remove `MAX_POINTS = 10`, or show which cases
  were cut and why the score changed. **DONE:** the cap is gone and every
  confirmed case counts. The test keeps 12 confirmed cases; with the cap restored
  it fails.
- `[x]` **T51. Show evidence in the open.** Replace the title tooltip with
  expandable quotes and a link to the policy. **DONE:** each case is a `<details>`
  row with the quote and a link to the policy URL. `site-details.test.tsx`
  asserts the quote, the link, and the absence of a title tooltip.
- `[x]` **T52. Retry after failure.** Clear `attemptedDomains` when a report
  fails. **DONE:** **Try again** clears it in `site-details.tsx`.
- `[x]` **T53. Fix the silent catches.** Use `logEvent` in
  `policy-report-cache.ts` instead of empty catch blocks. **DONE:** every cache
  catch now logs its operation and error. A test forces a write failure and
  asserts the `policy_report_cache_write_failed` event.
- `[x]` **T54. Review the grade presentation.** Do not show a report letter next
  to a detector that still scores 50 unrated without saying it is separate.
  **DONE:** the report has its own "Policy report grade" label and states "This
  report does not change the site score." The policy header keeps the detector
  grade or its unrated dash, never the report letter. The test asserts all three.
- `[x]` **T55. Decide the score link.** Keep the report display only until
  calibration passes. **DONE:** no scoring module reads the report cache, and the
  copy states it never changes the score.

### Security (T56 to T65)

- `[x]` **T56. Bind analysis to the sender.** `PAGE_ANALYSIS_RESULT` must use
  `sender.url` or `sender.tab.url`, not `message.url`. **DONE:**
  `handlePageAnalysis` uses the sender URL and ignores a message with no sender
  URL. `page-analysis.test.ts` proves a claimed URL loses to the sender URL and
  that a missing sender URL writes nothing.
- `[x]` **T57. Restrict privileged messages.** Reject allowlist, unlock,
  settings, and PII confirm messages that come from a content-script tab.
  **DONE:** `UNLOCK_VAULT`, `SETTINGS_CHANGED`, and `ADD_TO_ALLOWLIST` reject
  `_sender.tab` with `extension-view-required`. The PII confirmation remembers
  the tab that received its card and rejects an answer from any other tab with
  `tab-mismatch`. `message-router.test.ts` and `pii-card-blocked.test.ts` prove
  both, including that the wrong-tab answer leaves the record pending.
- `[x]` **T58. Validate payloads.** Scores must be 0 to 100, and
  `detectionDetails` must match the expected shape. **DONE:** only the six
  detector score keys are accepted, each 0 to 100. `detectionDetails` has a
  typed shape with bounded counts and text and rejects an unknown detector.
  `page-analysis.test.ts` proves an out-of-range score, an unknown key, and a
  malformed detail each write nothing.
- `[x]` **T59. Share one private-host check.** Use it in `fetchPage` and
  `openTab`, and cover 169.254.0.0/16, IPv6 ULA, link-local, 0.0.0.0, CGNAT,
  non-http(s) URLs, and URLs with credentials. **DONE:** T60 removed `openTab`.
  `isAllowedPolicyUrl` is the one rule for fetch and candidates: HTTPS only, no
  credentials, and no private host. `isPrivateHost` now covers CGNAT
  100.64.0.0/10, `::`, and IPv4-mapped IPv6 as well. `policy-links.test.ts` and `policy-capture.test.ts`
  prove HTTP, credentials, CGNAT, ULA, and loopback are never fetched.
- `[x]` **T60. Stop opening page-supplied links in a normal tab.** Remove the
  rendered-tab fallback, or open such links without cookies. **DONE:** capture is
  fetch-only and `PolicyCaptureDeps` has `fetchPage` only. A fetch failure
  produces `unreadable` with no report and no tab. Help, privacy, and settings
  copy no longer describes a tab fallback. The policy tests assert no tab
  fallback dep and no `chrome.tabs.create` call.
- `[x]` **T61. Validate imports.** Check each `siteCache` and `tosdr_cache`
  entry, strip `policy.source` and `grade`, cap counts, and make plaintext import
  an explicit, confirmed choice. **DONE:** every site entry is schema-checked
  (domain match, score range, and bounded top-level counts and text), and the
  import stops before writing on an invalid entry. Each site's `detectionDetails.policy` loses
  `source` and `grade`. More than 10,000 sites or rating entries is rejected.
  A plaintext file needs the dialog's confirmation checkbox. `export.test.ts`
  proves the invalid entry, the strip, and the confirmation.
- `[x]` **T62. Use strict decryption on export.** Abort with a clear error
  instead of writing `{}` or `[]`. **DONE:** `exportAllData` uses
  `decryptDataStrict` and names the field that failed. `export.test.ts` asserts
  the rejection and that no download starts.
- `[x]` **T63. Try removing the tabs permission.** Check every `chrome.tabs`
  call first, test in Chrome and one other Chromium browser. Done when the
  install warning no longer asks to read browsing history, or you document why it
  must stay. **DONE:** `ARCHITECTURE.md` documents why it must stay. Without
  `tabs`, Chrome hides `tab.url` on pages the content script cannot run on, such
  as `chrome://settings`, and the panel cannot show its cannot-analyze state
  instead of the empty "navigate to a website" state. The install-warning check
  in Chrome and a second Chromium browser was not run here, so that observation
  is unverified; the row's documentation path is complete.
- `[x]` **T64. Narrow `connect-src`.** Keep arbitrary HTTPS for policy pages and
  limit `http:` if the code allows it. **DONE:** the CSP is
  `connect-src 'self' http://localhost:11434 https:`. Remote policy pages are
  HTTPS only, so plain HTTP is no longer allowed. `manifest-security.test.ts`
  proves the policy and that no bare `http:` remains.
- `[x]` **T65. Fix the typing claim.** Do not read `target.value.length`. Fire on
  the first input event, or reword the claim. **DONE:** the input handler no
  longer reads `value` or `value.length`. The first input event reports that
  typing began. `pii-detector.test.ts` pins the empty-field case.

### UI and accessibility (T66 to T75)

- `[x]` **T66. Add text color tokens.** Success, warning, alert, and
  destructive have text variants, and `--ring` is darker. **DONE:** the four
  tokens exist for both themes and are wired into `tailwind.config.js` as
  `text-success-text`, `text-warning-text`, `text-alert-text`, and
  `text-destructive-text`, and status text uses them. `tokens.test.ts` measures
  each token at 4.5:1 or more on `--background` and `--card`, and the light ring
  at 3:1. A Chromium review of the setup, dashboard, and Footprint pages at
  360px and 1280px in light and dark shows the status text and the Fair badge
  readable on both backgrounds.
- `[x]` **T67. Name every icon button.** **DONE:** the notifications bell,
  side-panel lock, search, time range, theme, popup close, and dialog close have
  `t()` accessible names. `notifications.test.ts` pins the bell name and title,
  and the axe run fails when a name is removed.
- `[x]` **T68. Confirm destructive actions.** **DONE:** Delete log opens an
  `AlertDialog` before removing a visit, and Clear all notifications opens an
  `AlertDialog` before clearing. `data-table.test.tsx` and
  `notifications.test.tsx` prove the write does not happen until confirm.
- `[x]` **T69. Fix the per-notification delete.** **DONE:** the notification row
  is the only interactive element. It has `aria-keyshortcuts="Delete"`, a name
  that includes "Press Delete to remove", and Delete/Backspace remove it. The X
  icon is decorative and the nested control is gone. `notifications.test.tsx`
  proves there is no nested button and the Delete key removes the row. The
  focus-visible outline is checked by the user visual pass in T66.
- `[x]` **T70. Announce form errors.** **DONE:** setup and unlock errors use
  `role="alert"` with stable ids, and the fields set `aria-invalid` and
  `aria-describedby`. `auth-provider.test.tsx` drives setup, unlock failure, and
  mismatch.
- `[x]` **T71. Fix table semantics.** **DONE:** table rows stay rows. An expand
  button carries `aria-expanded` and `aria-controls`, and the first child row
  carries the matching id. `data-table.test.tsx` proves the relation and
  keyboard operation.
- `[x]` **T72. Raise metadata text.** **DONE:** every `text-[10px]` class is
  now `text-[11px]`. A Chromium review of the dashboard and Footprint at 360px
  and 1280px in light and dark shows the metadata labels uncut and not crowded.
- `[x]` **T73. Label the score bar.** **DONE:** the safety bar is a
  `progressbar` with the detector name, 0 to 100 bounds, a current value, and
  `aria-valuetext` (`42 out of 100` or `No data`). `rankings.test.tsx` covers
  both states.
- `[x]` **T74. Fix the loader.** **DONE:** `public/theme-boot.js` is a classic
  external script in all three entry HTML files, so the saved theme is on
  `<html>` before the first paint; the CSP blocks inline scripts, and a
  same-origin external script is allowed. `applyInitialTheme` mirrors the saved
  theme to localStorage for the next boot, and `prefers-reduced-motion` stops
  the spinner. `theme-boot.test.ts` pins the script order and CSS;
  `apply-initial-theme.test.ts` covers the mirror. A Chromium first-paint check
  at 360px and 1280px in light and dark, with the saved theme set against the
  opposite OS preference, holds the startup screen by blocking the app bundle:
  the dark page reads class `dark`, `#252525` and "Loading TraceGuard"; the light
  page reads white and the same loading text. The first animation frame of the
  unblocked page has the same class and background. The light and dark images
  differ by md5. The dev server also serves this public file to CRXJS's module
  loader, so `npm run dev` no longer shows a Vite error for it. Images:
  `t74c-first-{360,1280}-{light,dark}.png` in the draft
  screenshot release linked above and `/tmp/tg-shots2` on this machine; not
  committed.
- `[x]` **T75. Add an accessibility check to CI.** **DONE:**
  `src/test/axe-routes.test.tsx` runs axe over five routes (overview, exposure,
  rankings, Help, privacy policy) and scans the open notifications and settings
  panels. `ci.yml` has an Accessibility check step.

### Support and docs (T76 to T83)

- `[N/A]` **T76. Wire the diagnostics copy.** Add one icon-only copy button to
  Settings > About. **DROPPED:** `.agents/AGENTS.md` says About deliberately has
  no copy or clear control, because Diagnostics is one toggle. The rule stands,
  so the row does not apply.
- `[x]` **T77. Add an issue template.** **DONE:**
  `.github/ISSUE_TEMPLATE/bug_report.yml` asks for the diagnostics report and
  requires the reporter to remove site names and personal data first.
- `[x]` **T78. Update `ARCHITECTURE.md`.** **DONE:** it lists the five routes
  (`/overview`, `/exposure`, `/rankings`, `/help`, `/privacy-policy`),
  `localPolicyReports` is in the storage table, and a new local AI section states
  that Ollama is the only provider.
- `[x]` **T79. Update `ROADMAP.md`.** **DONE:** shipped summaries and reports are
  marked shipped, the bundled model and query box promises are cut, and the A1
  re-measure is recorded as pending a fresh user export. No number is invented.
- `[x]` **T80. Update `README.md`.** **DONE:** it states HTTPS-only policy fetch,
  no tab fallback, import confirmation, the 100-entry PII cap, the 60-word
  summary cap, and the seven-day report cache.
- `[x]` **T81. Track compliance files.** **DONE:** `.gitignore` now unignores
  `docs/store-listing/data-usage-questionnaire.md` and
  `docs/store-listing/listing-description.md`; generated screenshots and media
  stay untracked.
- `[x]` **T82. Add three onboarding lines.** What it scores, what it never sees,
  when it locks. **DONE:** the setup screen states what TraceGuard scores,
  that it records the field type and never the value, and when the vault locks.
  `auth-provider.test.tsx` pins all three lines. A Chromium review at 360px and
  1280px in light and dark shows all three lines and the form without clipping.
- `[x]` **T83. Audit every empty state.** Ledger empty, no site, restricted page,
  locked vault, analysis failed. **DONE:** the ledger table says "No logs
  found."; the exposure page has named empty cards for handovers, trackers,
  and holder lists; the restricted-page and locked-vault states have their own
  copy. No silent empty state remains in the reviewed surfaces.

## P2: cut and decide (do during P1, before v2.0 is tagged)

- `[x]` **T84. Drop the bundled WebGPU model.** **DONE:** `ROADMAP.md` no longer
  plans it, and [0019](adr/0019-no-bundled-model.md) supersedes
  [0016](adr/0016-bundled-summarization-model.md) with the size, build, and
  quality reasons.
- `[x]` **T85. Cut the query box.** **DONE:** the roadmap marks the gate closed
  and records that visit concentration and holder lists answer both questions
  without a model.
- `[x]` **T86. Cut or scope the lifetime counters.** Remove "Trackers Detected"
  and "Fingerprinting Attempts", or make them "last 30 days" with an action.
  **DONE:** `section-cards.tsx` no longer shows the lifetime Trackers Detected
  or Fingerprinting Attempts counters. `section-cards.test.tsx` pins their
  removal and keeps the actionable Sites Holding Your Data card.
- `[PARTIAL]` **T87. Re-measure the ledger.** Export a fresh record, run
  `buildExposureReport`, and write the holder count and any new finding in
  `ROADMAP.md`. **PARTIAL:** `buildExposureReport` and the holder count are
  ready, but the row needs a fresh user export. User action: export a current
  record from the dashboard and send the file; then `buildExposureReport` can
  run and the holder count can be written in `ROADMAP.md`.
- `[x]` **T88. Freeze feature work.** **DONE:** `ROADMAP.md` carries the freeze
  note: no new detector, page, language, or model until v2.0.0 is tagged.

## P3: prove it works (v2.0 exit)

- `[x]` **T89. Cold-open test.** 20 of 20 popup opens show the right domain and
  score. **DONE:** `e2e/popup-smoke.spec.ts` opens the popup 20 times in
  Chromium with the built extension, and every open shows the domain and the
  worker's stored score. This is the popup document opened as a background tab,
  not a toolbar click, so the toolbar path remains a manual check.
- `[x]` **T90. Cross-surface test.** 20 sites show the same score, grade, and
  labels in popup, panel, and dashboard. **DONE:** `e2e/cross-surface.spec.ts`
  serves 20 real domains (google.com, youtube.com, x.com, amazon.com, and 16
  more) over HTTPS with a certificate for all of them, maps every domain to
  127.0.0.1, and checks each site in the popup, the side panel, and the
  dashboard. Every surface must show the domain, the worker's score, and the
  same safety label; the panel and dashboard must show the same policy grade,
  and a console error or a known empty-state or error sentence fails the run.
  All 20 domains passed. The test found a real rejection: the analysis schema
  capped ToS;DR points at 100 and documents at 20, while the seed has 117 points
  (capcut.com) and 23 documents (vons.com), so those sites were dropped whole.
  The caps are now 250 and 50, and `page-analysis.test.ts` covers a seed-sized
  payload. The check opens extension pages as documents; a toolbar click is
  still a manual check.
- `[x]` **T91. Add one Playwright smoke test.** Load the extension, open a page,
  open the popup, assert the domain and score. Repeat 20 times. **DONE:**
  `e2e/popup-smoke.spec.ts` loads `dist` in Chromium, visits a page served for
  `traceguard-e2e.com` (mapped to 127.0.0.1, because the content script skips
  local hostnames), and opens the popup 20 times. Every open shows the domain
  and the worker's stored score. The run passed; opening the popup in a
  foreground tab made it fail on the domain, then it passed again after the fix
  was restored.
- `[x]` **T92. Locked-state test.** After a browser restart, the lock is
  visible without opening the extension. **DONE:** `background/index.ts` sets
  the toolbar lock cue on every worker boot, not only in `onStartup`, because a
  Playwright relaunch of a persistent profile does not fire
  `runtime.onStartup`; `background-load.test.ts` covers the boot path. A real
  close and relaunch of one persistent profile, then `chrome.action.getTitle`,
  returns `TraceGuard is locked` with the vault present (`cryptoSalt`) and no
  session key. The locked dashboard was captured after that relaunch at 360px
  and 1280px in light and dark with the theme set before each page; every dark
  image differs from its light image by md5. Images:
  `t92b-lock-{360,1280}-{light,dark}.png` and `t92-restart-{360,1280}.png` in
  the draft screenshot release linked above and `/tmp/tg-shots2` on this
  machine; not committed.
- `[x]` **T93. Warning test.** A hostile page cannot hide the PII card. **DONE:**
  T26 to T29 tests cover hiding by inline and stylesheet CSS, a hidden document
  root, moving the host, deleting it, and a later page modal. The revert run
  failed 8 tests before the fix was restored.
- `[PARTIAL]` **T94. AI numbers recorded.** Summary quality and policy agreement meet
  the P1 targets. **PARTIAL:** T41 is done: 1 discard in 30 runs, every accepted
  audit under 60 words, and 0 accepted audits that added no fact number.
  User action: provide the T42 ToS;DR-graded corpus so the policy agreement
  number can be measured; no other work remains.
- `[x]` **T95. Green CI.** Typecheck, unit tests, E2E, axe, and the
  production audit all pass. **DONE:** CI run 49213582404 passed on
  `p1/t22-buffer-cap`: security audit, lint, unit tests, axe, Playwright
  install, E2E smoke test, typecheck, and build.
  https://github.com/luca-liceti/TraceGuard-Privacy-Extension/actions/runs/49213582404
- `[PARTIAL]` **T96. Tag v2.0.0.** Store version 2.0.0, and release notes match the
  build. **PARTIAL:** the `v2.0.0` tag exists, but the store never received it.
  The live store version is 1.14.3, and the v2.0.1 release notes say v2.0.0 was
  merged but never published. User action: upload a store build whose version
  matches its tag in the Chrome Web Store dashboard and submit it for review.
- `[PARTIAL]` **T97. Review the store listing.** New screenshots, updated description,
  and privacy answers that match `PRIVACY.md`. **PARTIAL:** the tracked copy
  matches the code, but the public listing still shows the 1.14.3 copy: a
  different short description and no newer screenshots. User action: update the
  screenshots, description, and privacy answers in the Chrome Web Store
  dashboard from the tracked copy.

## P4: completion and maintenance

Project completion is not "no more ideas". It is this state:

- `[PARTIAL]` **T98. Every written gate is closed or deleted.** **DONE for A2
  and A3:** the query gate is cut, summarization is closed by explicit user
  request, and Gate B is closed for the shipped provisional report that never
  changes a score. **PARTIAL:** the A1 re-measure still needs a fresh export
  from the user (T87), and Gate B stays open until the T42 calibration corpus
  exists. User action: send a fresh dashboard export for the A1 re-measure and
  provide the T42 corpus for Gate B. Both are external inputs; no code remains.
- `[x]` **T99. The roadmap has no unbuilt promise without a date.** **DONE:** the
  undated promotion and sharing items are cut; remaining work has a status or a
  named decision point.
- `[PARTIAL]` **T100. Docs match code.** **PARTIAL:** `ARCHITECTURE.md`,
  `README.md`, `PRIVACY.md`, and `PRIVACY_AND_PERMISSIONS.md` now agree on HTTPS
  policy fetch, no tab fallback, and the typing record. The public store listing
  is the old 1.14.3 copy: its short description is "Real-time privacy scoring
  and protection." against the tracked "Scores every site on trackers, cookies
  and policy...". User action: update the listing in the Chrome Web Store
  dashboard, then re-run the comparison.
- `[x]` **T101. CI covers the real risks.** Audit, unit tests, one E2E smoke
  test, one accessibility run. **DONE:** all four run on every push to `main`
  or `dev` and every pull request. CI run 49213582404 passed every step on this
  branch.
- `[x]` **T102. No P0 or P1 bug is open.** P2 bugs can wait for the next patch.
  **DONE:** `gh issue list --state open` returns an empty list, so no P0 or P1
  bug is open.
- `[x]` **T103. Set a release cadence.** **DONE:** `ROADMAP.md` states one patch
  release per month when a fix exists and weekly automated data refresh.
- `[x]` **T104. New work needs evidence.** **DONE:** `ROADMAP.md` has the
  admission rule, and `.agents/AGENTS.md` requires a named behaviour, a gate, and
  a kill criterion before a roadmap item is added.

- `[x]` **T105. Refresh the two ledger pages.** Rebuild Your Footprint and
  Rankings & Stats on the shadcn card and table structure, with one shared
  empty state and, on Rankings, 30-day counts in place of the lifetime totals.
  **DONE:** both
  pages use `CardHeader` with `CardAction`, the shadcn `Table` for the top
  offenders and the risk breakdown, and `EmptyState`. The risk breakdown shows
  "No data" when a detector has no events; `riskLevelFor` and the footprint
  summary counts are tested. Runtime shots at 360px and 1280px in light and
  dark: `exposure-{360,1280}-{light,dark}.png` and
  `rankings-{360,1280}-{light,dark}.png` in `/tmp/tg-ui` on this machine; not
  committed.

- `[x]` **T106. Redo the two ledger pages around decisions.** Rebuild Your
  Footprint and Rankings & Stats so every tile answers a question a user can act
  on: which sites hold data, which need a look, where findings cluster, and
  which sites score lowest. Keep the Overview's shadcn card, chart, table, and
  empty-state language. **DONE:** Your Footprint now has one row per site with
  its data types, current safety, last seen date, and allow control; a review
  status donut; a data-type bar chart; and a tracker company table that expands
  to the sites it covered. Rankings & Stats has a page-level time range, four
  KPIs, a findings-over-time area chart, a findings-by-detector donut, a
  lowest-scoring sites table with the weakest area visible on mobile, a safety
  distribution chart, and a detector averages table. The review KPI and donut
  now count the same sites. Removing a site from the allow list removes every
  entry that covers it, a detector with no data draws an empty bar, and Last
  analyzed uses the analysis date rather than the last visit. Focused tests pass
  34 tests, `npm run build` exits 0, and `npm run lint` reports 0 errors. Runtime
  shots at 360px and 1280px in light and dark are in `/tmp/traceguard-visual` on
  this machine; not committed.

- `[x]` **T107. Make the ledger pages navigable and grayscale.** Replace the
  colored donuts with the Overview's grayscale chart language, make the review
  status legend filter the site ledger, and give every tracker company a full
  page instead of an inline expansion. **DONE:** the review status and findings
  by detector donuts use `var(--primary)` with stepped opacity, and the detector
  score bars use one primary fill, so color is reserved for safety badges. The
  review legend rows are buttons that filter the ledger to flagged or not
  flagged sites. Detector rows and the findings donut legend filter the
  lowest-scoring sites table to the sites behind that signal. A tracker company
  name or its chevron opens `/company/:organization`, a full page with the
  company's sites, tracker domains, cookies, fingerprinting techniques,
  personal data types, safety scores, and links to each site's details. The
  company profile aggregation is `buildCompanyProfile` in
  `src/lib/company-profile.ts`, with unit tests. Focused tests pass 39 tests,
  `npm run build` exits 0, and `npm run lint` reports 0 errors. Runtime shots at
  360px and 1280px in light and dark are in `/tmp/traceguard-visual` on this
  machine; not committed.

- `[x]` **T108. Rebuild the two ledger pages from the shadcn blocks.** Replace
  the page composition, not only the styling: a metric row, one chart card, one
  progress list, and table cards. Remove the donuts and the boxed legends. The
  site ledger shows reasons and data types as plain text (a count on a phone),
  the weekly digest is a compact strip, and the review status is a progress
  list. Fix the 360px layout:
  one metric per row, the safety score moves under the site name, tracker names
  wrap instead of truncating, and the distribution axis labels rotate so all
  five stay visible. **DONE:** `StatCard` renders the shadcn dashboard section
  card, and every chart uses `aspect-auto` with a minimum height so it fills its
  card. Focused tests pass 32 tests including axe, `npm run typecheck` exits 0,
  `npm run lint` reports 0 errors, and `npm run build` exits 0. Runtime shots at
  360px and 1280px in light and dark, plus both pages' empty states, are in
  `/tmp/tg-visual2` on this machine; not committed. The shots came from a dev
  preview shell with seeded storage, not from the loaded extension, so a toolbar
  click and the real vault path are still manual checks.

- `[x]` **T109. Decouple the Rankings controls.** The time range belongs to the
  chart, and a detector row is read-only. **DONE:** the range control is in the
  findings chart's `CardHeader` in `rankings.tsx`, and `timeRange` feeds only
  `buildActivitySeries` and the plot's `aria-label`. The Privacy findings and
  PII entries tiles and the detector list read
  `startOfRange(now, ACTIVITY_RANGE)` and name that period. Neither detector
  card filters the lowest-scoring sites table, so `detectorFocus`, the
  `Clear filter` button, and the focused table title are gone. The safety badge
  shows the score number, with the band as its colour and `title`, and the
  detector scores table drops its risk level column for the same reason. The
  chart header wraps and shows the range toggle only from a 620px card, so a
  long translated label cannot squeeze the title. Focused tests in
  `rankings.test.tsx` cover the chart-only range, the read-only detector rows,
  and the single-value badge.

- `[x]` **T110. Tighten the dashboard tiles and tables.** Rebuild the Overview
  metric row as three compact tiles, make the weekly digest three small
  tiles, show only the band word on every safety badge with the score in the
  tooltip, fill the company page's Data held column, drop the Weakest area
  column from Rankings, and align the table and card edges. **DONE:**
  `SectionCards` renders Sites holding your data, Tracker companies, and Sites
  below your threshold in `section-cards.tsx`. `StatCard` is compact and pins
  its footer to the bottom. `WeeklyDigestSection` is three `StatCard`s.
  `SafetyBadge` in `src/components/traceguard/safety-badge.tsx` is used by the
  Overview table and its expanded visits, the command-palette site list, the
  Footprint ledger, Rankings, and the company page. A grouped Overview row
  passes the worst visit's own score, so the band word and the tooltip agree.
  `buildCompanyProfile` matches hosts with and without `www.` and the company
  table says when no data was entered. The Rankings table is flush in its card
  and the Weakest area column and helper are gone. The tracker company cell
  lines up with its header and the sites covered column is right-aligned.
  Focused tests pass 53 tests (6 skipped translation release checks), `npm run
  build` (which runs the typecheck) exits 0, and `npm run lint` reports 0
  errors. Runtime shots at 360px and 1280px in light and dark are in
  `/tmp/tg-visual3` on this machine; not committed. The shots came from a dev
  preview shell with seeded storage, not from the loaded extension, so a
  toolbar click and the real vault path are still manual checks.

- `[x]` **T111. Move the Overview tiles and cut Your Footprint back to the tables.**
  Put the three Overview metric tiles below the privacy score and score history
  charts. Remove the data-type chart card and the review status card from Your
  Footprint, show each data type's site count in the filter, use `SafetyBadge`
  in the weekly digest's low-score list, and paginate the site ledger with a
  top border on both table cards. **DONE:** `OverviewPage` renders
  `<SectionCards />` after the chart grid. `ExposurePage` renders the metric
  row, weekly digest, site ledger, and tracker companies table. The site ledger
  uses `TablePagination` with `DEFAULT_PAGE_SIZE`. `overview.test.tsx` asserts
  the tile order; `exposure.test.tsx` asserts the removed cards are absent, the
  data type counts, and the ledger paging and search reset;
  `weekly-digest.test.tsx` asserts the digest badge word and tooltip. Focused
  tests pass 29 tests, `npm run build` (which runs the typecheck) exits 0, and
  `npm run lint` reports 0 errors. Runtime shots at 360px and 1280px in light
  and dark, including the empty states, are in `/tmp/tg-visual4` on this
  machine; not committed. The shots came from a dev preview shell with seeded
  storage, not from the loaded extension, so a toolbar click and the real vault
  path are still manual checks.

- `[x]` **T112. Scrap and rebuild Your Footprint from the ground up.** Remove
  the four-metric tile row and the outer-card table layout. Rebuild the page as
  a header with the analyzed-site basis, the weekly digest strip, a sites
  section with a toolbar and a responsive grid of equal-height site cards, and
  one ranked tracker company list card with coverage bars. Each site card shows
  the domain button, `SafetyBadge`, data types, review reasons, last seen date,
  and an allow toggle whose Allow/Allowed label is visible at every width. Show
  six site cards first and eight tracker rows first, each with a Show all
  control. **DONE:** `exposure.tsx` renders `SiteCard` and `WatcherList` with
  no summary tile region, no `Table`, and no `TablePagination`. The grid uses
  `@container/sites` with one, two, and three columns, and each tracker row is
  a `Link` to `/company/:organization` whose label names the company,
  categories, and coverage. `exposure.test.tsx` asserts the basis line, the
  removed summary tiles, card content and details panel, preview/show-all for
  sites and companies, review and search filters, data type counts, tracker
  navigation and empty state, the allow list with its visible label, and a
  seeded axe scan of the populated page. Focused tests pass 34 tests, `npm run
  build` (which runs the typecheck) exits 0, and `npm run lint` reports 0
  errors. Runtime shots at 360px and 1280px in light and dark, plus empty, no
  watchers, no handover, show all, no matching sites, allowed, and long-domain
  states, are in `/tmp/tg-visual6` and `/tmp/tg-visual7` on this machine; not
  committed. The shots came from a dev preview shell with seeded storage, not
  from the loaded extension, so a toolbar click and the real vault path are
  still manual checks.

- `[x]` **T113. Replace the Your Footprint card grid with a ledger sheet.** The
  T112 layout still read like the old page. Drop the three digest tiles, put
  the sites in one numbered list card beside a ranked tracker column on wide
  screens, and keep every control and count. Done when the digest is one band,
  the page has no metric tiles or card grid, the tracker column sits beside the
  sites from 860px and below them at 360px, and the tests and screenshots cover
  both themes and widths. **DONE:** `ExposurePage` renders `WeeklyDigestSection`
  as one `border-y` band with three divided columns, `SiteRow` in a single
  `<ol>` list `Card`, and the tracker `Card` as the second column of a
  `@container/footprint` grid (`minmax(0,1fr) 20rem` from 860px). The site
  toolbar puts search and the data-type select on one row at wide widths and
  the review toggle below. `exposure.test.tsx` keeps its 17 tests for the basis
  line, row content, preview/show-all, filters, tracker links, empty states,
  allow list, and the populated axe scan. `weekly-digest.test.tsx` adds a test
  for the zero-entry week, and `digest.test.ts` pins canonical company names.
  Focused tests pass 39 tests, `npm run build`
  (which runs the typecheck) exits 0, and `npm run lint` reports 0 errors.
  Runtime shots at 360px and 1280px in light and dark, plus empty, no trackers,
  no handovers, show all, no match, allowed, and long-domain states, are in
  `/tmp/tg-visual8` on this machine. Intermediate content widths (560, 672, and
  868px) are in `/tmp/tg-visual9`, showing the digest columns stack below 640px
  and the tracker column move beside the sites at 868px. Not committed. The
  shots came from a dev preview shell with seeded storage, not from the loaded
  extension.

- `[x]` **T114. Fix the dashboard UI/UX audit findings.** Run read-only audits
  of Overview, Your Footprint, and Rankings & Stats, then rebuild the three
  pages and fix the wider audit findings across navigation, storage errors,
  copy, contrast, dialogs, site details, and data counts. Done when the pages
  pass the typecheck, full tests, build, and a visual check at 360px and 1280px
  in light and dark on the built extension. **DONE:** `OverviewPage`,
  `ExposurePage`, and `RankingsPage` now use the shared page spacing, status
  cards with Retry, `EmptyState`, `StatCard`, and chart cards that own their
  range controls. `DataTable` groups visits by domain in a named card with
  labelled toolbar buttons, responsive columns, wrapped domains, localized
  dates, and one menu per row. Your Footprint adds the always-present digest,
  expandable previews, company links, stable ranks, explained Allow controls,
  per-row saving, error toasts, filter reset, Clear filters, and the filtered
  count. Rankings moves the table directly after three tiles, adds the
  below-threshold toggle and URL state, global ranks, numeric scores, sample
  counts, and removes the distribution card and average tile. Wider fixes cover
  cached site details, exact reset scope, watcher and company counts, popup and
  panel wrapping, mobile sidebar and search, import confirmation, PII card
  focus and motion, overclaim copy, Contrast tokens, and localized dates.
  A post-commit audit pass fixed four data defects on Your Footprint: settings
  writes are serialized and use the freshest stored list so two quick Allow
  clicks both survive, the page surfaces settings read failures with Retry, the
  weekly digest drops trackers stopped before loading, and a current low score
  gets its own "Site now scores low" reason. Regression tests cover each fix.
  Full tests pass 860 tests with 6 skipped; `npm run build` and `npm run lint`
  pass. Visual check on the built extension in Chromium at 360px and 1280px in
  light and dark covered Overview, Your Footprint, and Rankings & Stats with
  seeded long-domain data, an expanded table row, and a focus ring; there was
  no horizontal overflow, clipped text, or console error. Shots are in
  `/tmp/traceguard-visual` and are not committed. Popup, side panel, settings
  modal, and content-script surfaces were tested but not visually reviewed in
  this round; the Playwright end-to-end specs were not rerun. New locale
  entries are deferred to release preparation under `.agents/AGENTS.md`.

- `[x]` **T115. Align scoring cutoffs, active tracker counts, and ledger matching.**
  Exclude browser-stopped trackers from WSS tracking calculation and detector logs, log `fingerprinting` in `detectorLogs` and handle it in `isThreatLog`, align `getScoreStatus` (`UPS`) to `80/60/40/20` and Critical alerts to `< 20`, add `lowTrustThreshold` and `www.` domain matching to `buildExposureReport`, sort `scoreHistory` chronologically before building series, memoize `useSiteCache`, and add `reviewedDomains` to `UserSettings` and `UserSettingsSchema`. **DONE:** 863 tests pass (6 skipped), typecheck, lint, and build exit 0.
- `[x]` **T116. Fix shell navigation, notification dismiss, SearchCommand, and Overview accuracy.**
  Remove `Platform` / `TraceGuard Vault` / `pointer-events-none` template leftovers, make the notification delete `X` clickable without violating menu ARIA rules, reuse `useSiteDetails()` in `SearchCommand` and route `Safety Threshold` to `notifications`, clear `?openSettings=` in `DeepLinkHandler`, use `explainWSS` and active-only tracking cookies in Overview, stop overwriting historical visits with current `siteCache` values, fix parent-row delete scope, and sync `RadialChartScore` rounding and clock. **DONE:** typecheck, unit tests, and lint pass (0 errors).
- `[x]` **T117. Rebuild navigation around Overview, Sites, and Your Footprint, and simplify Company pages.**
  Replace `Rankings & Stats` with a unified `Sites` directory (`/sites`, redirecting `/rankings`), drop visit-multiplied `Privacy findings` and duplicate `Form entries`, add sorting and active tracker counts (including `fingerprinting` in findings and averages), link Overview stat cards to `#typed-data`, `#tracker-companies`, and `/sites?below=1`, include cookie/fingerprinting-only sites on `/company/:organization`, drop duplicate company `StatCard`s, and put the site table first. **DONE:** typecheck, unit tests, and lint pass (0 errors).
- `[x]` **T118. Fix Your Footprint review actions, scopes, and Weekly Digest empty state.**
  Pass `settings.wssThreshold` to `useExposureReport`, support `#typed-data` and `#tracker-companies` anchor scrolling, label `All time` vs `Last 7 days`, show `"Last entry older than last 100 entries"` instead of `"—"`, show Weekly Digest when `digest.hasActivity` is true, add a row action menu (`View details`, `Mark reviewed`, `Flag site`) alongside `Allow` backed by serialized `reviewedDomains` and `blacklist` writes, and deduplicate `www.` + bare hostnames in `buildSiteSummaries`. **DONE:** typecheck, unit tests, and lint pass (0 errors).
- `[x]` **T119. Fix Site Details Panel, Settings, Help, Privacy Policy, and Auth.**
  Add the T54 non-scoring disclaimer on local policy reports, align `input.ts` field names (`credit card`, `security code`, `phone`), reset panel state on domain change, show per-detector score badges and `SheetDescription`, fix `+N more` localization and network truncation counts, fix Settings `aria-label`s/`controlId`s, `??` fallbacks, `notifications` sync, domain conflict guard, and Diagnostics deferred clear, fix Help permission filtering and missing permissions, sync Privacy Policy copy with `PRIVACY.md`, and fix `auth-provider.tsx` session listener, backoff cleanup, targeted setup `aria-invalid`, and locked Privacy Policy link. **DONE:** typecheck, unit tests, and lint pass (0 errors).
- `[x]` **T120. Update dashboard UI rules and run full Chromium visual review.**
  Update `AGENTS.md` and `docs/planning/UI_GUIDELINES.md` to match the coherent 3-page model, and inspect the built extension in Chromium at 360px and 1280px in light and dark themes across all routes and modals. **DONE:** fixed `SiteDetailsPanel` long-domain header clearance (`pr-12`, `break-words`) and Radix `ScrollArea` table-wrapper overflow clamping (`[&>[data-radix-scroll-area-viewport]>div]:!block`) after inspecting real Chromium renders at 360px and 1280px in light and dark themes across Overview, Sites, Your Footprint, Company, Help, Privacy Policy, Site Details, Settings, and Locked views with zero console/page errors and zero overflow.

After T108, the project is complete in the only sense that matters: it is stable,
honest, documented, and maintained. New features are a new project, not an
unfinished one.

## Order summary

- P0: fix the audit, refresh data, tag, verify the store (T1 to T9).
- P1: detection, vault, PII card, summaries, policy report, security, a11y, docs
  (T10 to T83).
- P2: cut the unbuilt promises and freeze scope (T84 to T88).
- P3: prove the exit criteria and tag v2.0.0 (T89 to T97).
- P4: close the gates and move to maintenance (T98 to T104).

## Open conflicts to settle

- **T21 is reversed.** The v2.0.2 lock-screen polish removed the
  **Open dashboard** button on purpose. Keep the task closed.
- **T76 is dropped.** `.agents/AGENTS.md` forbids a copy or clear control in
  About, so the row is N/A. The rule stands.
- **T2 changed shape.** `src/lib/sanitize.ts` is the URL sanitizer, not a
  DOMPurify wrapper. It stays.
