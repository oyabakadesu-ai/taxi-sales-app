#!/usr/bin/env python3
"""Report live availability of the nine official event sources.

Live HTTP access is diagnostic only: bot protection, transient network errors,
or changed page markup must be reported as UNVERIFIED and must not suppress
offline parser regression tests or prevent an APK build. A live PASS means only
that the official page responded with recognizable schedule evidence; it does
not certify that every event was extracted correctly.
"""
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen
from concurrent.futures import ThreadPoolExecutor
import os
import re
import time

HTML_PATH = Path("android/app/src/main/assets/www/index.html")
EXPECTED = [
    ("IGアリーナ", "https://www.ig-arena.jp/events/", (r"/events/", r"20\d{2}", r"イベント|EVENTS")),
    ("バンテリンドーム ナゴヤ", "https://www.nagoya-dome.co.jp/sp/eventcalen.php", (r"イベントカレンダー", r"開場", r"開始")),
    ("Port Messe Nagoya", "https://portmesse.com/events", (r"イベント", r"20\d{2}", r"MERRY ROCK|イベント")),
    ("Aichi Sky Expo", "https://www.aichiskyexpo.com/ase-event/", (r"イベント情報|イベント", r"20\d{2}", r"event")),
    ("クロコくんホール", "https://www.nespa.or.jp/sports-plaza/hall/event-schedule/concert.html", (r"コンサート等イベント情報|イベント名", r"開場[:：]|開演[:：]", r"20\d{2}年\s*\d{1,2}月")),
    ("Zepp Nagoya", "https://www.zepp.co.jp/hall/nagoya/schedule/", (r"SCHEDULE", r"\[OPEN\]", r"\[START\]")),
    ("COMTEC PORTBASE", "https://portbase.co.jp/schedule/", (r"EVENT LIST|公演一覧|SCHEDULE", r"20\d{2}", r"公演|ライブ")),
    ("Niterra日本特殊陶業市民会館", "https://nagoya-shimin.hall-info.jp/kaikan/event/", (r"公演イベント情報|イベントカレンダー", r"2026年12月|2027年1月", r"Niterra日本特殊陶業市民会館")),
    ("センチュリーホール", "https://nagoya-congress-center.jp/", (r"センチュリーホール", r"改修中|休場期間|大規模改修")),
]

class PageProbe(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tags = {}
        self.text_parts = []
    def handle_starttag(self, tag, attrs):
        self.tags[tag] = self.tags.get(tag, 0) + 1
    def handle_data(self, data):
        value = data.strip()
        if value:
            self.text_parts.append(value)

def stop(message):
    raise SystemExit(message)

def check_source(venue, url, signatures):
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.netloc:
        stop(f"Invalid non-HTTPS official source configured for {venue}: {url}")
    request = Request(url, headers={
        "User-Agent": "Mozilla/5.0 (Linux; Android 10; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
    })
    response = None
    error = None
    for attempt in range(2):
        try:
            response = urlopen(request, timeout=25)
            break
        except (HTTPError, URLError, TimeoutError, OSError) as exc:
            error = exc
            if attempt < 2:
                time.sleep(1)
    if response is None:
        message = str(error or "unknown network error")
        state = "ACCESS_LIMITED" if re.search(r"403|429|captcha|cloudflare|forbidden", message, re.I) else "FETCH_FAILED"
        return state, message

    with response:
        status = response.status
        final_url = response.geturl()
        body = response.read(8_000_000)
        charset = response.headers.get_content_charset() or "utf-8"
        content_type = response.headers.get("Content-Type", "")
    if status != 200:
        return "UNVERIFIED", f"HTTP {status}"
    if "text/html" not in content_type.lower() and "application/xhtml+xml" not in content_type.lower():
        return "UNVERIFIED", f"unexpected content type: {content_type}"
    final_host = urlparse(final_url).netloc.lower().removeprefix("www.")
    if final_host != parsed.netloc.lower().removeprefix("www."):
        return "UNVERIFIED", f"redirected outside registered host: {final_url}"
    page = body.decode(charset, errors="replace")
    if len(page) < 1000:
        return "UNVERIFIED", f"response too short ({len(page)} chars)"
    if re.search(r"captcha|cloudflare ray id|アクセスを拒否|access denied|人間であることを確認", page, re.I):
        return "ACCESS_LIMITED", "official host returned a bot-block/challenge page"

    probe = PageProbe()
    probe.feed(page)
    visible = " ".join(probe.text_parts)
    combined = page + " " + visible
    missing = [pattern for pattern in signatures if not re.search(pattern, combined, re.I)]
    if missing:
        return "UNVERIFIED", "official page signature not recognized: " + ", ".join(missing)
    if venue != "センチュリーホール":
        has_date = bool(re.search(
            r"20\d{2}\s*(?:年|[./-])\s*\d{1,2}|20\d{2}\s+\d{1,2}[./]\d{1,2}|\d{1,2}月\d{1,2}日|\d{1,2}/\d{1,2}|\d{1,2}月\d{1,2}\s+20\d{2}",
            visible))
        if not has_date:
            return "UNVERIFIED", "no recognizable dated schedule text in visible page content"
    elif not re.search(r"改修中|休場期間|大規模改修", visible):
        return "UNVERIFIED", "official renovation/closure state not found"
    return "PASS", f"HTTP 200; HTML {len(page)} chars; visible text {len(visible)} chars; links {probe.tags.get('a', 0)}"

html = HTML_PATH.read_text(encoding="utf-8")
registry = re.search(r"const NAGOYA_VENUE_SOURCES=\[(.*?)\];", html, re.S)
if not registry:
    stop("NAGOYA_VENUE_SOURCES registry was not found")
actual = re.findall(r"\{venue:'([^']+)',url:'([^']+)'\}", registry.group(1))
if actual != [(name, url) for name, url, _ in EXPECTED]:
    stop("The app's nine official source URLs differ from the live-test allowlist")

# Match the Android bridge's bounded three-venue source-fetch concurrency.
with ThreadPoolExecutor(max_workers=3) as pool:
    futures = [pool.submit(check_source, venue, url, signatures) for venue, url, signatures in EXPECTED]
    checked = [future.result() for future in futures]

results = []
for (venue, _, _), (state, detail) in zip(EXPECTED, checked):
    results.append((venue, state, detail))
    prefix = "PASS" if state == "PASS" else "UNVERIFIED"
    print(f"{prefix} {venue}: {state} — {detail}")
    if state != "PASS":
        print(f"::warning title=Official event source not verified::{venue}: {state} — {detail}")

passed = sum(state == "PASS" for _, state, _ in results)
unverified = len(results) - passed
lines = [
    "### Official event source live check",
    "",
    f"- Verified responses: **{passed}/{len(results)}**",
    f"- Unverified (access blocked, unavailable, or markup changed): **{unverified}/{len(results)}**",
    "",
    "| Venue | Status | Detail |",
    "|---|---|---|",
]
for venue, state, detail in results:
    safe = detail.replace("|", "\\|").replace("\n", " ")
    lines.append(f"| {venue} | {state} | {safe} |")
lines += [
    "",
    "UNVERIFIED is not a successful data extraction. It means live confirmation was unavailable. Offline parser regression checks remain the build gate.",
]
summary = os.environ.get("GITHUB_STEP_SUMMARY")
if summary:
    with open(summary, "a", encoding="utf-8") as output:
        output.write("\n".join(lines) + "\n")
print(f"Live source diagnostic complete: {passed} verified, {unverified} unverified. Unverified sources do not fail the APK build.")
