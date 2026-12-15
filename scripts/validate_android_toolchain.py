from pathlib import Path
import re

root = Path(__file__).resolve().parents[1]
wrapper = (root / "android/gradle/wrapper/gradle-wrapper.properties").read_text()
app = (root / "android/app/build.gradle").read_text()
workflow = (root / ".github/workflows/android-wrapper-validation.yml").read_text()

if "distributionUrl=https\\://services.gradle.org/distributions/gradle-8.9-bin.zip" not in wrapper:
    raise SystemExit("FAIL: Gradle 8.9 distribution")
print("PASS: Gradle 8.9 distribution")
if not re.search(r"distributionSha256Sum=[0-9a-f]{64}", wrapper):
    raise SystemExit("FAIL: pinned Gradle distribution SHA-256")
print("PASS: pinned Gradle distribution SHA-256")
if "validateDistributionUrl=true" not in wrapper:
    raise SystemExit("FAIL: distribution URL validation")
print("PASS: distribution URL validation")

if not re.search(r"compileSdk\s+35\b", app):
    raise SystemExit("FAIL: Android SDK Platform 35")
print("PASS: Android SDK Platform 35")
if not re.search(r"buildToolsVersion\s+['\"]35\.0\.0['\"]", app):
    raise SystemExit("FAIL: Android Build Tools 35.0.0")
print("PASS: Android Build Tools 35.0.0")

if "java-version: '17'" not in workflow:
    raise SystemExit("FAIL: JDK 17 setup")
if 'sdkmanager "platforms;android-35" "build-tools;35.0.0"' not in workflow:
    raise SystemExit("FAIL: pinned Android SDK installation")
print("PASS: CI installs pinned JDK/SDK")
if "compileReleaseJavaWithJavac" not in workflow:
    raise SystemExit("FAIL: CI compile task")
print("PASS: CI compile task is present")
if re.search(r"assembleRelease|bundleRelease|upload-artifact|create-release", workflow, re.I):
    raise SystemExit("FAIL: validation workflow must not package or publish an APK")
print("PASS: validation workflow does not package or publish an APK")
