# Architecture

How TraceGuard is put together, and why. Decisions and their reasoning live in
[`adr/`](adr/README.md); this file describes the system as it exists.

## What it is

A Manifest V3 Chrome extension that scores the privacy practices of every site a user visits and
tracks the user's own footprint over time. Core analysis and storage run on the device, with no
backend, account, or telemetry. Optional network features can contact ToS;DR, public RDAP
registries, Ollama on the same device, threat-feed hosts, and policy-page hosts, as described in
`PRIVACY.md`. Two scores are produced:

- **Website Safety Score (WSS)**, 0 to 100, per site, per analysis. Site cards show split safety and data grades; the combined score stays in detector details.
- **User Privacy Score (UPS)**, 0 to 100, derived from the user's handovers rather than browsing. Time alone does not change it; new handovers or closure marks do.

Code lives in `traceguard-extension/`. Build output is `traceguard-extension/dist/`, which is what
Chrome loads.

## Runtime contexts

Five contexts, defined by `manifest.json`. They do not share memory, so anything they share goes
through `chrome.storage`.

| Context | Entry point | Responsibility |
|---|---|---|
| Background service worker | `src/background/index.ts` | The only writer of authoritative state. Holds the vault key. Runs enrichment, scoring, migrations, retention, alarms, and the threat-feed refresh. Page analysis is extracted to `src/background/handlers/page-analysis.ts`; the worker injects the vault key, notification, and per-domain score helpers. |
| Content script | `src/content/index.ts` | Runs on every page (`*://*/*`, `document_idle`). Runs the page detectors, extracts candidates, shows the in-page PII confirmation card, and relays diagnostics to the worker. |
| Popup | `src/popup/index.html` | The toolbar popup: current-site summary. |
| Side panel | `src/sidepanel/index.html` | The persistent panel: current-site detail while switching tabs. |
| Dashboard | `src/dashboard/index.html` | The React app with routes: Overview, Rankings and Stats, Footprint. |

The extension requests `storage`, `unlimitedStorage`, `sidePanel`, `tabs`, `notifications`,
`alarms`, `downloads`, and `webRequest`, plus host permission `*://*/*`. The manifest's
`connect-src` permits HTTP(S) requests to arbitrary hosts for policy pages; remote scripts remain
blocked. `webRequest` is used in its observational form only: the extension monitors network
activity and never blocks anything. Stored request records are keyed opaquely; the full URL is held
only in memory while the page is open and is not persisted. See record
[0002](adr/0002-no-cookies-permission.md) for why `cookies` is deliberately absent.

## How a page is analyzed

1. **Content script.** On load, `src/content/` runs the detectors in `src/content/detectors/`
   (`tracking`, `cookie`, `input`, `policy`, `fingerprinting`) plus the in-page header scan. It
   reads structure, never field values.
2. **Message to the worker.** Results are sent to the background worker, which owns the scoring
   because it holds the vault key (`PII_DETECTED` for form interaction, analysis payloads for the
   rest).
3. **Enrichment.** Worker services in `src/background/services/` turn raw observations into named
   entities: `reputation`, `tracker-enricher` (DuckDuckGo Tracker Radar and Disconnect), `cookie-enricher`,
   `header-analyzer`, and `database-loader`, which loads the bundled databases.
4. **Scoring.** `explainWSS` in `src/lib/scoring.ts` combines detector results with the weights below
   and returns both the score and the arithmetic behind it. `calculateWSS` wraps it so a score and
   its audit trail cannot disagree.
5. **Write.** The worker writes the current domain's site cache shard, `detectorLogs`,
   `scoreHistory`, `crossSiteExposure`, and `piiDetections`, encrypting them with the vault key.
6. **Read.** UI code reads through the hooks in `src/lib/useStorage.ts`, which decrypt the shards
   they need and subscribe to `chrome.storage.onChanged`.

The PII confirmation card reads prior exposure before the new handover is recorded, so its
context describes what the ledger already knew. The weekly digest is an in-app toast, a
notification entry, and a section at the top of Your Footprint, not a system notification. It is
built only when its local seven-day timestamp is due, and the section recomputes the same
seven-day window from the stores above.

## Storage model

Everything is in `chrome.storage.local` except the two vault keys, which live in
`chrome.storage.session` so they are gone when the browser closes.

| Key | Holds | Encrypted |
|---|---|---|
| `settings` | Theme, notification preferences, whitelist and blacklist | No |
| `state` | UPS, sites analyzed, PII event count | No |
| `siteCache:v1:00` to `siteCache:v1:63` | Per-domain analysis split into 64 encrypted shards: WSS, detector details, enriched trackers, cookies, headers. A navigation writes one shard. Legacy `siteCache` is migrated once | Yes |
| `detectorLogs` | Per-detector results over time, capped | Yes |
| `scoreHistory` | UPS changes over time | Yes |
| `piiDetections` | Field-type interaction events (capped at 100) | Yes |
| `crossSiteExposure` | Field type to domains: which sites know an email, card, and so on | Yes |
| `notifications` | Alerts shown to the user | Yes |
| `logs` | General log entries | Varies |
| `tosdr_cache` | Optional ToS;DR lookup results, domain to grade. Plaintext by design, it holds no page data | No |
| `domainRegistrationCache` | Optional RDAP lookup answers keyed by registrable domain: status, registration date, registrar, check time. Answers are reused for 30 days and errors retry after 24 hours. Plaintext by design, it holds no page data | No |
| `setupPointMarks` | Self-reported Privacy setup steps marked done on Your Footprint. Plaintext, included in Export, cleared by Clear data and Reset | No |
| `weeklyDigestAt` | When the in-app weekly digest was last shown. A timestamp only; the digest itself is built on demand from the stores above | No |

Session keys: `cryptoKeyHex` (the vault key) and `bufferKeyHex` (the buffer key below). Session
storage keeps its default trusted-context access level, so a content script cannot read the master
key. Do not widen it with `chrome.storage.session.setAccessLevel`.

## The vault and the buffer

Sensitive stores are encrypted with AES-256-GCM under a key derived from a master password the user
creates.

- While the vault is unlocked, `cryptoKeyHex` is in session storage and the worker encrypts writes.
- While it is locked, writes cannot be encrypted with the vault key, so activity is buffered in
  `chrome.storage.session`, in memory and never on disk, under a separate `bufferKeyHex`.
- `flushBufferedTelemetry` merges the buffer back into the encrypted stores on unlock.

**Consequence worth knowing:** because the buffer is merged in, deleting a record from an encrypted
store is not permanent unless the matching buffer entry is removed in the same operation. Nothing
deletes records today, and record [0013](adr/0013-no-forget-action.md) says why, so this matters only
if a delete action is ever reconsidered.

## Scoring

### Site grades

Each site gets two separate grades from 0 to 100, shown on site cards and in the side panel; they
are never averaged. **Safe from scams** uses reputation (60%) and sensitive form fields (40%).
When domain age is known, a domain younger than a year can lower it by at most 12 points through
`calculateDomainAgeScore`: 20 under 30 days, 50 under 6 months, 75 under a year, and 100 at a year
or older. Unknown age stays neutral and a domain a year or older adds no points. A site with a
password, card, or SSN form and no rated privacy policy cannot score above 49, and a page served
over plain HTTP also caps at 49. **Respects your data** uses tracking (35%), cookies (20%),
fingerprinting (20%), and privacy policy (25%). A site with no privacy policy cannot score above
49, and an unrated policy is left out while the other weights are rescaled.

### Website Safety Score

Weights, from `src/lib/scoring.ts`:

| Detector | Weight |
|---|---|
| Reputation | 0.25 |
| Tracking | 0.25 |
| Cookies | 0.15 |
| Fingerprinting | 0.15 |
| Input fields | 0.10 |
| Policy | 0.10 |

When the policy detector has no rating (ToS;DR does not cover the site), policy is a fallback. Its
weight is set to zero and the remaining weights are scaled up so the total stays at 1. This is
documented here because it is the mechanism by which unrated sites score higher than they should,
which record [0006](adr/0006-asymmetric-policy-ratings.md) exists to address.

Two facts that are not detector scores cap the total in `explainWSS`. A page served over plain HTTP
caps at 49, because credentials entered there are readable in transit. A page with no privacy policy
at all caps at 79, because its 10% weight only costs 2.5 points and the weighted total would
otherwise rate a fresh phishing page **Excellent**. A cap only lowers a score; it never raises one,
and both caps appear in the `page_analysis_complete` audit trail.

### User Privacy Score

The score is derived, not accumulated. `scoreUps` and `buildHandovers` in `src/lib/ups.ts` read the
handover record (`crossSiteExposure` plus the `piiDetections` journal), price each open handover by
field sensitivity and current site grades, and turn the open cost into a score with a shrinking
scale: `100 * UPS_MIDPOINT / (UPS_MIDPOINT + openCost)`. Visits contribute nothing, so which sites
appear in someone's browsing cannot move the number. The worker recomputes it in `deriveUps` on
every path that changes the record.

- **Handover cost:** `handoverBaseWeight` is `basePenalty * (1 + (100 - weakestGrade) / 100)`, so
  a handover on a flawless site costs nothing and one on the worst site costs double. Base
  penalties: SSN 10, card 9, password 8, phone 5, email 4, address 3, security code 3, OTP 3,
  username 2, name 1. The allow list can raise only the safety side.
- **Exemption:** `evaluatePIIEntry` in `src/lib/pii.ts` (threshold `SAFE_WSS_THRESHOLD`, 70) marks
  expected use exempt, so it is recorded but costs nothing. Exemptions are earned by evidence of
  legitimacy: the allow list, a government TLD, a curated or trusted domain, or a demonstrably safe
  site. A blacklisted site overrides every exemption.
- **No decay:** Time changes nothing. Data does not become safer because it is old. A handover
  stays priced until a closure mark removes it.

The score can only rise when a closure mark removes a handover. Nothing deletes a handover, so it
cannot be improved by editing the record. See `adr/0013-no-forget-action.md`.

## Databases and feeds

All bundled at build time, so analysis works offline:

| Source | Used for |
|---|---|
| DuckDuckGo Tracker Radar | Tracker detection, prevalence, fingerprinting flags, and a category fallback |
| Disconnect | Canonical entity names per domain, preferred over Radar's `owner`, and the category vocabulary |
| EasyPrivacy | Additional tracker matching |
| ToS;DR | Policy grades for covered services |
| OpenPhish, phishunt | Phishing and malware domains |

The blocklist is refreshed between releases as a signed `phishlist.signed.json`, verified with
Ed25519 against an embedded public key, accepted only when it is newer than what is stored, and
falling back to the bundled snapshot on any failure. See the README for the key-management commands.

The bundled list is loaded by `ensureBlacklistLoaded` on the first reputation check, as well as at
install and browser startup. The lazy load is required: Chrome stops an idle Manifest V3 worker and
wakes it for a navigation without firing `onInstalled` or `onStartup`, so relying on those events
alone left the list empty and every site reading **Clean**.

## Diagnostics

`src/lib/diagnostics.ts` is the only failure-reporting path. `captureError` records a genuine fault
to the 100-entry error log in `chrome.storage.local`, which is cleared when the browser starts.
`logEvent` records a transient or expected condition to the session log. The Diagnostics toggle in
Settings > About, off by default, makes verbose events persist to `chrome.storage.session` and shows
the error list; session events are wiped when the browser closes and are never written to disk.

Content scripts cannot write session storage because that would expose the vault key, so they batch
events and relay them with `DIAGNOSTIC_EVENTS`; the worker is the only writer.

## Known limitations

These are properties of the design, not bugs to be fixed quietly:

- **Values are never seen.** The extension knows a password field was used, never a password. It
  cannot detect password reuse or what a site did with data afterwards. See record
  [0003](adr/0003-pii-field-types-only.md).
- **Typing is not sending.** A footprint entry means the user started typing, on the first
  keystroke. An abandoned form looks identical to a submitted one.
- **No blocking.** TraceGuard observes. A request recorded as stopped was stopped by the browser or
  by another extension, not by this one. The field is named `blockedByBrowser` so the dashboard
  cannot imply otherwise, and the network summary names the actor.
- **Cookie coverage is partial.** Cookie details combine `Set-Cookie` headers with page-visible
  `document.cookie` names, so HttpOnly cookies set before install can be missed.
- **ToS;DR coverage is thin** relative to the number of sites in existence, and the fallback
  redistribution inflates unrated sites.
- **`crossSiteExposure` is capped, so old domains drop off.** It holds at most 500 domains per data
  type, trimming the oldest and logging when it does. The footprint ledger reads it, so a domain you
  visited long ago can age out of the record even though the site still holds your data.
- **The ledger is empty on install** until the user types into a sensitive field somewhere.
- **A brand-new domain is not on any blocklist yet.** Reputation only matches known malicious
domains, so a fresh phishing site scores 100 for reputation. Expected-use exemptions therefore
require a ToS;DR-rated policy: without one, the personal-data confirmation card is shown instead of
exempting the entry.
