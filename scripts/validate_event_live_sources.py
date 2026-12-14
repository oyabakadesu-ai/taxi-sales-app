#!/usr/bin/env python3
"""Live smoke tests for all nine registered official Nagoya-area event sources.

This test checks the real HTTP response and venue-specific schedule signatures.
It intentionally treats Century Hall's official renovation/closure notice as a
valid no-schedule state, not as a parser failure.
"""
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen
import re
import time

HTML_PATH = Path("android/app/src/main/assets/www/index.html")
EXPECTED = [
    ("IGアリーナ", "https://www.ig-arena.jp/events/", (r"/events/", r"20\d{2}", r"イベント|EVENTS")),
    ("バンテリンドーム ナゴヤ", "https://www.nagoya-dome.co.jp/sp/eventcalen.php", (r"イベントカレンダー", r"開場", r"開始")),
    ("Port Messe Nagoya", "https://portmesse.com/events", (r"イベント", r"2026年12月|20\d{2}", r"MERRY ROCK|イベント")),
    ("Aichi Sky Expo", "https://www.aichiskyexpo.com/ase-event/", (r"イベント情報|イベント", r"20\d{2}", r"event")),
    ("クロコくんホール", "https://www.nespa.or.jp/sports-plaza/hall/event-schedule/concert.html", (r"月間行事予定|Todays Event", r"開場時間|開演時間|イベント")),
    ("Zepp Nagoya", "https://www.zepp.co.jp/hall/nagoya/schedule/", (r"SCHEDULE", r"\[OPEN\]", r"\[START\]")),
    ("COMTEC PORTBASE", "https://portbase.co.jp/schedule/", (r"EVENT LIST|公演一覧|SCHEDULE", r"20\d{2}", r"公演|ライブ")),
    ("Niterra日本特殊陶業市民会館", "https://nagoya-shimin.hall-info.jp/kaikan/event/", (r"公演イベント情報|イベントカレンダー", r"2026年12月|2027年1月", r"Niterra日本特殊陶業市民会館")),
    ("センチュリーホール", "https://nagoya-congress-center.jp/", (r"センチュリーホール", r"改修中|休場期間|大規模改修",)),
]

class PageProbe(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tags = {}
        self.links = []
        self.text_parts = []
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        self.tags[tag] = self.tags.get(tag, 0) + 1
        if tag == "a":
            self.links.append((attrs.get("href", ""), attrs.get("aria-label", "")))
    def handle_data(self, data):
        value = data.strip()
        if value:
            self.text_parts.append(value)

def fail(message):
    raise SystemExit(message)

html = HTML_PATH.read_text(encoding="utf-8")
registry = re.search(r"const NAGOYA_VENUE_SOURCES=\[(.*?)\];", html, re.S)
if not registry:
    fail("NAGOYA_VENUE_SOURCES registry was not found")
actual = re.findall(r"\{venue:'([^']+)',url:'([^']+)'\}", registry.group(1))
if actual != [(name, url) for name, url, _ in EXPECTED]:
    fail("The app's nine official source URLs differ from the live-test allowlist")

results = []
for venue, url, signatures in EXPECTED:
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.netloc:
        fail(f"{venue}: source URL must be HTTPS")
    request = Request(url, headers={
        "User-Agent": "TsubameTaxiOfficialEventValidation/1.0 (+https://github.com/oyabakadesu-ai/taxi-sales-app)",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "ja,en;q=0.8",
    })
    response = None
    error = None
    for attempt in range(3):
        try:
            response = urlopen(request, timeout=30)
            break
        except (HTTPError, URLError, TimeoutError, OSError) as exc:
            error = exc
            if attempt < 2:
                time.sleep(2 * (attempt + 1))
    if response is None:
        fail(f"{venue}: official page fetch failed after 3 attempts: {error}")
    with response:
        status = response.status
        final_url = response.geturl()
        body = response.read(8_000_000)
        charset = response.headers.get_content_charset() or "utf-8"
        content_type = response.headers.get("Content-Type", "")
    if status != 200:
        fail(f"{venue}: expected HTTP 200, got {status}")
    if "text/html" not in content_type.lower() and "application/xhtml+xml" not in content_type.lower():
        fail(f"{venue}: unexpected content type: {content_type}")
    final_host = urlparse(final_url).netloc.lower().removeprefix("www.")
    if final_host != parsed.netloc.lower().removeprefix("www."):
        fail(f"{venue}: redirected outside its registered official host: {final_url}")
    page = body.decode(charset, errors="replace")
    if len(page) < 1000:
        fail(f"{venue}: official response is unexpectedly short ({len(page)} chars)")
    if re.search(r"captcha|cloudflare ray id|アクセスを拒否|access denied", page, re.I):
        fail(f"{venue}: response appears to be a bot-block/challenge page")
    probe = PageProbe()
    probe.feed(page)
    visible = " ".join(probe.text_parts)
    combined = page + " " + visible
    missing = [pattern for pattern in signatures if not re.search(pattern, combined, re.I)]
    if missing:
        fail(f"{venue}: official page signature missing: {', '.join(missing)}")
    if venue != "センチュリーホール":
        has_date = bool(re.search(r"20\d{2}\s*(?:年|[./-])\s*\d{1,2}|20\d{2}\s+\d{1,2}[./]\d{1,2}|\d{1,2}月\d{1,2}日|\d{1,2}/\d{1,2}|\d{1,2}月\d{1,2}\s+20\d{2}", visible))
        if not has_date:
            fail(f"{venue}: no recognizable dated schedule text found on the official page")
    else:
        # During the published renovation/closure, an official no-schedule notice is expected.
        if not re.search(r"改修中|休場期間|大規模改修", visible):
            fail("センチュリーホール: neither a schedule nor an official renovation/closure state was found")
    results.append((venue, status, len(page), len(visible), probe.tags.get("a", 0)))

for venue, status, size, visible, links in results:
    print(f"PASS {venue}: HTTP {status}, HTML {size} chars, visible {visible} chars, links {links}")
print(f"All {len(results)} registered official event sources passed live HTTP/signature checks.")
