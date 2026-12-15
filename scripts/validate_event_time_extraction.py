#!/usr/bin/env python3
"""Focused regression tests for official event-time extraction."""
from pathlib import Path
import re
import subprocess

HTML = Path("android/app/src/main/assets/www/index.html").read_text(encoding="utf-8")

def extract_function(name):
    pattern = r"^function " + re.escape(name) + r"\([^{}]*\)\s*\{.*?^\}"
    match = re.search(pattern, HTML, re.S | re.M)
    if not match:
        raise SystemExit("Missing event-time helper: " + name)
    return match.group(0)

reader_source = Path("android/app/src/main/assets/www/information-reading-core.js").read_text(encoding="utf-8")
# The production WebView exposes window; mirror that contract in Node's test context.
helpers = "global.window = globalThis;\n" + reader_source + "\n" + "\n".join(extract_function(name) for name in (
    "normalizeVenueClock",
    "venueTimeCapture",
    "venueEventEvidenceHasDate",
    "venueTextHasExplicitDate",
    "venueEventDateMatches",
    "venueEventTitleMatchScore",
    "venueWinterSportsTimes",
    "venueEventStructuredTimes",
))

tests = r"""
const assert = require("assert");
globalThis.DOMParser = class {
  parseFromString(value) {
    return {body:{textContent:String(value).replace(/<[^>]*>/g," ")}};
  }
};

assert.strictEqual(venueTimeCapture("開演 18:00", "開演|開始"), "18:00");
assert.strictEqual(venueTimeCapture("開演 18時", "開演|開始"), "18:00");
assert.strictEqual(venueTimeCapture("開演 午後6時30分", "開演|開始"), "18:30");
assert.strictEqual(venueEventEvidenceHasDate("2026 12.19 SAT", "2026-12-19"), true,
  "Zepp's official year-space-month.day date format must pass event evidence verification");
assert.strictEqual(venueEventEvidenceHasDate("2026 12.18 SAT", "2026-12-19"), false,
  "Zepp evidence must still reject a different event date");
assert.strictEqual(venueEventEvidenceHasDate("12月19 2026", "2026-12-19"), true,
  "COMTEC year-after-day date format must pass event evidence verification");
assert.strictEqual(venueEventEvidenceHasDate("12月19 2025", "2026-12-19"), false,
  "COMTEC year-after-day evidence must reject another year");

assert.strictEqual(venueEventDateMatches("2026 12 19 (土)", "2026-12-19", true), true,
  "Croco-kun Hall's official detail date split into year/month/day text nodes must match");
assert.strictEqual(venueEventDateMatches("2026 12 20 (日)", "2026-12-19", true), false,
  "Croco-kun Hall spaced date matching must still reject the adjacent day");
assert.strictEqual(venueTextHasExplicitDate("2026 12 19"), true,
  "a spaced full date must count as explicit date evidence");

assert.strictEqual(venueEventDateMatches("12月19 2026", "2026-12-19", true), true,
  "COMTEC year-after-day date format must match the event date");

const cases = [
  {
    title:"BUMP OF CHICKEN TOUR 2026-2027 Ratio Clavis",
    dateKey:"2026-12-19",
    source:"2026年12月19日（土） BUMP OF CHICKEN TOUR 2026-2027 Ratio Clavis OPEN / START：17:00 / 18:00",
    expected:["17:00","18:00",""]
  },
  {
    title:"NMIXX JAPAN DEBUT SHOWCASE",
    dateKey:"2026-12-12",
    source:"2026年12月12日（土） NMIXX JAPAN DEBUT SHOWCASE 開場17:00 開演18:00 終演20:00",
    expected:["17:00","18:00","20:00"]
  },
  {
    title:"Share",
    dateKey:"2026-12-19",
    source:"2026年12月19日(土) Share 開場17:30 開演18:00",
    expected:["17:30","18:00",""]
  },
  {
    title:"Hey! Say! JUMP DOME TOUR 2026-2027 Juliet",
    dateKey:"2026-12-19",
    source:"2026年12月19日（土） 開場17:00 開演18:00 Hey! Say! JUMP DOME TOUR 2026-2027 Juliet",
    expected:["17:00","18:00",""]
  }
];
for (const item of cases) {
  const parsed = venueEventStructuredTimes(item.source, {
    title:item.title, dateKey:item.dateKey, venue:"COMTEC PORTBASE"
  });
  assert.strictEqual(parsed.matched, true, "matching dated official event must be selected: "+item.title);
  assert.deepStrictEqual([parsed.open,parsed.start,parsed.end], item.expected,
    "official opening/start/end times must be extracted: "+item.title);
}

const wrongDate = venueEventStructuredTimes(
  "2026年12月18日(金) BUMP OF CHICKEN TOUR 2026-2027 Ratio Clavis 開場17:00 開演18:00",
  {title:"BUMP OF CHICKEN TOUR 2026-2027 Ratio Clavis",dateKey:"2026-12-19",venue:"IGアリーナ"}
);
assert.strictEqual(wrongDate.matched,false,"time data from another date must not be reused");
const comtecDetailTimes = venueEventStructuredTimes(
  "12月19 2026 Share OPEN 17:30 / START 18:00",
  {title:"Share",dateKey:"2026-12-19",venue:"COMTEC PORTBASE",detailPageVerified:true}
);
assert.deepStrictEqual([comtecDetailTimes.open,comtecDetailTimes.start],["17:30","18:00"],
  "COMTEC detail-page date format with year after month/day must retain its official time context");


const aichiDetailTimes = venueEventStructuredTimes(
  "フラッグシップバトルEX in愛知 日程：2026年12月27日(日) 会場：Aichi Sky Expo 展示ホールD 受付時間：(1部) 9:00～10:00 (2部) 10:30～14:30 実施時間：10:30～17:30",
  {title:"フラッグシップバトルEX in愛知",dateKey:"2026-12-27",venue:"Aichi Sky Expo",detailPageVerified:true}
);
assert.deepStrictEqual([aichiDetailTimes.open,aichiDetailTimes.start,aichiDetailTimes.end],["","10:30","17:30"],
  "Aichi Sky Expo registration windows must not become event opening/start/end; use the official implementation time range");


const crocoDetailTimes = venueEventStructuredTimes(
  "第54回マーチングバンド全国大会 (小学生の部/中学生の部) 2026 12 19 (土) 開場時間 09:30 開演時間 09:50 終演予定時間 18:45",
  {title:"第54回マーチングバンド全国大会",dateKey:"2026-12-19",venue:"クロコくんホール",detailPageVerified:true}
);
assert.deepStrictEqual([crocoDetailTimes.open,crocoDetailTimes.start,crocoDetailTimes.end,crocoDetailTimes.endType],
  ["09:30","09:50","18:45","scheduled-end"],
  "Croco-kun Hall actual detail date and scheduled ending time must retain their official meanings");

const winter = venueEventStructuredTimes(
  "バンテリンドーム ナゴヤ 冬スポ!! WINTER SPORTS FESTA 12.11 金 15:00-20:00 ※上記の終了時刻は最終入場時刻です。",
  {title:"冬スポ!! WINTER SPORTS FESTA",dateKey:"2026-12-11",venue:"バンテリンドーム ナゴヤ"}
);
assert.deepStrictEqual([winter.start,winter.end,winter.endType],["15:00","20:00","last-admission"],
  "Winter Sports numeric time range must be extracted and retain its last-admission meaning");

assert.strictEqual(window.TSUBAME_INFORMATION_READER.cleanEventDisplayTitle(
 "2026 12.19 SAT 天月-あまつき- 天月-あまつき- 新規FC開設記念ツアー『#僕らの居場所』 [OPEN] 16:30 [START] 17:00 [PRICE] 指定席/ ¥7,700 [お問合せ] UTAGEカスタマーセンター READ MORE"
), "天月-あまつき- 新規FC開設記念ツアー『#僕らの居場所』",
 "title must exclude date, duplicate artist, times, price, inquiry and read-more text");
assert.strictEqual(window.TSUBAME_INFORMATION_READER.cleanEventDisplayTitle(
 "BUMP OF CHICKEN TOUR 2026-2027 Ratio Clavis"
), "BUMP OF CHICKEN TOUR 2026-2027 Ratio Clavis",
 "normal event title must be preserved");
assert.strictEqual(window.TSUBAME_INFORMATION_READER.decodeEventDisplayText(
 "天月 &#91;OPEN&#93; 16:30 &amp; LIVE"
), "天月 [OPEN] 16:30 & LIVE",
 "HTML entities must be decoded");
console.log("Official event time and minimal display-title regression tests passed");
"""
subprocess.run(["node", "-e", helpers + "\n" + tests], check=True)
print("Official event time extraction helpers and representative venue fixtures validated")
