"""Real Chromium integration, isolated synthetic localhost only.

Playwright cannot click the browser toolbar. A temporary *test-only* manifest
grants localhost fixture access (captureVisibleTab requires activeTab or
all_urls, hence this fixture uses all_urls). The released manifest is verified
separately to contain no persistent host permissions. No live websites or data.
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import json
import shutil
from playwright.sync_api import sync_playwright, expect

FIXTURE = b"""<!doctype html><title>PRIVATE_FIXTURE_TITLE</title>
<input id="private" type="password" autocomplete="off">
<button id="trigger">PRIVATE_BUTTON_LABEL</button>
<script>
document.getElementById('trigger').addEventListener('click',()=>{
 console.error('TypeError PRIVATE_LOG_VALUE');console.warn('network PRIVATE_WARN_VALUE');
 fetch('/api/private/PRIVATE_PATH?secret=PRIVATE_QUERY',{method:'POST',body:'PRIVATE_BODY',headers:{'Authorization':'Bearer PRIVATE_HEADER'}})
});
</script>"""

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(FIXTURE)
    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length", 0)))
        self.send_response(503)
        self.end_headers()
        self.wfile.write(b"PRIVATE_RESPONSE")
    def log_message(self, *args):
        pass

root = Path(__file__).resolve().parents[1]
server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
Thread(target=server.serve_forever, daemon=True).start()
base = "http://127.0.0.1:" + str(server.server_port)
try:
    with TemporaryDirectory() as temp, sync_playwright() as p:
        temp = Path(temp)
        extension = temp / "extension"
        shutil.copytree(root / "extension", extension)
        manifest_path = extension / "manifest.json"
        manifest = json.loads(manifest_path.read_text())
        assert "host_permissions" not in manifest
        manifest["host_permissions"] = ["<all_urls>"]  # ephemeral fixture only
        manifest_path.write_text(json.dumps(manifest))
        context = p.chromium.launch_persistent_context(
            str(temp / "profile"), channel="chromium", headless=True,
            viewport={"width": 1100, "height": 720}, accept_downloads=True,
            args=["--no-sandbox", "--disable-extensions-except=" + str(extension), "--load-extension=" + str(extension)]
        )
        try:
            worker = context.service_workers[0] if context.service_workers else context.wait_for_event("serviceworker")
            extension_id = worker.url.split("/")[2]
            origin = "chrome-extension://" + extension_id
            popup = context.new_page()
            popup.goto(origin + "/popup.html")
            expect(popup.locator("#start")).to_be_visible()
            fixture = context.new_page()
            fixture.goto(base + "/app?token=PRIVATE_NAV_QUERY")
            fixture.bring_to_front()
            # Popup document exists separately from browser toolbar. Send the same controller message.
            start = popup.evaluate("""async()=>{const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
                return chrome.runtime.sendMessage({kind:'start',tabId:tab.id,options:{steps:true,network:true,diagnostics:true}})}""")
            assert start["ok"], start
            fixture.locator("#private").fill("PRIVATE_TYPED_PASSWORD")
            with fixture.expect_response(lambda r: "/api/private/" in r.url):
                fixture.locator("#trigger").click()
            # Only actual UI actions and synthetic request.
            popup.wait_for_function("""async()=>{const r=await chrome.runtime.sendMessage({kind:'get'});return r?.value?.network?.some(x=>x.status===503)&&r.value.diagnostics.length>=2&&r.value.steps.length>=2}""")
            fixture.bring_to_front()
            shot = popup.evaluate("chrome.runtime.sendMessage({kind:'screenshot'})")
            assert shot["ok"], shot
            stopped = popup.evaluate("chrome.runtime.sendMessage({kind:'stop'})")
            assert stopped["ok"] and stopped["value"]["phase"] == "stopped"
            assert "PRIVATE_" not in json.dumps(stopped)
            assert any(x["status"] == 503 and x["method"] == "POST" for x in stopped["value"]["network"])
            review = context.new_page()
            review.goto(origin + "/review.html")
            expect(review.locator("#workspace")).to_be_visible()
            expect(review.locator("#download")).to_be_disabled()
            expect(review.locator(".shot-card")).to_have_count(1)
            assert not review.get_by_role("checkbox", name="Include screenshot 1").is_checked()
            review.locator("#title").fill("Synthetic bug")
            review.locator("#actual").fill("token=PRIVATE_MANUAL")
            expect(review.locator("#report-preview")).to_contain_text("SECRET REDACTED")
            assert "PRIVATE_MANUAL" not in review.locator("#report-preview").inner_text()
            review.get_by_role("button", name="Black out all").click()
            assert review.locator("canvas").evaluate("(e)=>Array.from(e.getContext('2d').getImageData(0,0,1,1).data)") == [0, 0, 0, 255]
            review.get_by_role("checkbox", name="Include screenshot 1").check()
            review.locator("#reviewed").check()
            expect(review.locator("#download")).to_be_enabled()
            review.locator("#expected").fill("Success")
            expect(review.locator("#download")).to_be_disabled()
            review.locator("#reviewed").check()
            with review.expect_download() as event:
                review.locator("#download").click()
            result = event.value
            target = temp / result.suggested_filename
            result.save_as(target)
            with ZipFile(target) as archive:
                assert archive.testzip() is None
                assert set(archive.namelist()) == {"report.md", "capture.json", "README.txt", "screenshots/shot-1.png"}
                assert archive.read("screenshots/shot-1.png").startswith(b"\x89PNG\r\n\x1a\n")
                cap = json.loads(archive.read("capture.json"))
                assert cap["format"] == "bugpack/1" and cap["notes"]["expected"] == "Success"
                assert b"PRIVATE_" not in archive.read("capture.json")
                assert b"PRIVATE_" not in archive.read("report.md")
            review.on("dialog", lambda dialog: dialog.accept())
            review.locator("#discard").click()
            expect(review.locator("#empty")).to_be_visible()
            assert popup.evaluate("chrome.runtime.sendMessage({kind:'get'})")["value"] is None
            print("BugPack real Chromium integration passed: click, same-origin request, console category, screenshot, review, ZIP, discard")
        finally:
            context.close()
finally:
    server.shutdown()
