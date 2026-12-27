# 0020. Domain registration lookups run on site load through RDAP

**Status:** Accepted (built for v1.41.6 with the inline row)
**Date:** 2026-12-25

## Context

The user wants to see when a website's domain was created and who its registrar is, and wants the
age checked automatically when a site loads. Fresh domains are common in phishing and fake shops,
and a domain that is days old often is not on any blocklist yet.

Record [0001](0001-local-first.md) requires a new decision record for any further network call. The
ToS;DR live lookup in `src/background/tosdr-api.ts` already shows the pattern: off by default,
sends only the domain, rate limited, cached locally, and disclosed in `PRIVACY.md`.

WHOIS over port 43 has no structured format and no CORS. RDAP is the registry protocol that
replaces it, answers in JSON, needs no account or key, and is listed in the IANA bootstrap map at
`https://data.iana.org/rdap/dns.json`. On December 25, 2026 that map listed 594 services and 1,205
TLDs: 1,203 with an HTTPS endpoint and 2 HTTP-only (`.kg` and `.mg`). RDAP gives the registration
date, registrar, and nameservers. Registrant contact details are usually redacted.

## Decision

**Add one setting, off by default, that looks up a site's domain registration facts when the site
loads.** The setting sits in Privacy settings beside the ToS;DR visit lookup. A name that fits the
setting row limit is "Look up domain age when I visit a site". When it is on and a site is analyzed,
the background worker looks up the registrable domain once, for example `example.com` for
`www.example.com`.

**The lookup uses RDAP over HTTPS and sends only the domain.** TraceGuard ships a generated map of
TLD to HTTPS RDAP base URL, built from the IANA bootstrap by
`scripts/build-rdap-bootstrap.js` and refreshed with the other bundled data at release. A TLD with
no HTTPS endpoint, including `.kg` and `.mg`, reads as "Not available" without a request. The
request is `GET {base}domain/{domain}` with `Accept: application/rdap+json`, no cookies or
credentials, and the same timeout helper as other background fetches. A new limiter in
`src/lib/rate-limiter.ts` keeps requests conservative, starting at 10 per minute, and a 429 or 503
backs off.

**Parsing stays local and defensive.** The registration date is the `events` entry with
`eventAction: "registration"`. The registrar is the entity whose `roles` include `"registrar"`,
read from its `vcardArray` formatted name with the handle as fallback. Nameservers are read only if
needed later. Any missing, invalid, future, or non-ISO value is treated as unavailable, never as a
date. The response body is bounded and parsed as JSON; no page content is involved.

**Results are cached locally, keyed by domain.** A new `chrome.storage.local` key,
`domainRegistrationCache`, holds `{ status, createdAt, registrar, checkedAt }` where `status` is
`found`, `unavailable`, or `error`.

- `found` and `unavailable` are used for 30 days before a later visit may refresh them. A stored
  creation date is never discarded by a failed refresh, because it does not change.
- `error` (timeout, network failure, 429, 5xx, malformed answer) is retried after 24 hours.
- The cache is capped at 2,000 domains; when full, the oldest `checkedAt` entry is evicted and the
  trim is logged.
- The cache is included in Export and removed by Clear data. Turning the setting off stops new
  requests; already saved facts stay local and keep counting, like cached ToS;DR ratings.

**No new permission is needed.** The existing `*://*/*` host permission and the manifest CSP
already allow these requests from the service worker.

**Disclosure moves with the feature.** `PRIVACY.md` and `PRIVACY_AND_PERMISSIONS.md` describe the
new request: enabling the setting sends the domain of each visited site without cached
data to that domain's registry, which can observe the request's network metadata including the IP
address, while no page data, cookies, or history are sent. `README.md` and the store listing get the
same note at release. No lookup happens while the setting is off.

## Consequences

- **A registry learns which domains the user looked up, and when.** This is the same class of
  disclosure as the ToS;DR visit lookup, which is why the setting is off by default and disclosed.
  The site itself is already visited; the registry is an additional recipient.
- **Unsupported endings, HTTP-only registries, and failures stay honest.** They show "Not
  available" and leave scoring unchanged (record [0021](0021-domain-age-safety-factor.md)).
- **Only public registration facts are shown.** Registrar is shown as who the domain is registered
  through; owner and contact details are usually redacted and are not displayed or inferred.
- **Every failure reports through diagnostics.** `logEvent` records lookup outcome, TLD, duration,
  and cache decision without full URLs; genuine parse or invariant bugs use `captureError`.
- **Built:** the lookup lives in `src/background/rdap.ts`, the bootstrap script in
  `scripts/build-rdap-bootstrap.js`, the bundled map in `src/assets/rdap-bootstrap.json`, the site
  update in `src/background/domain-registration.ts`, and the setting under `domainAgeLookup`. Site
  details uses the compact inline row chosen on December 26, 2026 (`DomainRegistrationDetails` in
  `src/components/traceguard/domain-registration-details.tsx`), shown in both the dashboard panel
  and the side panel's Reputation accordion. Tests in `src/background/rdap.test.ts`,
  `src/background/domain-registration.test.ts`, and `src/lib/domain-registration.test.ts` cover
  parsing, the cache TTLs and cap, backoff, the no-request cases, and a stalled body timeout.
  `.kg` and `.mg` are absent from the map because the IANA source lists only HTTP endpoints for them.
- **Registrable domain uses the Public Suffix List.** The same bundled asset carries the
  ICANN-section rules (multi-label, wildcard, and exception), so endings such as `com.pl` or `*.ck`
  resolve to the right registrable domain instead of a shared two-label guess. Private hosting
  suffixes such as `github.io` are left out on purpose, so the hosting domain's facts are looked up
  and a user's own subdomain is not sent. Redirects are rejected, the 8-second timeout also covers
  reading the body, and a missing or malformed bundled map is reported with `captureError` and
  caches nothing.
- **Prototype:** `footprint-preview.html` tab D
  (`src/components/traceguard/prototypes/site-registration.tsx`) shows the three states with demo
  data and makes no network request.
