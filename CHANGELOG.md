# Changelog

Each release ships with **What's new** and/or **What was fixed** describing user-facing changes. The release workflow pulls the top section of this file into the GitHub release body.

## v1.41.11

**What was fixed**

- The Activity Log search bar no longer stretches across the toolbar. It keeps its standard width while the Export button stays on the right.

## v1.41.10

**What was fixed**

- The Privacy Score History chart now records every score change, including changes from account closure marks, updated site grades, allow list changes, and handovers settled after the confirmation card closed or after unlocking the vault. If the last history point differs from the current score, it is repaired when the vault unlocks or the extension starts.
- The Privacy Score History chart now ends at the current score in the Today, Last 7 days, and Last 30 days views, so the line matches the Privacy Score ring even before a new history point is saved. Today plots each point at its recorded time, and the 7-day and 30-day trend windows match the chart.

## v1.41.9

**What was fixed**

- Opening or closing the dashboard sidebar no longer stacks its labels into a column of single letters for a moment. The labels keep their full layout and are clipped while the sidebar slides, and the sidebar no longer jumps for a frame with Reduce Motion on.

## v1.41.8

**What was fixed**

- App icons now match the page or control they label. The shield mark is used only for TraceGuard itself, not for empty states, FAQ categories, settings tabs, permission cards, or notices.
- Help, Privacy Policy, Settings, notifications, the side panel, and site details now use distinct icons for scores, trackers, personal data, permissions, domain age, legal escalation, external links, and severity.
- Rankings, site details, and the side panel now share one icon per detector, so each detector looks the same everywhere.

## v1.41.7

**What was fixed**

- Settings switches now sit on the right beside their label, description, and note at every window size. Long descriptions and notes no longer move a switch below the text.

## v1.41.6

**What's new**

- Your Footprint now has a Privacy setup points card at the bottom. Mark nine one-time setup steps you have done to earn up to 100 points, grouped into trackers, accounts, and exposure, with progress for each group. Select a marked tile again to undo it. Marks stay on this device, are included in Export, and do not change your Privacy Score or site grades.
- Site details and the side panel now show a Domain registration row under Reputation when domain facts are saved: registration date and age, registrar, and how age affected Safe from scams. When domain age lookup is off, site details show a line that says so.
- Add an opt-in "Look up domain age when I visit a site" setting, off by default. When on, TraceGuard reads the public RDAP record for a site's registrable domain over HTTPS, sends only that domain with no cookies or credentials, and caches the answer locally for 30 days (errors retry after 24 hours). Endings with no HTTPS registry, including .kg and .mg, read Not available.
- Domain age now counts only in Safe from scams and can only lower it: 20 under 30 days, 50 under 6 months, 75 under a year, and 100 at a year or older. The drop is at most 12 points, unknown age stays neutral, and Respects your data and the combined score do not change. Saved facts are included in Export and removed by Clear data and Reset.
- After a new user creates their vault, TraceGuard adds a notification that opens the Settings Privacy tab. It names optional features like Live Rating Lookup, domain age lookup, and Local AI Summaries so the user can turn on the ones they want.
- Optional features are suggested once when they can help: Live Rating Lookup when a site's local rating is missing or stale, and Local Policy Reports when a site has an unrated privacy policy. Each suggestion appears in the notification list and opens the Privacy tab.

**What was fixed**

- The warning card site address re-fits when the window shrinks, and the site address in the allow-list confirmation note stays on one line.
- The popup fits a 320px window without clipping content.
- The Help answer about network requests now names the opt-in domain age lookup.
- ToS;DR privacy policy ratings now load on Orion for iOS and other WebKit browsers. The bundled ratings file is read even when the browser reports the file's status oddly, and it is read as text when the normal JSON reader fails. If it cannot be read, TraceGuard tries again on the next site visit instead of keeping ratings off until the extension restarts. The first failure of a run is listed in Recorded errors when Diagnostics is on.
- The website address in the personal-info warning card stays on one line and never splits across lines. The card widens up to 480px to fit a long address, then shrinks the text, and only cuts the address with an ellipsis when it still does not fit. The full address stays in a tooltip.
- The Activity Log search bar now takes the remaining width beside the Export button, so the Export button stays to its right in every window size.
- Settings dropdowns now sit to the right of their label and description on wider windows instead of under the description. On phones they still stack below the text.
- The in-app Privacy Policy now names the domain age lookup and saved setup point marks, and its effective date matches the policy.
- Reset Privacy Score now says that it also clears site data, handovers, setup marks, and saved domain facts.
- Import rejects a JSON file with no TraceGuard data instead of reporting success.
- Help explains Privacy setup points, and the command palette finds Privacy setup points and the domain age setting.
- First-party requests are no longer counted as trackers.
- The setup point value stays right-aligned on every tile, and the command palette shows Ctrl K outside macOS.
- Delete All Data now clears the ToS;DR cache in memory, so deleted rating cache entries cannot come back.
- Clear Activity Logs now says that saved site summaries stay, and an empty Activity Log no longer says no sites were analyzed.
- Reputation with no database checks names the local blacklist check instead of claiming no warnings were found in any database.
- An unavailable Domain registration row shows Not available once instead of three times.
- The score trend number now matches the rounded score shown in the ring.
- Closing site details or Settings now returns keyboard focus to the button that opened it.
- Activity Log rows now add fewer Tab stops: the per-cell view details buttons stay clickable but leave the Tab order.
- Privacy setup step examples now explain what a filtered DNS service, email alias, and masked card do.

## v1.41.4

**What was fixed**

- The Activity Log search bar now takes the remaining width beside the Export button, so the Export button stays to its right in every window size.

## v1.41.3

**What was fixed**

- The website address in the personal-info warning card never splits across lines. The card widens up to 480px to fit a long address, then shrinks the text, and only cuts the address with an ellipsis when it still does not fit. The full address stays in a tooltip.

## v1.41.2

**What was fixed**

- The website address in the personal-info warning card now stays together on one line instead of breaking after two letters.

## v1.41.1

**What was fixed**

- ToS;DR privacy policy ratings now load on Orion for iOS and other WebKit browsers. The bundled ratings file is read even when the browser reports the file's status oddly, and it is read as text when the normal JSON reader fails.
- If the ratings file cannot be read, TraceGuard tries again on the next site visit instead of keeping ratings off until the extension restarts. The first failure of a run is listed in Recorded errors when Diagnostics is on.

## v1.41.0

**What's new**

- After a new user creates their vault, TraceGuard adds a notification that opens the Settings Privacy tab. It names optional features like Live Rating Lookup, domain age lookup, and Local AI Summaries so the user can turn on the ones they want.
- Optional features are suggested once when they can help: Live Rating Lookup when a site's local rating is missing or stale, and Local Policy Reports when a site has an unrated privacy policy. Each suggestion appears in the notification list and opens the Privacy tab.

## v1.40.1

**What's new**

- Your Footprint now has a Privacy setup points card at the bottom. Mark nine one-time setup steps you have done to earn up to 100 points, grouped into trackers, accounts, and exposure, with progress for each group. Select a marked tile again to undo it. Marks stay on this device, are included in Export, and do not change your Privacy Score or site grades.
- Site details now show a Domain registration row under Reputation when domain facts are saved: registration date and age, registrar, and how age affected Safe from scams.
- Add an opt-in "Look up domain age when I visit a site" setting, off by default. When on, TraceGuard reads the public RDAP record for a site's registrable domain over HTTPS, sends only that domain with no cookies or credentials, and caches the answer locally for 30 days (errors retry after 24 hours). Endings with no HTTPS registry, including .kg and .mg, read Not available.
- Domain age now counts only in Safe from scams and can only lower it: 20 under 30 days, 50 under 6 months, 75 under a year, and 100 at a year or older. The drop is at most 12 points, unknown age stays neutral, and Respects your data and the combined score do not change. Saved facts are included in Export and removed by Clear data and Reset.

**What was fixed**

- The in-app Privacy Policy now names the domain age lookup and saved setup point marks, and its effective date matches the policy.
- Reset Privacy Score now says that it also clears site data, handovers, setup marks, and saved domain facts.
- Import rejects a JSON file with no TraceGuard data instead of reporting success.
- Help explains Privacy setup points, and the command palette finds Privacy setup points and the domain age setting.
- First-party requests are no longer counted as trackers.
- The setup point value stays right-aligned on every tile, and the command palette shows Ctrl K outside macOS.
- Delete All Data now clears the ToS;DR cache in memory, so deleted rating cache entries cannot come back.
- Clear Activity Logs now says that saved site summaries stay, and an empty Activity Log no longer says no sites were analyzed.
- Reputation with no database checks names the local blacklist check instead of claiming no warnings were found in any database.
- An unavailable Domain registration row shows Not available once instead of three times.
- The score trend number now matches the rounded score shown in the ring.
- Site details now show a line when domain age lookup is off.
- Closing site details or Settings now returns keyboard focus to the button that opened it.
- Activity Log rows now add fewer Tab stops: the per-cell view details buttons stay clickable but leave the Tab order.
- Privacy setup step examples now explain what a filtered DNS service, email alias, and masked card do.

## v1.40.0

**What's new**

- Site details now show a Domain registration block under Reputation when domain facts are saved: registration date and age, registrar, and how age affected Safe from scams.
- Add an opt-in "Look up domain age when I visit a site" setting, off by default. When on, TraceGuard reads the public RDAP record for a site's registrable domain over HTTPS, sends only that domain with no cookies or credentials, and caches the answer locally for 30 days (errors retry after 24 hours). Endings with no HTTPS registry, including .kg and .mg, read Not available.
- Domain age now counts only in Safe from scams and can only lower it: 20 under 30 days, 50 under 6 months, 75 under a year, and 100 at a year or older. The drop is at most 12 points, unknown age stays neutral, and Respects your data and the combined score do not change. Saved facts are included in Export and removed by Clear data and Reset.

## v1.39.0

**What's new**

- Your Footprint now has a Privacy setup points card at the bottom. Mark nine one-time setup steps you have done to earn up to 100 points, grouped into trackers, accounts, and exposure, with progress for each group. Select a marked tile again to undo it. Marks stay on this device, are included in Export, and do not change your Privacy Score or site grades.

## v1.38.1

**What's new**

- Add three design options to tabs C and D of the developer preview page (`footprint-preview.html`, served by `npm run dev`). Tab C offers a tile grid, a grouped grid, and a summary rail for privacy setup points. Tab D offers a facts block, an inline row, and an age scale for domain registration. Prototype only.

## v1.38.0

**What's new**

- Add two prototype tabs to the developer preview page (`footprint-preview.html`, served by `npm run dev`). Tab C shows the Privacy setup points card for the bottom of Your Footprint, with nine toggle tiles and a 100-point total. Tab D shows the domain registration block for the Reputation section in site details, with established, new, and unknown examples.
- Plan both additions in ADR 0019 to 0021 and ROADMAP: one-time self-reported setup points, opt-in RDAP lookups on site load, and a small domain-age factor that can lower Safe from scams but never raise it.

## v1.37.7

**What was fixed**

- Site analysis keeps trackers, cookies, form fields, and fingerprinting from earlier pages, including visits buffered while the vault is locked. Overview PII risk and visit counts now match the activity log.
- Marking a site done now clears its handovers consistently in Your Footprint, the weekly digest, the score ring, section cards, and Traffic. A cleared row stays visible in Your Footprint until you undo it.
- Plain HTTP now says that Safe from scams is capped at 49. Site alerts use clearer wording, name the plain HTTP cap, and repeat at most once per day for the same site.
- The allow list copy now says trust covers safety only and a weak data grade still costs. The in-page card shows the approximate Privacy Score drop and points to Your Footprint, and the side panel offers Review in Your Footprint when the current site has an open handover.
- Settings warns when Local Policy Reports is on with a model that is not a listed 9B+ model. Local summaries wait up to three minutes and suggest a smaller model on timeout.
- Search finds Settings and Weekly digest. Help search finds plain HTTP, allow lists, marking a site done, alerts, and personal data examples.
- Unlock now waits for buffered site and handover data to flush. Setup warns that the Master Password cannot be recovered. Export help names the current vault password, import confirmation uses plain wording, and the theme button says Choose theme.

## v1.37.6

**What was fixed**

- The two site grades now stay side by side in the side panel and dashboard site details instead of stacking and leaving empty space.

## v1.37.5

**What was fixed**

- Tab switches no longer let a slow site-cache read replace the newer active site in the side panel.
- A local summary that finishes after switching sites no longer overwrites the newer site's summary.
- Export now fails if a site-cache shard cannot be decrypted instead of writing a backup that silently drops those sites.
- Help search finds the permission transparency cards from their heading or description, and searching for permissions returns them.
- Clicking a notification created while the vault was locked opens its stored action link.

## v1.37.4

**What was fixed**

- The side panel and popup now ask the background worker for the active tab when they open, so a loaded website shows its score instead of the "Navigate to a website" message. The active site also follows the focused browser window and switches when you change tabs.
- `npm run dev` now writes to `dist-dev`, so a running dev server no longer overwrites the production `dist` folder and breaks the content script.
- Import Data now waits for an explicit Import click, so an encrypted backup can be selected before the password is typed. Importing settings applies them to the background worker and clears cached policy reports from the previous setup.
- Reset restores notifications, keeps allow and block list changes made elsewhere, and clears cached policy reports when the feature is off or the model changed. Turning diagnostics off clears errors only when the change is saved.
- Exporting a backup fails with an error when a vault field cannot be decrypted instead of writing an empty field. Restoring a backup no longer brings back the old active-site view.
- The dashboard, side panel, and popup apply a theme change without remounting, so open dialogs and generated summaries stay open. Unknown dashboard routes now return to Overview.
- Site details opened from search, rankings, or the digest now fall back to the stored site analysis, show cookie totals correctly, and reset the policy filter and report between sites. The Open model settings button opens the Privacy settings tab.
- The Grades column in Your Footprint sorts by the two grades shown, Traffic lists every tracker company, Help search finds the report-company guide and permission sections, and tables return to the last valid page after rows are deleted.
- Background fixes: daily threat feed refresh is separate from the ratings refresh, auto-lock rearms on every activity, notifications reuse their stored ID so clicks open the right page, policy capture fallback keeps hash routes, turning off PII detection stops monitoring immediately, late tab analysis cannot overwrite the current site or badge, accepted threat feed domains survive a worker restart, allow and block lists match `www` and subdomains, and cookie counts are deduplicated and enrich the data grade.
- Local log summaries no longer claim privacy-score points were deducted by each recorded entry, and a quiet weekly digest records its check so the dashboard does not repeat the work on every visit.

## v1.37.3

**What was fixed**

- The two site grades now show as separate summary tiles in the side panel and dashboard details header, with the score out of 100 on the shared metric scale.

## v1.37.2

**What was fixed**

- Settings rows with long descriptions or wide controls now stack at every width, and the Data tab actions use the shared setting row layout, so text is not squeezed beside buttons.
- Settings descriptions and dialog copy are shorter, with an 80-character limit per settings string enforced by `src/lib/copy-length.test.ts`.
- Technical tables in site details use the shared cell type and padding, Your Footprint empty tabs use the shared empty-state component, and numeric table columns align to the right across Overview, Your Footprint, and Rankings & Stats.
- The design guard now checks table cell styles in every shipped table, blocks hand-built pills and placeholder empty states, and the copy guard checks raw JSX text and accessible labels.
- README descriptions are shorter and easier to scan.

## v1.37.1

**What was fixed**

- Settings descriptions, About details, help answers, privacy policy paragraphs, dialogs, page descriptions, and README summaries are shorter and easier to scan. Stale score decay notes in the docs now match current behavior. A test now enforces the length limits so long descriptions do not return.

## v1.37.0

**What's new**

- Shared UI components now own badges, table toolbars and footers, search fields, and summary tiles across the dashboard. An automated test checks every shipped page and component by directory, so a new element cannot fall back to a one-off style.

**What was fixed**

- Overview, Your Footprint, and Rankings & Stats now use the same badge shape and type, table header and cell sizes, edge padding, and tile number sizes.

## v1.36.9

**What was fixed**

- Removed the Expand All and Collapse All button from the dashboard Overview activity table. Each multi-visit site keeps its own row arrow to show its visits.

## v1.36.8

**What was fixed**

- The site grades in the details header and side panel are now a plain two-column summary. Each column shows only the grade name and its score out of 100, without boxes, band labels, or bars.

## v1.36.7

**What was fixed**

- The side panel Privacy Score bar now fills exactly to the score on its 0 to 100 track, using the same colored bar style as the site grades instead of the delayed animation.

## v1.36.6

**What was fixed**

- The side panel Privacy Score card now shows the score out of 100, with the same "/ 100" scale as the site grades.

## v1.36.5

**What was fixed**

- The site details header and side panel now show the two site grades in one compact strip. Each grade shows its score out of 100, its band label, and a color bar, and a missing grade says "No score" instead of a question mark.

## v1.36.4

**What was fixed**

- Removed the open-handover site count and the "This browser, since install" note from the side panel Privacy Score card.

## v1.36.3

**What was fixed**

- The company and site names in the Traffic tab are now clickable and open the site details panel. A company with more than one site lists the other sites as links below its name.

## v1.36.2

**What was fixed**

- The dashboard header search button is narrower again, so it no longer stretches across the header.

## v1.36.1

**What was fixed**

- Updated DOMPurify to 3.5.2, parse5 to 8.1.1, and React Router to 7.18.8 to fix high-severity security advisories reported by the production dependency audit.

## v1.36.0

**What was added**

- Card and login fields inside embedded frames, such as a payment frame, are now detected. The handover is credited to the site in the address bar, and the frame host is not recorded as a visited site.
- The Traffic tab now separates visits from handovers. Each company shows the data types it received, or says it was visited without a handover.
- The dashboard site details header now shows both grades, and the Footprint Sites table has a Grades column with Safety and Data in place of the old combined score.
- Confirmation cards and toasts appear only in the top page, not inside a payment frame. Policy link and policy text requests also target the top page.

## v1.35.3

**What was fixed**

- Handing the same field to a site again after marking its account done now starts a new open cost. The duplicate check compares the handover with the closure mark instead of rejecting it forever, and settled entries are appended rather than overwritten after a closure.
- Resetting the privacy score now also clears closure marks and resets the open-site and open-handover counts.
- If closure marks cannot be decrypted, TraceGuard leaves the stored score unchanged and records the failure instead of treating the site as open and lowering the score.
- Backups now export closure marks decrypted and import them as a valid domain map. Plaintext and encrypted exports match the storage format.
- The safety grade no longer caps an ordinary email or phone form on an unrated site. Only password, card, or SSN forms trigger that cap.
- The side panel detector weights now match the two grades: reputation and input show their safety weight, and tracking, cookies, fingerprinting, and policy show their data weight.
- The periodic ToS;DR catalog refresh no longer lets a service that only lists a subdomain overwrite the bundled service that owns the domain.

## v1.35.2

**What was fixed**

- The Overview Privacy Score card now describes the closure-based score, names the last handover without an outdated point amount, and shows the number of sites with open handovers and that the score covers this browser since install.

## v1.35.1

**What's new**

- The account closing dialog now links to a guide on how to report a company that ignores your deletion request. The guide in Help explains what to keep, where to complain (your data protection authority, the FTC, or a state attorney general in the US), what to include, and why the handover stays in your open cost until you mark it done. TraceGuard still cannot contact a site for you.

## v1.35.0

**What's new**

- Your Footprint now has a **Traffic** tab. It shows the share of page loads by company from the visits recorded on this browser since install, with each company's weakest data grade among its sites. The tab states that a page load is a visit, not a handover of personal data, and that visits are not handovers.

## v1.34.0

**What's new**

- The User Privacy Score now uses a shrinking scale based on open handovers at weak sites. A handover at a site that is weak on **Respects your data** or **Safe from scams** adds cost; a site good on both grades adds nothing. The score is `100 * 50 / (50 + open cost)`, so it never reaches zero, every new weak-site handover lowers it, and every closure raises it. Time passing no longer changes it.
- A handover is priced with the site's current grades, so a site that changes reprices what it already holds. The allow list vouches for safety only and never removes a weak data cost. An unknown site counts as weak.
- The account closing dialog now has a **Marked by you** checklist. **Mark request sent** records that you sent the request without changing the score. **Mark done** records your word that the account is closed or the data is deleted, clears that site's open handovers, and raises the score. Your Footprint shows the mark on the site row. The copy states that TraceGuard cannot confirm what a site deletes and that backups can stay.
- The side panel shows the number of sites with open handovers beside the score and states that the score covers this browser since install.

**What was fixed**

- Trusting a site in the personal-info card no longer promises to skip the cost. The card now says trust covers safety only and that closing the account can clear the cost.

## v1.33.0

**What's new**

- Each site now has two separate grades, never averaged: **Safe from scams** (blacklist reputation and sensitive forms) and **Respects your data** (trackers, cookies, fingerprinting, and privacy policy). The side panel shows both above the existing score, and Your Footprint shows the data grade beside the score. A poor or missing policy lowers only the data grade; plain HTTP lowers only the safety grade.
- A site with a password, card, or SSN form and no rated policy can no longer get a good safety grade. This keeps a fresh phishing page from reading as safe now that the policy score belongs to the data grade.

## v1.32.3

**What was fixed**

- Google no longer gets the privacy-policy rating of an unrelated service. The ToS;DR index now keeps the service that owns a domain over one that only lists a subdomain, so `google.com` maps to Google (grade E) instead of a service hosted on `sites.google.com`. The build script uses the same rule for future builds.
- Domains with two-part suffixes such as `com.ua` and `co.ke` are now read correctly when looking up privacy-policy ratings.

## v1.32.2

**What was fixed**

- Buttons, tabs, dropdowns, toggles, and sidebar labels now wrap onto more lines and grow instead of cutting off translated text or overflowing their boxes. The sidebar stays 240px wide.
- Dialogs, the command palette, notifications, settings, rankings, Your Footprint, and the history chart now fit narrow and short windows. Fixed-width controls became minimum widths, the rankings layout switches to two columns only when the main area has room, and dialog content stays scrollable when the window is short.
- The in-page personal-info card and toast no longer overflow narrow screens.
- Dates and times in activity logs, rankings, Your Footprint, site details, the history chart, and the account deletion dialog follow the selected language instead of English formats.

## v1.32.1

**What was fixed**

- The dashboard sidebar is now 240px wide in a normal window instead of 256px, and the overlay in a narrow window is also 240px instead of 288px. It covers less of the page and keeps room for the full title.
- The TraceGuard logo and Dashboard title in the narrow overlay now line up with the navigation icons and labels below them. The logo centers on the navigation icons, the title starts on the same line as the navigation labels, and opening the overlay keeps focus on the sidebar panel instead of a control that does nothing.

## v1.32.0

**What's new**

- Your Footprint can now help you close an account. Every site row has a Close account button. For a site covered by the bundled JustDeleteMe directory (about 2,690 services), it opens the directory's difficulty rating, steps, and link to the site's deletion or help page, plus a prepared email when the directory lists a deletion address. For other sites it still prepares a request and links to the privacy policy when one is on record. Every version shows the ready-made message, lets you copy it, and says plainly that TraceGuard cannot close the account or check what the site deletes.
- The account deletion directory comes from the MIT-licensed jdm-contrib/jdm dataset and is refreshed on each release.

## v1.31.5

**What was fixed**

- The Privacy Score and Privacy Score History tiles now condense better in small windows. They sit side by side when there is room, the score ring fills its card or moves beside the score details, and the history chart is shorter on small screens.

## v1.31.4

**What was fixed**

- The Privacy Score History range dropdown no longer jumps to the top-left corner of the page in a small window or when the layout changes while it is open. The dropdown stays attached to its button until it closes.

## v1.31.3

**What was fixed**

- The Expand All button in the Overview activity log now uses the theme's normal button text color, so it matches the Export button and the active light or dark theme.

## v1.31.2

**What was fixed**

- Running the extension in development mode (`npm run dev`) no longer logs an internal server error for `/early-theme.js` on each extension page. The dev server now serves the early theme script content to the module loader, and the production build still uses the classic script in each entry HTML.

## v1.31.1

**What was fixed**

- The startup splash, loading screens, and page backgrounds now follow the saved light or dark theme instead of the operating system theme, using the shared theme tokens.
- Opacity styles that produced no CSS now apply across the interface: the Settings unsaved changes bar has its background again, unread notifications are tinted, active Rankings filters show their ring, secondary buttons and badges show their hover color, and the remaining faded labels, borders, and chart tooltips render as designed. The light and dark color values are unchanged.
- The in-page toast now uses the dark error color in dark mode and a dedicated light or dark info color, and the toast and personal-info card share one theme palette.
- The sidebar outline button style shows its border again, dialog and sheet scrims use a shared overlay token, and the toolbar badge colors match the theme tokens.

## v1.31.0

**What's new**

- Turn Your privacy plan in the Explorer prototype (prototype A) on the Your Footprint preview page into an automatic setup flow. Apply automatic setup adds low-score card, password, email, and forgotten sites to TraceGuard's Flagged sites list, applies privacy defaults (personal-info checks and alerts on, live rating lookup and local AI off, activity logs kept 7 days), and prepares removal request drafts for forgotten sites, each ready to copy to the clipboard. Each step shows what was applied, the automatic setup panel opens the drafts, and Apply remaining fixes adds any fixes missing after a hidden step is restored. Undo automatic setup reverses the changes. Plan steps are numbered, and site actions now say View details. The prototype saves the applied setup on this device; it does not change browser or extension settings yet.

## v1.30.0

**What's new**

- Add Your privacy plan to the Explorer prototype (prototype A) on the Your Footprint preview page. It shows up to four recorded browsing patterns, then gives up to four matching steps that name one behavior each. Plan style switches between small habit changes and deeper tool setup, and each style keeps its own progress. Tools you already use, including a content blocker, password manager, masked card, or email alias, skip matching steps. Each step can be opened in the explorer, marked done, or hidden and restored. The plan saves progress, hidden steps, and choices on this device and has a Reset plan control. It keeps a quiet progress count and does not use popups, streaks, or reminders.

## v1.29.6

**What's new**

- Move Last 7 days directly below Start here in the Explorer (prototype A) on the Your Footprint preview page, so the weekly handover chart appears before the data-type explorer and the company list.

## v1.29.5

**What's new**

- Improve the Explorer (prototype A) on the Your Footprint preview page (`footprint-preview.html`, served by `npm run dev`). Start here now uses accurate review wording: flagged sites are called Sites to review, the count shows the total, and the top site appears only in the Site to look into column. The weekly digest moves below the explorer and companies, and its header names the weekly score line so it is not confused with the below-50 warning sign line.
- On phones and tablets, the Explorer picker is a compact data type menu, so the site list starts near the top of the card. On desktop, the picker is a single-choice list with a clear selected state and stays in view while you scroll the site list.
- Filter summaries and site counts follow the active search, data type, and filters. The Flagged to review badge shows how many sites match the other active filters. Company rows align their evidence and coverage columns, and each Show sites button names its company.

**What's fixed**

- The Explorer's card titles and company names are headings, company rows form an ordered list with proper expand controls, and jump actions move focus to the results heading instead of leaving it off screen.
- The page header now states both the sites that hold personal data and the sites analyzed on this device, so the two counts no longer look contradictory.
- Start here no longer overflows at tablet widths. Allow controls explain their effect next to the site list, and the warning bars and weekly chart marks use a darker amber in the light theme for better contrast.
- Keyboard focus rings are easier to see in the light theme.

## v1.29.4

**What's new**

- Improve the Explorer (prototype A) on the Your Footprint preview page (`footprint-preview.html`, served by `npm run dev`). Start here is now one card with three equal columns, each with a heading, its own action button, and, for forgotten sites, the reason each site is listed. The Last 7 days card is shorter, the data-type picker uses full-width rows on phones, the Order by control stays on one line on phones, and company rows put the coverage bar and Show sites button in one right-hand column.

## v1.29.3

**What's new**

- Rework both Your Footprint design prototypes in the developer preview page (`footprint-preview.html`, served by `npm run dev`) into compact, visual call-to-action pages. The Explorer keeps the data-type picker and adds a warning bar per data type, a seven-day handover chart, attention-first sorting, five site rows until you ask for all, and a tighter company list. The Advisor adds a compact weekly digest, three numbered action cards, a stacked chart of warning signs by company with a spotlight and factor tiles, and a site shortlist that shows only sites with a warning sign until you ask for all.

## v1.29.2

**What's new**

- Rework both Your Footprint design prototypes in the developer preview page (`footprint-preview.html`, served by `npm run dev`) into a call-to-action layout that uses only shadcn primitives and semantic theme tokens. Explorer keeps the data-type picker and adds a Start here section, per-site next steps, and tracker companies that can be ordered by warning signs or by site coverage, with factor counts and practical advice. Advisor adds an ordered action plan, expandable company dossiers with the same ordering, factor counts, and advice, plus a site shortlist. The custom field palette, hero card, map, and charts are removed.

## v1.29.1

**What's new**

- Rework the two Your Footprint design prototypes in the developer preview page (`footprint-preview.html`, served by `npm run dev`). The Explorer adds a summary panel with the last 7 days and a data-type picker beside the sites holding that data. The Atlas adds an exposure map, a seven-day handover chart, and spotlight cards for sites worth a second look. Both show tracker companies as a compact grid.

## v1.29.0

**What's new**

- Add two Your Footprint design prototypes in a developer preview page (`footprint-preview.html`, served by `npm run dev`): a ledger with an insight rail, and a bento overview with a handover chart and site cards. Both read the same footprint report and use the shared shadcn components.

## v1.28.0

**What's new**

- Rankings & Stats can now filter and sort sites by any score driver: tracking, cookies, input fields, fingerprinting, reputation, or privacy policy. Pick a driver from the Score driver menu, or click a detector in What drives the scores, to see every site with a score for that driver, lowest first.
- A driver column appears while its filter is active. Click its header to show the best scores first. Unrated privacy policies stay out of the policy list and average, as they stay out of the site score.
- Each detector in What drives the scores now has an All sites link, so you can open the full list instead of only the two lowest sites.

## v1.27.2

**What's fixed**

- The remaining controls outside the main pages now follow the shared design rules. Overview's activity log uses the shared empty states and labeled toolbar buttons, Settings domain buttons match the height of their inputs, and the site details filter uses the standard select height.
- Toast status icons use the light and dark tone colors, and icon-only buttons in the theme menu, row menus, password field, notifications, and side panel lock action now have accessible names and titles.
- Import and export dialogs, Help topic cards, and the site details sheet use shadcn/ui controls and consistent focus styles.

## v1.27.1

**What's fixed**

- The dashboard, side panel, and popup now share one design system. Page headers, cards, tables, empty states, filters, badges, and settings rows use the same shadcn/ui primitives, spacing, radii, and light and dark colors.
- Hardcoded colors on Rankings & Stats, Your Footprint, the activity log, site details, and Settings were replaced with shared theme helpers, so labels and status badges stay readable in both light and dark mode.
- The activity log on Overview is now wrapped in a card with its own title and description, matching the tables on Rankings & Stats and Your Footprint.

## v1.27.0

**What's new**

- Rankings & Stats now opens on a ranked table of every analyzed site, lowest safety score first, with a summary strip above it and a score distribution and detector breakdown beside it. The table replaces the activity volume chart, Top Offenders leaderboard, threat categories pie, Risk Breakdown, and score histogram from the old page.
- The table sorts by site name, safety score, findings, trackers, or last analyzed, searches by domain, and filters by safety band from the toolbar or by clicking a band in the score distribution. Each row shows the score and band, visit count, the personal data types recorded there, recorded findings, tracker companies, and when the site was last analyzed. Clicking a domain opens the site details panel. Lists longer than 50 rows show the first 50 rows with a button to show all matching sites.
- The summary strip shows the sites analyzed, the sites below your safety threshold, findings recorded, tracker companies, and sites holding personal data.
- The detector breakdown shows the average score for each of the six detectors, how many sites each detector flagged, and the lowest-scoring sites for that detector, with links to their details. Unrated privacy policies are left out of the policy average, as they are left out of the score.
- Your Footprint and Rankings & Stats now share one score badge and sortable column header, so score colors and sort behavior stay the same on both tables.

## v1.26.0

**What's new**

- Your Footprint is now site-first. One card holds two tabs: **Sites**, a sortable table with one row per site that holds personal data, and **Tracker companies**, a ranked table with coverage bars and expandable site lists.
- Each site row shows the data types it holds, the flags with their reasons, the last seen date, the safety score, and the Allow toggle. The toolbar searches by domain, filters by data type, and narrows to sites that might be forgotten or sites you allowed.
- The weekly digest is a compact strip above the table. It shows the personal information entered in the last seven days, the sites below your threshold, and the tracker companies seen, with a note when no personal information was entered.
- Clicking a site opens the site details panel from either tab.

**What was fixed**

- The weekly digest now groups tracker companies the same way as the tracker list, so names like Google LLC and Google show as one company.
- The Allow control stays disabled until the stored allow list has loaded, so a quick click cannot replace an existing list. Removing a site also clears every allow-list entry that covered it, not only the first one.

## v1.25.7

This release covers everything since v1.25.2. Versions 1.25.3 through 1.25.6 were merged but never tagged, so their notes are included here.

**What was fixed**

- The weekly digest at the top of Your Footprint now fixes its seven-day window at the moment the page opens. The window used to be recomputed during render, so the week could shift while you were reading it.
- Spanish, French, and German now translate the weekly digest and the password show and hide controls, so those strings no longer fall back to English.
- The dashboard sidebar header now shows the full **TraceGuard Dashboard** title. At 18px the string needed 199px in a 200px slot, so any font wider than Inter, or a scrollbar, cut it to **Dashbo** followed by an ellipsis.
- The **Grade:** label on a site's detail page now has a space before the letter, so it reads **Grade: E** instead of **Grade:E** under Privacy Policy and Connection Security.
- The weekly digest toast now opens Your Footprint instead of doing nothing when clicked, and its redundant **View digest** button is gone: the whole toast is the control, including with the keyboard. The digest is a **Last 7 days** section at the top of Your Footprint: the personal-info entries by field type, the sites below your safety threshold with their scores, and the tracker companies seen on those sites.
- Each weekly digest is now kept in the notification list, so it stays readable after the toast has gone. Its entry in the bell opens Your Footprint.
- The weekly digest toast now stacks its title and summary instead of squeezing them into one row, and its summary uses the right singular or plural wording, so a single site reads "1 site" rather than "1 sites".
- The phishing blocklist now loads on the first reputation check, not only at install and browser startup. Chrome stops an idle service worker and wakes it for a navigation without firing either event, so the list came back empty and every site, including domains in the bundled feed, read as **Clean**. A domain from `phishlist.json` now scores 0 for reputation.
- A page served over plain HTTP is capped at 49 (Fair), and a page with no privacy policy at all is capped at 79 (Good). Detector scores alone used to let a fresh HTTP page with a card form reach 93 (**Excellent**).
- Expected-use exemptions for personal data now require a privacy policy the extension can verify through ToS;DR. A login form on an unrated site no longer exempts a password or 2FA code, which is the shape of a fresh phishing page. The confirmation card appears instead, and trusting the site still adds it to the allow list.
- Exporting a backup no longer reports **Export Failed**. Chrome reports a download as `in_progress` before `complete`, and the export treated the first state as a failure. It now waits for a terminal state, catches a file that finished before the listener attached, and stops waiting after a minute instead of leaving the dialog stuck.
- Saving a theme no longer closes Settings. The theme provider was keyed on the saved theme, so every theme change remounted the app and unmounted the open dialog.
- **Trackers found** now shows the analyzer's raw tracker count. It used to show the weighted number that feeds the tracking score, so a site with 5 trackers could read "Trackers found 25" next to "Known trackers 5".
- The privacy score no longer dips while the personal-info confirmation card is open. A handover was priced before its verdict, so trusting the site visibly pushed the score back up. Provisional entries are now excluded until the card is answered.
- A second field typed while the confirmation card is open is now recorded and settled with the same answer instead of being dropped. Declining a card also no longer suppresses later cards for that site, matching the card's promise that TraceGuard keeps warning.
- The Settings dialog is taller, so a tab's last card is less likely to be cut off at the bottom.
- A long translated dashboard title now truncates with an ellipsis instead of being cut mid-word, and the password reveal button's accessible label goes through the translation layer.
- The dashboard now applies the saved theme as soon as settings load. It used to stay light when the saved theme was dark, because the theme provider kept its initial system value.

## v1.25.2

**What was fixed**

- Pausing TraceGuard now stops new personal-info events as well as site analysis. The personal-info path no longer keeps recording and scoring entries while the extension is off.
- The personal-info confirmation card now translates the field type and the other data the site already holds, instead of showing English labels inside Spanish, French, and German text. It also no longer repeats the field type in the sentence.
- A page can no longer reach the confirmation card's **Trust this site** button and click it. The card uses a closed shadow root, so only the user can vouch for the site.
- Encrypted notifications, detector logs, and the cross-site ledger are no longer rewritten as empty when the vault cannot decrypt them. The read-modify-write paths stop and record the failure instead of deleting stored records.
- A failed vault flush now reports back to the UI instead of leaving the unlock request unanswered.
- The network monitor caps the per-tab `Set-Cookie` list at 500 entries, so a page cannot grow it without bound.
- Chrome 114 or newer is required, matching the side-panel API the extension already uses.

## v1.25.1

**What was fixed**

- The three Overview stat cards now use the width actually available instead of the 1024px viewport breakpoint. They stay in three columns in a compressed window and wrap only when a card would be narrower than 220px.
- The weekly digest, personal-info card, policy-report, help, and local-AI strings now have Spanish, French, and German translations. The Release workflow fails before packaging if a user-facing string is missing from a shipped language.

## v1.25.0

**What's new**

- The personal-info confirmation card now shows what the ledger already knows before you choose: whether this site already has this data, how many other sites hold it, and what else this site already has. **Keep warning me** is the primary action; **Trust this site** is secondary.
- A weekly privacy digest appears as an in-app toast at most once a week. It summarizes recent personal-info entries, low-scoring sites, and tracker companies from data already on this device. Settings, **Notifications** has a **Weekly digest** switch.
- A missing privacy policy is explicitly a red flag in the WSS: it scores 25 at full weight, and the policy row shows its grade instead of a dash. Only a policy that exists but has no ToS;DR rating (50) is neutral and excluded from the calculation.

**What was fixed**

- The network monitor stores requests under opaque keys and keeps full URLs only in an in-memory lookup used for error updates. Request paths, queries, and fragments no longer appear in stored network data.
- The background page-analysis handler now lives in `src/background/handlers/page-analysis.ts`. A new message-route test covers the listener, telemetry queue, and handler together.
- CI runs on `dev` as well as `main`.

## v1.24.4

**What was fixed**

- Export now asks for your existing vault password and verifies it before writing a file, instead of accepting a separate export password. An encrypted backup uses that password, so the same password that unlocks TraceGuard restores it. A wrong password is rejected before anything is written, and a plaintext export still requires the password as confirmation.
- Settings, **About** lists recorded errors newest first, so the latest failure is at the top of the list instead of the bottom.

## v1.24.3

**What was fixed**

- The site cache is now split into 64 encrypted shards. A page analysis writes one shard instead of decrypting and re-encrypting the entire cache, so navigating no longer gets slower as the cache fills. Existing caches are migrated once on the next unlock.
- Settings, **About** has one **Diagnostics** toggle instead of a developer stream, a copy button, an export button, and two separate clear buttons. Turn it on to see recorded errors; turn it off to clear them. The list also clears when the browser restarts.
- Export is encrypted by default and asks for a password. A plaintext backup is now an explicit choice, and an export while the vault is locked is refused instead of producing a backup that silently leaves the encrypted history out.
- Policy discovery no longer follows a page's policy link to a different registrable site or to a private, loopback, or link-local host. ToS;DR document links are still allowed, and private hosts are filtered there too.
- Updated `dompurify` and `zod` to patched releases so the production dependency audit passes, and fixed the three lint errors in the response reader, the policy sentence splitter, and the policy report callback.

## v1.24.2

**What was fixed**

- Settings, **Domain Lists** shows the trash can on each allowed and flagged site again, instead of a **Delete** text button on every row. The icon keeps an accessible label and a tooltip naming the domain, so the row still says which site it removes.
- The three stat cards on **Overview** now sit on the same grid as the score and trend charts above them. They used to switch column count at their own widths and space themselves 16px apart while the charts used 24px, so at most window sizes three cards were squeezed into two columns and the third sat alone on a row of its own.

## v1.24.1

**What was fixed**

- Automatic local policy reports now check that the selected, policy-capable Ollama model is actually loaded before reading a policy page. A stopped Ollama server, an unloaded model, or the summaries-only `qwen3.5:0.8b` will not open a policy tab.
- Local policy reports now fetch and parse static policy pages without opening tabs first. A rendered tab is used only as a fallback when the fetched HTML does not contain readable policy text.

## v1.24.0

**What's new**

- Optional local summaries use the Ollama model you run on this device. Current-site summaries send the domain, score, tracker and cookie counts, and ToS;DR grade when present. Overview summaries send aggregate site/visit counts and up to five domains with their visits and scores.
- Summary input is limited to stored facts, never page text, sensitive field types, typed values, tracker URLs, or the personal-data ledger. Output is discarded if it adds an unsupported number, domain, or named entity. Summaries are not saved.
- The feature is off by default. Turn it on in Settings, set the installed `qwen3.5:0.8b` model, and allow the installed browser extension's origin in Ollama's `OLLAMA_ORIGINS`. No new permission prompt is needed because the extension already has broad site-analysis host access.
- This uses Ollama rather than a browser-specific built-in model, so the implementation can be tested across Chromium-based browsers. The next provider checkpoint is the bundled WebGPU model, after this Ollama checkpoint works.
- A local policy report now follows the shape ToS;DR's Docbot uses, on device: the model picks from a closed list of cases and points at the numbered sentence that supports each one, the extension resolves the sentence, and the score and letter grade are computed from the selected cases. Quotes are exact by construction and the grade is reproducible. The case list is this project's own wording, and `CREDITS.md` records the debt to Docbot and ToS;DR.
- A local policy report no longer requires opening the policy page or pressing a button. The policy section finds the site's policy (ToS;DR's document links, then a link on the page, then common paths such as `/privacy-policy`), first reads static HTML without opening a tab, and uses a marked inactive tab only as a fallback for pages that need browser rendering. The selected model runs on the policy text, and capture tabs never record their domain as a visit.
- The report is kept on this device for seven days, keyed by site, so revisiting a site shows the same points without reading the policy or running the model again. Turning the setting off deletes the stored reports.
- The Dashboard's Privacy Policy section now shows the same local report, with the grade, the points and the model that produced it, instead of `N/A` and zero points. The activity log's **Policy** column reads the same report when ToS;DR has not rated the site, so a row and the panel it opens no longer disagree, and a report that finishes while the dashboard is open fills the column without a reload.
- The report renders in the same rows as a ToS;DR rating, with one line noting that it was generated on this device and has no ToS;DR rating. The model now answers a fixed checklist of cases instead of choosing which ones to report, because a free selection returned one or two points on the same long policy on one run and ten on the next.
- Settings now checks this device's graphics hardware when the local model picker opens, and names the model it can actually run, with the `ollama pull` command to copy. Browsers do not report graphics memory, so the card name is read from WebGL and matched against a table of common GPUs; when the card is unknown, the suggestion stays conservative instead of guessing high. Detect a recommended model already installed and it offers to select it.
- The Settings and Help text now name the models a policy report needs, instead of leaving users on the summary default. `qwen3.5:0.8b` stays the summaries-only default for underpowered laptops. Machines with a discrete GPU or Apple Silicon get three options that all handle summaries, overviews, and policy reports: `qwen3.5:9b` (6.6 GB) is functional from 10 GB of memory, `gemma4:12b` (8.0 GB) is better from 12 GB, and `gemma4:26b` (18.7 GB) is outstanding from 24 GB. All four are Apache 2.0.

**What was fixed**

- Every progress message now moves instead of showing a static `Loading...` or `…`, and the policy report puts a spinner where its grade will appear. Each place shows one indicator, not two: a line of text inside a row or button gets animated dots only, and a page, panel or card that is still loading gets the animated circle only. The dots reflect the real request: they stop when it succeeds or fails, and a failed policy analysis marks the Privacy Policy row so the failure is visible without opening the section.
- The On-device summary no longer stops with "the summary facts are missing or too large to send safely" on the Overview when a busy site has a long domain. The Overview facts are now built within the same 300-character value limit the request checks, so whole findings are kept and the request reaches Ollama instead of being rejected before it is sent. A refusal for missing or oversized facts is now recorded in the diagnostics log instead of failing silently.
- A summary rejected by the evidence check used to be retried with no explanation, so the model repeated the same mistake and the second attempt was discarded too. The retry now names the failure (too long, an unsupported number or domain, or an unsupported claim), and the length bound matches the model's own output budget. The check also accepts `bbc.co.uk` for a fact recorded as `www.bbc.co.uk`, no longer reads an unrelated good score as praise for entering data, and no longer treats the correct disclaimer "not submitted" as a submission claim.
- The summary evidence check no longer discards a valid audit when it says that no form entries were recorded on any site, refers to a site by the numbered label inside its domain, or begins a formatted line with a heading word. The retry now names the exact values the model invented, and the reply budget leaves room to close the JSON object, so a long first answer no longer comes back as invalid JSON.
- Policy reports now ask Ollama for a 16,384-token context. The 30,000 characters of policy text are roughly 8,000 tokens, so the previous 8,000 setting silently cut the end of long policies before the model scored them.
- An HTTP 403 from Ollama now names the real cause and the fix: add `chrome-extension://*` to `OLLAMA_ORIGINS` and restart Ollama. The settings model list, the local policy report, and the Help page say the same, and the refusal is recorded in diagnostics, instead of suggesting the Ollama server is down.

## v1.23.1

**What was fixed**

- The allow control on **Your Footprint** is a proper button in both states: outlined while a site is untrusted, filled while it is allowed, and red under the pointer on an allowed site, so the click that takes it back is visible before you make it. It uses the theme's own colours, so it stays readable in the light and dark theme.
- The **Add** buttons under Settings, **Allowed and flagged** now use the outlined style of the **Export** button on Overview, instead of a solid block that was white on the dark theme and black on the light one.
- Settings no longer runs off a short window. The panel is capped to the height of the window instead of a fixed 600 pixels, so its title and buttons stay on screen. On a phone the six tabs become a row of icons and the content gets the full width, instead of being squeezed into the small strip left beside a 240 pixel column.
- The time-range control on the Overview and Rankings charts no longer lands on top of the card title in a narrow window. It sits beside the title when there is room, and drops below it when there is not.
- A long value in a stat card now wraps inside the card. A site name was the usual one to spill past the card's edge and add a sideways scrollbar to the page. The **Top Offenders** rows also give the site name less width on a phone, so the bar and the counts keep their room.
- In the side panel, the headings on the site detail rows (**Security Headers**, **Fingerprinting**, **Network Requests**) wrap instead of spilling outside the card when the panel is narrow.

## v1.23.0

**What's new**

- **Your Footprint** now lets you allow a site from the row that names it, instead of only while a confirmation card appears mid-form. Each row shows whether the site is allowed, one click allows it, and a second click takes it back. It writes the same allow list you edit under **Allowed and flagged**.
- Allowing a site exempts its handovers from the penalty, so the row says so in one line. It never deletes the record and it never blocks anything: the site keeps what it has, and the page still lists it as a holder.

## v1.22.10

**What was fixed**

- The privacy policy now matches the code: it states that the ToS;DR ratings-catalog refresh is on by default for new installs and sends nothing about the sites you visit, while the per-site lookup stays off by default. It previously said both requests were off.
- Settings, the quick search, and the store listing no longer claim TraceGuard blocks or protects anything. "Allow/Block" is now "Allowed and flagged", "Blocked Sites" is "Flagged sites", and the copy about future tracker blocking is removed, because TraceGuard has no blocking permission. A new test fails the build if that wording returns.
- The sidebar no longer greets you with "Welcome back" or "Ready to browse safely?". It shows how many sites were analyzed, a plain fact instead of an invitation to return.

## v1.22.9

**What was fixed**

- The dashboard, popup, and side panel now set the page's language tag to the language you picked, so a screen reader uses the right voice instead of always reading English. It follows every language change.
- Chart dates and times use your selected language instead of always the US format, so "Jul 4" reads as the local month name in Spanish, French, and German.
- The **Privacy Score** ring and the score history chart are now labelled for screen readers, so the score is no longer readable only by looking at the drawing.
- The dashboard no longer flashes a blank frame before its first paint.
- List rows use stable keys instead of their position, so a row can no longer briefly show another row's data after a reorder.

## v1.22.8

**What was fixed**

- Background-worker failures now reach the diagnostics log instead of a browser console nobody has open. Errors in tab tracking, migrations, auto-lock, the threat feed, the ToS;DR catalog, and the four UI entry points are recorded through the same path as the rest of the extension, so they appear in the **Copy diagnostics** bundle. Deprecation warnings are the only console output left in shipped code.
- The bundled HTML sanitizer (DOMPurify) is updated past the known DOM XSS advisories, and build-only tooling moved to `devDependencies` so the CI security audit gates on dependencies that actually ship. `npm audit --omit=dev --audit-level=high` reports no vulnerabilities.
- Added tests that load the background service worker and mount the popup and side panel, raising coverage of those entry points (popup 0 to 78 percent, side panel 0 to 59 percent) and lifting the overall floor.

## v1.22.7

**What was fixed**

- The **Privacy Score** ring on Overview now matches the shadcn radial chart it is built from. The coloured bar was 12 pixels thick and completely covered the ring behind it; shadcn draws an 8 pixel bar sitting inside that ring, and the bar is now the same 8 pixels.

## v1.22.6

**What was fixed**

- The popup scrolls as one region again. The fixed-height list inside the Privacy Policy accordion swallowed the mouse wheel, so the points past the fold could not be reached; the popup now renders them inline and the panel around them scrolls.
- The popup is pinned to the height Chrome allows for it, so the header and the action buttons stay on screen instead of the content pushing the footer out of view.

## v1.22.5

**What was fixed**

- The Reset button in the unsaved changes bar no longer wiped every setting back to factory defaults. It is now Discard changes, which reverts the form to your last saved settings. Restoring factory defaults is a separate Reset to Defaults action in the Data tab, with its own confirmation, and it keeps your activity logs and site lists.

## v1.22.4

**What's new**

- Safety Threshold is now a dropdown of named bands instead of a 0 to 100 slider, and it moved to the Notifications tab next to the alerts it controls. The choices are Critical only (below 20), Poor or worse (below 40), Fair or worse (below 60), and Good or worse (below 80).
- The default threshold is now 60 instead of 50, so sites rated Fair or worse trigger an alert. A value that is not one of the presets is kept and shown as a custom option.
- Data Retention is now a dropdown of preset windows (7, 14, 30, 60, and 90 days) instead of a slider.

## v1.22.3

**What was fixed**

- The Website Safety score now shows an X in a circle for an unsafe site (Poor and Critical) instead of a warning triangle. Fair sites keep the triangle, and Good and above keep the check, so the icon matches the score's color bands.

## v1.22.2

**What was fixed**

- An F grade for security headers now shows in red instead of gray, matching the other failing grade instead of looking neutral.
- The Reputation and Security Headers rows no longer reuse the TraceGuard logo icon. Reputation now uses a verified-badge icon and Security Headers a server icon, so each row is recognizable at a glance.

## v1.22.1

**What was fixed**

- Restored visibility and clickability of the settings modal close button by ensuring it renders above the banner overlay with z-50 stacking.
- Removed unnecessary trailing bottom margin from the Storage Used card when progress indicator is absent.

## v1.22.0

**What's new**

- New installs now refresh the privacy-ratings catalog every 7 days by default, so policy ratings stay current. The refresh downloads the same public ToS;DR catalog for everyone and sends nothing about the sites you visit.
- Existing installs keep the ratings refresh off until you choose a schedule in Settings, and Live Rating Lookup stays off by default because it sends the domain of the site you visit.

## v1.21.6

**What was fixed**

- The unsaved changes banner in settings now extends edge-to-edge across the top of the content area instead of being inset by padding.

## v1.21.5

**What was fixed**

- Safety badges in the activity log and in site search showed the raw lowercase level (for example "excellent") instead of the translated label. They now use the same label as the rest of the interface.
- Two tracker categories ("Anti-fraud" and "Functional") and the "security code" personal-data field type had no translation.
- The translation test now also covers the values the interface looks up dynamically, such as safety labels, tracker categories, and field types, since those cannot be found by scanning literal calls.

## v1.21.4

**What was fixed**

- The remaining user-facing strings that were fixed in English are now translated: the PII warning card and notification explanations, the "Live Rating Lookup is off" notice, and three accessibility labels (closing a toast, the sidebar toggle, and the chart range selector). The PII explanations are looked up dynamically, so the translation test now reads them from their source as well.

## v1.21.3

**What was fixed**

- The sidebar's labels ("Sidebar", "Toggle Sidebar", and the mobile sidebar description) are now translated like the rest of the interface, instead of being fixed in English.

## v1.21.2

**What was fixed**

- Strings that had no Spanish, French, or German translation no longer fall back to English. The gaps were in the import and backup dialogs, the vault lock screen, the two new privacy controls, and the Privacy Policy rating date.
- A test now fails when a user-facing string is not translated into every shipped language, so a new string cannot ship untranslated. It also fails if a string is built dynamically, since those cannot be checked.

## v1.21.1

**What was fixed**

- The two new privacy controls now use the same short title-case labels as the rest of Settings: **Live Rating Lookup** and **Ratings Refresh**. Their descriptions state the privacy cost in the same one-line style as the other settings.

## v1.21.0

**What's new**

- The **Privacy Policy** section now shows when its rating data was captured, for example "Ratings data from Aug 12, 2026". With the background refresh and the per-site lookup both off by default, this makes it clear how current a grade is instead of presenting an old one as current.
- The date reflects when the extension took its copy of the rating, not when ToS;DR last edited the service, so a rating that has been stable for a long time is not mislabelled as out of date.

## v1.20.0

**What's new**

- The privacy settings are now two independent choices, each named for what it does and what it costs:
  - **Live Rating Lookup** fetches a rating from tosdr.org for a site that is missing from our data or whose rating is old, and its description states that it sends the site's domain to tosdr.org.
  - **Ratings Refresh** fetches ToS;DR's public ratings catalog on a schedule you pick, and its description states that it does not reveal the sites you visit.
- Keeping ratings fresh in the background no longer requires the per-site lookup. A privacy-conscious user can keep ratings current without sending a domain on every visit.
- Phishing protection now updates on its own and is not affected by either ratings setting.

**What was fixed**

- The background ratings refresh is off by default and no longer inherits the old **Database Refresh** interval. Existing installs that had an interval start with it off, so nothing fetches from tosdr.org until you choose to.
- A visited site's rating is re-checked against its own seven-day staleness window, separate from the background schedule.

## v1.19.0

**What's new**

- **Live rating updates** now also refresh ratings in the background. With it on, the extension pulls the ratings that changed in ToS;DR since the bundled data shipped, so a site you visit shows a current rating even between releases. The first check runs right after install, and later ones follow the **Database Refresh** schedule. This reveals nothing about the sites you visit: it fetches the same fixed catalog for everyone, unlike a live lookup.
- Privacy ratings are re-checked based on the **rating's own age**, not the age of the whole bundle. Once the bundled data is a week old, only sites whose ToS;DR record is actually older than your refresh interval are re-checked, instead of every site.
- The **Database Refresh** setting now says what it does: it refreshes the threat feed on that schedule and re-checks privacy ratings once they are that old. When **Live rating updates** is off, a note under it says privacy ratings will not update.

**What was fixed**

- The dead single-file privacy-ratings fallback that shipped alongside the sharded dataset is gone, removing about 1.6 MB of unused data from the package.

## v1.17.0

**What's new**

- Services ToS;DR has catalogued but not graded are now bundled too. A service can have a list of points on file while its rating is N/A, such as Anthropic (Claude); those were skipped entirely before and read as no information. They now resolve with a grade of N/A and the points ToS;DR does have.
- The dataset build reports its progress: each catalog page, and a running count of fetched, reused, and skipped services with an estimated time left.

**What was fixed**

- A catalogued service with no grade is no longer treated as dangerous. It scores neutral, the same as a privacy policy link found but not rated, instead of falling through to the lowest local score.

## v1.16.0

**What's new**

- The bundled privacy-policy ratings now cover the whole ToS;DR catalog instead of its first 500 services. Sites such as Instructure (Canvas) and Anthropic were outside that cut and showed no policy rating; the build now pages through the full catalog, so any service ToS;DR has rated resolves.
- Rebuilding the catalog only refetches services whose ToS;DR record has changed. Services that have not moved are reused, so only the first build is slow.
- The ratings ship as a small always-resident index plus detail shards, so the dataset is no longer held in memory all at once and cannot balloon the extension's memory as it grows.

## v1.15.2

**What was fixed**

- Live rating updates work again. ToS;DR returns a site's grade as a plain letter on its list and detail endpoints, but as an object on its search endpoint. The lookup passed that object to the grade converter, which threw, and the error was swallowed. Every live lookup came back as "not found" even for a site ToS;DR had rated, so sites like Instructure showed no policy rating.

## v1.15.1

**What was fixed**

- The site details panel no longer runs words together. The **Personal Data Fields** row read "This page asks for yourpassword" and the **Reputation** rows read "This site has aclean reputation" and "flagged assuspicious or unsafe", because the sentence and the bolded label were rendered without a space between them.
- The **Fingerprinting** section no longer claims more than it knows. Where it said "your device identity is safe here", it now says only that no fingerprinting scripts were detected, which is what the scan actually checks.
- The **Fingerprinting** risk value is now shown in the selected language ("High risk") instead of the raw "high" it stored, matching the label already used on each row below it.
- The score in the panel header is labelled **Safety score**, with a note that higher scores are safer, so the number reads as a 0 to 100 safety score rather than an unexplained figure.

## v1.15.0

**What's new**

- Domain names across the dashboard are now links to the site details panel. In **Overview**, on the **Rankings & Stats** Top Offenders leaderboard, and on **Your Footprint**, clicking the domain itself opens the same breakdown of trackers, cookies, inputs, connections, and policy that Overview previously hid behind its ⋯ menu. On **Your Footprint**, the sites listed under a tracker company open the same panel, so a site's full record is reachable from the company that was seen on it. The row still does what it did before: in Overview it expands the visit history, and on Your Footprint it expands the other kinds of data the site holds.

## v1.14.4

**What was fixed**

- The trust summary at the top of **Your Footprint** is gone. It read "{{percent}}% of the data you entered went to sites we could vouch for" above a page whose job is to list what you handed over and where it went, and a reassurance there did not belong.

## v1.14.3

**What's new**

- Your **Privacy Score** is now a status score, not a running tally. It is read from what you have handed over and keeps charging for it: a password or a card entered on a risky site stays expensive for a long time, while an old handover slowly fades. It is recalculated from the same handovers shown on **Your Footprint**, so the two can no longer disagree. Your number will change when you update, because it is derived from the record rather than from a total built up visit by visit.
- Safer browsing still pays off, just not as points for a visit: a handover on a high-scoring site costs much less than the same handover on a poor one, and expected use (a login, a one-time code, or a checkout on a site we can vouch for) costs nothing.
- System notifications are now rationed. You get at most one warning per site per browser session, and a critical alert about the same site will not repeat within half an hour, so navigating back and forth across a few poor sites no longer produces an alert for each one. A session shows at most five system notifications whatever their severity. Nothing is lost: every alert still appears in the in-app notification list, which is the record rather than an interruption, and a skipped system notification is logged with the rule that skipped it.
- The score chart on **Overview** is now titled **Privacy Score History**, so it reads as the record of how your number changed rather than a second copy of the dial beside it.

**What was fixed**

- The score no longer moves when you visit a site. Safe-site recovery and the safe-streak bonus are removed. Both rewarded the sites you happened to land on rather than a choice you made, which is circumstance and was easy to farm by refreshing. Time is now the only thing that raises the score, through the decay of older handovers.
- The **Safe Streak** card is gone from the side panel, having already been removed from Overview. It counted consecutive visits to sites that scored well, which is mostly circumstance rather than a choice.
- **Overview** shows your Privacy Score from your first day instead of **No data yet**. The score is derived from what you have handed over, and browsing on its own writes nothing to the score history, so a fresh account had nothing to chart until the first handover or the next day's automatic snapshot. Creating your account now records the starting point, so the dial reads 100 and the chart has a line from the start.
- The caption under the **Privacy Score** dial no longer says the score comes from the sites you visited. It does not: the score is derived from the personal data you have entered and how risky each site was when you entered it.
- **Help** now describes the same score the rest of the app does. It said the score falls when you visit risky sites and updates as you browse, and it now names what the number is made of: the personal data you have entered, how risky each site was, and the slow recovery as older entries age.
- The **Read your browsing history** permission note no longer credits the Privacy Score. That permission follows the active tab, so the badge, the side panel and the dashboard show the site you are on.
- A site whose analysis has aged out of the cache could show a score that disagreed with the popup and the side panel, because the dashboard's fallback weights omitted the fingerprinting detector. The fallback now reads every weight from the same table the score itself uses.

## v1.12.0

**What's new**

- **Your Footprint** is browsable now. Tap a tracker company to see the sites it was seen on, which is a list you can paste into a blocker and actually act on, and tap a site to see the other kinds of data it holds. A site with your email usually has more than that, and the only way to see it before was to read every card.
- The **Privacy Score** ring says what moved it. Where it only said "Showing current privacy score", it now names the most recent handover that cost points ("Last drop: 8 pts from password on example.com"), and its description states the basis of the number: the sites you visited and the data you entered.

## v1.11.0

**What was fixed**

- The **Cross-site Network Requests** card is gone from Overview. It measured how much third-party code the pages you happened to open pull in, which is not your choice, and it sat beside cards that do report something you can act on.
- The **Sensitive Data Targeted** card is gone from Rankings & Stats. It listed the kinds of data you entered, which **Your Footprint** already shows with the sites behind each one. The same data in two shapes made both harder to read.
- The percentage trends are gone from the remaining Overview cards. A percentage implied a decision you could make about the number, and whether a page loads trackers is mostly the page's choice rather than yours.
- **Rankings & Stats** no longer describes itself as gamified. A ranking invites comparison; the page reports what happened.
- The safety bands under **Avg. Site Safety** describe the state ("Mostly risky sites") instead of coaching ("keep it up!"). The average across the sites you visited is not a grade you earned.
- Your Footprint's second section is titled **Tracker companies on your sites** rather than "Who has seen you", which read as an alarm about something you cannot act on directly.

## v1.10.6

**What was fixed**

- The record of which sites hold a given piece of your data is now bounded at 500 sites per data type, with the oldest dropped first. It was the only collection with no limit at all, growing with every new site for as long as the extension stayed installed. The cap is far above what normal use reaches, and it is applied both when an entry is written and when buffered entries are merged after the vault is unlocked.

## v1.10.5

**What was fixed**

- Tracker categories can no longer arrive as raw database strings. The category a tracker is filed under now comes from a fixed list, so a category this build does not recognise reads as Unknown rather than leaking an internal name into the site details. Trackers that fingerprint your device, consent managers and bulk email collectors also get their own accurate categories instead of an unmapped one.
- A tracker's organisation now prefers Disconnect's curated company name, which names the parent company, over Tracker Radar's owner, which sometimes holds a product name instead. The same tracker could previously be filed under two different organisations depending on which database answered first. This applies to pages analysed from now on.

## v1.10.4

**What was fixed**

- Nothing in the dashboard credits TraceGuard with blocking any more. Cookies, trackers and requests that never loaded were labelled **Blocked**, which read as protection this extension provided. It provides none: it holds no blocking permission, and the status only means Chrome reported the request as blocked by the client, so your browser or a different extension is what stopped it. They are now labelled **Stopped by browser**, and the summary on the network section names the actor outright. Sites you visited before this change still show their counts correctly.

## v1.10.3

**What was fixed**

- A handover is now written to **Your Footprint** at the moment it happens, instead of when the follow-up question is answered. When TraceGuard asked "Is this website safe?", the record of what you had already entered waited up to two minutes for your answer, held only in the worker's memory, so if Chrome shut the worker down while the card was on screen the entry vanished and the site never appeared. The card still decides whether that entry costs you score; it no longer decides whether the entry exists.
- A card left unanswered because the worker was replaced is now settled on the next start, with the penalty an unanswered card always carried, rather than sitting unresolved. If you do answer a card after the worker has been replaced, your answer is now applied instead of being discarded.

## v1.10.2

**What was fixed**

- A detected handover could be dropped without a trace. When you typed into a sensitive field (a login, a card, an address), the page sent the detection to the extension's background worker and never checked whether it arrived. If the worker happened to be restarting at that moment, the event vanished, and a lost event looks exactly like one that never happened: the site is simply missing from **Your Footprint**. A failed send is now written to the diagnostics log. What gets stored is unchanged; the difference is that a loss is visible instead of silent.

## v1.10.1

**What was fixed**

- **Add Manual Log is removed.** It let anyone hand-write a site visit, a safety score, a tracker count, a policy grade and more, with no analysis behind it, and it was available to every user rather than only in developer mode. Every figure in the dashboard is derived from that record, so the form could fabricate the very numbers the page exists to report.
- The **PII Risk Events** card is replaced by **Sites Holding Your Data**. The old card counted risk events, which is a scoreboard you cannot act on. The new card shows how many sites hold something you entered, names the kinds of data underneath, and opens Your Footprint when clicked.
- The Overview and Rankings pages no longer read the `blocked` flag from network summaries when counting cross-site requests. That flag means the browser or another extension blocked the request, not TraceGuard.

## v1.10.0

**What's new**

- The Overview heading now states the basis of the numbers below it: a line showing how many sites the analysis covers. It is there so a low count reads as "few sites analyzed" rather than "low risk". The same denominator already appears in Your Footprint.

**What was fixed**

- The **Safe Browsing Streak** card is removed. It counted consecutive visits to sites that scored well, which is mostly circumstance rather than a choice, and a single link could reset it to zero. Rewarding visit outcomes teaches people to avoid risk signals instead of risk. A streak will return built on actions you take, once those actions exist.
- The **Sites Analyzed** card is removed. As a standalone figure it measured the extension's own work rather than your habits, and it grew forever without telling you anything. The count is still recorded and is still shown where it does work, as the denominator in "on 18 of 30 sites".

## v1.9.2

**What was fixed**

- Logging in no longer shows up in **Your Footprint** as a physical-address handover. A field labelled with an "email address" (GitHub's login is labelled "Username or email address", and many forms label the field "Email address") was classified as a street address, because the address detector matched the word "address" inside that phrase. Such fields are now recorded as email, and other non-physical uses of the word ("IP address", "wallet address") are no longer read as addresses either.

## v1.9.1

**What was fixed**

- The Rankings & Stats card titled "Total Threats Blocked" now reads **Total Threats Detected**. The number counts detector results that flagged a risk, not anything blocked. TraceGuard has no blocking permission and cannot block a request, so the old wording credited it with protection it never provided.
- Removed an unused `leaderboardConfig` block from the rankings page. It held a second "Threats Blocked" label that was never rendered and no longer described what the code counts.

## v1.9.0

**What's new**

- The extension icon now shows the **Website Safety Score (WSS)** as a live badge on the toolbar icon. The badge updates every time you navigate to a new page and reflects the score for that specific tab, so switching tabs shows the correct score for each one. The badge is color-coded using the same palette as the rest of the extension: green for safe (60-100), yellow for fair (40-59), orange for poor (20-39), and red for critical (0-19). The badge is blank while a page is loading or on browser internal pages.

## v1.8.0


**What's new**

- A new **Your Footprint** page in the dashboard. It turns the data TraceGuard already stores on your device into two lists about you rather than about the websites you visit:
  - **What you have handed over** lists each kind of personal data you have entered (email, password, card, and so on), which sites received it, and when it was last seen. Sites you visited only once, have not visited in a long time, or that scored poorly at the moment you entered your data are marked as ones you may have forgotten.
  - **Who has seen you** lists the tracker companies whose code loaded on the sites you visited, ranked by how many of your sites each one covered, so a company on dozens of them stands out from one on a single page.
- The page is read-only: it reports what was recorded and gives you nothing to click yet. It never sees the values you type, only the type of field.
- No new permissions are requested, nothing leaves your device, and the page is translated into Spanish, French, and German like the rest of the interface.

## v1.7.10

**What was fixed**

- The Rankings & Stats chart colours from 1.7.9 are reverted. The Web Safety Score Distribution, the Risk Breakdown severity badges and bars, the Sensitive Data rows, and the Threat Categories donut look and behave the same as they did in 1.7.8.

## v1.7.8

**What was fixed**

- The Privacy Score colour and score ring changes from 1.7.7 are reverted. The dashboard ring, the side panel bar, and the score number look and behave the same as they did in 1.7.6.

## v1.7.6

**What was fixed**

- The Overview page header now has a subtitle describing what the page shows (your privacy score, activity trends, and the sites you have visited), matching the Rankings & Stats page. It is translated in Spanish, French, and German like the rest of the interface.

## v1.7.5

**What was fixed**

- The Overview page has a top-level heading, so screen readers and the document outline see the same structure as the Rankings, Activity, and Settings pages.
- Locking the extension, clearing activity logs, and resetting your score now use the app's own confirmation dialog instead of the browser's plain confirmation box. The dialog follows your light or dark theme, is translated, and can be dismissed with the keyboard.
- Animations are turned off when your operating system is set to reduce motion. Slide, pulse, and chart animation no longer play in that mode.
- Page analysis no longer rescans every label in the document once per input field. On form-heavy pages this removes a large amount of duplicate work from each analysis.
- The Overview page reads the detector weights from the same source as the score itself, so its fallback can no longer disagree with the popup and the side panel.
- The "no data yet" hint on the score chart now meets the contrast requirement instead of rendering below it.

## v1.7.4

**What was fixed**

- Importing a backup now checks the file before writing anything. A malformed file can no longer leave half-restored settings, a non-list allow list, or an app state the rest of the extension cannot read.
- Backups larger than 50 MB are rejected with a clear message instead of being read into memory. The extension requests unlimited local storage, so a crafted file had no upper bound before.

## v1.7.3

**What was fixed**

- The vault key is no longer exposed to web pages. The extension used to open `chrome.storage.session` to untrusted contexts, and that area holds the key that decrypts your stored data, so a script running on any site could have read it. Developer mode events from the content script now travel through the background worker, which is the only context allowed to write there.
- Unreadable encrypted data is no longer replaced with an empty value. A failed decrypt used to be treated the same as "nothing stored", so one read error could overwrite your site cache, score history, personal-information journal, or notifications with only the newest entry. Those writes are now skipped and the failure is recorded.
- If the extension cannot read your vault settings, it now stays on the locked screen with an explanation instead of showing the account-creation screen. The old behavior let you create a new vault over an existing one and strand every encrypted entry.
- Settings and personal-information messages from the content script are validated before the worker acts on them. A malformed message used to throw inside the listener or store an unreadable value.

## v1.7.2

**What was fixed**

- The release workflow no longer substitutes the pushed tag name into a shell command. A tag containing shell syntax could have run arbitrary commands in the job that holds the Chrome Web Store signing credentials.
- Every dependency advisory is resolved (browserslist, js-yaml, postcss-selector-parser, and vitest with its bundled mocker), so `npm audit --audit-level=high` passes and the CI security gate is green again.
- Test coverage is now measured across the whole codebase, including the background worker, the content script, and the user interface. It previously counted only `src/lib` and the detectors, so the headline number described the least risky part of the extension.

## v1.7.1

**What was fixed**

- Turning on Developer mode now reaches the background worker straight away. It used to read the setting only when it started, so the most useful lines (page scores, reputation checks, personal-information decisions) could be missing from the log until Chrome happened to restart the worker.
- The popup, side panel, and dashboard each read the Developer mode setting for themselves. The popup never did, so anything it recorded at verbose level was thrown away, and it never contributed to the shared log.
- The copied diagnostics bundle now says when the log filled up and older events were dropped, and how many. A timeline that starts abruptly used to look like nothing happened, when in fact the beginning had been discarded.

## v1.7.0

**What's new**

- Developer mode records the full arithmetic behind your privacy score. Every UPS event (visit penalty, PII entry penalty, focus penalty, safe-site recovery, and safe-streak bonus or break) is now written as structured numbers instead of an ASCII tree in a console that disappears.
- The policy pipeline explains itself. Each rating lookup reports whether it came from the dynamic cache, the bundled seed, or a live fetch, whether a cached rating was stale, whether the seed overrode a cached miss, and whether the cloud lookup was disabled.
- Enrichment reports its hit rate. Cookies are counted by whether the Open Cookie Database identified them or the name-length heuristic guessed, and tracker candidates are counted by whether a database recognized them or they were dropped.
- Every personal-information decision is recorded: the gate evaluation (site score, reputation, allow list, reason), whether the confirmation card was shown, duplicate skips, and the penalty arithmetic with the resulting score.

## v1.6.0

**What's new**

- Developer mode now records why every score came out the way it did. Each detector reports its raw observation, its score, and how long it took. Each page reports the weights and the per-detector contributions behind its final safety score, so the arithmetic can be checked from the log alone. Each database load reports its entry count, and each reputation check reports which layer decided the result and how many domains the blocklist holds.
- Page-level detection now reaches the diagnostics bundle. The content script follows developer mode, so tracker counts, cookie counts, sensitive field types, fingerprinting techniques, and the ToS;DR source and grade are recorded. They were previously dropped, because the setting only applied to the background worker and the extension pages.

**What was fixed**

- Missing data is no longer silent. An unreadable or empty bundled database, a blocklist that failed to load, and a score that fell back to a neutral 50 all used to reach a developer console and nothing else. They are now recorded as failures, and a blocklist that never loaded shows up as `blacklistSize: 0` on every reputation check, which is the signal that reputation protection is effectively off.

## v1.5.1

**What was fixed**

- Browser layout warnings such as `ResizeObserver loop completed with undelivered notifications.` are no longer recorded as errors. They are not failures, and on the dashboard they were filling the error log and the Errors section of the copied diagnostics bundle. They still appear in the developer mode timeline, so nothing is hidden.
- Uncaught errors and unhandled promise rejections now name the context that raised them (background, content, popup, side panel, or dashboard). Every one of them used to be reported as "ui", which made a content script crash look like a dashboard crash.

**What's new**

- Developer mode records a scoring summary for every analyzed page: the final safety score plus the score from each detector. This replaces the completion line that the 1.4.3 console cleanup removed, so a score can now be traced back to the detectors that produced it.

## v1.5.0

**What's new**

- Developer mode (Settings, About): a verbose on-device diagnostics log. Turn it on while troubleshooting, then click "Copy diagnostics" to copy a ready-to-paste bundle containing your extension version, browser, every recorded error, and the full event timeline. It is off by default, stays on your device, and is cleared when you close the browser.
- The extension now catches errors that no code path handled. Uncaught errors and unhandled promise rejections are recorded in the background worker, the content script, the popup, the side panel, and the dashboard, so failures surface in the diagnostics bundle instead of disappearing.

**What was fixed**

- Failures that used to vanish silently now leave a trace: detector errors, storage quota exhaustion, page-analysis delivery failures, and first-run check failures are all recorded.
- A thrown error inside the cookie detector no longer looks identical to a clean page in the diagnostics log.
- React crash screens now record the component stack alongside the error.
- Removed the last stray `console.log` from the policy detector.

## v1.4.3

**What's new**

- First click of the extension icon on a fresh install now opens the dashboard's vault-creation page (in both popup and side-panel mode) instead of squeezing account setup into the popup.
- The dashboard sidebar automatically collapses to icons when the window gets too small and expands again when it returns to a normal size.
- Personal-data penalties on risky sites are now gated behind the "Is this website safe?" confirmation card — confirming vouchsafes the site and waives the penalty for that visit.
- The dashboard now recovers automatically after an extension update instead of showing a crash screen when a stale page chunk can no longer be loaded.

**What was fixed**

- Score graph: the 7-day and 30-day tabs now plot each day's closing score (the real trajectory) instead of an average, with a larger history so those tabs show actual data; the donut's up/down delta now matches the chart, and a proper loading state replaced the "No data yet" flash.
- Fixed false-positive personal-data detection: German "ein" fields no longer count as SSNs, and "unit" quantity fields no longer count as addresses.
- Fixed score corruption when a user's score is 0 — penalties and recoveries no longer compute from a baseline of 100.
- Cookie and tracker detection no longer flags lookalikes via substring matches (e.g. `refresh` containing Facebook's `fr` cookie, `notfacebook.com` containing "facebook"), and generic CDNs (CloudFront, S3, etc.) are no longer counted as trackers.
- Overview site logs now show sensitive fields that appeared after the initial page analysis.
- The README badge now links to the live Chrome Web Store listing.

## v1.4.2

**What's new**

- Restored the README screenshots in a tracked `screenshots/` folder after untracking the `docs/` directory.
- Releases now ship with curated "What's new / What was fixed" notes (changelog-driven).

**What was fixed**

- Full ToS;DR privacy-policy catalog (412 graded domains, up from 66) with point-by-point details and document links.
- "Enhanced Policy Analysis" renamed to **Live rating updates**.
- Vault auto-lock now actually re-locks the UI after the timeout.
- PII penalties resolve the correct site's reputation instead of the active tab.
- Locked-vault buffer moved to session storage, matching the privacy policy.
- Same-party tracker/cookie matching no longer treats lookalike domains (e.g. `notexample.com`) as first-party.
- Tracking score computed from the bundled tracker databases.
- Eliminated lost-update races on counter increments.
- Progressive backoff on failed master-password attempts.
- Import/restore for exported backups.

## v1.4.1

**What's new**

- Production-readiness audit remediation (security, correctness, and privacy-policy alignment).
- Bundled ToS;DR catalog and cloud-toggle rename (superseded by v1.4.2 notes).

**What was fixed**

- See the v1.4.2 "What was fixed" list above.
