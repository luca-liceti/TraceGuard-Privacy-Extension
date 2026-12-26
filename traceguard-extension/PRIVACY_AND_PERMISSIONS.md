# Chromium extension permissions justification

The **Privacy practices** tab asks for a separate one-line justification for every permission in the
manifest. The **Form text** under each heading is the exact string to paste into that field. The
prose after it is background for us, not for the form: it names the code that needs the permission
so the justification can be checked rather than taken on trust.

The single-purpose statement, the remote-code answer and the data-usage answers are in
`docs/store-listing/data-usage-questionnaire.md`. The user-facing policy is [PRIVACY.md](../PRIVACY.md),
which is the single source for what is stored, what leaves the device, and how data is deleted. This
file states only why each permission is needed, so the justifications and the policy cannot drift
apart.

## `storage`

**Form text:**

> Persist the user's settings, the last weekly digest timestamp, privacy-score history, cached per-site scores, and notifications locally on-device (chrome.storage.local/session). Sensitive history is encrypted.

**Why it is needed:** Core analysis runs on the user's local device with no backend. `storage`
persists the local activity journal, privacy-score history, cached domain scores, and user settings,
including the last weekly digest timestamp. The session area holds the vault key and the
locked-vault buffer, both of which are memory only and are gone when the browser closes.

## `unlimitedStorage`

**Form text:**

> Store the long-term activity journal on-device: the per-site analysis cache, detector logs, score history, notifications, and the cross-site map of which sites hold which kind of data, all encrypted. Enriched per-site details are large enough that a heavy user can exceed Chrome's default 10 MB local-storage quota.

**Why it is needed:** `storage.local` is bounded at 10 MB by default, and the encrypted journal grows
with every analysed site for as long as the extension stays installed. Per-site enriched details
(cookies, trackers, network requests) are the bulk of it, and a heavy user can legitimately pass the
limit. Removing the cap is what keeps a long-term journal from being truncated.

Do not repeat the older claim that this permission is for the bundled databases. Tracker Radar,
Disconnect, EasyPrivacy, ToS;DR and the phishing blocklist are packaged files loaded into memory by
`src/background/services/database-loader.ts`, which writes nothing to `chrome.storage`, so they
never count against the storage quota.

## `sidePanel`

**Form text:**

> Open TraceGuard's dashboard in the browser side panel so users can monitor their privacy score and per-site analytics persistently while switching tabs.

**Why it is needed:** TraceGuard provides an always-available side-panel view, which is the display
mode where the current site's score follows the user as they switch tabs.

## `tabs`

**Form text:**

> Read the active tab's URL to know which site to score, and follow tab switches so the badge and the side panel track the site the user is on.

**Why it is needed:** The worker reads `tab.url` in the `onActivated` and `onUpdated` handlers to
resolve the domain being scored, and uses those events to update the badge and the side panel
context for the newly active tab. This is the permission behind Chrome's "Read your browsing history"
warning, so the form text should say plainly that the tab URL is read. The broad website host permission already includes localhost, so Local AI summaries request no additional permission.

When Local Policy Reports is enabled, viewing an unrated site in the popup or side panel starts a
report automatically if there is no saved report and a capable local Ollama model is loaded. The extension worker fetches up to four candidate policy pages without cookies or site
credentials, then extracts static HTML without running page scripts. This uses the existing broad
host permission and does not need a new permission; each policy host receives an ordinary request
and can observe network metadata, including the user's IP address. If no fetched page has readable
text, one inactive tab may open as a fallback so the browser can render JavaScript-built text. That
fallback uses the browser's normal session and may send applicable cookies; it may briefly appear in
the tab strip or history, and is closed after reading. Policy text and its page address go only to the
user's Ollama server on this device.

## `notifications`

**Form text:**

> Alert the user when a high-risk site is detected or when sensitive data is entered on a low-trust site. Alerts are rationed to at most one per site per browser session, every alert is also listed in the app, and the user can silence them entirely in Settings.

**Why it is needed:** TraceGuard alerts in real time on a risky site or a sensitive entry, and the
user controls the alert level (`Silent`, `Balanced`, `Aggressive`) in Settings. Rationing was added in
v1.13.0 so navigating across a few poor sites does not produce an alert per page. The weekly digest
is an in-app toast and does not use the notifications permission; it has its own switch in Settings.

## `alarms`

**Form text:**

> Schedule periodic background maintenance: re-warming the bundled tracker, policy and threat databases, fetching the signed blocklist update on a user-chosen interval, daily log cleanup, and auto-locking the encrypted vault after inactivity.

**Why it is needed:** `DATABASE_REFRESH_ALARM` runs on the interval the user picks in Settings
(1, 3, 7, 14 or 30 days) and calls `refreshPrivacyDatabases`, which re-warms the bundled databases and
fetches the signed threat-feed update. `CLEANUP_ALARM` runs daily and applies log retention plus a
score snapshot, and `autoLockTimer` locks the vault after the configured idle period.

Do not claim the alarm refreshes policy ratings. Policy data is either bundled or fetched on demand
by the optional Live rating updates setting; no alarm updates it.

## `downloads`

**Form text:**

> Used only for the user-initiated "Export Data" feature, which saves a JSON backup of the user's own locally stored data. TraceGuard never downloads anything else.

**Why it is needed:** The export hands Chrome a locally generated file to save and does not
enumerate, read, or modify any other download. Where the API is unavailable it falls back to a plain
anchor click.

## `webRequest`

**Form text:**

> Passively observe network requests to detect third-party trackers, tracking pixels, Set-Cookie response headers and HTTP security headers. Observational only: it records request origins and cookie names and metadata, never values, and never blocks or modifies a request.

**Why it is needed:** TraceGuard passively observes network requests to detect tracking pixels,
analytics scripts, and third-party origins. It records only the request **origin** (never the path
or query string) and whether the browser stopped it. It also observes `Set-Cookie` response
headers to derive cookie **names** and metadata (HttpOnly, Secure, SameSite flags, expiry date,
and domain) for tracking-cookie detection. It never reads cookie **values**, never modifies
cookies, and never sends cookie data to an external server. Stored request records are keyed
opaquely, and the full URL is held only in memory while the page is open, not persisted. (The
`cookies` permission is
intentionally NOT requested because TraceGuard only needs cookie names/metadata, which
`Set-Cookie` headers already provide.)

TraceGuard never blocks, redirects, or modifies a request. It has no `declarativeNetRequest`
permission and never uses `webRequest` in its blocking form. The record field is named
`blockedByBrowser` because a request it reports as stopped was stopped by the browser or by another
extension, never by TraceGuard.

When the extension's master on/off toggle is disabled, the network monitor stops observing
traffic entirely, and no requests, cookies, or headers are recorded while paused.

## Host permission

**Form text:**

> TraceGuard scores the privacy practices of every site a user visits. Broad host access is required to inject the analysis content script and observe third-party network requests (trackers, cookies, headers) across the web. It also lets the extension worker fetch candidate policy pages for an automatic local report when the user enables the feature; those policy sites receive ordinary page requests. If Local AI is enabled, selected facts or policy text go only to the user's Ollama server at localhost:11434.

**Why it is needed:** The content script is declared for `*://*/*` because the extension scores
whatever site the user opens, the observational `webRequest` listener needs the same scope to see
third-party requests, and the service worker needs host access to fetch policy candidates.The manifest's `connect-src http: https:` allows the worker to contact policy hosts whose domains are
not known in advance; it allows network connections, not remote scripts. The same broad host access
also supports Ollama on localhost, Live Rating Lookup, and the optional Domain Age Lookup, which
contacts each registry's HTTPS RDAP endpoint; the scheduled public-feed refreshes use fixed
publisher hosts. Site analysis does not send
ordinary browsing-analysis data to an external server, but optional network features are separate:
Live Rating Lookup can send a domain to ToS;DR, Domain Age Lookup can send a registrable domain to
its public RDAP registry over HTTPS (the registry sees network metadata, including the user's IP
address, and no cookies or page data are sent), and policy-page requests reach the policy hosts.
When the user enables Local Policy Reports, policy-page requests are made automatically for eligible
unrated sites viewed in the popup or side panel when no saved report exists and a capable model is loaded. The static fetch omits cookies, but
each policy host receives an ordinary request and can observe network metadata, including the user's
IP address. A rendered-tab fallback may send applicable cookies through the browser's normal session
and may appear in browser history. Local AI sends selected
detector findings or policy text only to the user's own localhost Ollama server, as described in
`PRIVACY.md`.
