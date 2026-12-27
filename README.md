# TraceGuard Privacy Extension

![Version](https://img.shields.io/github/package-json/v/luca-liceti/TraceGuard-Privacy-Extension?filename=traceguard-extension/package.json&label=version)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![CI](https://github.com/luca-liceti/TraceGuard-Privacy-Extension/actions/workflows/ci.yml/badge.svg)](https://github.com/luca-liceti/TraceGuard-Privacy-Extension/actions/workflows/ci.yml)
[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Available-4285F4?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/traceguard-privacy-extens/memioiifpdmcllgojjglncadobmhdhlo)

TraceGuard is a local-first privacy journal for Chrome. It scores the sites you visit, keeps a record of the personal data you choose to share, and shows which tracker companies load across those sites. Core analysis and storage stay on your device in an encrypted vault.

[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/traceguard-privacy-extens/memioiifpdmcllgojjglncadobmhdhlo) or [build it from source](#getting-started).

## Screenshots

### Overview
![Your privacy at a glance: dashboard overview with Privacy Score, score history, and activity counts](screenshots/overview.jpg)

The Privacy Score, its history over today, 7 days, or 30 days, and the sites you visited.

### Site details in the side panel
![Site details, beside the page: real TraceGuard side panel next to a YouTube watch page](screenshots/sidepanel.jpg)

Both site grades, detector results, security headers, fingerprinting attempts, and network counts for the current site.

### Your Footprint
![Who holds your data: Your Footprint page with a close-account dialog and a prepared removal request](screenshots/footprint.jpg)

What you handed over, which sites hold it, and a removal request you can copy and send yourself.

### Rankings and Stats
![Find the sites that need attention: ranked site scores, findings, and tracker counts](screenshots/rankings.jpg)

Sites ranked by score, findings, trackers, or last analysis, with data stored on this device.

### Warning on a low-trust site
![A warning before you share: TraceGuard confirmation card on a Whitepages search page after typing a city and state](screenshots/warning.jpg)

When you type personal info on a low-trust site, TraceGuard asks whether you trust it before the entry is settled.

## What TraceGuard Shows

### Two site grades

Every analyzed site gets two separate grades from 0 to 100. They are never averaged:

- **Safe from scams** uses reputation (60%) and sensitive form fields (40%). When domain age is known, a domain younger than a year can lower it by at most 12 points; unknown age changes nothing and a domain a year or older adds no points. A site with a password, card, or SSN form and no rated privacy policy cannot score above 49. A page served over plain HTTP also caps at 49.
- **Respects your data** uses tracking (35%), cookies (20%), fingerprinting (20%), and privacy policy (25%). A site with no privacy policy cannot score above 49. An unrated policy is left out and the other weights are rescaled.

The side panel shows both grades next to one combined Website Safety Score. Rankings and activity logs also use the combined score, which weights reputation 25%, tracking 25%, cookies 15%, fingerprinting 15%, input fields 10%, and policy 10%. A page served over plain HTTP caps the combined score at 49, and a page with no privacy policy caps it at 79. Domain age never changes Respects your data or the combined score.

### Domain registration

Domain age lookup is off by default. When you turn on **Look up domain age when I visit a site** in Privacy settings, TraceGuard reads the public RDAP record for each visited site's registrable domain over HTTPS. Site details then show the registration date and age, the registrar, and how the age affected Safe from scams. Only the domain is sent, with no cookies or credentials. Endings with no HTTPS registry, including `.kg` and `.mg`, read Not available. Saved facts stay on this device, are included in Export, and are removed by Clear data.

### Privacy Score

The Privacy Score is 0 to 100 and is based on open handovers at sites with a weak grade:

- A handover costs nothing when the site is good on both grades.
- Otherwise, the cost uses the field type and the site's weaker grade. SSN and card fields cost most; name and username cost least.
- Visits do not affect the score. Time alone does not change it. Data does not become safer because it is old.
- Marking a site's account closed or data deleted removes that site's handover cost. TraceGuard cannot confirm that a deletion happened.

### Your Footprint

Your Footprint lists each type of personal data you entered, the domains that hold it, and when it was last seen. It also shows:

- Sites that may have been forgotten, such as a site visited once or one where you entered data while it scored low.
- Tracker companies seen across your visits, ranked by how many sites loaded them.
- Traffic by company: page loads recorded since install, as a share of all recorded visits.
- A close-account dialog for every site. Sites in the bundled JustDeleteMe directory get a difficulty rating, steps, and a link to the deletion or help page. Every site gets a prepared removal request to copy, and an email link when the directory lists an address. You can mark a request as sent or mark the account as done yourself. TraceGuard does not send the request or confirm what a site deletes.

### Rankings and Stats

Rankings and Stats sorts sites by score, findings, trackers, or last analysis. It shows the score distribution by safety band and the average score for each detector, so you can see which signals pull scores down. Search, band filters, and driver filters work on data stored on this device.

### Warnings and weekly digest

- **In-page confirmation card.** When you type into a sensitive field on a low-trust site, a card asks "Is this website safe?". It shows what the ledger already knows about that field, such as how many other sites hold it, and estimates the Privacy Score cost. **Keep warning me** leaves the entry penalized. **Trust this site** adds the domain to your allow list for safety only. A weak data grade still costs points. An unanswered card is penalized after two minutes.
- **Weekly digest.** Once a week, TraceGuard shows a short summary built from local data: handovers, low-scoring sites, and tracker companies. It appears as an in-app toast, as a notification entry, and at the top of Your Footprint.

### Policy ratings and optional local AI

- **Bundled ToS;DR ratings** grade privacy policies for covered services. The per-site rating lookup is off by default. The public ratings catalog refresh is on by default for new installs and does not include the sites you visit.
- **Local policy reports** are off by default. When enabled, TraceGuard can read a site's privacy policy and ask a policy-capable Ollama model on your device for a provisional report with quotes. The report never changes the site's score and is stored for seven days. Turning the setting off deletes stored reports.
- **Local AI summaries** are off by default. When enabled, TraceGuard sends only the facts listed in [PRIVACY.md](PRIVACY.md) to Ollama at `http://localhost:11434`. It never sends typed values, page text, sensitive field types, the personal-data ledger, or raw URLs.

### Encrypted vault

A master password you create derives a key that encrypts sensitive history with AES-256-GCM. While the vault is locked, new journal entries are held in memory in session storage and written to disk once you unlock. You can review, export, or clear your local data from Settings at any time.

## What TraceGuard Does Not Do

- **It does not block network requests.** It has no blocking permission. It observes requests and can record that your browser or another extension stopped one. TraceGuard itself never stops a tracker, ad, or request from loading.
- **It never stores what you type.** It records the type of sensitive field you interacted with, never the value, and records it on the first keystroke. An abandoned form looks the same as a submitted one.
- **It has no account, backend, or telemetry.** It does not use analytics, advertising SDKs, or cross-site tracking.
- **It cannot close accounts or confirm deletion.** It opens deletion pages and prepares requests for you to send. It cannot check what a site did with your data afterwards.
- **It cannot detect password reuse.**
- **Cookie coverage is partial.** Cookie details combine `Set-Cookie` headers with page-visible `document.cookie` names, so HttpOnly cookies set before install can be missed. Cookie values are never stored.
- **Cross-site exposure records are capped.** The ledger keeps at most 500 domains per data type per browser. Old domains can age out of the list even if a site still holds your data.
- **ToS;DR coverage is limited.** Many sites have no rating. A site with no policy caps the data grade at 49.

## Privacy and Network Requests

Core analysis runs on your device. TraceGuard has no server of its own. These requests can leave your device or contact another program:

- **ToS;DR per-site lookup** (off by default): sends one site domain to ToS;DR when you enable it.
- **Domain age lookup** (off by default): sends one site's registrable domain to its public RDAP registry over HTTPS. The registry can see network metadata, including your IP address; no page data, cookies, or history are sent.
- **ToS;DR catalog refresh** (on by default): fetches the same public ratings catalog for every user and includes no browsing data.
- **Threat-feed updates** (always on): fetch signed phishing and malware domain lists. The request includes no browsing data.
- **Local policy reports** (off by default): fetch up to four policy page candidates without cookies. If none has readable text, TraceGuard may briefly open one inactive tab, which can use your browser session and cookies. Policy text and the page address go only to Ollama on your device.
- **Local AI summaries** (off by default): contact Ollama only at `http://localhost:11434`.

[PRIVACY.md](PRIVACY.md) lists the exact fields, storage rules, and behavior for every request.

## Threat Feed and Signed Updates

The bundled blocklist is built from public feeds ([OpenPhish](https://openphish.com/feed.txt) and [phishunt](https://phishunt.io)) and matched on-device. Between releases, the background worker fetches a signed update (`phishlist.signed.json`). It accepts the file only when its Ed25519 signature matches the embedded public key and the feed is newer. Failures fall back to the bundled snapshot.

Key management commands, run from `traceguard-extension/`:

```bash
npm run generate:threat-keys   # creates scripts/keys/threat-signing-key.pem (gitignored, keep secret)
npm run build:phishlist        # rebuild src/assets/phishlist.json from the feeds
npm run sign:phishlist         # sign it -> src/assets/phishlist.signed.json (commit this)
```

Never commit the private key. Store it as the GitHub Actions secret `THREAT_SIGNING_KEY` so the release workflow can sign fresh feeds. Rotation invalidates old signatures: regenerate, re-sign, and update the public key (`THREAT_FEED_PUBLIC_KEY_HEX` in `src/background/services/threat-feed.ts`).

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) v20.19+ or v22.12+
- [npm](https://www.npmjs.com/) v9 or newer
- Google Chrome 114 or newer, or a Chromium-based browser with the side-panel API

### Install from the Chrome Web Store

Open the [TraceGuard listing](https://chromewebstore.google.com/detail/traceguard-privacy-extens/memioiifpdmcllgojjglncadobmhdhlo), select **Add to Chrome**, then pin the extension. On first launch, create a master password for your vault.

### Build from source

1. **Clone the repository**
   ```bash
   git clone https://github.com/luca-liceti/TraceGuard-Privacy-Extension.git
   cd TraceGuard-Privacy-Extension/traceguard-extension
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Build the extension**
   ```bash
   npm run build
   ```
   The production build goes to `traceguard-extension/dist`. For development with hot reload, run `npm run dev`. It writes to `traceguard-extension/dist-dev`, so it does not overwrite `dist`.

4. **Load into Chrome**
   - Open `chrome://extensions/`
   - Turn on **Developer mode**
   - Select **Load unpacked**
   - Choose the `traceguard-extension/dist` folder
   - For development, load `dist-dev` while `npm run dev` is running

### Use

TraceGuard runs in the background as you browse. Open the side panel from the toolbar icon to see the current site. Open the dashboard from the side panel or the extension card to see Overview, Your Footprint, and Rankings & Stats. Use `Cmd+K` or `Ctrl+K` in the dashboard to jump between pages. The interface supports light and dark themes and English, Spanish, French, and German.

### Checks

Run these from `traceguard-extension/` before opening a pull request:

```bash
npm run lint
npm run test:run
npm run typecheck
npm run build
```

## Getting Help

- **Questions and ideas**: [GitHub Discussions](https://github.com/luca-liceti/TraceGuard-Privacy-Extension/discussions)
- **Bugs and feature requests**: [GitHub Issues](https://github.com/luca-liceti/TraceGuard-Privacy-Extension/issues)
- **Privacy details**: [PRIVACY.md](PRIVACY.md)

## Documentation

- **[ARCHITECTURE.md](ARCHITECTURE.md)**: runtime contexts, storage model, the vault, scoring rules, and known limitations.
- **[adr/](adr/README.md)**: decisions and their reasoning.
- **[ROADMAP.md](ROADMAP.md)**: what is planned next.
- **[CHANGELOG.md](CHANGELOG.md)**: release history.
- **[PRIVACY.md](PRIVACY.md)**: what is stored, what is not, and every network request.
- **[CREDITS.md](CREDITS.md)**: data, models, and ideas borrowed from other projects, including ToS;DR and Docbot.
- **[CONTRIBUTING.md](CONTRIBUTING.md)** and **[VERSIONING.md](VERSIONING.md)**: contributing and releases.

The `docs/` folder is gitignored local working material. It holds store-listing drafts and promotional assets that are not part of the repository.

## Maintainers and Contributing

**TraceGuard** is maintained by [@luca-liceti](https://github.com/luca-liceti) and contributors. It is licensed under AGPL-3.0.

1. Read [CONTRIBUTING.md](CONTRIBUTING.md).
2. Run the checks above before opening a pull request.
