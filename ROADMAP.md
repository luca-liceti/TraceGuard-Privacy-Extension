# TraceGuard Roadmap

**Updated:** December 14, 2026
**Branch:** `dev`, the integration branch. Releases are cut from `main` by tagging, so `dev` runs
ahead of `main` between releases.

**Release cadence:** one patch release per month when a fix exists, and the automated
data-refresh workflows run every week. No release is cut for an empty changelog.

**Admission rule:** new roadmap work needs a named behaviour, a gate, and a kill criterion before it
is added. Work that cannot name all three is not a roadmap item.

This file says what is being built next, in what order, and what would make us stop. It is not the
description of the system: that is [ARCHITECTURE.md](ARCHITECTURE.md), and the reasoning
behind settled decisions is in [adr/](adr/README.md).

Two independent tracks. They share only plumbing, and neither gates the other.

| Track | Subject | Gate |
|---|---|---|
| **A** | The footprint assistant | Does it tell the user something they did not know? |
| **B** | Policy rating for unrated sites | Does it agree with human ratings where truth is known? |

They are separate because they answer different questions. Track A is about behaviour: does knowing
your footprint change what you do. Track B is about correctness: ToS;DR does not cover most sites,
and unrated sites currently score higher than they should. A useful ledger says nothing about
whether a rating model is accurate, and an accurate model says nothing about whether anyone reads a
ledger.

---

# Prerequisites before any on-device AI

**Freeze:** no new detector, page, language, or model until v2.0.0 is tagged. Fixes and the weekly
data refresh are allowed.

Both tracks use the user's own Ollama server. No model is bundled or downloaded by the extension.

- **One provider: local Ollama at `http://localhost:11434`.** It is optional and off by default.
  The policy report runs only on a policy-capable model the user installs. The extension sends only
  the facts listed in `PRIVACY.md`, never page text outside an enabled policy report.
- **No bundled WebGPU model.** Record [0019](adr/0019-no-bundled-model.md) supersedes
  [0016](adr/0016-bundled-summarization-model.md). The proposed 437 MB `Qwen3.5-0.8B` download was
  never built, a 0.8B model is weaker than the Ollama model that already works, and the download
  would add a large artifact and a second runtime for no measured gain.
- **No Chrome-only built-in provider.** Chrome's model is not a Chromium-wide feature, so it cannot
  meet the cross-Chromium requirement.
- **Manifest and CSP.** The manifest allows HTTPS for policy pages and HTTP only for
  `localhost:11434`. No `wasm-unsafe-eval` or model-weight host is needed.
- **Server-side setup belongs to the user.** Ollama must allow the installed extension origin in
  `OLLAMA_ORIGINS`.
- **Disclosure moves with the provider.** `PRIVACY.md` and
  `traceguard-extension/PRIVACY_AND_PERMISSIONS.md` describe the Ollama request and its data.
- **Classification.** Summaries and the policy report are Context. They restate facts or estimate a
  policy; they do not change a score. A future score-affecting rating must pass Gate B first.
- **Query box is cut.** The two user questions are answered by filters over `visitCount` and
  `crossSiteExposure`, so no model-backed query box is planned.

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
   **Pending user data as of December 14, 2026.** The re-measure needs a fresh export from the
   user's browser; no number is recorded here until that export exists.

The return-visit requirement is dropped rather than instrumented. It measured the user's curiosity,
and counting a dashboard being opened is a metric with no action behind it.

The second list is the weaker one on this record. Tracker companies come from `enrichedDetails` on
41 of the 52 cached sites, and 63 of their 238 tracker items carry no organisation name, so the
ranking under-counts. The display also stops at `MAX_WATCHERS` (25) while the record holds 32
organisations, so 7 are never shown. Neither figure casts doubt on the first list, which is the one
the three criteria are about.

## A2. Make it actionable

Unblocked on October 14, 2026, when the ledger was kept.

- **Trust. Shipped in v1.23.0.** Each holder card on `/exposure` carries an allow control that writes
  the same `settings.whitelist` the confirmation card and the settings screen write, shows the state
  on the card, and takes it back on a second click. The card reads the list the way the engine does, so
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

**There is deliberately no delete action.** Record [0013](adr/0013-no-forget-action.md) settles it: a
site does not forget because the user clears a note on their own device, so deleting a record would
change nothing about the exposure while raising the score, which makes the number improvable by
bookkeeping instead of behaviour.

**One thing to be honest about in the design.** Trust is the only action here that reduces safety,
so it needs to be visible, listable, and one-click reversible. The shipped control states its effect
in one line on the page rather than leaving it implicit, and it deletes nothing: an allowed site
stays on the list of holders.

### Gate A2 to A3: the query box, cut

**Closed October 14, 2026. The query box is cut.** The two recurring questions are "how can I
improve my browsing?" and "am I too dependent on certain websites?". Both are answerable from the
deterministic record: visit concentration from `visitCount` in `siteCache`, and who holds what from
`crossSiteExposure`. A model-backed query box would add a runtime and a failure mode without
answering a question the arithmetic cannot. No query box is planned.

### Gate A2 to summarization

Question evidence cannot open summarization, so it needs its own gate, in the same shape: the user
wants a plain-language read of the analysis or of the browsing log, and wants it repeatedly, roughly
weekly. Two conditions, both met:

- The local record is big enough to be worth summarizing, meaning at least 20 analysed sites or at
  least two weeks of browsing log.
- The user says they do not read it in its current form. There is no telemetry (record
  [0001](adr/0001-local-first.md)), so this comes from the user, exactly as it does for the query
  gate. "It would look nice" is not evidence.

**Status: closed by explicit user request.** The original evidence gate failed, then the user asked
to build summaries anyway on October 14, 2026. Keep them opt-in, fact-checked, and independent of
scoring. This is a deliberate experiment, not a claim that the old evidence changed.

## A3. Optional local AI, Ollama only

Off by default, never a dependency of the core. The only provider is the user's Ollama server; no
model is bundled. Policy ratings remain blocked from changing a score until Gate B calibration
passes.

- **Context summarization. Shipped.** One setting uses the local Ollama model to summarize the
  current site's analysis in the popup and side panel, and writes a short brief of the browsing
  record into Overview. It reads a bounded list of deterministic facts; no page text is scraped.
  Classification is Context. Unsupported numbers, domains, or names discard the whole output. The
  prompt asks for under 45 words, and a summary over 60 words is rejected and retried once.
- **Policy report** is Track B, not here.
- **Query box is cut.** See the closed gate above.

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

**Status: items 1 and 2 are answered from a real export; item 3 is not. Gate B is closed for the
shipped provisional report because that report never changes a score or the PII gate. A future
score-affecting rating still needs item 3 before it ships.**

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
policy text is sent, never the footprint ledger or logs. Provider rules are in record
[0019](adr/0019-no-bundled-model.md): the user's local model only, never a bundled model. The
provisional report does not change a score and does not clear Gate B for a score-affecting rating.

- Cache by a **normalised content hash** (strip dates, whitespace, navigation), not by domain, so
  one analysis covers every site sharing a policy. Re-analyse on change using a similarity
  threshold, not exact equality, or policies with dynamic dates cause re-analysis storms.
- Run inference off the critical path and show the analysis **age**. A bare grade implies it is
  current.
- Show the clauses the rating was based on, with a link to the source text.
- Record which model and prompt version produced each rating so results can be invalidated.
- **Asymmetric by design:** may lower a score or stay neutral, never raise one, and never mark a
  site safe for the PII gate.

**Estimate:** B1 several weeks, between chunking long policies, hash and diff logic, output
validation, and two failure modes per provider. The shipped report already covers the local only
path; a score-affecting release still needs Gate B calibration.

---

# Later, annotated but not scheduled

- **UPS as a derived status score.** Shipped. The model is a function of the record: each
  handover costs its field sensitivity multiplied by how risky the site was, decayed by age, and
  visits contribute nothing, because which sites appear in someone's browsing is mostly not their
  choice. `scoreUps` in `src/lib/ups.ts` derives it; the visit penalty, safe-site recovery, and
  streak bonus are removed. There is no reward loop and none is planned, because no honest repeatable action exists to
  reward: record [0013](adr/0013-no-forget-action.md) rules out deleting records, and rewarding visit
  outcomes is farmable, which record [0010](adr/0010-behaviour-change-as-the-goal.md) already says.
  The behaviour lever is the PII gate, in A2.
- **Promote `/exposure` to the landing page.** Cut on December 14, 2026. The page is reachable from
  the sidebar and the weekly digest; moving it would bury the current-site score with no measured
  gain.
- **Sharing analyses.** Cut on December 14, 2026. Export already lets a user share a file manually.
  There is no contribution flow and none is planned.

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
  honest repeatable action exists to count.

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
