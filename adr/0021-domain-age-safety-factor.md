# 0021. Domain age can lower Safe from scams, and unknown age stays neutral

**Status:** Accepted (built for v1.41.5)
**Date:** 2026-12-25

## Context

"Safe from scams" grades a site on two signals: local blocklist reputation (60 percent) and
sensitive form fields (40 percent). A new phishing page usually has a clean reputation, because no
blocklist has seen it yet, and may not show a password or card form on the page being analyzed. Its
domain, however, was often registered days or weeks ago.

Record [0018](0018-missing-policy-red-flag.md) separates a missing fact from an unknown one: a site
with no privacy policy is penalized because the absence was found on the site, while an unrated
policy is neutral. Domain age is the second kind when no lookup has run or no registry data exists.
"Not checked" is not evidence against the site.

Domain age is the date the domain name was registered, not when the website opened. Old domains
are sometimes hacked, sold, or parked. A plain weighted average would also let a perfect age score
lift a site with poor reputation or forms, which is the wrong direction. Record
[0006](0006-asymmetric-policy-ratings.md) already treats a generated rating as able to lower a
score or stay neutral, never raise it.

## Decision

**Domain age is a third factor in the "Safe from scams" grade only, and it can only lower that
grade.** "Respects your data" and the combined WSS from `explainWSS` keep their existing detectors
and weights.

**The age factor uses four bands, computed from the stored creation date each time the grade is
calculated:**

| Domain age | Age score |
|---|---|
| Under 30 days | 20 |
| 30 days to under 6 months | 50 |
| 6 months to under 12 months | 75 |
| 12 months or older | 100 |

**The formula is asymmetric.** Let `base = reputation * 0.6 + input * 0.4`, today's safety score
before caps. When an age score is known, the weighted safety score is:

`min(base, base * 0.85 + ageScore * 0.15)`

Because the age score tops out at 100, it can never pull the result above `base`. A domain a year
or older changes nothing. A younger domain lowers the score only when its age score is below
`base`, by at most 12 points (0.15 times the 80-point span between age scores 20 and 100). A site
with a poor reputation or weak forms therefore gets a small or no change, not a boost.

**Unknown age is neutral.** A missing, unavailable, or invalid registration date, or the setting
being off with nothing cached, leaves `base` unchanged, which is exactly today's grade. This is the
same neutral treatment an unrated policy gets, and it differs from a missing policy, which is a
fact found on the site and stays a penalty.

The existing caps still apply unchanged: plain HTTP caps Safe from scams at 49, and a sensitive
form with no rated policy caps it at 49. The caps are applied after the age factor, so they can
still lower the result.

**One helper owns the math.** `src/lib/scoring.ts` gains the age-band constants and
`calculateDomainAgeScore(createdAt, now): number | null`. `WssContext` gains `domainAgeScore` (or
the registration timestamp it is derived from), and `calculateSiteGrades` applies the formula. The
site-details factor line and the grade call the same helper so they cannot disagree. Developer mode
records the band, score, and whether the factor was included (`domain_age_scored`) in the
diagnostics log, including the unknown fallback.

**The site record stores the facts, and the grade is recalculated when they arrive.** Optional
`domainRegistration` on `SiteRiskData` holds the creation date, registrar, status, and check time.
`site-merge.ts` preserves it across page merges. When a lookup finishes in the background, the site
cache entry is read, the grade is recalculated from the existing breakdown and the new registration
context, and written back through the shard helpers (`readSiteEntry`, `writeSiteCacheEntry`).
`siteGradesFor` also uses the stored registration date, so older entries and site lists stay
consistent. Existing cached grades stay valid until then because unknown equals the old formula.

**The UI shows the date, not only the score.** Site details adds a "Domain registration" block
inside the Reputation section, below the local blocklist status: Registered date and age,
Registrar, and a line that names the age factor (for example "Age score 20 of 100") or that it is
not counted. Unknown shows "Not available" and states that Safe from scams uses reputation and
forms only. The combined score's six-detector breakdown stays as it is.

**Classification.** The registration facts and the factor line are Context: true information from
the registry, with no call to action. The lookup setting and its local cache are Entitlement and
disclosure, not persuasion.

## Consequences

- **The largest swing from age alone is 12 points**, and only on a site whose other signals are
  already perfect. A fresh domain with perfect other signals reads 88 instead of 100. A site with a
  sensitive form and no rated policy is already capped at 49 and stays capped.
- **Old domains gain nothing.** A domain older than a year changes no grade, so the factor cannot
  make a flagged or weak site look safer.
- **Unknown sites keep today's grade.** A fresh scam on an ending with no RDAP data escapes this
  factor. That gap is accepted in exchange for never treating missing data as risk.
- **Grades move only after a confirmed lookup.** Existing cached grades stay unchanged until a
  lookup succeeds and the site record is updated; with the setting off, nothing changes.
- **Built:** `DOMAIN_AGE_WEIGHT`, `DOMAIN_AGE_SCORES`, `calculateDomainAgeScore`, and
  `domainAgeBand` live in `src/lib/scoring.ts`; `calculateSiteGrades` applies the formula before
  the caps, and `siteGradesFor` recalculates when a site has registration facts. `mergeSiteObservation`
  keeps the newer facts, `refreshDomainRegistration` updates the site cache entry and reprices open
  handovers, and `DomainRegistrationDetails` shows the factor line in site details. Background and
  page-analysis diagnostics log `domain_age_scored` with the band, score, and unknown fallback.
  Tests in `src/lib/scoring.test.ts`, `src/lib/site-merge.test.ts`,
  `src/background/domain-registration.test.ts`, and
  `src/components/traceguard/domain-registration-details.test.tsx` cover the bands, the 12-point
  maximum drop, the neutral unknown case, the caps, and the lowered-grade wording.
- **Prototype:** `footprint-preview.html` tab D
  (`src/components/traceguard/prototypes/site-registration.tsx`) shows established, new, and
  unknown examples with example grades.
