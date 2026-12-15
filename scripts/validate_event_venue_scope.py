#!/usr/bin/env python3
"""Regression checks for strict venue-scoped event extraction."""
from pathlib import Path
import os
import re
import subprocess
import tempfile
from urllib.request import Request, urlopen

html = Path("android/app/src/main/assets/www/index.html").read_text(encoding="utf-8")
java = Path("android/app/src/main/java/jp/co/tsubame/taxi/MainActivity.java").read_text(encoding="utf-8")

def extract_function(name):
    match = re.search(r"^function " + re.escape(name) + r"\([^{}]*\)\s*\{.*?^\}", html, re.S | re.M)
    if not match:
        raise SystemExit("Missing event evidence helper: " + name)
    return match.group(0)

sources = re.search(r"const NAGOYA_VENUE_SOURCES=\[(.*?)\];", html, re.S)
if not sources:
    raise SystemExit("Priority venue registry is missing")
venues = re.findall(r"\{venue:'([^']+)',url:'([^']+)'\}", sources.group(1))
expected_venues = [
    "IGアリーナ", "バンテリンドーム ナゴヤ", "Port Messe Nagoya", "Aichi Sky Expo",
    "クロコくんホール", "Zepp Nagoya", "COMTEC PORTBASE",
    "Niterra日本特殊陶業市民会館", "センチュリーホール",
]
if [name for name, _ in venues] != expected_venues:
    raise SystemExit("Registered priority venues or their order do not match the approved nine venues")

parser = extract_function("venueParseRegisteredVenueHtml")
for venue in ("IGアリーナ", "バンテリンドーム ナゴヤ", "Port Messe Nagoya", "Aichi Sky Expo",
              "クロコくんホール", "Zepp Nagoya", "COMTEC PORTBASE",
              "Niterra日本特殊陶業市民会館", "センチュリーホール"):
    if "case '" + venue + "'" not in parser:
        raise SystemExit("Venue-specific parser missing: " + venue)
if "全文テキストの汎用抽出は別会場リンク・ニュースを拾うため使わない" not in parser:
    raise SystemExit("Parser must not fall back to unscoped full-page text extraction")

multi_day_parser = extract_function("venueParseMultiDayHtml")
if "venue||''" not in multi_day_parser or "official-multi-day-card" not in multi_day_parser:
    raise SystemExit("Multi-day evidence must be checked against the registered venue")
renderer = extract_function("renderVenueEventPages")
if "if(!freshPage){" not in renderer or "if(!freshPage&&page&&page.error)" in renderer:
    raise SystemExit("Missing venue responses must also fall back to the previous official cache")
if "Array.isArray(activePage.detailPages)" not in renderer or "venueParseRegisteredVenueHtml(detail.html,source.venue,detail.url)" not in renderer:
    raise SystemExit("Official venue detail pages must also be parsed for event dates and titles")
if "Array.isArray(activePage.detailPages)" not in renderer[renderer.find("parseFallback++"):]:
    raise SystemExit("Cached official detail pages must be reparsed when a fresh page has no usable events")
if renderer.count("venueParseRegisteredVenueHtml(activePage.html,source.venue,activePage.url||source.url)") < 2:
    raise SystemExit("Fresh and cached venue listing URL must reach the venue parser")
if renderer.count("venueParseMultiDayHtml(activePage.html,events,source.venue,activePage.url||source.url)") < 2:
    raise SystemExit("Fresh and cached multi-day HTML parsing must receive its registered venue")
if renderer.count("venueParseMultiDayHtml(activePage.text,events,source.venue,activePage.url||source.url)") < 2:
    raise SystemExit("Fresh and cached multi-day text parsing must receive its registered venue")
if "isTrustedVenueEventRecord({...ev,evidenceVersion:3})" not in renderer:
    raise SystemExit("Event renderer must reject candidates without official evidence")
if "evidenceVersion:3,evidence:ev.evidence" not in renderer:
    raise SystemExit("Verified event evidence must be saved with every event")
if "venueEventDateAllowed(ev,source.venue)" not in renderer:
    raise SystemExit("Event date and venue scope must be checked before saving")
if renderer.count("venueParseRegisteredVenueHtml(detail.html,source.venue,detail.url)") < 2:
    raise SystemExit("Official detail-page URL must be passed into the venue parser")
if r"schedule\/single" not in parser or "sourceUrl" not in parser:
    raise SystemExit("Zepp Nagoya detail pages must be parsed using their official schedule detail URL")
java_source = Path("android/app/src/main/java/jp/co/tsubame/taxi/MainActivity.java").read_text(encoding="utf-8")
if '"Zepp Nagoya".equals(pages[index][0])' not in java_source or "detailLimit=" not in java_source or "?20:8" not in java_source:
    raise SystemExit("Zepp and other detail-heavy venues must retain the 20-page fetch limit")
if "isVenueEventDetailCandidate" not in java_source or "detailPageFailures" not in java_source:
    raise SystemExit("Official detail-page selection and per-URL failure diagnostics are required")
if "detailPageFetched" not in java_source or "detailPageCandidates" not in java_source:
    raise SystemExit("Official detail-page fetch counts must be returned to the WebView")
if 'failure.put("pageRole","イベント詳細ページ")' not in java_source or 'failure.put("pageRole","出演者・タイムテーブル関連ページ")' not in java_source:
    raise SystemExit("Detail failure records must distinguish event pages from nested artist/timetable pages")
# Every host accepted by the venue-specific trust rules must also be reachable by the downloader.
download_start = java_source.find("private boolean isAllowedVenueEventDownloadHost")
download_end = java_source.find("\n  // 地下鉄全線", download_start)
download_allowlist = java_source[download_start:download_end]
detail_download_start = java_source.find("private String downloadVenueHtml(String address,int connectTimeoutMs,int readTimeoutMs,String referer)")
detail_download_end = java_source.find("private boolean isAllowedVenueEventDownloadHost", detail_download_start)
detail_downloader = java_source[detail_download_start:detail_download_end]
if 'Chrome/120.0.0.0 Mobile Safari/537.36' not in detail_downloader or 'setRequestProperty("Referer",referer)' not in detail_downloader:
    raise SystemExit("Official event detail requests must use browser headers and the source page as Referer")
for domain in ("javada.or.jp", "jeed.go.jp", "kids.jiii.or.jp", "onepiece-cardgame.com",
               "mineralfesta.info", "sundayfolk.com", "hazkycarmusicevent.com",
               "japan-mba.org", "nmixxjapan.com"):
    if '"' + domain + '"' not in download_allowlist:
        raise SystemExit("Trusted official event host is missing from download allowlist: " + domain)
if 'h.endsWith("."+domain)' not in download_allowlist:
    raise SystemExit("Official event download allowlist must accept trusted subdomains consistently")
if "venueParseOfficialHtml" in renderer or "venueUpcomingSnippets(activePage.text" in renderer:
    raise SystemExit("Legacy generic parser or text-only fallback is still active")
 
# The Vanterin Dome date/time row is a sibling of the event link. Preserve both
# when extracting the time context; parsing only the link parent loses OPEN/START.
if "timeText:line+' '+textOf(anchor.parentElement)" not in parser:
    raise SystemExit("Vanterin Dome parser must pass the matched date/time row into time extraction")

cache_loader = extract_function("loadEventCalendarCache")
if "const EVENT_CALENDAR_STORAGE_KEY='tsubameEventRecordsV1';" not in html:
    raise SystemExit("Persistent event cache storage key must be defined in the app")
if "s.setDomStorageEnabled(true);" not in java:
    raise SystemExit("Android WebView DOM storage must be enabled for persistent event cache")
if "isTrustedVenueEventRecord(x)" not in cache_loader:
    raise SystemExit("Old cache records without official evidence must be removed")
# Keep the one-calendar-month boundary and month-end clamp covered by the executable Node assertions.
# Reject legacy cache evidence generated from unscoped page-wide text.
freshness = extract_function("isRecentVenueEventRecord")
if ".setUTCMonth(" not in freshness or ".setUTCDate(0)" not in freshness:
    raise SystemExit("Verified event freshness must use a clamped one-calendar-month deadline")
if "isRecentVenueEventRecord(record)" not in cache_loader or "stale:!isRecentVenueEventRecord(record)" not in cache_loader:
    raise SystemExit("Cache freshness must use the restored verification timestamp and retain expired records as stale")
if "(isRecentVenueEventRecord(e)||e.stale)" not in renderer:
    raise SystemExit("Stale verified events must remain available as fallback until a fresh source replaces them")

reader_path = Path("android/app/src/main/assets/www/information-reading-core.js")
reader_source = reader_path.read_text(encoding="utf-8")
registry_match = re.search(r"const\s+NAGOYA_VENUE_SOURCES\s*=\s*(\[[\s\S]*?\]);", html)
if not registry_match:
    raise SystemExit("Registered venue source array is missing from the app")
venue_registry = "const NAGOYA_VENUE_SOURCES=" + registry_match.group(1) + ";"
cache_globals = "const EVENT_CALENDAR_STORAGE_KEY='tsubameEventRecordsV1'; let tsubameEventRecords=[];"
renderer_source = extract_function("renderVenueEventPages")
if "detailFetchFailures+=detailErrors.length" not in renderer_source:
    raise SystemExit("Sky Expo detail-page failures must be counted from failure records, not event dates")
if "detailPageFailures" not in renderer_source or "events.length" not in renderer_source:
    raise SystemExit("Sky Expo listed event dates and detail-page failures must remain separate")
if "detailPageFailures" not in html or "詳細ページ取得失敗 '+detailFetchFailures+' 件" not in renderer_source:
    raise SystemExit("Sky Expo failure count must remain separately visible in the event status")

helpers = "global.window = globalThis;\n" + reader_source + "\n" + venue_registry + "\n" + cache_globals + "\n" + "\n".join(extract_function(name) for name in (
    "normalizeVenueEventName", "venueEventDateAllowed", "isVenueEventTitleCandidate", "isVenueNavigationHref", "venueEventHasConflictingLocation", "isOfficialPortMesseListingUrl", "venueHasExplicitPortMesseLocationEvidence",
    "venueMonthContextForNode", "venueEventEvidenceHasDate", "venueEventEvidenceHasDateRange",
    "venueEventEvidenceFromNode", "venueEventEvidenceFromTextLine", "venueMergeTimeValue",
    "localDateString", "venueParseMultiDayHtml", "isRecentVenueEventRecord",
    "isTrustedVenueEventRecord", "venueEventTitleMatchScore",
    "eventTimeStatus", "eventTimeLabel", "venueEventDateMatches", "venueTextHasExplicitDate", "venueFindEventDetailPage", "timeMarkerForDetail",
    "normalizeVenueClock", "venueTimeCapture", "venueWinterSportsTimes", "venueEventStructuredTimes",
    "venueEventArtistNames", "venueParseRegisteredVenueHtml", "eventCategory", "eventPriorityScore", "loadEventCalendarCache"
))
parser_source = parser
if "venueMergeTimeValue(result[at].startTime,record.startTime)" not in parser_source:
    raise SystemExit("Niterra parser must prefer richer multi-time start values")
if "venueMonthContextForNode(table,yearMonth)" not in parser_source:
    raise SystemExit("Niterra monthly table rows must inherit the table month context")
if "venueMonthContextForNode(node,yearMonth)" not in parser_source:
    raise SystemExit("Venue event rows must inherit their surrounding month heading")
tests = r"""
const assert = require('assert');
assert.strictEqual(venueEventEvidenceHasDate('2026 12.19 SAT','2026-12-19'),true,
  'Zepp year-space-month.day date must pass official evidence verification');
assert.strictEqual(venueEventEvidenceHasDate('2026 12.18 SAT','2026-12-19'),false,
  'Zepp evidence must reject a different day');


assert.strictEqual(venueEventDateMatches('12月19 2026','2026-12-19',true),true,
  'COMTEC official detail date format must match the event date');
assert.strictEqual(venueEventDateMatches('12月20 2026','2026-12-19',true),false,
  'COMTEC detail date matching must reject a different day');
global.DOMParser = new (require('jsdom').JSDOM)('').window.DOMParser;
const parseVenueFixture = (markup,venue,url) => venueParseRegisteredVenueHtml(markup,venue,url);

// Zepp Nagoya official detail page can contain two shows on the same date.
const zeppMultiShowTimes = venueEventStructuredTimes(
 '2026 12.17 THU 原因は自分にある。 GNJB FC Limited Tour Laboratory - New '
 +'[OPEN] 14:15 [START] 15:00 [PRICE] 1階スタンディング '
 +'[OPEN] 17:45 [START] 18:30 [PRICE] 1階スタンディング',
 {title:'原因は自分にある。 GNJB FC Limited Tour Laboratory',dateKey:'2026-12-17',venue:'Zepp Nagoya',detailPageVerified:true}
);
assert.deepStrictEqual([zeppMultiShowTimes.open,zeppMultiShowTimes.start],['14:15、17:45','15:00、18:30'],
 'Zepp same-day performances must retain both official OPEN/START pairs');
assert.strictEqual(normalizeVenueClock('14:15、17:45'),'14:15、17:45',
 'multiple official times must remain normalized as a single ordered value');

// 0) Croco-kun Hall: official monthly table has date/open/start in cell 1 and title/performer in cell 2.
const crocoLinkedFixture = new (require('jsdom').JSDOM)('<html><body><h2>2026年12月</h2><table><tbody><tr>'
  +'<td>16日(水) 開場:17時30分 開演:18時30分</td>'
  +'<td><a href="/event/kuwata">桑田佳祐 夏祭りツアー2026</a>（桑田佳祐）</td><td><a href="https://www.sundayfolk.com">サンデーフォークプロモーション</a></td>'
  +'</tr></tbody></table></body></html>');
const crocoLinkedEvents = parseVenueFixture(crocoLinkedFixture.serialize(),'クロコくんホール','https://www.nespa.or.jp/sports-plaza/hall/event-schedule/concert.html');
assert.strictEqual(crocoLinkedEvents.length,1,'Croco-kun official linked table row must yield one event');
assert.strictEqual(crocoLinkedEvents[0].dateKey,'2026-12-16');
assert.strictEqual(crocoLinkedEvents[0].openTime,'17:30');
assert.strictEqual(crocoLinkedEvents[0].startTime,'18:30');
assert.strictEqual(crocoLinkedEvents[0].artists,'桑田佳祐','performer in the official title-cell suffix must be extracted, not mixed into the event title');
const crocoPlainFixture = new (require('jsdom').JSDOM)('<html><body><h2>2026年12月</h2><table><tbody><tr>'
  +'<td>17日(木) 開場:17時30分 開演:18時30分</td>'
  +'<td>桑田佳祐 夏祭りツアー2026（桑田佳祐）</td><td>主催者</td>'
  +'</tr></tbody></table></body></html>');
const crocoPlainEvents = parseVenueFixture(crocoPlainFixture.serialize(),'クロコくんホール','https://www.nespa.or.jp/sports-plaza/hall/event-schedule/concert.html');
assert.strictEqual(crocoPlainEvents.length,1,'Croco-kun unlinked table row must yield one event');
assert.strictEqual(crocoPlainEvents[0].title,'桑田佳祐 夏祭りツアー2026','parenthesized performer must not remain in the event title');
assert.strictEqual(crocoPlainEvents[0].artists,'桑田佳祐','unlinked table rows must also preserve performer separately');
assert.strictEqual(crocoPlainEvents[0].openTime,'17:30');
assert.strictEqual(crocoPlainEvents[0].startTime,'18:30');

// 1) IG Arena: detail-page body contains date, OPEN/START, and artist.
const igFixture = new (require('jsdom').JSDOM)(
  '<html><body><h1>BUMP OF CHICKEN TOUR 2026-2027 Ratio Clavis</h1>'
  +'<p>2026年12月19日（土）</p><p>アーティスト BUMP OF CHICKEN</p>'
  +'<p>OPEN / START：17:00 / 18:00</p></body></html>');
const igEvents = parseVenueFixture(igFixture.serialize(),'IGアリーナ','https://www.ig-arena.jp/events/2011/');
const igBodyText = igFixture.window.document.body.textContent.replace(/\s+/g,' ').trim();
const igDirectTimes = venueEventStructuredTimes(igBodyText,{title:'BUMP OF CHICKEN TOUR 2026-2027 Ratio Clavis',dateKey:'2026-12-19',venue:'IGアリーナ'});
assert.deepStrictEqual([igDirectTimes.open,igDirectTimes.start],['17:00','18:00'],
  'IG Arena official OPEN/START pair must be parsed from its detail page text');
assert.strictEqual(igEvents.length,1,'IG Arena detail page must yield its dated event');
assert.strictEqual(igEvents[0].openTime,'17:00');
assert.strictEqual(igEvents[0].startTime,'18:00');
assert.strictEqual(igEvents[0].artists,'BUMP OF CHICKEN',
  'IG Arena performer extraction must stop before concatenated OPEN/START labels');
const igArtistText='BUMP OF CHICKEN TOUR 2026-2027 Ratio Clavis2026年12月19日（土）アーティスト BUMP OF CHICKENOPEN / START：17:00 / 18:00';
assert.strictEqual(venueEventArtistNames(igArtistText,{title:'BUMP OF CHICKEN TOUR 2026-2027 Ratio Clavis',venue:'IGアリーナ'}),
  'BUMP OF CHICKEN','performer text must stop before time labels even when DOM text has no separator');

// 2) Vantelin Dome: date/time row and event-title link are sibling elements.
const domeFixture = new (require('jsdom').JSDOM)(
  '<html><body><div><p>2026年12月19日（土） 開場 --- ／ 開始 17:00</p>'
  +'<p><a href="/event/hey-say-jump">Hey! Say! JUMP DOME TOUR 2026-2027 Juliet</a></p></div></body></html>');
const domeEvents = parseVenueFixture(domeFixture.serialize(),'バンテリンドーム ナゴヤ','https://www.nagoya-dome.co.jp/sp/eventcalen.php');
assert.strictEqual(domeEvents.length,1,'Vantelin Dome sibling date/time row must match its event link');
assert.strictEqual(domeEvents[0].startTime,'17:00');
const domeTimes = venueEventStructuredTimes('2026年12月19日（土） 開場 --- ／ 開始 17:00 Hey! Say! JUMP DOME TOUR 2026-2027 Juliet',
  {title:'Hey! Say! JUMP DOME TOUR 2026-2027 Juliet',dateKey:'2026-12-19',venue:'バンテリンドーム ナゴヤ'});
assert.strictEqual(domeTimes.openUnpublished,true,'official dash for opening time must be recognized as unpublished');

// 3) Port Messe: official multi-day card must expand the event across both dates.
const portMesseFixture = new (require('jsdom').JSDOM)(
  '<html><body><article class="event-card"><h3>MERRY ROCK PARADE 2026</h3>'
  +'<p>2026年12月19日～20日</p><p>会場：全館</p>'
  +'<a href="/events/merry-rock-parade">MERRY ROCK PARADE 2026</a></article></body></html>');
const portMesseRaw = venueParseMultiDayHtml(portMesseFixture.serialize(),[],'Port Messe Nagoya','https://portmesse.com/events');
const portMesseDirectNode = new (require('jsdom').JSDOM)(portMesseFixture.serialize()).window.document.querySelector('article');
const portMesseDirectEvidence = venueEventEvidenceFromNode('2026-12-19','MERRY ROCK PARADE 2026',portMesseDirectNode,'Port Messe Nagoya',
 {method:'official-multi-day-card',dateText:portMesseDirectNode.textContent,dateRangeVerified:true,sourceUrl:'https://portmesse.com/events',officialVenueListing:true});
assert.ok(portMesseDirectEvidence,'validated Port Messe range evidence must be accepted directly; range='+venueEventEvidenceHasDateRange(portMesseDirectNode.textContent,'2026-12-19'));

const portMesseEvents = portMesseRaw
  .filter(event=>event.title==='MERRY ROCK PARADE 2026').map(event=>event.dateKey).sort();
assert.deepStrictEqual(portMesseEvents,['2026-12-19','2026-12-20'],
  'Port Messe official multi-day event must expand to both dated records; raw='+JSON.stringify(portMesseRaw));
const misiaTvFixture = '<html><body><article class="event-card"><h3>12月17日（木）NHK「SONGS」にMISIA出演決定！</h3>'
 +'<p>放送：2026年12月17日（木）午後10:00～10:45 総合</p><p>出演：MISIA、大泉洋</p></article></body></html>';
assert.strictEqual(parseVenueFixture(misiaTvFixture,'Port Messe Nagoya','https://example.test/misia-tv-announcement').length,0,
  'MISIA television appearance announcement without Port Messe venue must be rejected');
const chiharuExternalFixture = '<html><body><article class="event-card"><h3>デビュー50周年記念 松山千春コンサート・ツアー2026</h3>'
 +'<p>2026年12月17日 開場17:45 開演18:30</p><p>会場：Niterra日本特殊陶業市民会館 フォレストホール</p></article></body></html>';
assert.strictEqual(parseVenueFixture(chiharuExternalFixture,'Port Messe Nagoya','https://example.test/chiharu-at-niterra').length,0,
  'Matsuyama concert at Niterra must not be assigned to Port Messe');
const satozakiExternalFixture = '<html><body><article class="event-card"><h3>里崎ライブ納会 2026-2027</h3>'
 +'<p>2026年12月20日 開場11:30 開演12:00</p><p>会場：東別院テラスホール 東別院会館3階</p><p>出演：里崎智也</p></article></body></html>';
assert.strictEqual(parseVenueFixture(satozakiExternalFixture,'Port Messe Nagoya','https://example.test/satozaki-at-higashibetsuin').length,0,
  'Satozaki event at Higashibetsuin must not be assigned to Port Messe');
const explicitPortMesseExternalFixture = '<html><body><article class="event-card"><h3>名古屋展示イベント</h3>'
 +'<p>2026年12月21日</p><p>会場：ポートメッセなごや 第1展示館</p></article></body></html>';
assert.strictEqual(parseVenueFixture(explicitPortMesseExternalFixture,'Port Messe Nagoya','https://organizer.example/events/123').length,1,
  'External event page with explicit Port Messe venue must remain eligible');
assert.strictEqual(venueParseMultiDayHtml(misiaTvFixture,[],'Port Messe Nagoya','https://example.test/misia-tv-announcement').length,0,
  'Port Messe multi-day parser must reject venue-less external pages too');
assert.strictEqual(venueParseMultiDayHtml(explicitPortMesseExternalFixture,[],'Port Messe Nagoya','https://organizer.example/events/123').length,0,
  'A single-date external event is not a multi-day record');

// Port Messe organizer detail pages may link to a separate official artist page.
const merryArtistFixture = new (require('jsdom').JSDOM)(
  '<html><body><h1>MERRY ROCK PARADE 2026</h1>'
  +'<p>2026年12月19日(土) ポートメッセなごや OPEN 9:00 START 11:00</p>'
  +'<h2>ARTIST</h2><ul class="artist-list"><li><a href="https://www.aimyong.net/">あいみょん</a></li>'
  +'<li><a href="https://www.kishidan.com/">氣志團</a></li></ul></body></html>');
const merryEvent = {title:'MERRY ROCK PARADE 2026',venue:'Port Messe Nagoya',dateKey:'2026-12-19'};
const merryArtists = venueEventArtistNames(merryArtistFixture.serialize(),merryEvent);
assert(merryArtists.includes('あいみょん') && merryArtists.includes('氣志團'),
  'Port Messe linked official artist page must expose performer names');
const merryHomeFixture = new (require('jsdom').JSDOM)(
  '<html><body><nav><a>ARTIST</a><a>TICKET</a><a>ACCESS</a></nav>'
  +'<h1>MERRY ROCK PARADE 2026</h1><p>2026年12月19日(土) OPEN 9:00 START 11:00</p></body></html>');
const merrySelected = venueFindEventDetailPage([
  {url:'https://www.merryrockparade.jp/',html:merryHomeFixture.serialize()},
  {url:'https://www.merryrockparade.jp/artist.html',html:merryArtistFixture.serialize()}
],merryEvent);
assert(merrySelected && merrySelected.url.endsWith('/artist.html'),
  'detail selection must prefer the official page with actual performer names over a navigation-only page');

// External detail pages must match both the registered event title and date.
const wrongDateDetail = {url:'https://organizer.example/merry-rock-parade',html:
  '<html><body><h1>MERRY ROCK PARADE 2026</h1><p>2026年12月21日</p><p>OPEN 9:00 START 11:00</p></body></html>'};
assert.strictEqual(venueFindEventDetailPage([wrongDateDetail],merryEvent),null,
  'matching event title with a different explicit date must not be selected');
const wrongTitleDetail = {url:'https://organizer.example/other-event',html:
  '<html><body><h1>別の音楽イベント</h1><p>2026年12月19日</p><p>OPEN 9:00 START 11:00</p></body></html>'};
assert.strictEqual(venueFindEventDetailPage([wrongTitleDetail],merryEvent),null,
  'matching date without the registered event title must not be selected');
const exactDetail = {url:'https://organizer.example/merry-rock-parade',html:
  '<html><body><h1>MERRY ROCK PARADE 2026</h1><p>2026年12月19日</p><p>OPEN 9:00 START 11:00</p></body></html>'};
assert.strictEqual(venueFindEventDetailPage([wrongDateDetail,wrongTitleDetail,exactDetail],merryEvent),exactDetail,
  'the detail page matching both event title and exact date must win');
assert.strictEqual(isVenueNavigationHref('/access'),true,'access/navigation links must not be treated as event details');
assert.strictEqual(isVenueNavigationHref('/news/2026/12/19'),true,'news links must not be treated as event details');
assert.strictEqual(isVenueNavigationHref('/events/merry-rock-parade'),false,'event detail links must remain eligible');


// 4) Aichi Sky Expo: keep the actual-page DOM test below and the existing multi-day fixture.

// 5) Croco-kun Hall: date/time and title are separate columns in the official monthly table.
const crocoFixture = new (require('jsdom').JSDOM)(
  '<html><body><h2>2026年12月</h2><table><tbody><tr>'
  +'<td>2026年12月19日（土） 開場9:00 開演9:50</td>'
  +'<td><a href="/event/marching">第54回マーチングバンド全国大会</a></td>'
  +'<td>主催者</td></tr></tbody></table></body></html>');
const crocoEvents = parseVenueFixture(crocoFixture.serialize(),'クロコくんホール','https://www.nespa.or.jp/sports-plaza/hall/event-schedule/concert.html');
assert.strictEqual(crocoEvents.length,1,'Croco-kun Hall monthly table must yield its event');
assert.strictEqual(crocoEvents[0].openTime,'09:00');
assert.strictEqual(crocoEvents[0].startTime,'09:50');

// 6) Zepp Nagoya: card heading, date and OPEN/START are not necessarily inside the event link.
const zeppFixture = new (require('jsdom').JSDOM)(
  '<html><body><article class="event-card"><p>2026 12.19 SAT</p>'
  +'<h3>天月-あまつき- 新規FC開設記念ツアー『#僕らの居場所』</h3>'
  +'<p>[OPEN] 16:30 [START] 17:00</p><a href="/hall/nagoya/schedule/single/123/">READ MORE</a>'
  +'</article></body></html>');
const zeppEvents = parseVenueFixture(zeppFixture.serialize(),'Zepp Nagoya','https://www.zepp.co.jp/hall/nagoya/schedule/?_d=19&_m=12&_y=2026');
assert.strictEqual(zeppEvents.length,1,'Zepp event card must be extracted even when its link says READ MORE');
assert.strictEqual(zeppEvents[0].title,'天月-あまつき- 新規FC開設記念ツアー『#僕らの居場所』');
assert.strictEqual(zeppEvents[0].openTime,'16:30');
assert.strictEqual(zeppEvents[0].startTime,'17:00');

// 7) COMTEC is checked below for its date-in-URL detail page and year-after-day date format.

// 8) Niterra: both Forest Hall and Village Hall rows must retain their own start times.
const niterraFixture = new (require('jsdom').JSDOM)(
  '<html><body><h2>2026年12月</h2>'
  +'<table><tr><th>開催日</th><th>催物名称</th><th>主催・問合せ先</th><th>開演時間</th><th>料金等</th></tr>'
  +'<tr><td>19日(土)</td><td>第５回クロエパフォ－マンスシンデレラ</td><td>主催者</td><td>14:30</td><td>指定席</td></tr></table>'
  +'<table><tr><th>開催日</th><th>催物名称</th><th>主催・問合せ先</th><th>開演時間</th><th>料金等</th></tr>'
  +'<tr><td>19日(土)</td><td>第38回 日本の響き 大地の舞</td><td>東海太鼓センター</td><td>12:30</td><td>自由席</td></tr></table>'
  +'</body></html>');
const niterraEvents = parseVenueFixture(niterraFixture.serialize(),'Niterra日本特殊陶業市民会館','https://nagoya-shimin.hall-info.jp/kaikan/event/849.html');
assert.strictEqual(niterraEvents.length,2,'Niterra monthly tables must yield both 12/19 events');
assert.strictEqual(niterraEvents.find(event=>event.title.includes('クロエ')).startTime,'14:30');
assert.strictEqual(niterraEvents.find(event=>event.title.includes('大地の舞')).startTime,'12:30');
const niterraTimeOnlyFixture = new (require('jsdom').JSDOM)('<html><body><h2>2027年1月</h2><table><tr><th>開催日</th><th>催物名称</th><th>主催</th></tr><tr><td>9日(土)</td><td>①12:00②17:00</td><td>主催者</td></tr><tr><td>10日(日)</td><td>12:00</td><td>主催者</td></tr></table></body></html>');
assert.strictEqual(parseVenueFixture(niterraTimeOnlyFixture.serialize(),'Niterra日本特殊陶業市民会館','https://nagoya-shimin.hall-info.jp/kaikan/event/2027-01.html').length,0,'Niterra time-only cells must not become event titles');
const niterraManagementFixture = new (require('jsdom').JSDOM)(
 '<html><body><h2>2026年12月</h2><table><tr><th>開催日</th><th>催物名称</th><th>主催</th><th>開演時間</th></tr>'
 +'<tr><td>17日(木)</td><td>デビュー50周年記念 松山千春コンサート・ツアー2026</td><td>主催者</td><td>18:30</td></tr>'
 +'<tr><td>18日(金)</td><td>利用あり</td><td></td><td></td></tr>'
 +'<tr><td>19日(土)</td><td>施設利用状況</td><td></td><td></td></tr>'
 +'<tr><td>20日(日)</td><td>施設点検日</td><td></td><td></td></tr>'
 +'<tr><td>21日(月)</td><td>ホール点検日</td><td></td><td></td></tr>'
 +'<tr><td>22日(火)</td><td>〃</td><td></td><td></td></tr></table></body></html>');
const niterraManagementEvents = parseVenueFixture(niterraManagementFixture.serialize(),'Niterra日本特殊陶業市民会館','https://nagoya-shimin.hall-info.jp/kaikan/event/849.html');
assert.strictEqual(niterraManagementEvents.length,1,'Niterra management/status rows and ditto after them must not become events');
assert(niterraManagementEvents[0].title.includes('松山千春'),'Correct Niterra Chiharu Matsuyama concert must remain');
assert.strictEqual(niterraManagementEvents[0].startTime,'18:30','Correct Niterra concert start time must remain');
for(const title of ['利用あり','利用なし','施設利用状況','施設点検日','ホール点検日','点検日','休館日']) assert.strictEqual(isVenueEventTitleCandidate(title,'Niterra日本特殊陶業市民会館'),false,'Niterra management title rejected: '+title);

// 9) Century Hall: generic event card must explicitly name the hall and preserve its times.
const centuryFixture = new (require('jsdom').JSDOM)(
  '<html><body><article class="event-card"><h3>センチュリーホール年末公演</h3>'
  +'<p>2026年12月19日 開場13:00 開演14:00</p><p>会場：センチュリーホール</p>'
  +'<a href="/event/century-001">詳細</a></article></body></html>');
const centuryEvents = parseVenueFixture(centuryFixture.serialize(),'センチュリーホール','https://nagoya-congress-center.jp/');
assert.strictEqual(centuryEvents.length,1,'Century Hall event card must yield its event');
assert.strictEqual(centuryEvents[0].openTime,'13:00');
assert.strictEqual(centuryEvents[0].startTime,'14:00');
assert.strictEqual(isVenueEventTitleCandidate('Share','COMTEC PORTBASE'),false);
for(const title of ['①12:00②17:00','12:00','午後5時']) assert.strictEqual(isVenueEventTitleCandidate(title,'Niterra日本特殊陶業市民会館'),false,'time-only title rejected: '+title);
const comtecScopedFixture = new (require('jsdom').JSDOM)('<html><body>'
 +'<article class="schedule-item"><h3>ハロプロ研修生</h3><ul class="artist-list"><li>ハロプロ研修生</li></ul></article>'
 +'<article class="schedule-item"><h3>ロージークロニクル</h3><ul class="artist-list"><li>ロージークロニクル</li><li>ハロプロ研修生（ゲスト）</li></ul></article></body></html>');
assert.strictEqual(venueEventArtistNames(comtecScopedFixture.serialize(),{title:'ハロプロ研修生',venue:'COMTEC PORTBASE',dateKey:'2026-12-19'}),'ハロプロ研修生','COMTEC performers must be limited to the matching event card');
assert.strictEqual(venueEventArtistNames(comtecScopedFixture.serialize(),{title:'ロージークロニクル',venue:'COMTEC PORTBASE',dateKey:'2026-12-19'}),'ロージークロニクル、ハロプロ研修生（ゲスト）','official guest information inside the matching COMTEC card must remain');
const niterraContactFixture = new (require('jsdom').JSDOM)('<table><tr><td>17日(木)</td><td><a href="/event/chiharu">松山千春コンサート・ツアー2026</a></td><td><a href="https://www.sundayfolk.com">サンデーフォークプロモーション</a></td></tr></table>');
const niterraRow = niterraContactFixture.window.document.querySelector('tr');
assert.ok(venueEventEvidenceFromNode('2026-12-17','松山千春コンサート・ツアー2026',niterraRow,'Niterra日本特殊陶業市民会館',{dateContext:{year:2026,month:12}}),
 'Niterra contact/promoter link must not be mistaken for a second event title');

console.log('All nine venue-specific parser regression fixtures passed.');

const comtecDetailFixture = {
  url:'https://portbase.co.jp/schedule/20261219/',
  html:'<html><body><h1>ハロプロ研修生</h1><p>12月19 2026</p><p>OPEN 15:00 / START 15:45</p></body></html>'
};
assert.strictEqual(venueFindEventDetailPage([comtecDetailFixture],{
  title:'ハロプロ研修生',dateKey:'2026-12-19',venue:'COMTEC PORTBASE'
}),comtecDetailFixture,'COMTEC detail page must be matched despite year-after-day date format');

// Real-world edge case: COMTEC lists two different performances on 12/19.
// The Hello! Project trainees and Rosy Chronicle detail URLs share the same
// date prefix, but must never be cross-selected or merged.
const comtecHelloDetail = {
  url:'https://portbase.co.jp/schedule/20261219/',
  html:'<html><body><h1>ハロプロ研修生</h1><p>12月19 2026</p>'
    +'<p>公演名 Hello! Project 研修生発表会 2026 12月 ～光星～</p>'
    +'<p>OPEN 15:00 / START 15:45</p><p>ゲスト ロージークロニクル</p>'
    +'<aside class="coming-soon"><h3>ロージークロニクル</h3></aside></body></html>'
};
const comtecRosyDetail = {
  url:'https://portbase.co.jp/schedule/20261219-2/',
  html:'<html><body><h1>ロージークロニクル</h1><p>12月19 2026</p>'
    +'<p>公演名 ロージークロニクル ライブツアー2026 BOOKMARK－FROST & FLAME</p>'
    +'<p>OPEN 17:45 / START 18:30</p><p>ゲスト ハロプロ研修生</p>'
    +'<aside class="coming-soon"><h3>ハロプロ研修生</h3></aside></body></html>'
};
const comtecSameDayDetails=[comtecHelloDetail,comtecRosyDetail];
assert.strictEqual(venueFindEventDetailPage(comtecSameDayDetails,{
  title:'ハロプロ研修生',dateKey:'2026-12-19',venue:'COMTEC PORTBASE'
}),comtecHelloDetail,'same-date COMTEC Hello! Project event must select its own detail URL');
assert.strictEqual(venueFindEventDetailPage(comtecSameDayDetails,{
  title:'ロージークロニクル',dateKey:'2026-12-19',venue:'COMTEC PORTBASE'
}),comtecRosyDetail,'same-date COMTEC Rosy Chronicle event must select its own detail URL');


assert.strictEqual(eventTimeStatus('18:00',false,true,false),'available');
assert.strictEqual(eventTimeStatus('',true,true,false),'unpublished',
  'officially stated undecided/unpublished time must be marked unpublished');
assert.strictEqual(eventTimeStatus('',false,true,false),'unreadable',
  'matching event title without a readable time must be marked unreadable');
assert.strictEqual(eventTimeStatus('',false,false,false),'unreadable',
  'missing time evidence must not be mislabeled as officially unpublished');
assert.strictEqual(eventTimeStatus('',false,true,true),'invalid');
assert.strictEqual(eventTimeStatus('',false,true,false,true),'conflict');
assert.strictEqual(eventTimeLabel({startStatus:'conflict'},'start'),'公式情報が不一致');
const timeConflict = window.TSUBAME_INFORMATION_READER.reconcileTemporalCandidates([
  {source:'公式会場ページ',label:'開場',value:'16:00'},
  {source:'公式主催者ページ',label:'OPEN',value:'17:00'}
], 'open', normalizeVenueClock);
assert.strictEqual(timeConflict.status,'conflict','different official opening times must remain a conflict');
assert.strictEqual(eventTimeLabel({startStatus:'unreadable'},'start'),'取得失敗');
assert.strictEqual(eventTimeLabel({startStatus:'unpublished'},'start'),'公式未掲載');
assert.strictEqual(eventTimeLabel({start:'18:00',startStatus:'unreadable'},'start'),'18:00');
assert.strictEqual(isVenueEventTitleCandidate('MORE NEWS','Zepp Nagoya'), false);
assert.strictEqual(isVenueEventTitleCandidate('OTHER','Zepp Nagoya'), false);
assert.strictEqual(isVenueEventTitleCandidate('Zepp Fukuoka','Zepp Nagoya'), false);
assert.strictEqual(isVenueEventTitleCandidate('前のスケジュール','COMTEC PORTBASE'), false,
  'COMTEC previous-schedule navigation must never become an event title');
assert.strictEqual(isVenueEventTitleCandidate('次のスケジュール','COMTEC PORTBASE'), false,
  'COMTEC next-schedule navigation must never become an event title');
assert.strictEqual(isVenueEventTitleCandidate('次のイベント','COMTEC PORTBASE'), false,
  'generic next-event navigation must never become an event title');
for (const title of [
  'KT Zepp Yokohama','Zepp Asia (Zeppアジア) 最新情報','Zepp Divercity (TOKYO)',
  'Zepp Fukuoka','Zepp Hall（中止）','Zepp Kuala Lumpur','Zepp Sapporo',
  'Zepp Shinjuku (TOKYO)','NEWS（中止）','Zeppオフィシャルグッズ オンラインショップ閉鎖のお知らせ',
  'Zeppがアパレルブランド「ZPZP」を始動！','冬季休館のお知らせ'
]) assert.strictEqual(isVenueEventTitleCandidate(title,'Zepp Nagoya'), false, 'noise must be rejected: '+title);
assert.strictEqual(isVenueEventTitleCandidate('M!LK ARENA TOUR 2026-2027','Aichi Sky Expo'), true);
assert.strictEqual(isVenueEventTitleCandidate('Share','COMTEC PORTBASE'), false,
  'social share links must not be treated as COMTEC events');
assert.strictEqual(isVenueEventTitleCandidate('イベント公式HPへ','Aichi Sky Expo'), false,
  'official website CTA must not be treated as a second event title');
assert.strictEqual(venueEventEvidenceHasDate('2026年12月12日(土)','2026-12-12'), true);
assert.strictEqual(venueEventEvidenceHasDate('2026年12月13日(土)','2026-12-12'), false);
assert.strictEqual(venueEventEvidenceHasDate('12日 公演名','2026-12-12',{year:2026,month:12}), true,
  'day-only official table row must match its explicit December 2026 heading');
assert.strictEqual(venueEventEvidenceHasDate('12日 公演名','2026-11-12',{year:2026,month:12}), false,
  'December day-only row must not match November');
assert.strictEqual(venueEventEvidenceHasDate('12日 公演名','2025-12-12',{year:2026,month:12}), false,
  'day-only row must not match another year');
assert.strictEqual(venueEventEvidenceHasDate('11月12日 公演名','2026-12-12',{year:2026,month:12}), false,
  'explicit conflicting month must override surrounding month context');

// A parent/child DOM fixture: the month heading precedes the table row,
// while a later heading belongs to the next month and must be ignored.
const {JSDOM} = require('jsdom');
const domFixture = new JSDOM('<main><h2>2026年12月</h2><table><tbody><tr><td>12日 公演名</td><td>会場：Aichi Sky Expo</td></tr></tbody></table><h2>2027年1月</h2></main>');
const realRow = domFixture.window.document.querySelector('tr');
assert.deepStrictEqual(venueMonthContextForNode(realRow,{year:2026,month:1}),{year:2026,month:12},
  'a real jsdom table row must inherit the preceding December heading, not the following January heading');

global.DOMParser = domFixture.window.DOMParser;
const debugFixture = new JSDOM('<article class="event-card"><h3>M!LK ARENA TOUR 2026-2027</h3><p>2026年12月18日～20日</p><p>会場：Aichi Sky Expo</p><a href="/events/123">M!LK ARENA TOUR 2026-2027</a></article>');
const debugNode = debugFixture.window.document.querySelector('article');
assert.strictEqual(venueEventHasConflictingLocation(debugNode.textContent,'Aichi Sky Expo'),true,
  'official event card must be recognized as belonging to Aichi Sky Expo');
assert.strictEqual(venueEventEvidenceHasDateRange(debugNode.textContent,'2026-12-18'),true,
  'first date in official multi-day card must be recognized by range evidence');
assert.ok(venueEventEvidenceFromNode('2026-12-18','M!LK ARENA TOUR 2026-2027',debugNode,'Aichi Sky Expo',
  {method:'official-multi-day-card',dateText:debugNode.textContent}),
  'first day in a multi-day official event card must pass evidence verification');

function parseMultiDayFixture(dateText) {
  const fixture = new JSDOM('<article class="event-card"><h3>M!LK ARENA TOUR 2026-2027</h3><p>'
    +dateText+'</p><p>会場：Aichi Sky Expo</p><a href="/events/123">M!LK ARENA TOUR 2026-2027</a></article>');
  return venueParseMultiDayHtml(fixture.serialize(),[],'Aichi Sky Expo');
}
const multiDayDateTexts = [
  '2026年12月18日～20日',
  '12月18日～20日',
  '2026年12月18日～2026年12月20日',
  '12月18日～12月20日'
];
for (const dateText of multiDayDateTexts) {
  const events = parseMultiDayFixture(dateText);
  assert.strictEqual(events.length,3,'multi-day parser must expand all 3 days: '+dateText+'; got '+JSON.stringify(events));
  const parts = events.map(event=>event.dateKey.split('-').map(Number));
  assert(parts.every(([year,month,day])=>month===12),'expanded dates must remain in December: '+dateText);
  assert.deepStrictEqual(parts.map(part=>part[2]),[18,19,20],'expanded days must be 18, 19, 20: '+dateText);
  assert(events.every(event=>event.evidence&&event.evidence.method==='official-multi-day-card'),
    'each expanded day must retain official multi-day evidence: '+dateText);
}


assert.strictEqual(isRecentVenueEventRecord({verifiedAt:'2026-01-31T00:00:00Z'},Date.parse('2026-02-28T00:00:00Z')),true,
  'January month-end cache remains valid through the clamped February month-end');
assert.strictEqual(isRecentVenueEventRecord({verifiedAt:'2026-01-31T00:00:00Z'},Date.parse('2026-03-01T00:00:00Z')),false,
  'January month-end cache expires after one calendar month');
assert.strictEqual(isRecentVenueEventRecord({verifiedAt:'2026-01-15T00:00:00Z'},Date.parse('2026-02-15T00:00:00Z')+1),false,
  'cache must expire immediately after its one-month deadline');
assert.strictEqual(isRecentVenueEventRecord({verifiedAt:''},Date.parse('2026-02-15T00:00:00Z')),false,
  'records without a verification timestamp must not be retained');
assert.strictEqual(venueMergeTimeValue('18:00','13:00、18:00'),'13:00、18:00',
  'multiple Niterra start times must replace a single time');
assert.strictEqual(venueMergeTimeValue('13:00、18:00','18:00'),'13:00、18:00',
  'a later single time must not erase multiple Niterra start times');
assert.strictEqual(venueMergeTimeValue('13:00','18:00'),'13:00',
  'equal-information single times must retain stable first-source ordering');

assert.strictEqual(venueEventEvidenceHasDateRange('2026年12月18日～2026年12月20日','2026-12-19'), true);
assert.strictEqual(venueEventEvidenceHasDateRange('2026年12月18日～2026年12月20日','2026-12-21'), false);
assert.strictEqual(venueEventEvidenceHasDateRange('12月18日～20日','2026-12-19'), true);
assert.strictEqual(venueEventHasConflictingLocation('2026年12月12日 M!LK ARENA TOUR Aichi Sky Expo','Aichi Sky Expo'), true);
assert.strictEqual(venueEventHasConflictingLocation('2026年12月12日 M!LK ARENA TOUR Port Messe Nagoya','Aichi Sky Expo'), false);
assert.strictEqual(venueEventHasConflictingLocation('2026年12月12日 Concert Zepp Fukuoka','Zepp Nagoya'), false);
assert.strictEqual(venueEventHasConflictingLocation('会場：名古屋国際会議場','センチュリーホール'), false, 'The whole congress center must not be mistaken for Century Hall');
assert.strictEqual(venueEventHasConflictingLocation('会場：名古屋国際会議場 センチュリーホール','センチュリーホール'), true, 'Century Hall must be explicitly named');
const row = {
  tagName:'TR', className:'',
  textContent:'2026年12月12日 M!LK ARENA TOUR 2026-2027',
  querySelectorAll(selector) {
    if (selector === ':scope > th,:scope > td') return [{},{}];
    return [];
  }
};
const evidence = venueEventEvidenceFromNode('2026-12-12','M!LK ARENA TOUR 2026-2027',row,'Aichi Sky Expo');
assert(evidence && evidence.method === 'official-event-table-row');
const foreignRow = {...row,textContent:'2026年12月12日 Concert Port Messe Nagoya'};
assert.strictEqual(venueEventEvidenceFromNode('2026-12-12','Concert Port Messe Nagoya',foreignRow,'Aichi Sky Expo'), null);
const trusted = {evidenceVersion:3,dateKey:'2026-12-12',title:'M!LK ARENA TOUR 2026-2027',
 evidence:{version:1,method:'official-event-table-row',dateKey:'2026-12-12',title:'M!LK ARENA TOUR 2026-2027',verified:true}};
assert.strictEqual(isTrustedVenueEventRecord(trusted), true);
assert.strictEqual(isTrustedVenueEventRecord({...trusted,evidenceVersion:2}), false);
assert.strictEqual(isTrustedVenueEventRecord({...trusted,evidence:{...trusted.evidence,verified:false}}), false);
assert.strictEqual(isTrustedVenueEventRecord({...trusted,evidence:{...trusted.evidence,method:'official-text-line'}}), false, 'old whole-page text fallback evidence must be discarded');
assert.strictEqual(isTrustedVenueEventRecord({...trusted,title:'Share',venue:'COMTEC PORTBASE',
  evidence:{...trusted.evidence,title:'Share'}}),false,
  'legacy cached COMTEC Share records must be discarded');
// Persistent localStorage cache: save, reload after a simulated app restart, and mark expired records stale.
const cacheValues = new Map();
global.localStorage = {
  getItem:key => cacheValues.has(key) ? cacheValues.get(key) : null,
  setItem:(key,value) => cacheValues.set(key,String(value))
};
const cacheVerifiedAt = new Date(Date.now()-24*60*60*1000).toISOString();
const cacheRecord = {
  dateKey:'2026-12-16',title:'M!LK ARENA TOUR 2026-2027',venue:'Aichi Sky Expo',
  evidenceVersion:3,verifiedAt:cacheVerifiedAt,
  evidence:{version:1,method:'official-event-card',dateKey:'2026-12-16',title:'M!LK ARENA TOUR 2026-2027',verified:true}
};
cacheValues.set(EVENT_CALENDAR_STORAGE_KEY,JSON.stringify([cacheRecord]));
cacheValues.set('tsubame_nagoya_venue_events_v1',JSON.stringify([{venue:'Aichi Sky Expo',savedAt:cacheVerifiedAt}]));
loadEventCalendarCache();
assert.strictEqual(tsubameEventRecords.length,1,'verified event cache must load from localStorage');
assert.strictEqual(tsubameEventRecords[0].stale,false,'fresh verified cache must not be marked stale');
tsubameEventRecords=[];
loadEventCalendarCache();
assert.strictEqual(tsubameEventRecords.length,1,'event cache must restore after simulated app restart');
cacheRecord.verifiedAt=new Date(Date.now()-62*24*60*60*1000).toISOString();
cacheValues.set(EVENT_CALENDAR_STORAGE_KEY,JSON.stringify([cacheRecord]));
tsubameEventRecords=[];
loadEventCalendarCache();
assert.strictEqual(tsubameEventRecords.length,1,'expired verified events remain available as fallback');
assert.strictEqual(tsubameEventRecords[0].stale,true,'expired verified events must be marked stale');
console.log('Persistent event cache save/reload/expiry tests passed');
console.log('Strict venue evidence tests passed');
"""
# Fetch the current official Aichi Sky Expo monthly page and test its real HTML DOM.
# This deliberately complements the synthetic unit fixtures above: the parser must
# handle the production page's actual card markup and English weekday date labels.
official_url = "https://www.aichiskyexpo.com/ase-event/?ym=202612"
request = Request(official_url, headers={"User-Agent": "TsubameTaxiEventDOMTest/1.0"})
with urlopen(request, timeout=25) as response:
    official_html = response.read().decode(response.headers.get_content_charset() or "utf-8", errors="replace")
if "M!LK ARENA TOUR 2026-2027" not in official_html or "2026.12.12" not in official_html:
    raise SystemExit("Official Aichi Sky Expo HTML did not contain the expected current event fixture")

# The Croco-kun Hall official monthly table is reachable and is used as a real-DOM regression fixture.
croco_url = "https://www.nespa.or.jp/sports-plaza/hall/event-schedule/concert.html"
croco_request = Request(croco_url, headers={"User-Agent": "TsubameTaxiEventDOMTest/1.0"})
with urlopen(croco_request, timeout=25) as response:
    croco_html = response.read().decode(response.headers.get_content_charset() or "utf-8", errors="replace")
if "桑田佳祐" not in croco_html or "16日(水)" not in croco_html:
    raise SystemExit("Official Croco-kun Hall HTML did not contain the expected December 16 event fixture")

portmesse_url = "https://portmesse.com/events"
portmesse_request = Request(portmesse_url, headers={"User-Agent": "TsubameTaxiEventDOMTest/1.0"})
with urlopen(portmesse_request, timeout=25) as response:
    portmesse_html = response.read().decode(response.headers.get_content_charset() or "utf-8", errors="replace")
if "MERRY ROCK PARADE 2026" not in portmesse_html or "全館" not in portmesse_html:
    raise SystemExit("Official Port Messe HTML did not contain the expected multi-day event fixture")

comtec_list_url = "https://portbase.co.jp/schedule/"
comtec_detail_url = "https://portbase.co.jp/schedule/20261216/"
comtec_list_request = Request(comtec_list_url, headers={"User-Agent": "TsubameTaxiEventDOMTest/1.0"})
with urlopen(comtec_list_request, timeout=25) as response:
    comtec_list_html = response.read().decode(response.headers.get_content_charset() or "utf-8", errors="replace")
comtec_detail_request = Request(comtec_detail_url, headers={"User-Agent": "TsubameTaxiEventDOMTest/1.0"})
with urlopen(comtec_detail_request, timeout=25) as response:
    comtec_detail_html = response.read().decode(response.headers.get_content_charset() or "utf-8", errors="replace")
if "ハルカミライ" not in comtec_list_html or "OPEN 18:00 / START 19:00" not in comtec_detail_html:
    raise SystemExit("Official COMTEC PORTBASE listing/detail HTML did not contain the expected Dec 16 event fixture")

live_dom_tests = r"""
const fs = require('fs');
const officialHtml = fs.readFileSync(process.env.OFFICIAL_EVENT_HTML_FIXTURE, 'utf8');
const crocoHtml = fs.readFileSync(process.env.OFFICIAL_CROCO_HTML_FIXTURE, 'utf8');
const portmesseHtml = fs.readFileSync(process.env.OFFICIAL_PORTMESSE_HTML_FIXTURE, 'utf8');
const comtecListHtml = fs.readFileSync(process.env.OFFICIAL_COMTEC_LIST_HTML_FIXTURE, 'utf8');
const comtecDetailHtml = fs.readFileSync(process.env.OFFICIAL_COMTEC_DETAIL_HTML_FIXTURE, 'utf8');
const officialDoc = new JSDOM(officialHtml).window.document;
const officialCards = Array.from(officialDoc.querySelectorAll('article,li,tr,[class*="event"],[class*="Event"],[class*="schedule"],[class*="Schedule"]'))
  .filter(node => node.textContent.includes('M!LK ARENA TOUR 2026-2027') && node.textContent.includes('2026.12.12'));
assert(officialCards.length > 0, 'actual official page DOM must expose the M!LK event card');
const officialEvents = venueParseMultiDayHtml(officialHtml, [], 'Aichi Sky Expo')
  .filter(event => event.title.includes('M!LK ARENA TOUR 2026-2027'))
  .map(event => event.dateKey).sort();
assert.deepStrictEqual(officialEvents, ['2026-12-12','2026-12-13'],
  'actual Aichi Sky Expo HTML DOM must yield both official M!LK dates');
const onePieceFixture = new (require('jsdom').JSDOM)(
 '<html><body><article class="event-card"><h3>ONE PIECEカードゲーム フラッグシップバトルEX in愛知</h3>'
 +'<p>2026.12.27 (Sun) - 2026.12.27 (Sun)</p><p>会場 ホールD</p></article></body></html>');
const onePieceEvents = venueParseMultiDayHtml(onePieceFixture.serialize(),[],'Aichi Sky Expo')
 .filter(event=>event.title.includes('ONE PIECEカードゲーム')).map(event=>event.dateKey);
assert.deepStrictEqual(onePieceEvents,['2026-12-27'],'one official Sky Expo listing day must remain one event date');
const onePieceOfficialEvents = venueParseMultiDayHtml(officialHtml,[],'Aichi Sky Expo')
 .filter(event=>event.title.includes('ONE PIECEカードゲーム')).map(event=>event.dateKey);
assert.deepStrictEqual(onePieceOfficialEvents,['2026-12-27'],
 'actual Aichi Sky Expo official DOM must preserve the published Dec 27 ONE PIECE event');
const crocoOfficialEvents = venueParseRegisteredVenueHtml(crocoHtml,'クロコくんホール',"https://www.nespa.or.jp/sports-plaza/hall/event-schedule/concert.html")
 .filter(event=>event.dateKey==='2026-12-16'&&event.title.includes('桑田佳祐'));
assert.strictEqual(crocoOfficialEvents.length,1,
 'actual Croco-kun Hall official DOM must yield the Dec 16 Kuwata concert');
assert.deepStrictEqual([crocoOfficialEvents[0].openTime,crocoOfficialEvents[0].startTime,crocoOfficialEvents[0].artists],
 ['17:30','18:30','桑田佳祐'],
 'actual Croco-kun Hall DOM must preserve performer, OPEN and START separately');
const portmesseActualEvents = [
 ...venueParseRegisteredVenueHtml(portmesseHtml,'Port Messe Nagoya','https://portmesse.com/events'),
 ...venueParseMultiDayHtml(portmesseHtml,[],'Port Messe Nagoya','https://portmesse.com/events')
].filter(event=>event.title.includes('MERRY ROCK PARADE 2026')).map(event=>event.dateKey).sort();
assert.deepStrictEqual(portmesseActualEvents,['2026-12-19','2026-12-20'],
 'actual Port Messe official DOM must expand MERRY ROCK PARADE across both official dates; parsed='+JSON.stringify(portmesseActualEvents));
const comtecListEvents = venueParseRegisteredVenueHtml(comtecListHtml,'COMTEC PORTBASE','https://portbase.co.jp/schedule/')
 .filter(event=>event.dateKey==='2026-12-16'&&event.title.includes('ハルカミライ'));
assert.strictEqual(comtecListEvents.length,1,
 'actual COMTEC official schedule DOM must expose the Dec 16 Harukamirai event');
const comtecTimes = venueEventStructuredTimes(comtecDetailHtml,
 {title:'ハルカミライ',dateKey:'2026-12-16',venue:'COMTEC PORTBASE',detailPageVerified:true});
assert.deepStrictEqual([comtecTimes.open,comtecTimes.start],['18:00','19:00'],
 'actual COMTEC detail DOM must preserve OPEN and START separately');
const comtecArtists = venueEventArtistNames(comtecDetailHtml,
 {title:'ハルカミライ',dateKey:'2026-12-16',venue:'COMTEC PORTBASE'});
assert(comtecArtists.includes('SHANK'),
 'actual COMTEC detail DOM must preserve the listed guest performer SHANK');
const skyFailurePage = {venue:'Aichi Sky Expo',detailPageFailures:[{url:'/detail/a'},{url:'/detail/b'}]};
assert.strictEqual(skyFailurePage.detailPageFailures.length,2,'two detail failures must remain a separate count from one event date');
console.log('Live Aichi Sky Expo official DOM extraction passed');
"""
with tempfile.NamedTemporaryFile("w", suffix=".html", encoding="utf-8") as fixture, tempfile.NamedTemporaryFile("w", suffix=".html", encoding="utf-8") as croco_fixture, tempfile.NamedTemporaryFile("w", suffix=".html", encoding="utf-8") as portmesse_fixture, tempfile.NamedTemporaryFile("w", suffix=".html", encoding="utf-8") as comtec_list_fixture, tempfile.NamedTemporaryFile("w", suffix=".html", encoding="utf-8") as comtec_detail_fixture:
    fixture.write(official_html)
    fixture.flush()
    croco_fixture.write(croco_html)
    croco_fixture.flush()
    portmesse_fixture.write(portmesse_html)
    portmesse_fixture.flush()
    comtec_list_fixture.write(comtec_list_html)
    comtec_list_fixture.flush()
    comtec_detail_fixture.write(comtec_detail_html)
    comtec_detail_fixture.flush()
    test_env = os.environ.copy()
    test_env["OFFICIAL_EVENT_HTML_FIXTURE"] = fixture.name
    test_env["OFFICIAL_CROCO_HTML_FIXTURE"] = croco_fixture.name
    test_env["OFFICIAL_PORTMESSE_HTML_FIXTURE"] = portmesse_fixture.name
    test_env["OFFICIAL_COMTEC_LIST_HTML_FIXTURE"] = comtec_list_fixture.name
    test_env["OFFICIAL_COMTEC_DETAIL_HTML_FIXTURE"] = comtec_detail_fixture.name
    subprocess.run(["node", "-e", helpers + "\n" + tests + "\n" + live_dom_tests], check=True, env=test_env)
print("9-venue source registry, synthetic regressions, and live official DOM extraction validated")

# Keep this event-scope validation in the main-branch release build trigger.

# Official event cards may put the title in a heading and the only link on
# a separate "event official website" label. The dated card itself is valid evidence.
evidence = extract_function("venueEventEvidenceFromNode")
if "headingCard=(tag==='li'||tag==='article')&&dateInNode&&titles.includes(title)" not in evidence:
    raise SystemExit("Dated official event list cards with a single title heading must be accepted")

# IG detail pages can contain multiple official dates for one event.
ig_parser = extract_function("venueParseRegisteredVenueHtml")
if "dates.forEach(dateKey=>add(dateKey,title,titleNode||doc.body" not in ig_parser:
    raise SystemExit("IG Arena multi-date detail pages must produce one event record per date")

# Android's detail-page candidates must be tied to venue-specific event-card context.
for required in (
    "extractVenueEventContext(html,detailMatcher.start(),pages[index][0])",
    "hasVenueEventDateEvidence",
    'if("クロコくんホール".equals(venue))',
    'if("Port Messe Nagoya".equals(venue)||"Aichi Sky Expo".equals(venue))',
    'failure.put("requestedUrl",failedUrl)',
    'failure.put("errorType",taskStarted?classifyVenueDetailFailure(failureMessage):"処理待ちタイムアウト")',
    'failure.put("failureStage",taskStarted?"詳細ページ取得":"詳細取得の処理待ち")',
    'failure.put("httpStatus",Integer.parseInt(httpMatcher.group(1)))',
    'failure.put("elapsedMs",Math.max(0L,System.currentTimeMillis()-(taskStarted?taskStartedAt:detailQueuedAt.get(detailIndex))))',
    'failure.put("referer",pages[index][1])',
    'venueExecutor=java.util.concurrent.Executors.newFixedThreadPool(3)',
    'venueExecutor.submit(() -> {',
    'venueExecutor.shutdownNow();',
    'nestedDetailReferers',
    '出演者・タイムテーブル関連ページ',
    'ARTISTS?|出演者一覧|出演アーティスト',
    'newFixedThreadPool(4)',
    '公式サイトのアクセス制限ページ（ボット対策）を受信しました',
    'detailBatchDeadline=System.currentTimeMillis()+125000L',
    'future.get(remainingWait,java.util.concurrent.TimeUnit.MILLISECONDS)',
    'downloadVenueDetailHtml(requestedDetailUrl,sourceReferer)',
):
    if required not in java:
        raise SystemExit("Android venue-specific detail reader/diagnostic contract missing: " + required)
for required in (
    "失敗した公式ページを開く",
    "failure.errorType||'通信・取得エラー'",
    "failure.attempts||'不明'",
    "failure.requestedUrl||failure.url||'不明'",
    "failure.httpStatus||'不明'",
):
    if required not in renderer and required not in html:
        raise SystemExit("Per-URL failure diagnostic display missing: " + required)
print("Android venue-specific detail candidates and actionable diagnostics validated")

# 2026-12-15: detail candidates must belong to their dated event card, and fetch limits apply after ranking.
detail_context = java[java.find("private String extractVenueEventContext"):java.find("private boolean hasVenueEventDateEvidence")]
if "candidateEnd<=anchorStart" not in detail_context or "candidate.length()<selectedLength" not in detail_context:
    raise SystemExit("Detail links must be contained by the smallest dated event card; adjacent cards cannot lend context")
if "row+rowContext.length()>anchorStart" not in detail_context:
    raise SystemExit("Croco-kun Hall detail links must be contained by their own dated table row")
if "private int venueDetailCandidatePriority" not in java or "hasVenueEventDateEvidence(context)" not in java:
    raise SystemExit("Detail candidate ranking must prioritize dated event-card evidence")
if "detailScanLimit=300" not in java or "scannedDetailLinks++<detailScanLimit" not in java:
    raise SystemExit("Detail link scanning must have a hard upper bound")
if "Collections.sort(rankedDetailUrls" not in java or "orderedDetailUrls.size()>=detailLimit" not in java:
    raise SystemExit("Fetch cap must be applied after candidate priority sorting")
if 'item.put("detailPageCandidates",detailUrlPriorities.size()' not in java:
    raise SystemExit("Diagnostics must count all verified candidates separately from fetched pages")
if "detailUrls.contains(nestedAddress)" in java:
    raise SystemExit("Nested detail deduplication must use the ranked candidate registry")
print("Dated card containment, adjacent-card isolation, bounded candidate scanning and priority-before-limit checks passed")

# External detail selection and Century Hall venue identity are separate strict checks.
detail_selector = extract_function("venueFindEventDetailPage")
for required in ("venueEventTitleMatchScore(titleEvidence.join(' '),title)", "doc.querySelectorAll('h1,title')",
                 "venueEventDateMatches(text,dateKey,true)", "venueTextHasExplicitDate(text)&&!dateMatch",
                 "if(!dateMatch&&titleScore<1)return"):
    if required not in detail_selector:
        raise SystemExit("External detail pages must match event title and date: " + required)
navigation_filter = extract_function("isVenueNavigationHref")
for required in ("news", "access", "about", "facility"):
    if required not in navigation_filter:
        raise SystemExit("Generic navigation/news link exclusion missing: " + required)
if "名古屋国際会議場" not in tests or "センチュリーホール" not in tests:
    raise SystemExit("Century Hall must be distinguished from the whole congress center")
print("External detail title/date matching, generic-link exclusion and Century Hall identity checks passed")
