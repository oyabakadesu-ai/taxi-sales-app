#!/usr/bin/env python3
"""Static contract checks for Android-side official venue HTTP diagnostics."""
from pathlib import Path
import re

java = Path("android/app/src/main/java/jp/co/tsubame/taxi/MainActivity.java").read_text(encoding="utf-8")
js = Path("android/app/src/main/assets/www/event-diagnostics.js").read_text(encoding="utf-8")
tests = Path("scripts/validate_event_diagnostics.js").read_text(encoding="utf-8")

required_java = {
    "thread-local request isolation": r"ThreadLocal<org\.json\.JSONObject>\s+activeVenueFetchDiagnostic",
    "HTTP 403 classification": r"if\(status==403\)return\s+\"HTTP_403\"",
    "HTTP 429 classification": r"if\(status==429\)return\s+\"HTTP_429\"",
    "HTTP 200 classification": r"return\s+\"HTTP_200\"",
    "redirect chain status and target": r"hop\.put\(\"status\",code\).*hop\.put\(\"to\"",
    "header allowlist": r"String\[\]\s+allowed=\{\"Content-Type\",\"Content-Length\",\"Date\",\"Server\",\"Location\",\"Retry-After\",\"Via\",\"CF-Ray\",\"X-Cache\",\"X-Request-Id\",\"Cache-Control\"\}",
    "response elapsed time": r"diagnostic\.put\(\"elapsedMs\"",
    "HTML title": r"diagnostic\.put\(\"htmlTitle\"",
    "challenge reasons": r"diagnostic\.put\(\"challengeReasons\"",
    "safe visible excerpt": r"diagnostic\.put\(\"bodyExcerpt\"",
    "timeout classification": r"instanceof java\.net\.SocketTimeoutException",
    "DNS classification": r"instanceof java\.net\.UnknownHostException",
    "TLS classification": r"instanceof javax\.net\.ssl\.SSLException",
    "root page instrumentation": r"fetchVenueHtmlWithDiagnostics\(pages\[index\]\[1\],\"会場一覧\"",
    "event detail instrumentation": r"fetchVenueHtmlWithDiagnostics\(requestedDetailUrl",
    "performer detail instrumentation": r"fetchVenueHtmlWithDiagnostics\(requestedNestedUrl",
    "diagnostics returned to WebView": r"item\.put\(\"httpDiagnostics\",httpDiagnostics\)",
}
missing = [name for name, pattern in required_java.items() if not re.search(pattern, java, re.S)]
if missing:
    raise SystemExit("MainActivity diagnostic contract missing: " + ", ".join(missing))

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
