"""Browser smoke test, using synthetic fixture data only."""
import json
import os
from pathlib import Path
import sys
import tempfile

from playwright.sync_api import expect, sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:4173/"
FIXTURE = {"log": {"version": "1.2", "creator": {"name": "synthetic-fixture", "version": "0"},
                  "entries": [{"startedDateTime": "2026-01-01T12:00:00Z", "time": 1000,
                               "request": {"method": "POST", "url": "https://fixture.example.test/api?q=FILE_FAKE_SECRET",
                                           "headers": [{"name": "Authorization", "value": "Bearer FILE_FAKE_SECRET"}],
                                           "postData": {"mimeType": "application/json", "text": '{"secret":"FILE_FAKE_SECRET"}'}},
                               "response": {"status": 503, "content": {"size": 42, "mimeType": "text/html",
                                                                       "text": "<script>FILE_FAKE_SECRET</script>"}},
                               "_private": "FILE_FAKE_SECRET", "timings": {"wait": 900, "send": 10, "receive": 90}}]}}
with sync_playwright() as p:
    launch = {"headless": True, "args": ["--no-sandbox"]}
    if os.environ.get("CHROMIUM_EXECUTABLE"):
        launch["executable_path"] = os.environ["CHROMIUM_EXECUTABLE"]
    browser = p.chromium.launch(**launch)
    context = browser.new_context(viewport={"width": 1440, "height": 980}, reduced_motion="reduce",
                                  permissions=["clipboard-read", "clipboard-write"], accept_downloads=True)
    page = context.new_page()
    errors = []
    requests = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda request: requests.append(request.url))
    page.goto(URL, wait_until="networkidle")
    assert page.title().startswith("HAR/SCRUB")
    assert page.locator("#workspace").is_hidden()
    art = page.locator("#art").inner_text()
    page.wait_for_timeout(280)
    assert page.locator("#art").inner_text() == art
    if os.environ.get("SCREENSHOT_DIR"):
        page.screenshot(path=str(Path(os.environ["SCREENSHOT_DIR"]) / "har-landing.png"), full_page=True)

    page.locator("#sample").click()
    expect(page.locator("#total")).to_have_text("10")
    expect(page.locator("#error-total")).to_have_text("4")
    expect(page.locator("#request-rows tr")).to_have_count(10)
    assert "DEMO_TOKEN" not in page.locator("#detail-json").inner_text()
    assert "DEMO_SESSION" not in page.locator("#detail-json").inner_text()
    assert page.locator("#download-har").is_disabled()
    page.locator("#status-filter").select_option("errors")
    expect(page.locator("#match-count")).to_have_text("4 MATCHES")
    page.locator("#min-duration").fill("1000")
    expect(page.locator("#match-count")).to_have_text("2 MATCHES")
    page.get_by_role("checkbox", name="Include request 5", exact=True).uncheck()
    page.locator("#filtered-export").check()
    expect(page.locator("#export-count")).to_have_text("1 INCLUDED / FILTERED")
    page.locator("#review").check()
    expect(page.locator("#download-har")).to_be_enabled()
    with page.expect_download() as download_event:
        page.locator("#download-har").click()
    download = download_event.value
    assert download.suggested_filename == "sanitized.har"
    with tempfile.TemporaryDirectory() as directory:
        out = Path(directory) / "fixture.har"
        download.save_as(str(out))
        raw = out.read_text()
        result = json.loads(raw)
        assert len(result["log"]["entries"]) == 1
        assert result["log"]["entries"][0]["response"]["status"] == 0
        assert result["log"]["entries"][0]["request"]["cookies"] == []
        assert "DEMO_" not in raw
    page.locator("#copy-summary").click()
    expect(page.locator("#export-status")).to_contain_text("copied")
    clipboard = page.evaluate("navigator.clipboard.readText()")
    assert "Requests: 1" in clipboard and "DEMO_" not in clipboard

    page.locator("#maskHosts").check()
    page.locator("#maskPaths").check()
    page.locator("#bodyMode").select_option("shape")
    assert page.locator("#download-har").is_disabled()
    assert page.locator("#review").is_disabled()
    page.locator("#apply").click()
    assert "redacted.invalid/redacted" in page.locator("#detail-json").inner_text()
    assert "shop.example.test" not in page.locator("#detail-json").inner_text()
    page.locator("#reset-rules").click()
    assert "shop.example.test" in page.locator("#detail-json").inner_text()
    page.locator("#clear").click()
    assert page.locator("#workspace").is_hidden()
    assert page.locator("#custom-literals").input_value() == ""
    assert page.locator("#file").input_value() == ""

    # Local file import and generic invalid-input handling.
    page.locator("#file").set_input_files({"name": "synthetic.har", "mimeType": "application/json",
                                           "buffer": json.dumps(FIXTURE).encode()})
    expect(page.locator("#total")).to_have_text("1")
    expect(page.locator("#import-status")).to_contain_text("processed locally")
    assert "FILE_FAKE_SECRET" not in page.locator("#detail-json").inner_text()
    page.locator("#file").set_input_files({"name": "bad.har", "mimeType": "application/json",
                                           "buffer": b"NOT_JSON_FILE_FAKE_SECRET"})
    expect(page.locator("#import-status")).to_contain_text("not valid JSON")
    assert "FILE_FAKE_SECRET" not in page.locator("#import-status").inner_text()
    assert page.locator("#total").inner_text() == "1"  # Old trace retained, explicitly described.
    page.locator("#clear").click()
    assert page.locator("#detail-json").inner_text() == ""
    assert page.evaluate("Object.keys(localStorage).length + Object.keys(sessionStorage).length") == 0
    assert not errors, errors
    assert all(url.startswith(URL) or url.startswith("blob:") for url in requests), requests
    assert all("DEMO_TOKEN" not in url and "FILE_FAKE_SECRET" not in url for url in requests)
    context.close()

    mobile = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, reduced_motion="reduce")
    m = mobile.new_page()
    m.goto(URL, wait_until="networkidle")
    assert m.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    m.locator("#sample").click()
    expect(m.locator("#total")).to_have_text("10")
    assert m.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    m.locator("#status-filter").select_option("errors")
    expect(m.locator("#match-count")).to_have_text("4 MATCHES")
    if os.environ.get("SCREENSHOT_DIR"):
        m.screenshot(path=str(Path(os.environ["SCREENSHOT_DIR"]) / "har-mobile.png"), full_page=True)
    mobile.close()
    browser.close()
print("Browser smoke passed: desktop/mobile, synthetic file import, filtering/exclusion, scrub policy, redacted export/copy, clear, reduced motion, no external requests.")
