"""Create reproducible, unsigned browser packages using Python's standard library."""

import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent.parent
VERSION = json.loads((ROOT / "package.json").read_text())["version"]
OUTPUT = ROOT / "dist" / VERSION
FILES = ("manifest.json", "background.js", "content.js", "popup.js", "popup.html", "popup.css")
TARGETS = {"chrome-mv3": "Chrome/MV3", "firefox-mv2-unsigned": "Firefox/MV2"}


def package(label, folder):
    source = ROOT / folder
    manifest = json.loads((source / "manifest.json").read_text())
    if manifest["version"] != VERSION:
        raise ValueError(f"Stale manifest in {folder}; run npm run build first")
    destination = OUTPUT / f"marstoy-set-converter-{VERSION}-{label}.zip"
    entries = {name: (source / name).read_bytes() for name in FILES}
    entries["LICENSE"] = (ROOT / "LICENSE").read_bytes()
    with ZipFile(destination, "w", compression=ZIP_DEFLATED) as archive:
        for name, data in sorted(entries.items()):
            info = ZipInfo(name, date_time=(2020, 1, 1, 0, 0, 0))
            info.compress_type = ZIP_DEFLATED
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data)
    with ZipFile(destination) as archive:
        assert archive.testzip() is None
        assert set(archive.namelist()) == set(entries)
        assert all(archive.read(name) == data for name, data in entries.items())
    print(destination.relative_to(ROOT))
    return f"{hashlib.sha256(destination.read_bytes()).hexdigest()}  {destination.name}\n"


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    checksums = "".join(package(label, folder) for label, folder in TARGETS.items())
    (OUTPUT / "SHA256SUMS").write_text(checksums)
