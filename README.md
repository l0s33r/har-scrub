**English** · [Русский](README.ru.md)

<p align="center"><a href="https://l0s33r.github.io/har-scrub/"><img src="public/social.png" width="100%" alt="HAR/SCRUB — Inspect traces. Leave less behind."></a></p>

# HAR/SCRUB

[![Test and deploy Pages](https://github.com/l0s33r/har-scrub/actions/workflows/pages.yml/badge.svg)](https://github.com/l0s33r/har-scrub/actions/workflows/pages.yml)

**[Open the local HAR workspace](https://l0s33r.github.io/har-scrub/)** · [Security model](SECURITY.md)

A local-first HTTP Archive viewer and scrubber by [los33r](https://github.com/l0s33r). Inspect network traces, reduce the data you share, and prepare a compact bug-report excerpt.

## Features

- Local file import (HAR/JSON, 25 MiB and 5,000-request limit); no uploads, request replay, network API, account, analytics or external assets.
- Status/method/duration/body-size overview, error counts, median and p95; paginated request list with filters, sort and per-request export inclusion.
- Strict HAR 1.2 reconstruction: does not copy browser information, page titles, comments, IP addresses, cache records, WebSocket messages or unknown vendor-specific fields.
- Default rules remove sensitive headers, cookie records, all request/response payloads, and mask other header and URL query values. Userinfo and fragments removed; timestamps shifted to a neutral date.
- Editable rules for additional sensitive field names and literal text, optional complete host/path masking, structural-header mode, query removal, and JSON shape-only output.
- Sanitized JSON previews, redaction-operation counts and explicit review acknowledgement before local HAR or bug-report summary export.
- Built-in **synthetic** trace for demonstration, responsive UI and reduced-motion support.

## Workflow

1. Capture the smallest relevant trace and prefer the browser's built-in sanitized HAR export. In Chrome DevTools Network, export **HAR (sanitized)**. See [the official Network reference](https://developer.chrome.com/docs/devtools/network/reference/#save-as-har).
2. Open the trace in this tool. It reads the file locally and reconstructs the sanitized profile in browser memory.
3. Adjust scrub rules if necessary, apply them, filter errors or slow requests and exclude unrelated entries. Filters affect the export **only** if the “Limit exports” option is enabled.
4. Inspect the sanitized JSON and the bug-report excerpt. Confirm review and download the HAR or copy/download the text summary. Share only with your intended recipient.

### Rules

| Data | Default / options |
| --- | --- |
| Sensitive header names and Bearer/Basic/JWT/email-like header values | Removed, regardless of header mode. Includes cookies, authorization, API-key, token, session and secret-like names. |
| Other headers | Mask all values (default); drop all; or retain validated structural values (allowlist: content-type without parameters, content-length, recognized encoding values). |
| Cookie arrays | Always empty. |
| URL query values | Mask all (default); drop; or selectively retain values whose names/patterns are not recognized. **Selective mode is higher risk.** |
| URL queryString field | Rebuilt from the sanitized URL; the source array is discarded. |
| URL userinfo / fragments | Always removed. Non-HTTP(S)/WebSocket URLs are replaced with a reserved invalid domain. |
| Host / path | Retained for debugging by default, with limited masking of recognized patterns/literals; optional complete host/port and path masking. |
| Request and response body | Drop (default); optional bounded JSON shape, preserving field names and nesting but masking all primitive values and collapsing sensitive fields. Non-JSON and encoded bodies remain dropped. |
| Dates | Shift to a neutral date while preserving bounded relative offsets (up to one year) by default; optional original valid ISO timestamps. |
| Unknown metadata, original creator/browser, page titles, comments, IPs, cache, custom extension fields | Not copied. |

Additional field names are exact, case-insensitive matches. Literal terms are case-insensitive text matches, not arbitrary regular expressions. Each list supports up to 30 entries of 2–128 characters. Literals apply to permitted text fields; values in opaque or differently encoded data may be missed. The tool does not attempt to identify every possible personal identifier.

**Warning:** a sanitized HAR is still sensitive. Hostnames, paths, parameter names, JSON keys, retained text values, status codes, durations and byte counts can identify private systems or people. Review before sharing. This is a conservative utility, not a formal anonymization guarantee. Read [SECURITY.md](SECURITY.md).

## Run locally

No runtime dependencies or build step:

```sh
git clone https://github.com/l0s33r/har-scrub.git
cd har-scrub
python3 -m http.server 4173 --bind 127.0.0.1 --directory public
```

Open http://127.0.0.1:4173/. You can inspect and run the source without visiting the published site.

## Testing and deployment

```sh
npm test
```

Node.js 20+. Unit tests verify default removals, selective rules, malformed and oversized data, injection-like text, JSON structure masking, metadata omissions, filters and summary. GitHub Actions tests Node 20 and 24, plus a real Chromium desktop/mobile smoke workflow, before deploying to Pages.

Optional browser test with a running local server: install Playwright and Chromium in a development environment, then run `python3 tests/ui_smoke.py http://127.0.0.1:4173/`.

```text
public/
  core.js     pure parsing / sanitization / statistics
  app.js      transient UI state, filtering and local export
  sample.js   synthetic trace (no real credentials)
  index.html  accessible workspace
  style.css   original ASCII / dark visual system
tests/
  core.test.js
  ui_smoke.py
```

## References

- [HAR 1.2 format](https://www.softwareishard.com/blog/har-12-spec/)
- [Chrome DevTools Network reference](https://developer.chrome.com/docs/devtools/network/reference/)

MIT license. Independent tool, not affiliated with browser vendors. No guarantee that a particular receiving application supports every reconstructed HAR field or that the output is free of sensitive data.
