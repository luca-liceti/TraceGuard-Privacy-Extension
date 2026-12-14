# Chrome Web Store data-usage questionnaire

## Remote code and services

TraceGuard does not execute remote code and does not use cloud AI services. Optional Local AI summaries are off by default and run only when enabled by the user. The extension's existing broad website host access allows it to contact the user's Ollama server at `http://localhost:11434` on the same device; no separate optional permission is requested. It sends summary facts to that server. For a current-site summary, those facts include the current site's domain, score, and detector counts. For an Overview summary, they include aggregate site/visit counts and up to five most-visited domains, visit counts, and scores. For summaries, page text, typed values, raw URLs, tracker URLs, the personal-data ledger, and activity logs are not sent. Summary output is checked against its input facts and shown only in the open view; it is not saved.

Optional Local Policy Reports are off by default. When enabled, TraceGuard automatically checks unrated sites shown in the popup or side panel if a capable Ollama model is loaded and no saved report exists. It fetches up to four public HTTPS policy pages directly from their hosts, without cookies or site credentials; those hosts receive ordinary page requests and can observe network metadata, including your IP address. If static HTML cannot be read, no report is created and no tab is opened. Up to 30,000 characters of the selected policy text and its page address are sent only to the user's Ollama server on this device. No policy text is sent to a cloud AI service.

## Browsing data and external requests

The site record (domains, timestamps, scores, tracker and cookie metadata, request origins, form
field types, and the cross-site map) is stored locally in encrypted storage and is not sent to the
developer or a cloud service. The categories handled locally are web history, website content, and
user activity. Form values are never read or stored. Live Rating Lookup is off by default; when it
is enabled, the domain of an unrated site is sent to ToS;DR. The ratings-catalog refresh and signed
threat-feed updates do not include the sites the user visits.

The weekly digest and the personal-info confirmation card are computed from data already on the
device and are not transmitted. The confirmation card reads the existing cross-site record before
adding the new entry.

Ollama must be configured by the user to allow the extension's `chrome-extension://<extension-id>` origin in `OLLAMA_ORIGINS`. The manifest's broad website host access supports the site's analysis and policy-page requests, and its HTTP(S) connection policy allows those requests to reach candidate policy hosts whose domains are not known in advance. No separate optional host permission is requested.
