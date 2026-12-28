# Security and privacy

HAR files may contain authentication credentials, session state, internal endpoints, user data and complete payloads. Treat the original and sanitized files as sensitive.

## Application boundary

All parsing, redaction, filtering and report generation occurs in the current browser page. The application has no network API, replay feature, account, uploads, analytics, external scripts/fonts, service worker, cookies or web-storage writes. The website host still sees ordinary requests to retrieve static assets. A Content Security Policy denies connections, form submits, external script/style loading, plugins and workers; meta CSP cannot enforce header-only policies such as frame-ancestors.

The input and applied rules reside in current page memory. Clearing the session empties application state, visible output and file selections and revokes outstanding object URLs. JavaScript managed memory cannot be securely wiped. Browser extensions, clipboard managers, filesystem backups, OS memory, compromised devices and a compromised hosting/publishing account may expose data. Explicit downloads and clipboard copy leave the application boundary.

## Sanitizer design

The exporter rebuilds a limited HAR 1.2 document from a field allowlist. It does not edit the original JSON in-place or preserve unknown extensions. It always drops credential-like headers, obvious bearer/basic/JWT/email-like header values, cookie arrays, URL userinfo/fragments, original creator/browser identity, page metadata, cache records, comments, IPs and custom extension fields. Structural header values are optional; by default even non-sensitive headers are masked. Query arrays are regenerated from the sanitized URL rather than copied. URL values are masked by default. The optional selective query mode allows unrecognized values to remain, so review carefully.

Request/response payloads are omitted by default. Optional JSON shape output masks every primitive value, collapses recognized sensitive fields, and omits unparseable, excessive-depth, oversized and encoded bodies. It may retain meaningful property names and structure. Time is shifted by default to a fixed baseline while retaining offsets up to one year. Status, sizes and durations remain for debugging.

Limits: 25 MiB, 5,000 entries, 500 header/query values per entry and limited JSON-shape size/depth/node count. Objects that exceed supported limits are rejected or bounded; no original payload is emitted when a body shape fails. Count labels report rule operations, not distinct secrets or proof of complete sanitization. An operation may be counted more than once for repeated data representations.

## Residual risk

Hostnames, ports, path segments, parameter names, MIME types, JSON keys and numeric metrics may identify people, organizations, private systems or events. Heuristic masks and exact literal matches cannot detect all sensitive strings, encodings, compressed content or unknown semantics. Use host/path and query masking, the smallest included request set, and manual review. Even the text summary can reveal endpoint information. The application does not perform formal anonymization, assess ownership, check whether a recipient can access a server, or send requests to any imported URL. It is not independently audited.

## Reporting

Never post real HAR files or private values to public issues. Describe bugs using the synthetic sample or a minimized, reviewed fixture with fictional values. Use private GitHub vulnerability reporting if available for sensitive security issues.
