#!/usr/bin/env python3
"""Regression checks for official event source matching, times and drill-down UI."""
from pathlib import Path
import re
import subprocess
import tempfile

html_path = Path("android/app/src/main/assets/www/index.html")
java_path = Path("android/app/src/main/java/jp/co/tsubame/taxi/MainActivity.java")
workflow_path = Path(".github/workflows/android-apk.yml")
html = html_path.read_text(encoding="utf-8")
java = java_path.read_text(encoding="utf-8")
workflow = workflow_path.read_text(encoding="utf-8")

def extract_function(name):
    match = re.search(r"function " + re.escape(name) + r"\([^)]*\)\s*\{.*?\n\}", html, re.S)
    if not match:
        raise SystemExit("Missing event function: " + name)
    return match.group(0)

# Calendar date -> day list -> tapped event -> individual detail panel.
for required in (
    'data-event-index="',
    "button.addEventListener('click',()=>showEventCalendarDetail(dayEvents[Number(button.dataset.eventIndex)]))",
    'id="eventCalendarDetail"',
    "function showEventCalendarDetail(event)",
    "event-detail-card",
    "開催時刻",
    "公式情報の掲載ページを開く",
):
    if required not in html:
        raise SystemExit("Event detail drill-down contract missing: " + required)

# Detail pages and parser context must match the complete year-month-day, not month/day alone.
date_matcher = extract_function("venueEventDateMatches")
if "year=match[1]" not in date_matcher or "return pattern.test(text);" not in date_matcher:
    raise SystemExit("Event date matcher must require the full year-month-day")
finder = extract_function("venueFindEventDetailPage")
if "venueEventDateMatches(text,dateKey)" not in finder or "if(!dateMatch)return;" not in finder:
    raise SystemExit("Event detail page selection must reject title-only, wrong-date and wrong-year matches")
parser = extract_function("venueEventStructuredTimes")
if "venueEventDateMatches(text,dateKey)" not in parser:
    raise SystemExit("Event time parser must require the complete selected date")

# Only approved organizer / government hosts may be followed off the venue domain.
for required in (
    "isTrustedVenueEventHost(pages[index][0],baseUrl.getHost(),detailUrl.getHost())",
    'allowed=new String[]{"pref.aichi.jp","sd-milk.com","jarsia.jp","sileague.aichi.jp"}',
    'allowed=new String[]{"nagoya-dolphins.jp","bleague.jp"}',
    'allowed=new String[]{"fuyusupo.jp"}',
    "detailUrls.size()<8",
):
    if required not in java:
        raise SystemExit("Official event source allowlist contract missing: " + required)

if "if: ${{ github.ref == 'refs/heads/main' }}" not in workflow:
    raise SystemExit("APK workflow must be disabled on feature branches")

# Run the actual production parsing helpers against representative plain-text official snippets.
helpers = "\n".join(
    extract_function(name)
    for name in ("normalizeVenueClock", "venueTimeCapture", "venueEventDateMatches", "venueEventStructuredTimes", "eventTimeLabel")
)
tests = helpers + r"""
const assert = require('assert');
const title = 'M!LK ARENA TOUR 2026-2027「シャカリキ レボリューション」';
let result = venueEventStructuredTimes(
  '2026/12/12(土) ' + title + ' 開場 16:00 開演 17:00',
  { title, dateKey: '2026-12-12' }
);
assert.strictEqual(result.matched, true);
assert.strictEqual(result.open, '16:00');
assert.strictEqual(result.start, '17:00');
assert.strictEqual(result.end, '');
assert.strictEqual(result.endUnpublished, true);

result = venueEventStructuredTimes(
  '2026/12/11(金) ' + title + ' 開場 16:00 開演 17:00 終演 20:00',
  { title, dateKey: '2026-12-12' }
);
assert.strictEqual(result.matched, false);
assert.strictEqual(result.start, '');
assert.strictEqual(result.end, '');

result = venueEventStructuredTimes(
  '2026/12/12(土) ' + title + ' 開演 17:00 終演 13:00',
  { title, dateKey: '2026-12-12' }
);
assert.strictEqual(result.start, '17:00');
assert.strictEqual(result.end, '');
assert.strictEqual(result.endInvalid, true);

result = venueEventStructuredTimes(
  '2026/12/12(土) ' + title + ' 13:00～17:00',
  { title, dateKey: '2026-12-12' }
);
assert.strictEqual(result.start, '13:00');
assert.strictEqual(result.end, '17:00');
assert.strictEqual(result.endInvalid, false);

assert.strictEqual(eventTimeLabel({ endStatus: 'unreadable' }, 'end'), '取得失敗');
assert.strictEqual(eventTimeLabel({ endStatus: 'invalid' }, 'end'), '時刻情報に不整合');
assert.strictEqual(eventTimeLabel({ endStatus: 'unpublished' }, 'end'), '公式未掲載');

assert.strictEqual(venueEventDateMatches('2026-12-12 公演情報', '2026-12-12'), true);
assert.strictEqual(venueEventDateMatches('2026/12/12 公演情報', '2026-12-12'), true);
assert.strictEqual(venueEventDateMatches('2026年12月12日 公演情報', '2026-12-12'), true);
assert.strictEqual(venueEventDateMatches('2025/12/12 公演情報', '2026-12-12'), false);
assert.strictEqual(venueEventDateMatches('12/12 公演情報', '2026-12-12'), false);
assert.strictEqual(venueEventDateMatches('2026/12/11 公演情報', '2026-12-12'), false);
console.log('Event parser and status regression tests passed');
"""
with tempfile.NamedTemporaryFile("w", suffix=".cjs", encoding="utf-8") as f:
    f.write(tests)
    f.flush()
    subprocess.run(["node", f.name], check=True)

print("Event detail drill-down and official-source static checks passed")
