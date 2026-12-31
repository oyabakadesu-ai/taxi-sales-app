#!/usr/bin/env python3
"""Guard the single signed-release APK path and in-app updater contract."""
import hashlib
import json
from pathlib import Path
import re
import sys

root = Path(".")
java = (root / "android/app/src/main/java/jp/co/tsubame/taxi/MainActivity.java").read_text(encoding="utf-8")
gradle = (root / "android/app/build.gradle").read_text(encoding="utf-8")
workflow = (root / ".github/workflows/android-apk.yml").read_text(encoding="utf-8")
manifest = (root / "android/app/src/main/AndroidManifest.xml").read_text(encoding="utf-8")
version_manifest = json.loads((root / "android/app/src/main/assets/www/version.json").read_text(encoding="utf-8"))
html_asset = (root / "android/app/src/main/assets/www/index.html").read_bytes()
ocr_asset = (root / "android/app/src/main/assets/www/ocr-coordinate-map.js").read_bytes()

def step_has_signed_branch_gate(name):
    start = workflow.find(f"- name: {name}")
    if start < 0:
        return False
    end = workflow.find("\n      - ", start + 1)
    block = workflow[start:end if end >= 0 else len(workflow)]
    return (
        "if: ${{" in block
        and "github.event_name == 'push' || github.event_name == 'workflow_dispatch'" in block
        and "ANDROID_KEYSTORE_BASE64" in block
        and "ANDROID_KEYSTORE_PASSWORD" in block
    )

def step_has_artifact_gate():
    start = workflow.find("- uses: actions/upload-artifact@v4")
    end = workflow.find("\n\n  publish:", start + 1)
    block = workflow[start:end if end >= 0 else len(workflow)]
    return (
        start >= 0
        and "github.event_name == 'push' || github.event_name == 'workflow_dispatch'" in block
        and "ANDROID_KEYSTORE_BASE64" in block
        and "ANDROID_KEYSTORE_PASSWORD" in block
    )

checks = {
    "latest official GitHub Release API": "https://api.github.com/repos/oyabakadesu-ai/taxi-sales-app/releases/latest" in java,
    "draft and prerelease rejection": "release.optBoolean(\"draft\",false)" in java and "release.optBoolean(\"prerelease\",false)" in java,
    "single official APK asset name": '"tsubame-taxi.apk".equals(asset.optString("name"))' in java,
    "package ID validation": "getPackageName().equals(info.packageName)" in java,
    "version name validation": "compareVersions(latestVersion,info.versionName)!=0" in java,
    "newer versionCode validation": "updateVersionCode<=installedVersionCode" in java,
    "installed signing-certificate validation": "verifyUpdateApkSignature(info,signatureFlags)" in java,
    "Android installer handoff": "promptInstallUpdate(apk,resolvedVersion)" in java,
    "release application ID": "applicationId 'jp.co.tsubame.taxi'" in gradle,
    "release versionCode declaration": bool(re.search(r"versionCode\s+\d+", gradle)),
    "release versionName declaration": bool(re.search(r"versionName\s+'[0-9.]+'", gradle)),
    "signed release build": "gradle -p android assembleRelease -x lintVitalAnalyzeRelease" in workflow,
    "automatic signed build trigger includes security branch": "security/play-protect-hardening-1.9.280" in workflow[:workflow.find("  pull_request:")],
    "signed build allowed on trusted push or manual dispatch": "github.event_name == 'push' || github.event_name == 'pull_request' || github.event_name == 'workflow_dispatch'" in workflow[:workflow.find("    outputs:")],
    "signed APK build uses protected signing credentials": step_has_signed_branch_gate("Build signed release APK"),
    "APK verification runs on signed build path": all(step_has_signed_branch_gate(name) for name in ("Verify signed release APK package, version, and certificate", "Verify APK fits legacy updater and contains ARM ABIs only")),
    "signed APK artifact uploads on trusted push or manual dispatch": step_has_artifact_gate(),
    "PR validation compiles sources without packaging APK": "gradle -p android compileReleaseJavaWithJavac" in workflow and workflow.count("gradle -p android assembleRelease -x lintVitalAnalyzeRelease") == 1 and step_has_signed_branch_gate("Build signed release APK"),
    "no PR/test APK build or upload path": all(token not in workflow for token in ("Configure PR test APK signing", "Build signed PR test APK", "Verify signed PR test APK", "Upload signed PR test APK", "tsubame-taxi-pr-test-apk")),
    "legacy updater HTML SHA-256 manifest": version_manifest.get("htmlSha256") == hashlib.sha256(html_asset).hexdigest(),
    "legacy updater OCR SHA-256 manifest": version_manifest.get("ocrCoordinateMapSha256") == hashlib.sha256(ocr_asset).hexdigest(),
    "release signature verification": "verify --verbose" in workflow and "f09157610867d9c0f74f7df572504f05c81265572a5c7301823728be6198af03" in workflow,
    "manual dispatch does not publish unless explicitly requested": "default: false" in workflow and "inputs.publish_release == true" in workflow[workflow.find("  publish:"):],
    "publication remains main-only": "github.ref == 'refs/heads/main'" in workflow[workflow.find("  publish:"):],
    "official Release asset upload without replacement": 'gh release upload "$TAG" "$UPDATER_APK"' in workflow and "--clobber" not in workflow and 'tsubame-taxi.apk' in workflow,
    "unique version preparation script": (root / "scripts/prepare_android_release.py").is_file(),
    "unique version preparation runs for trusted push or manual dispatch": "github.event_name == 'push' || github.event_name == 'workflow_dispatch'" in workflow[workflow.find("- name: Prepare unique Android release version"):workflow.find("\n      - ", workflow.find("- name: Prepare unique Android release version") + 1)],
    "version auto-increment regression tests": "python3 -m unittest discover -s scripts -p 'test_prepare_android_release.py'" in workflow and "python3 -m unittest discover -s scripts -p 'test_station_data.py'" in workflow and (root / "scripts/test_prepare_android_release.py").is_file() and (root / "scripts/test_station_data.py").is_file(),
    "release version metadata artifact": "release-version.txt" in workflow,
    "release artifact staging": "Prepare release artifact files" in workflow and "release-artifact/app-release.apk" in workflow,
    "existing release and tag collision refusal": "Refusing to overwrite existing GitHub Release" in workflow and "Refusing to reuse existing Git tag" in workflow,
    "internet permission": "android.permission.INTERNET" in manifest,
}
for label, passed in checks.items():
    print(("PASS" if passed else "FAIL") + ": " + label)
failed = [label for label, passed in checks.items() if not passed]
if failed:
    sys.exit("Release updater validation failed: " + ", ".join(failed))

for forbidden in ("assembleDebug", "app-debug.apk", "tsubame-taxi-debug-apk", "tsubame-taxi-pr-test-apk", "Build signed PR test APK", "build_mode:", "inputs.build_mode"):
    if forbidden in workflow or forbidden in gradle:
        sys.exit("Test/debug APK path remains: " + forbidden)
for workflow_file in (root / ".github/workflows").glob("*.yml"):
    content = workflow_file.read_text(encoding="utf-8")
    for forbidden in ("assembleDebug", "app-debug.apk", "tsubame-event-test-apk", "tsubame-taxi-debug-apk", "tsubame-taxi-pr-test-apk"):
        if forbidden in content:
            sys.exit(f"Test/debug APK workflow remains in {workflow_file}: {forbidden}")
if re.search(r"buildTypes\s*\\{\s*debug\s*\\{", gradle):
    sys.exit("Explicit debug build configuration remains")
if "pull_request:" not in workflow or "workflow_dispatch:" not in workflow:
    sys.exit("PR validation or manual build trigger is missing")
if "publish_release:" not in workflow or "default: false" not in workflow:
    sys.exit("Manual dispatch must default to artifact-only mode")
if "ANDROID_KEYSTORE_BASE64" not in workflow or "ANDROID_KEYSTORE_PASSWORD" not in workflow:
    sys.exit("Release signing secret checks are missing")
print("Official signed-release-only build and updater checks passed.")
