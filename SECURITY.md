# Security and privacy

HAR files may contain authentication credentials, session state, internal endpoints, user data and complete payloads. Treat the original and sanitized files as sensitive.

## HAR/SCRUB web application boundary

All parsing, redaction, filtering and report generation occurs in the current browser page. The application has no network API, replay feature, account, uploads, analytics, external scripts/fonts, service worker, cookies or web-storage writes. The website host still sees ordinary requests to retrieve static assets. A Content Security Policy denies connections, form submits, external script/style loading, plugins and workers; meta CSP cannot enforce header-only policies such as frame-ancestors.

The input and applied rules reside in current page memory. Clearing the session empties application state, visible output and file selections and revokes outstanding object URLs. JavaScript managed memory cannot be securely wiped. Browser extensions, clipboard managers, filesystem backups, OS memory, compromised devices and a compromised hosting/publishing account may expose data. Explicit downloads and clipboard copy leave the application boundary.

## Sanitizer design

The exporter rebuilds a limited HAR 1.2 document from a field allowlist. It does not edit the original JSON in-place or preserve unknown extensions. It always drops credential-like headers, obvious bearer/basic/JWT/email-like header values, cookie arrays, URL userinfo/fragments, original creator/browser identity, page metadata, cache records, comments, IPs and custom extension fields. Structural header values are optional; by default even non-sensitive headers are masked. Query arrays are regenerated from the sanitized URL rather than copied. URL values are masked by default. The optional selective query mode allows unrecognized values to remain, so review carefully.

Request/response payloads are omitted by default. Optional JSON shape output masks every primitive value, collapses recognized sensitive fields, and omits unparseable, excessive-depth, oversized and encoded bodies. It may retain meaningful property names and structure. Time is shifted by default to a fixed baseline while retaining offsets up to one year. Status, sizes and durations remain for debugging.

Limits: 25 MiB, 5,000 entries, 500 header/query values per entry and limited JSON-shape size/depth/node count. Objects that exceed supported limits are rejected or bounded; no original payload is emitted when a body shape fails. Count labels report rule operations, not distinct secrets or proof of complete sanitization. An operation may be counted more than once for repeated data representations.

## Residual risk

Hostnames, ports, path segments, parameter names, MIME types, JSON keys and numeric metrics may identify people, organizations, private systems or events. Heuristic masks and exact literal matches cannot detect all sensitive strings, encodings, compressed content or unknown semantics. Use host/path and query masking, the smallest included request set, and manual review. Even the text summary can reveal endpoint information. The application does not perform formal anonymization, assess ownership, check whether a recipient can access a server, or send requests to any imported URL. It is not independently audited.

## BugPack extension

BugPack uses Chromium Manifest V3 with `activeTab`, `scripting`, `storage`, `alarms` and read-only `webRequest` permissions. There are no persistent/optional host grants, preinstalled content scripts, debugger, cookies, downloads, remote code, analytics, external messaging or native-host integrations. `activeTab` grants temporary access on clicking the toolbar action; no recording occurs until the user explicitly presses Start. Read-only webRequest listeners additionally enforce the selected tab ID, HTTP(S) origin, session phase and time. The browser's activeTab grant is limited to the current origin. Cross-origin navigation ends capture. No incognito recording.

Only top-document trusted click, change and submit event types, allowlisted element types and bounded relative sibling ordinal are collected. The URL is turned into a salted hash alias in memory (query and fragment excluded; query contents never exported). The origin is held in extension session memory solely to enforce scope and is never returned to the review/export UI. Network records reconstruct a method/status/timing/category allowlist; bodies, headers, responses and cookies are never requested from webRequest. Raw console messages, error objects and rejection values are never serialized; warning/error wrappers and error listeners produce fixed categories only. The main world can be influenced by page scripts: capture is best effort and not a tamper-proof audit log. Console wrappers are removed on stop, page exit or recording timeout if the page has not replaced them.

Storage uses the trusted-context-only `chrome.storage.session` area (memory, not sync or local disk storage) plus bounded service-worker memory. Limits: one session, 20 min, 250 step records, 500 HTTP network records, 200 diagnostics, three manually captured JPEGs (bounded data URL size). Events arriving after stop are ignored. High-volume traffic may be dropped or have unknown duration. Browser/OS behavior, crash dumps, extensions, malicious pages, compromised devices or account/publishing compromise remain outside the boundary. Browser session restart or explicit discard removes recording storage; JavaScript memory cannot be securely wiped. Another open review page is invalidated when the recording is discarded.

Screenshots are user-triggered only. BugPack checks that the selected tab remains active and authorized across capture, and excludes all screenshots from export by default. Pixel redaction is local and flattened to PNG; no original JPEG is added to ZIP. Blackouts are conservative rectangles applied in the review tab; reloading that tab returns to the unedited image and unchecked inclusion, so review again. There is no OCR or automatic detection. A screenshot can still disclose visible private data, including secrets beyond the selected rectangles. Export text is reconstructed from allowed fields. Manual notes are heuristically scrubbed, not automatically anonymous. Review shows exact Markdown and JSON, and editing resets acknowledgement. Downloads can persist on disk outside extension control.

Extension pages use a deny-by-default CSP with no network connections. Export uses a bounded ZIP writer with fixed filenames and CRC32. No external archive library or dependency. No collection of raw HAR through the extension; the original local HAR viewer is separate. The real Chromium integration test uses a temporary test-only manifest and synthetic loopback sites to exercise the privileged API paths; the released archive contains no broad host permission.

References: [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab), [webRequest](https://developer.chrome.com/docs/extensions/reference/api/webRequest), [storage.session](https://developer.chrome.com/docs/extensions/reference/api/storage#storage_areas), [Chromium extension testing](https://playwright.dev/python/docs/chrome-extensions).

## Reporting

Never post real HAR files or private values to public issues. Describe bugs using the synthetic sample or a minimized, reviewed fixture with fictional values. Use private GitHub vulnerability reporting if available for sensitive security issues.
