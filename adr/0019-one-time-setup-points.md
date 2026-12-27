# 0019. Setup points are one-time, self-reported, and separate from scores

**Status:** Accepted (built for v1.41.6 with the grouped grid)
**Date:** 2026-12-25

## Context

Record [0013](0013-no-forget-action.md) and `ROADMAP.md` reject streaks and reward loops over local
bookkeeping, and record [0010](0010-behaviour-change-as-the-goal.md) rejects rewarding outcomes the
user does not control. The user asked for points for privacy setup actions on Your Footprint: tools
and settings the user chooses, such as a content blocker, a password manager, an email alias, and a
masked card.

TraceGuard cannot see installed extensions or browser settings. The manifest has no `management`
permission, and the extension cannot read another extension's state. Any mark is therefore
self-reported. The dashboard already has many lists, so the user asked for no new list or table.

## Decision

**Privacy setup points are a fixed, one-time checklist of nine setup actions, marked by the user.**
The card sits at the bottom of Your Footprint, below the Sites, Tracker companies, and Traffic
card, and is a grouped grid of nine toggle tiles, not a list or table. The tiles form three
labelled groups of three ("Block trackers", "Protect your accounts", "Reduce your exposure"), and
each group shows its own progress. Each tile shows an icon, the action, an example, and its point
value. A marked tile shows a check and "Marked by you" in place of the example. The card header
shows the total, "x of 100 points", with a slim progress bar. This grouped layout is the design
chosen from the three preview options on December 26, 2026.

| Action | Example | Points |
|---|---|---|
| Use a content blocker | uBlock Origin or AdGuard | 20 |
| Turn on tracker limits in your browser | Brave Shields | 15 |
| Set up a password manager | Bitwarden or 1Password | 15 |
| Use a filtered DNS service | NextDNS or Pi-hole | 10 |
| Turn off third-party cookies | Browser privacy settings | 10 |
| Use an email alias | SimpleLogin or a provider alias | 10 |
| Use a masked card | A virtual card from your bank | 10 |
| Close an old account | A site you no longer use | 5 |
| Switch to a private search engine | DuckDuckGo or Startpage | 5 |

The total is 100 points. Marking is a toggle: select a marked tile again to undo it. Points are
never repeated, reset on a schedule, or awarded for visits, grades, or time. There are no streaks,
reminders, notifications, or popups.

**The points are separate from everything that judges a site or the user's privacy.** They do not
change the Privacy Score (`scoreUps` in `src/lib/ups.ts`), either site grade
(`calculateSiteGrades`), the PII gate, rankings, or any warning. The card says so in one line.

**Marks stay on this device.** The extension stores them in `chrome.storage.local` under a
dedicated key, includes them in Export, and clears them with Clear data and Reset. The prototype
keeps marks in component state only. Nothing is synced and no request is made. No new permission is
needed.

**TraceGuard does not verify the marks.** The copy says "Marked by you" instead of implying the
extension checked the user's setup. The extension has no `management` permission and cannot detect
a content blocker, password manager, DNS filter, cookie setting, or search engine.

**Classification.** The point total and progress bar are Persuasion, with each tile naming one
behaviour, but the card lives on the dashboard and is not claimed as decision-point behaviour
change. Marks, undo, and local storage are Entitlement. The line that the points do not change
scores is Context. Nothing in the card is Decoration.

## Consequences

- **This is not the reward loop record 0013 removed.** No record is deleted, no score rises, and
  nothing can be farmed: the total is capped at 100 and each action counts once. The rule on
  streaks and repeatable loops in `ROADMAP.md` stays in force.
- **Built:** the card is `PrivacySetupPointsCard` in
  `src/components/traceguard/privacy-setup-points.tsx`, rendered at the bottom of
  `src/components/traceguard/pages/exposure.tsx`. Marks live under `setupPointMarks`, are saved by
  `storage.setSetupPointMarks`, are included in Export, and are removed by Clear data and Reset
  Privacy Score. Tests in `src/lib/setup-points.test.ts` and
  `src/components/traceguard/privacy-setup-points.test.tsx` check the fixed 100-point total, group
  progress, and that a second click removes the points. The grouped layout is the shipped design;
  the three-option preview is in `footprint-preview.html` tab C
  (`src/components/traceguard/prototypes/footprint-points.tsx`).
- **The action list and total are fixed in the first version.** Changing them is a product change,
  not a user setting.
- **No claim of protection is added.** The tiles describe actions the user takes in their own
  browser or accounts; `src/lib/no-overclaim.test.ts` still applies to every string.
