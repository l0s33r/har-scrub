#!/usr/bin/env python3
"""Build a reproducible, reviewable unpacked Chromium extension ZIP."""
import argparse
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("--output", type=Path, default=root / "dist" / "bugpack-extension.zip")
args = parser.parse_args()
manifest = json.loads((root / "extension/manifest.json").read_text())
assert not manifest.get("host_permissions") and not manifest.get("optional_host_permissions")
expected = {
    "manifest.json", "background.js", "core.js", "injected.js", "popup.html",
    "popup.js", "review.html", "review.js", "ui.css",
    "icons/icon16.png", "icons/icon32.png", "icons/icon48.png", "icons/icon128.png",
}
actual = {str(p.relative_to(root / "extension")).replace("\\", "/")
          for p in (root / "extension").rglob("*") if p.is_file()}
if actual != expected:
    raise SystemExit(f"Unexpected extension files: {actual ^ expected}")
args.output.parent.mkdir(parents=True, exist_ok=True)
with ZipFile(args.output, "w") as out:
    for name in sorted(expected | {"LICENSE"}):
        source = root / "LICENSE" if name == "LICENSE" else root / "extension" / name
        entry = ZipInfo("bugpack-extension/" + name, (2020, 1, 1, 0, 0, 0))
        entry.compress_type = ZIP_DEFLATED
        entry.external_attr = (0o100644 << 16)
        out.writestr(entry, source.read_bytes(), compresslevel=9)
with ZipFile(args.output) as check:
    assert check.testzip() is None
print(args.output)
