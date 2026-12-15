#!/usr/bin/env python3
"""Static contract checks for Android-side official venue HTTP diagnostics."""
from pathlib import Path
import re

java = Path("android/app/src/main/java/jp/co/tsubame/taxi/MainActivity.java").read_text(encoding="utf-8")
pure_java = Path("android/app/src/main/java/jp/co/tsubame/taxi/VenueHttpDiagnostic.java").read_text(encoding="utf-8")
java_tests = Path("scripts/VenueHttpDiagnosticTest.java").read_text(encoding="utf-8")
js = Path("android/app/src/main/assets/www/event-diagnostics.js").read_text(encoding="utf-8")
tests = Path("scripts/validate_event_diagnostics.js").read_text(encoding="utf-8")

required_java = {
    "thread-local request isolation": r"ThreadLocal<org\.json\.JSONObject>\s+activeVenueFetchDiagnostic",
    "pure Java HTTP state delegation": r"VenueHttpDiagnostic\.httpState\(status\)",
    "pure Java network error delegation": r"VenueHttpDiagnostic\.networkErrorType\(error\)",
    "network failure after HTTP response remains distinct": r'if\(!"NETWORK"\.equals\(networkType\)\).*diagnostic\.put\("networkErrorType",networkType\).*diagnostic\.has\("httpStatus"\)',
    "redirect chain status and target": r"hop\.put\(\"status\",code\).*hop\.put\(\"to\"",
    "header allowlist": r"String\[\]\s+allowed=\{\"Content-Type\",\"Content-Length\",\"Date\",\"Server\",\"Location\",\"Retry-After\",\"Via\",\"CF-Ray\",\"X-Cache\",\"X-Request-Id\",\"Cache-Control\"\}",
    "response elapsed time": r"diagnostic\.put\(\"elapsedMs\"",
    "HTML title": r"diagnostic\.put\(\"htmlTitle\"",
    "challenge reasons": r"diagnostic\.put\(\"challengeReasons\"",
    "safe visible excerpt": r"diagnostic\.put\(\"bodyExcerpt\"",
    "root page instrumentation": r"fetchVenueHtmlWithDiagnostics\(pages\[index\]\[1\],\"会場一覧\"",
    "event detail instrumentation": r"fetchVenueHtmlWithDiagnostics\(requestedDetailUrl",
    "performer detail instrumentation": r"fetchVenueHtmlWithDiagnostics\(requestedNestedUrl",
    "diagnostics returned to WebView": r"item\.put\(\"httpDiagnostics\",httpDiagnostics\)",
}
missing = [name for name, pattern in required_java.items() if not re.search(pattern, java, re.S)]
if missing:
    raise SystemExit("MainActivity diagnostic contract missing: " + ", ".join(missing))

required_pure_java = [
    r"status == 403.*HTTP_403",
    r"status == 429.*HTTP_429",
    r"SocketTimeoutException",
    r"UnknownHostException",
    r"SSLException",
    r"safeUrl",
    r"safeText",
]
missing = [pattern for pattern in required_pure_java if not re.search(pattern, pure_java, re.S)]
if missing:
    raise SystemExit("Pure Java diagnostic helper missing behavior: " + ", ".join(missing))
for token in ["HTTP_403", "HTTP_429", "TIMEOUT", "DNS", "TLS", "credentials/query/fragment", "phone must be redacted"]:
    if token not in java_tests:
        raise SystemExit("Pure Java regression test missing: " + token)

required_js = [
    "fetchState:", "networkErrorType:", "redirectChain:", "responseHeaders:",
    "htmlTitle:", "challengeReasons:", "bodyExcerpt:",
    "page.httpDiagnostics", "転送：", "応答ヘッダー：", "本文抜粋：",
]
missing = [item for item in required_js if item not in js]
if missing:
    raise SystemExit("Local diagnostics bridge/panel missing: " + ", ".join(missing))

required_tests = [
    "diagnostic URLs are sanitized",
    "only allowlisted response headers persisted",
    "native HTTP diagnostics bridged into local diagnostics",
    "HTTP diagnostics visible in the local panel",
]
missing = [item for item in required_tests if item not in tests]
if missing:
    raise SystemExit("JavaScript diagnostic regression tests missing: " + ", ".join(missing))

# Raw HTML, cookies, and authorization headers must never enter the diagnostic record.
if re.search(r'diagnostic\.put\("(?:html|set-cookie|authorization)"', java, re.I):
    raise SystemExit("Sensitive/raw response content must not be stored in diagnostics")
if "set-cookie" in js.lower() and "allowed=['content-type'" in js.lower():
    # A fixture may mention set-cookie, but it must not be in the persisted allowlist.
    allowlist = re.search(r"allowed=\[([^\]]+)\]", js)
    if allowlist and "set-cookie" in allowlist.group(1).lower():
        raise SystemExit("Set-Cookie must not be included in persisted response headers")

print("Android venue HTTP diagnostic static contract checks passed")
