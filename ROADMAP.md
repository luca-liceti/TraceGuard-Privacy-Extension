# TraceGuard Roadmap

**Updated:** December 25, 2026
**Branch:** `dev`, the integration branch. Releases are cut from `main` by tagging, so `dev` runs
ahead of `main` between releases.

This file says what is being built next, in what order, and what would make us stop. It is not the
description of the system: that is [ARCHITECTURE.md](ARCHITECTURE.md), and the reasoning
behind settled decisions is in [adr/](adr/README.md).

Three independent tracks. They share only plumbing, and none gates the other.

| Track | Subject | Gate |
|---|---|---|
| **A** | The footprint assistant | Does it tell the user something they did not know? |
| **B** | Policy rating for unrated sites | Does it agree with human ratings where truth is known? |
| **C** | Domain registration data for site trust | Does a confirmed young domain lower a scam score without punishing unknown domains? |

They are separate because they answer different questions. Track A is about behaviour: does knowing
your footprint change what you do. Track B is about correctness: ToS;DR does not cover most sites,
and unrated sites currently score higher than they should. Track C is about site trust facts. A
useful ledger says nothing about whether a rating model is accurate, and neither says anything
about whether a domain is new.

---

# Prerequisites before any on-device AI

Both A3 and B1 stay blocked until the items below are done. They are shared plumbing and shared
disclosure rather than feature work, and none of them assumes a model is present.

- **Two providers, selected for Chromium-wide coverage.** Record
  [0016](adr/0016-bundled-summarization-model.md) originally included Chrome's built-in Gemini Nano.
  The user has clarified that a Chrome-only provider is out of scope: the feature is meant to work
  across Chromium browsers. This is a requested experiment despite the earlier product-gate result.
  The provider plan is now:
  - **The bundled model, for summaries only.** `Qwen/Qwen3.5-0.8B`, Apache 2.0, runs with WebLLM
    over WebGPU in an offscreen document as `Qwen3.5-0.8B-q4f16_1-MLC`: about 437 MB to download and
    about 1.6 GB of GPU memory at run time. WebGPU exists in Chromium browsers from about version
    113. Gemma 3 and 3n are ruled out by their terms of use, and Gemma 4 by its 3.4 GB q4f16
    footprint; Gemma 4 is Apache 2.0, so the objection to it is size, not license. That license
    objection covers Gemma 3 and 3n only, and only the bundled model: the policy report runs on a
    model the user installs, which they may choose from any permissively licensed family. The
    policy report never uses this model.
  - **The user's own model over localhost.** Ollama is the first implementation checkpoint because
    the user already has it. It is optional and sends only the summary facts listed in the privacy
    policy. The same local model is the only provider for the policy report.
  - **Recommended local models, in two groups.** Every tag below has a verified size, and each
    memory figure already includes the 16,384-token context a policy report needs, plus about 1 GB
    for the browser and OS. The choice is by memory, not by brand: the bundled-slot objection to
    Gemma does not apply to a model the user installs.
    - **Underpowered laptops: `qwen3.5:0.8b`, 1.3 GB.** Summaries only, exactly the sidebar and
      Overview behavior that already works. It cannot hold a 30,000-character policy and copy a
      verbatim quote, so the policy-report setting should stay off on these machines instead of
      failing on every attempt.
    - **Capable machines, Apple Silicon or a discrete GPU: three models, each doing all three
      jobs.** The rungs change quality and memory together, so a user picks the highest one their
      machine can hold.
      - **Functional: `qwen3.5:9b`, 6.6 GB, about 10 GB of memory.** The floor for a working
        policy report, and the same family and request shape already verified end to end here.
      - **Better: `gemma4:12b`, 8.0 GB, about 12 GB of memory.** Apache 2.0 with a 256K context
        and more headroom for a long policy. Ollama publishes no 12B benchmark, only 26B and 31B,
        so this rung rests on the family and the context window, not a measured score.
      - **Outstanding: `gemma4:26b`, 18.7 GB, about 24 GB of memory.** A mixture of experts with
        4B active parameters, so it reads a full policy at closer to 4B speed. `qwen3.5:27b`,
        17.5 GB, is the dense alternative where speed matters less.
    - **Unified memory.** A Mac uses total memory in place of VRAM, minus what the OS and browser
      hold, about 4 to 6 GB on a 16 GB machine.

    `qwen3.5:0.8b` stays the summary-only default for low-end devices, which is why the policy
    report screen names the larger model instead of changing that default. Policy reports request a
    16,384-token context because 30,000 characters is roughly 8,000 tokens.
  - **No Chrome-only built-in provider.** It would make this feature behave differently by browser,
    which conflicts with the user's cross-Chromium requirement.
- **Why there is no browser built-in provider.** Chrome's model is not a Chromium-wide feature: it
  is a separate Google component and depends on Google-internal services. This project deliberately
  does not target that Chrome-only path; summaries use a user-provided local model as the first
  checkpoint and a bundled WebGPU model as the cross-Chromium provider.
- **The governing record is [0016](adr/0016-bundled-summarization-model.md), amended by the user's
  cross-Chromium requirement.** It supersedes [0015](adr/0015-ai-ships-no-model.md), which supersedes
  [0008](adr/0008-gemini-nano-query-box-only.md). The bundled provider is the planned cross-browser
  default; local Ollama is an opt-in provider tested first by user request. Chrome's built-in model
  is out of scope.
- **Manifest and CSP.** The manifest already grants broad website host access for site analysis,
  which also permits the user's localhost Ollama endpoint without a new permission prompt.
  `content_security_policy.extension_pages` in `manifest.json` must allow `http://localhost:11434`.
  The bundled model also needs `wasm-unsafe-eval` in `script-src` for WebLLM and its pinned weight
  host in `connect-src` for the first download.
- **Server-side setup belongs to the user.** Ollama must allow the installed browser extension's
  origin in `OLLAMA_ORIGINS`. Chromium local-network restrictions still need a real test against
  the exact extension origin in each target browser.
- **Disclosure moves with each provider.** Update `PRIVACY.md` and
  `traceguard-extension/PRIVACY_AND_PERMISSIONS.md` for each provider. The store questionnaire is
  ignored by Git in this checkout, so its tracked counterpart must be added to the repository if it
  is to be maintained. The Ollama summary provider sends only the facts listed in `PRIVACY.md`. The
  bundled provider adds a first-use weight download from the pinned WebLLM artifact host; its WASM
  runtime and remote weight data must be disclosed.
- **Classify each output against the behaviour rules.** Both summaries are Context: they restate
  true facts and make no claim on behaviour. The browsing brief must not become a Persuasion without
  naming the behaviour it exists to change. If a generated policy rating feeds the score, record
  [0006](adr/0006-asymmetric-policy-ratings.md) binds it: it may lower a score or stay neutral, and
  it may never raise one or mark a site safe for the PII gate.
- **Gate B calibration is still unanswered.** The user has explicitly requested feature 3 despite
  the earlier evidence gate. Build the calibration harness and run it on known ToS;DR grades before
  any generated rating can affect scores; no policy rating ships before that test passes.

---

# Track A: Footprint assistant

The goal is to expose the user to their own behaviour, reward good behaviour, and guide them away
from bad behaviour. That is mostly not an AI problem. It is a memory, timing, and reward-design
problem, so the language layer comes last.

## A1. Footprint ledger, read-only

**Status: built, kept by decision on October 14, 2026.** Released as v1.8.0; the browsing drill-down
and the attributable score ring followed in v1.12.0.

Two defects were fixed before the gate starts, because either would have failed it for the wrong
reason: a handover whose send to the worker was rejected vanished silently, indistinguishable from
having typed nothing (v1.10.2), and a handover was only written after the confirmation card was
answered, so a worker terminated during that wait lost it (v1.10.3). The record is now written
before the card, and the card decides only the penalty.

| Item | Path |
|---|---|
| Pure aggregation, no `chrome.*`, no React | `traceguard-extension/src/lib/exposure.ts` |
| Unit tests for the flag rules and counting | `traceguard-extension/src/lib/exposure.test.ts` |
| `useExposureReport()`, reads and memoizes | `traceguard-extension/src/lib/useStorage.ts` |
| Page, read-only | `traceguard-extension/src/components/traceguard/pages/exposure.tsx` |
| Route `/exposure`, sidebar entry, command palette | `src/dashboard/App.tsx`, `src/components/app-sidebar.tsx` |
| Translations | `src/lib/translations.ts` |
| Journal rules for the PII record, testable without booting the worker | `traceguard-extension/src/lib/pii-journal.ts` |

Two lists, both deterministic. See record [0004](adr/0004-ledger-as-pure-aggregation.md).

- **What you handed over.** Per field type: which domains hold it, first and last seen, and whether
  the entry is surprising. Surprising only fires for a reason the UI can name: visited once, not
  visited in about 180 days, entered while the site scored under 50, or gone from the site cache.
- **Tracker companies on your sites.** Tracker organisations aggregated across visited sites, ranked
  by how many of the user's sites each one covered, with company aliases merged. Titled "Who has seen
  you" before v1.11.0, when the heading was changed because it read as an alarm about something the
  user cannot act on directly.

The page is deliberately separate from Overview, and the reasons are in record
[0005](adr/0005-ledger-own-page-and-gate.md).

### Gate A1 to A2: the usefulness test

**Started:** September 25, 2026. **Decide by:** October 9, 2026.

**The capture path was verified before the clock started**, by signing in on sites that had not been
used during development. The handover appeared on Your Footprint with the right field type and site,
and the browsing drill-down resolved in both directions: a company listed the sites it was seen on,
and a site named the other data types it holds. That matters for reading the result, because a thin
ledger now means little browsing rather than a detector that never fired.

**The baseline on day one** was two handover sites and one tracker-bearing list of nine visited
sites. The "at least 3 forgotten holders" threshold needs real browsing volume to be meaningful: if
the two weeks pass with the ledger barely growing, that is an unanswered gate rather than a failed
one, and the honest move is to extend the clock rather than to judge it.

Use the ledger on real browsing for **two weeks**. All three must hold:

1. **Surprise.** It names at least **3** holders the user had genuinely forgotten, at least **1** of
   them a site visited only once.
2. **Return, unprompted.** The user opened the page on at least **6 of the 14 days** without being
   reminded.
3. **Nothing missing.** No holder the user knows about is absent from the list. A wrong list is
   worse than no list.

**Kill criterion.** If after two weeks the user cannot name a thing the page told them that they did
not already know, stop. Delete the page, keep the commit history, do not start A2.

The thresholds are agreed now so the decision is not made while invested. "At least one forgotten
holder" was the original wording and it was too loose: it would pass by noise.

Because the extension sends no telemetry, every threshold is self-reported. That is unavoidable for
a privacy product, and it is why the numbers are few and blunt.

**Outcome: kept, and A2 unblocked.** Decided on October 14, 2026, five days after the clock ran out.
The export of October 14, 2026 covers the window exactly (all 11 handovers were recorded between
September 30 and October 7), so the criteria can be scored from the record instead of remembered.
Running `buildExposureReport` over it, from the plaintext `crossSiteExposure`, `piiDetections`, and
`siteCache` that `exportAllData` in `src/lib/export.ts` writes while the vault is unlocked:

- **Criterion 1 fell short.** 5 sites hold the user's data, across 11 handovers. The ledger flags 1
site, `app.freewill.com`, on 2 flags (`email` and `password`), both for a single visit. The
threshold was 3 holders with at least 1 visited once, so the single-visit half passed and the count
did not. The site it named is a real finding: visited once, and holding an email and a password.
- **Criterion 2 was never observable.** Nothing counts opens of `/exposure` and no stored field
records them, so "6 of the 14 days" was memory only, and no verdict was reachable whatever the user
did.
- **Criterion 3 could not be judged as written.** Every one of the 5 holder domains is still in the
site cache and has a journal entry with dates, and neither cap was near its limit (5 domains held
against 500, 52 sites cached against 5000). As written it can never pass, because the ledger is
derived from records written while the extension runs, so a holder the user knew about from before
install is absent by construction.

**Why it is kept anyway.** The measurement was the point of the two weeks and it now exists, and the
page named a site that no other surface names. What failed was the test's observability, not the
page, and the kill criterion (does the page name something the user did not know) is answered by
that one site.

**The terms a future verdict uses.** The original three are replaced, so the next reading is
decidable:

1. A **holder** is a site, not a field type, so a site holding an email and a password counts once.
2. **Completeness** is scoped: no holder missing that the ledger could have recorded, with either
   cap named when it trims (`MAX_EXPOSURE_DOMAINS_PER_TYPE` in `src/lib/exposure.ts`, and the site
   cache cap enforced by `enforceSiteCacheCap` in `src/lib/site-cache.ts` from the worker's daily
   cleanup alarm).
3. **Criterion 1 is re-measured** from a fresh export at the next release, with the same command, and
   the result written here. If a month of real use names nothing new, the kill criterion stands.

The return-visit requirement is dropped rather than instrumented. It measured the user's curiosity,
and counting a dashboard being opened is a metric with no action behind it.

The second list is the weaker one on this record. Tracker companies come from `enrichedDetails` on
41 of the 52 cached sites, and 63 of their 238 tracker items carry no organisation name, so the
ranking under-counts. The display also stops at `MAX_WATCHERS` (25) while the record holds 32
organisations, so 7 are never shown. Neither figure casts doubt on the first list, which is the one
the three criteria are about.

## A2. Make it actionable

Unblocked on October 14, 2026, when the ledger was kept.

- **Trust. Shipped in v1.23.0.** Each holder row on `/exposure` carries an allow control that writes
  the same `settings.whitelist` the confirmation card and the settings screen write, shows the state
  on the row, and takes it back on a second click. The row reads the list the way the engine does, so
  an entry covering a subdomain is what removal takes out.
- **Memory in the PII gate. Shipped in v1.25.0.** The confirmation card now reads the ledger before
  the new entry and says whether this site already holds the field type, how many other sites do,
  and what else the site holds. **Keep warning me** stays the primary action and **Trust this site**
  is secondary. This is persuasion at the decision point, because it appears while the user is
  typing.
- **Weekly digest. Shipped in v1.25.0, context not persuasion.** An in-app toast, at most once a
  week, summarizes recent personal-info entries, low-scoring sites, and tracker companies. It reads
  records that already exist, creates no new activity record, and can be turned off in Settings,
  **Notifications**. It is informing rather than a decision-point warning, so it is not claimed as a
  behaviour change.
- **Account closing. Shipped in v1.32.0, entitlement.** Every row on `/exposure` offers `Close
  account`. When the site is covered by the bundled JustDeleteMe directory
  (`src/lib/deletion-directory.ts`), the dialog shows the directory's difficulty, English steps, and
  deletion or help page link, and opens a `mailto:` message when a deletion address is listed. Sites
  outside the directory still get the ready-made request (`src/lib/removal-request.ts`) and their
  privacy policy link when the site record has one. The dialog never prompts, and makes no claim
  that a site deleted anything.

**There is deliberately no delete action.** Record [0013](adr/0013-no-forget-action.md) settles it: a
site does not forget because the user clears a note on their own device, so deleting a record would
change nothing about the exposure while raising the score, which makes the number improvable by
bookkeeping instead of behaviour.

**One thing to be honest about in the design.** Trust is the only action here that reduces safety,
so it needs to be visible, listable, and one-click reversible. The shipped control states its effect
in one line on the page rather than leaving it implicit, and it deletes nothing: an allowed site
stays on the list of holders.

### Gate A2 to A3: the query box

Proceed only if the user hits a question the fixed lists **cannot** answer, and hits it repeatedly,
roughly weekly. "Which sites have my card?" when no card filter exists is a real gap. "A summary
card would look nice" is not. This gate opens the query box and nothing else.

**Status, October 14, 2026: the recurring questions are real, but they do not need a model.** The
two the user reports are "how can I improve my browsing?" and "am I too dependent on certain
websites?". Both are answerable from the deterministic record that already exists: visit
concentration from `visitCount` in `siteCache`, and who holds what from `crossSiteExposure`. A
question the arithmetic can answer does not clear a gate that exists to justify a model, so the gap
is in the ledger and not in the AI. Build the arithmetic first and re-ask afterwards.

### Gate A2 to summarization

Question evidence cannot open summarization, so it needs its own gate, in the same shape: the user
wants a plain-language read of the analysis or of the browsing log, and wants it repeatedly, roughly
weekly. Two conditions, both met:

- The local record is big enough to be worth summarizing, meaning at least 20 analysed sites or at
  least two weeks of browsing log.
- The user says they do not read it in its current form. There is no telemetry (record
  [0001](adr/0001-local-first.md)), so this comes from the user, exactly as it does for the query
  gate. "It would look nice" is not evidence.

**Status, October 14, 2026: the original evidence gate failed, then the user explicitly asked to
build summaries anyway.** This is a deliberate user-requested experiment, not a claim that the old
evidence changed. Keep it opt-in, fact-checked, and independent of scoring. The user asked to test
providers one at a time and confirm each before the next provider starts.

## A3. Optional local AI

Off by default, never a dependency of the core. The user explicitly requested the summary and policy
calibration experiments on October 14, 2026. Summaries target Chromium browsers: the bundled model
is the cross-browser provider, and Ollama is the first provider checkpoint. Do not add Chrome's
built-in model. The user will confirm each summary provider before the next one is built. Policy
ratings remain blocked from shipping until the calibration against known ToS;DR grades passes.

- **Query box.** Sits on Overview beside the score ring and the activity chart. Note that grid is
  currently two columns, so this needs a third column or its own row. The model routes the question
  to the deterministic data and the answer comes from storage, so it cannot invent facts.
- **Context summarization.** One setting, using the bundled WebGPU model for cross-Chromium coverage
  and the user's local Ollama model as an opt-in alternative. It summarizes the current site's
  analysis in the popup and side panel, and writes a short brief of the user's browsing record into
  Overview. Both read a bounded list of deterministic facts; no page text is scraped. Classification
  is Context: it restates facts and makes no claim on behaviour. Unsupported numbers, domains, or
  names cause the whole output to be discarded.
- **Policy report** is Track B, not here.

## A4. Privacy setup points

**Status, December 26, 2026: built for v1.40.1.** Record
[0019](adr/0019-one-time-setup-points.md) holds the decision. The card uses the grouped grid chosen
from the preview (`footprint-preview.html` tab C,
`src/components/traceguard/prototypes/footprint-points.tsx`).

- **Placement and shape.** A new card at the bottom of `/exposure`, below the Sites, Tracker
  companies, and Traffic card. It is a grouped grid of nine toggle tiles, in three labelled groups
  of three, not a list or table, because the page already has many lists. Each tile names one setup
  action, an example, and its points. Each group shows its own progress, and the header shows
  "x of 100 points" with a slim progress bar.
- **Fixed actions.** Content blocker 20, browser tracker limits 15, password manager 15, filtered
  DNS 10, third-party cookies off 10, email alias 10, masked card 10, close an old account 5, and
  private search engine 5. Total 100. The full table is in record 0019.
- **Honest marks.** TraceGuard has no `management` permission and cannot see tools or browser
  settings. Tiles say "Marked by you", undo on a second click, and never repeat, reset, or award
  points for browsing, grades, or time. No streaks, reminders, popups, or notifications.
- **Separate from scores.** Points do not change the Privacy Score, either site grade, rankings,
  or the PII gate. Marks live in `chrome.storage.local`, are included in Export, and clear with
  Clear data and Reset.
- **Classification.** Points and progress are Persuasion on a dashboard, not a decision-point
  change. Marks, undo, and local storage are Entitlement. The score-separation line is Context.
- **Built.** `PrivacySetupPointsCard` in `src/components/traceguard/privacy-setup-points.tsx`
  renders at the bottom of `src/components/traceguard/pages/exposure.tsx`. Marks live in
  `chrome.storage.local` under `setupPointMarks`, are included in Export, and clear with Clear data
  and Reset Privacy Score. Locale translations wait for release preparation.

---

# Track B: Policy rating for unrated sites

Fixes a defect that exists today: when ToS;DR has no rating, the policy detector is excluded and
its weight is redistributed, which inflates the WSS for unrated sites. This applies only to score
50, a policy that exists but has no ToS;DR rating. A site with no policy link scores 25 at full
weight and is not neutral; record [0018](adr/0018-missing-policy-red-flag.md) settles that
distinction. Record [0006](adr/0006-asymmetric-policy-ratings.md) governs what a generated rating
may and may not do.

## Gate B: measure before building

Nothing here starts until all three are answered from real data.

1. **Coverage.** What fraction of the sites the user actually visits have no ToS;DR rating? This is
   computable now from `siteCache` against the bundled ToS;DR data. If it is 10 percent this is a
   small feature. If it is 60 percent it is a real one. Two details decide whether the number is
   honest, and both are easy to get backwards:
   - **A rating is a `grade`, not an entry.** The bundled index holds 14,389 domains, but only 5,002
     carry a grade (A 68, B 318, C 1,625, D 1,875, E 1,116). The other 9,387 carry ToS;DR's
     placeholder score of 50 with `grade` undefined, which is not a rating. A check written as "is
     the domain in the index" reports near total coverage and answers the question backwards.
   - **The join must normalise the same way the runtime does.** `siteCache` is keyed by full hostname
     (`new URL(message.url).hostname` in `src/background/index.ts`), while the rating lookup is an
     exact key match on the main domain (`extractMainDomain` in `src/background/tosdr-api.ts`, used by
     `getTosDRRecord`). Without that step every `www.` and `mail.` subdomain reads as unrated and the
     gap is badly overstated.
2. **Impact.** For those sites, how much does the excluded policy weight inflate the WSS? The weight
   is known, so this is arithmetic, and the bound does not need the user's data. Excluding policy
   rescales the other five detectors by 1 / 0.9, so the reported score becomes their average `A`,
   while including a real policy score `p` would give `0.9A + 0.1p`. The inflation is therefore
   `0.1 x (A - p)`:
   - Zero when the other five average 50, whatever the policy says.
   - At most 10 points, and only when the other five average 100 and the true policy score is 0.
   - Realistically 0 to 6. A site whose other signals average 80 is over-credited by 6 points if its
     real policy score is 20, by 0 if the policy is genuinely neutral, and under-credited by 2 if the
     policy is excellent (100).
   So the defect is bounded and modest, which is itself an input to how much Track B is worth.
   `explainWSS` in `src/lib/scoring.ts` is the reference for these weights.
3. **Calibration, and this decides it.** Run the candidate model against sites that **do** have
   ToS;DR grades and measure agreement. If it disagrees with human raters where the truth is known,
   it must not ship, whatever Track A does.

**Status, October 14, 2026: items 1 and 2 are answered from a real export; item 3 is not.**

- **Coverage.** 52 sites and 372 visits. 61.5 percent of sites and 69.1 percent of visits carry a
  real grade. 13.5 percent of sites (3.2 percent of visits) are catalogued without a grade, and 25
  percent of sites (27.7 percent of visits) are absent from ToS;DR entirely. The gap is 38.5 percent
  of sites and 30.9 percent of visits, which lands between the two thresholds above rather than at
  either end.
- **The normalisation warning is not theoretical.** Joining on the raw `siteCache` hostname would
  have called 46 of the 52 sites absent instead of 13, overstating the gap by more than three times.
- **Impact.** 17 of the 52 sites sit in the policy-fallback state, and their mean WSS is 87.8, which
  is the worst case for this defect: excluding a neutral detector lifts a score most when the other
  signals are strong. Against the mean policy score among the export's rated sites (37), the
  over-credit is 5.1 points.
- **What that adds up to.** About 5 points on about a third of visits. That is a real defect and a
  modest one, so item 3 is now the deciding question rather than a formality, and the cheaper route
  below deserves to be tested before any model is built.

A cheaper option to test first: many sites reuse policy templates (Termly, Iubenda and similar), so
template clustering may cover the long tail deterministically, with no model at all.

## B1. Local policy rating

The user's own local model only, reached over an optional localhost host permission requested only
when the feature is enabled. The scrape happens in the content script while the user is on the policy
page, so the page never talks to the local server. The inference call itself is made from an
extension context (the service worker, or a dedicated offscreen document), which does need the
optional host permission and the matching `connect-src` entry named in the prerequisites. Only the
policy text is sent, never the footprint ledger or logs. Providers are set by record
[0016](adr/0016-bundled-summarization-model.md): the user's local model only, never the bundled
summary model, and it stays blocked on Gate B.

- Cache by a **normalised content hash** (strip dates, whitespace, navigation), not by domain, so
  one analysis covers every site sharing a policy. Re-analyse on change using a similarity
  threshold, not exact equality, or policies with dynamic dates cause re-analysis storms.
- Run inference off the critical path and show the analysis **age**. A bare grade implies it is
  current.
- Show the clauses the rating was based on, with a link to the source text.
- Record which model and prompt version produced each rating so results can be invalidated.
- **Asymmetric by design:** may lower a score or stay neutral, never raise one, and never mark a
  site safe for the PII gate.

**Estimate:** A3 two to three weeks, most of it the bundled runtime, the download flow and the
offscreen document. B1 several weeks, between chunking long policies, hash and diff logic, output
validation, and two failure modes per provider.

---

# Track C: Domain registration data

**Status, December 26, 2026: built for v1.40.1.** Records
[0020](adr/0020-rdap-domain-lookup.md) and [0021](adr/0021-domain-age-safety-factor.md) hold the
decisions. The preview is `footprint-preview.html` tab D
(`src/components/traceguard/prototypes/site-registration.tsx`).

The user asked for a site's age and ownership as a trust data point, checked automatically when a
site loads. Track C adds public domain registration facts to site details and lets a confirmed
young domain lower the "Safe from scams" grade. It does not touch "Respects your data", the
combined WSS, Privacy Score, or the PII gate.

- **Lookup.** One setting, off by default, "Look up domain age when I visit a site". When on, the
  background worker asks the domain's registry over RDAP through TLS for the registrable domain.
  Only the domain is sent. A generated IANA bootstrap map ships with the extension, so there is no
  separate map request. `.kg` and `.mg` have HTTP-only registries and read "Not available".
- **Cache.** `domainRegistrationCache` in `chrome.storage.local` stores `found`, `unavailable`, and
  `error` results with a 30-day retention for answers, 24-hour retry for errors, and a 2,000-domain
  cap. It is included in Export and removed by Clear data. Turning the setting off stops new
  requests.
- **Facts shown.** The Reputation section in site details gets a "Domain registration" block with
  Registered date and age, Registrar, and the age factor line. Owner details are usually redacted
  and are not shown. "Not available" covers unsupported endings and failed lookups.
- **Scoring.** Age bands: under 30 days 20, under 6 months 50, under 12 months 75, a year or older
  100. Age counts 15% only when it is lower than the reputation-plus-forms score, so it can lower
  Safe from scams by at most 12 points and never raise it. Unknown age leaves the grade unchanged.
  The full table and formula are in record 0021.
- **Disclosure.** `PRIVACY.md`, `PRIVACY_AND_PERMISSIONS.md`, and `README.md` name the new request
  and its default-off setting; the store listing gets the same note at release.
- **Not included.** Port 43 WHOIS, registrar scraping, owner or contact lookup, expiry reminders,
  a grade bonus for old domains, and any change to the combined WSS.

**Built:** `src/background/rdap.ts`, `src/background/domain-registration.ts`, the generated
`src/assets/rdap-bootstrap.json` (IANA registry bases plus ICANN public suffix rules, built by
`scripts/build-rdap-bootstrap.js` and refreshed at release), scoring in `src/lib/scoring.ts`, and
the inline row in `src/components/traceguard/domain-registration-details.tsx`, shown in both the
dashboard panel and the side panel. Tests cover parsing, cache TTLs and cap, backoff, no-request
cases, suffix edge cases, the age bands and caps, and the site details wording.

---

# Later, annotated but not scheduled

- **UPS as a derived status score.** Shipped. The model is a function of the record: each
  handover costs its field sensitivity multiplied by how risky the site is now, and visits
  contribute nothing, because which sites appear in someone's browsing is mostly not their
  choice. `scoreUps` in `src/lib/ups.ts` derives it; the visit penalty, safe-site recovery, and
  streak bonus are removed. Time alone does not change it. There is no reward loop and none is planned, because no honest repeatable action exists to
  reward: record [0013](adr/0013-no-forget-action.md) rules out deleting records, and rewarding visit
  outcomes is farmable, which record [0010](adr/0010-behaviour-change-as-the-goal.md) already says.
  The behaviour lever is the PII gate, in A2.
- **Promote `/exposure` to the landing page**, once it has proven useful, with the current-site
  summary on top.
- **Sharing analyses**, if ever wanted: contribute to ToS;DR through its reviewed process, or export
  a file the user shares manually. Not P2P.

---

# Explicitly not doing

- **P2P or decentralized contribution.** Contradicts the local-first claim, leaks browsing interest
  through domain metadata, and is an attack path: a contributed fake good grade inflates a score,
  which can make the PII gate exempt a phishing site. Full reasoning in
  record [0007](adr/0007-no-p2p.md).
- **Gemini Nano for policy rating.** Too weak for rubric-based legal classification that feeds a
  score.
- **Cloud AI.** Sending the visited site to a provider is a category error for a footprint
  assistant.
- **A forget action.** A site does not forget because the user deletes a local note, so the delete
  would change nothing about the exposure while raising the score. That makes the number improvable
  by bookkeeping, and it erases the evidence the PII gate warning depends on. Full reasoning in
  record [0013](adr/0013-no-forget-action.md).
- **A streak, or any reward loop over local bookkeeping.** The Safe Browsing Streak card was removed
  in v1.10.0 because it counted consecutive visits to well-scoring sites, which is circumstance
  rather than a choice. Its replacement was to have been a streak over records the user had cleared,
  and record [0013](adr/0013-no-forget-action.md) removes that action. Nothing is built until an
  honest repeatable action exists to count. Record [0019](adr/0019-one-time-setup-points.md)
  permits a fixed, one-time, self-reported setup checklist with no loop and no effect on scores;
  that is not a repeatable action.

---

# Recently closed

Defects that earlier drafts of this file listed as open. Kept only so a reader who remembers them as
open can see when they were fixed; drop the detail when it stops mattering.

- **The `blocked` field naming** (v1.10.4). Nothing in the dashboard credits TraceGuard with blocking
  any more. Chrome reporting `net::ERR_BLOCKED_BY_CLIENT` means the browser or another extension did
  it, so the field is `blockedByBrowser`, the label reads "Stopped by browser", and the network
  summary names the actor. Legacy cached values still render.
- **The tracker category cast** (v1.10.5). All 11 Disconnect categories are mapped, anything
  unrecognised becomes `unknown` instead of leaking a raw database string into the UI type, and the
  `as` cast is gone.
- **Organisation name precedence** (v1.10.5). Disconnect's curated `entityName` now wins over
  DuckDuckGo's inconsistent `owner`. Changes stored data, so it affects future analyses only.
- **Cap on `crossSiteExposure`** (v1.10.6). Bounded at 500 domains per data type, trimmed on both
  write paths and logged when it trims.

---

# Open caveats

- **Tracker companies on your sites** depends on `enrichedDetails` tracker `organization` being
  populated, so early numbers will be thin for sites analysed before that field existed.
- **`piiDetections` is capped at 100**, so long-run history for the ledger comes from
  `crossSiteExposure`.
- **The ledger is empty on install.** Nothing appears until the user types into a sensitive field
  somewhere, so the page needs an honest empty state rather than looking broken.
- **An entry means typing, not sending.** The detector fires on the first character typed into a
  sensitive field (`pii-detector.ts:122`), before the form is submitted, and the record is now
  written before the confirmation card is answered. Abandoned forms are therefore recorded as if the
  site had received the data, which is the safe direction to be wrong in, but it is not evidence
  that anything was sent.
