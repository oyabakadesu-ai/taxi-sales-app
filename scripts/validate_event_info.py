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
if "const year=match[1]" not in date_matcher or "if(!allowYearless" not in date_matcher:
    raise SystemExit("Event date matcher must require full dates by default and isolate yearless matching to venue time parsing")
finder = extract_function("venueFindEventDetailPage")
if "venueEventDateMatches(text,dateKey)" not in finder or "if(!dateMatch)return;" not in finder:
    raise SystemExit("Event detail page selection must reject title-only, wrong-date and wrong-year matches")
parser = extract_function("venueEventStructuredTimes")
if "venueEventDateMatches(text,dateKey,true)" not in parser:
    raise SystemExit("Event time parser must use the guarded venue-specific date matcher")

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
assert.strictEqual(result.endUnpublished, false);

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
assert.strictEqual(venueEventDateMatches('2026年12月 12日(土) 開催予定', '2026-12-12'), true);
assert.strictEqual(venueEventDateMatches('2026年12月 11日(金) 開催予定', '2026-12-12'), false);
assert.strictEqual(venueEventDateMatches('12.12 土 冬スポ!!', '2026-12-12'), false);
assert.strictEqual(venueEventDateMatches('12.12 土 冬スポ!! 2025年開催', '2026-12-12'), false);
assert.strictEqual(normalizeVenueClock('午前9時30分'), '09:30');
assert.strictEqual(normalizeVenueClock('午後5時'), '17:00');
assert.strictEqual(normalizeVenueClock('午後12時'), '12:00');
assert.strictEqual(normalizeVenueClock('午前12時'), '00:00');
assert.strictEqual(eventTimeLabel({end:'20:00',endType:'last-admission'}, 'end'), '20:00（最終入場）');

const cases = [
  {
    name: 'M!LK',
    title: 'M!LK ARENA TOUR 2026-2027「シャカリキ レボリューション」',
    source: '2026年12月12日(土) M!LK ARENA TOUR 2026-2027「シャカリキ レボリューション」 開場16:00 開演17:00',
    open: '16:00', start: '17:00', end: ''
  },
  {
    name: 'ロボットSI競技会',
    title: '第5回高校生ロボットシステムインテグレーション競技会/あいちロボフェス',
    source: '2026年12月12日(土) 第5回高校生ロボットシステムインテグレーション競技会 午前9時30分から午後5時まで',
    open: '', start: '09:30', end: '17:00'
  },
  {
    name: 'あいちロボフェス',
    title: '第5回高校生ロボットシステムインテグレーション競技会/あいちロボフェス',
    source: '2026年12月12日(土) あいちロボフェス 10:00〜17:00',
    open: '', start: '10:00', end: '17:00'
  },
  {
    name: 'チャレンジ創造コンテスト',
    title: '第14回全国少年少女チャレンジ創造コンテスト',
    source: '2026年12月12日(土) 第14回全国少年少女チャレンジ創造コンテスト 午前9時50分から午後5時まで 一般来場者開場：午前9時',
    open: '09:00', start: '09:50', end: '17:00'
  },
  {
    name: '冬スポ',
    title: '冬スポ!! WINTER SPORTS FESTA SEASON 26',
    source: '12.12 土 冬スポ!! WINTER SPORTS FESTA SEASON 26 11:00-20:00 上記の終了時刻は最終入場時刻です。',
    open: '', start: '11:00', end: '20:00', endType: 'last-admission'
  },
  {
    name: 'B.LEAGUE',
    title: 'りそなグループ B.LEAGUE 2026-27 名古屋ダイヤモンドドルフィンズ vs 佐賀バルーナーズ',
    source: '2026.12.12 りそなグループ B.LEAGUE 2026-27 名古屋ダイヤモンドドルフィンズ vs 佐賀バルーナーズ 13:05 TIP OFF 15:10頃 試合終了',
    open: '', start: '13:05', end: '15:10'
  },
  {
    name: 'NMIXX',
    title: 'NMIXX JAPAN DEBUT SHOWCASE “N=MIXX”',
    source: '2026年12月12日(土) NMIXX JAPAN DEBUT SHOWCASE “N=MIXX” 開場17:00 開演18:00',
    open: '17:00', start: '18:00', end: ''
  }
];
for (const item of cases) {
  const parsed = venueEventStructuredTimes(item.source, {title:item.title,dateKey:'2026-12-12'});
  assert.strictEqual(parsed.matched, true, item.name + ' date/title match');
  assert.strictEqual(parsed.open, item.open, item.name + ' opening');
  assert.strictEqual(parsed.start, item.start, item.name + ' start');
  assert.strictEqual(parsed.end, item.end, item.name + ' end');
  if (item.endType) assert.strictEqual(parsed.endType, item.endType, item.name + ' end type');
}
result = venueEventStructuredTimes(
  '2026/12/12 ' + title + ' 17:00 unrelated timestamp 13:00',
  { title, dateKey: '2026-12-12' }
);
assert.strictEqual(result.start, '');
assert.strictEqual(result.end, '');
assert.strictEqual(result.endInvalid, false);
console.log('Six Dec 12 event fixtures, Japanese AM/PM, split dates and time-range safety passed');
console.log('Event parser and status regression tests passed');
"""
with tempfile.NamedTemporaryFile("w", suffix=".cjs", encoding="utf-8") as f:
    f.write(tests)
    f.flush()
    subprocess.run(["node", f.name], check=True)

print("Event detail drill-down and official-source static checks passed")
