#!/usr/bin/env python3
"""Assign a fresh patch version to every official Android APK release build."""
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
REPOSITORY = "oyabakadesu-ai/taxi-sales-app"
API = f"https://api.github.com/repos/{REPOSITORY}"


def parse_version(value):
    match = re.fullmatch(r"(\d+)\.(\d+)\.(\d+)", value or "")
    if not match:
        raise ValueError(f"Unsupported Android release version: {value!r}")
    return tuple(int(part) for part in match.groups())


def calculate_next_version(base_version, base_code, latest_tag):
    base = parse_version(base_version)
    latest = parse_version(latest_tag[1:] if latest_tag.startswith("v") else latest_tag)
    if latest[:2] != base[:2]:
        raise ValueError(
            f"Latest release {latest_tag} is outside baseline {base_version}; "
            "update the checked-in major/minor baseline deliberately."
        )
    next_patch = max(base[2], latest[2]) + 1
    next_version = f"{base[0]}.{base[1]}.{next_patch}"
    next_code = int(base_code) + (next_patch - base[2])
    if next_code <= int(base_code):
        raise ValueError("Generated Android versionCode did not increase")
    return next_version, next_code


def sha256_text(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def github_get(path):
    headers = {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "tsubame-android-release-versioner",
    }
    token = os.environ.get("GITHUB_TOKEN")
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(API + path, headers=headers)
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def main():
    gradle_path = ROOT / "android/app/build.gradle"
    gradle = gradle_path.read_text(encoding="utf-8")
    version_match = re.search(r"versionName\s+'([^']+)'", gradle)
    code_match = re.search(r"versionCode\s+(\d+)", gradle)
    if not version_match or not code_match:
        raise SystemExit("Could not read the Android baseline versionName/versionCode")
    base_version = version_match.group(1)
    base_code = int(code_match.group(1))

    latest = github_get("/releases/latest")
    latest_tag = latest.get("tag_name", "")
    version, code = calculate_next_version(base_version, base_code, latest_tag)
    tag = f"v{version}"

    # Refuse both an existing Release and a tag-only collision, even if it is not latest.
    for endpoint, label in (
        (f"/releases/tags/{tag}", "GitHub Release"),
        (f"/git/ref/tags/{tag}", "Git tag"),
    ):
        try:
            github_get(endpoint)
        except urllib.error.HTTPError as error:
            if error.code == 404:
                continue
            raise
        raise SystemExit(f"Refusing to reuse existing {label}: {tag}")

    gradle = re.sub(r"versionCode\s+\d+", f"versionCode {code}", gradle, count=1)
    gradle = re.sub(r"versionName\s+'[^']+'", f"versionName '{version}'", gradle, count=1)
    gradle_path.write_text(gradle, encoding="utf-8")

    html_path = ROOT / "android/app/src/main/assets/www/index.html"
    html = html_path.read_text(encoding="utf-8")
    html, count = re.subn(
        r"<!-- TSUBAME_HTML_REVISION: [^ ]+ -->",
        f"<!-- TSUBAME_HTML_REVISION: {version} -->",
        html,
        count=1,
    )
    if count != 1:
        raise SystemExit("Could not update the bundled HTML revision marker")
    html_path.write_text(html, encoding="utf-8")

    # v1.9.251-and-earlier downloads version.json first and requires exact asset hashes.
    # Hash the final HTML after updating its revision marker.
    ocr_path = ROOT / "android/app/src/main/assets/www/ocr-coordinate-map.js"
    if not ocr_path.is_file():
        raise SystemExit("OCR coordinate map asset is missing")
    html_sha256 = sha256_text(html)
    ocr_sha256 = sha256_text(ocr_path.read_text(encoding="utf-8"))
    for digest in (html_sha256, ocr_sha256):
        if not re.fullmatch(r"[0-9a-f]{64}", digest):
            raise SystemExit("Generated asset SHA-256 is invalid")

    manifest_path = ROOT / "android/app/src/main/assets/www/version.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest.update({
        "version": version,
        "versionName": version,
        "versionCode": code,
        "updatedAt": datetime.now(timezone.utc).date().isoformat(),
        "htmlSha256": html_sha256,
        "ocrCoordinateMapSha256": ocr_sha256,
    })
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    (ROOT / "release-version.txt").write_text(f"{version}\n{code}\n", encoding="utf-8")
    print(f"Prepared unique official Android release: {version} (versionCode {code})")


if __name__ == "__main__":
    main()
