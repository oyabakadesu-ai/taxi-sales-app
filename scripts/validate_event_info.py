#!/usr/bin/env python3
"""CI regression checks for official event source matching, detail retrieval, times and drill-down UI."""
# Includes abbreviated organizer-title matching and wrong-year rejection.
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
    if name == "venueEventHasConflictingLocation":
        # This helper contains a standalone nested-block close; use the next
        # top-level function declaration so its complete body reaches Node.
        pattern = r"function " + re.escape(name) + r"\([^)]*\)\s*\{.*?(?=\nfunction |\Z)"
    else:
        pattern = r"function " + re.escape(name) + r"\([^)]*\)\s*\{.*?\n\}"
    match = re.search(pattern, html, re.S)
    if not match:
        raise SystemExit("Missing event function: " + name)
    return match.group(0).rstrip()
# Keep the Android fetch targets and WebView's registered venue list exactly aligned.
js_venues_match = re.search(r"const NAGOYA_VENUE_SOURCES=\[(.*?)\];", html, re.S)
java_venues_match = re.search(r"private final String\[\]\[\] pages=\{(.*?)\n    \};", java, re.S)
if not js_venues_match or not java_venues_match:
    raise SystemExit("Registered event venue list is missing from Android or WebView")
js_venues = re.findall(r"\{venue:'([^']+)',url:'([^']+)'\}", js_venues_match.group(1))
java_venues = re.findall(r'\{"([^"]+)","([^"]+)"\}', java_venues_match.group(1))
expected_venues = [
    ("IGアリーナ", "https://www.ig-arena.jp/events/"),
    ("バンテリンドーム ナゴヤ", "https://www.nagoya-dome.co.jp/sp/eventcalen.php"),
    ("Port Messe Nagoya", "https://portmesse.com/events"),
    ("Aichi Sky Expo", "https://www.aichiskyexpo.com/ase-event/"),
    ("クロコくんホール", "https://www.nespa.or.jp/sports-plaza/hall/event-schedule/concert.html"),
    ("Zepp Nagoya", "https://www.zepp.co.jp/hall/nagoya/schedule/"),
    ("COMTEC PORTBASE", "https://portbase.co.jp/schedule/"),
    ("Niterra日本特殊陶業市民会館", "https://nagoya-shimin.hall-info.jp/kaikan/event/"),
    ("センチュリーホール", "https://nagoya-congress-center.jp/"),
]
if js_venues != expected_venues or java_venues != expected_venues:
    raise SystemExit("Android and WebView must register the exact nine approved official venues and source URLs in the same order")

# Detail-page requests are bounded, less bursty, and retry only transient failures.
if "newFixedThreadPool(8)" not in java or "downloadVenueDetailHtml(requestedDetailUrl,sourceReferer)" not in java:
    raise SystemExit("Detail-page fetching must use bounded parallelism and the official venue page as referer")
if 'detailBatchDeadline=System.currentTimeMillis()+125000L' not in java or 'future.get(remainingWait,java.util.concurrent.TimeUnit.MILLISECONDS)' not in java:
    raise SystemExit("All detail requests for one venue must share a single bounded deadline")
if 'detailStartedAt.get(detailIndex).get()' not in java or '"処理待ちタイムアウト"' not in java:
    raise SystemExit("Queue wait failures must be distinguished from actual network fetch failures")
if 'setRequestProperty("Referer",referer)' not in java:
    raise SystemExit("Official detail requests must include the parent venue page as Referer")
if "private String downloadVenueDetailHtml(String address)" not in java:
    raise SystemExit("Transient detail-page retry helper is missing")
if "future.get(40,java.util.concurrent.TimeUnit.SECONDS)" not in java:
    raise SystemExit("Detail-page wait must allow the bounded retry window to finish")
if "HTTP\\\\s+(?:400|401|403|404|410)" not in java or "Thread.sleep(800)" not in java:
    raise SystemExit("Permanent HTTP failures must not retry; transient failures must get one bounded retry")

# Every external organizer host accepted by venue-specific trust rules must also be downloadable.
allowlist_start = java.find("private boolean isAllowedVenueEventDownloadHost")
allowlist_end = java.find("\n  // 地下鉄全線", allowlist_start)
download_allowlist = java[allowlist_start:allowlist_end]
for domain in ("javada.or.jp", "jeed.go.jp", "kids.jiii.or.jp", "onepiece-cardgame.com",
               "mineralfesta.info", "sundayfolk.com", "hazkycarmusicevent.com",
               "japan-mba.org", "nmixxjapan.com"):
    if '"' + domain + '"' not in download_allowlist:
        raise SystemExit("Trusted official event host is missing from download allowlist: " + domain)
if 'h.endsWith("."+domain)' not in download_allowlist:
    raise SystemExit("Official event download allowlist must accept trusted subdomains consistently")

# Android retrieves the nine registered sources as one bounded batch.
# The WebView reports source failures separately from extraction failures.
for required in (
    "function refreshNagoyaEvents(force)",
    "AndroidVenueEventsBridge.fetchUpcomingEvents()",
    "function renderVenueEventPages(payload)",
    "nagoyaEventsFetchInFlight=false;",
    "公式ページ取得 ",
    "イベント抽出 ",
    "取得失敗 ",
):
    if required not in html:
        raise SystemExit("Event batch refresh contract missing: " + required)
if "final String payload=array.toString()" not in java or "latch.await(140" not in java:
    raise SystemExit("Android must return a bounded combined response for all registered venues")
if "EVENT_SOURCE_CACHE_MAX_AGE_MS=24*60*60*1000" not in html or "previousAge<=EVENT_SOURCE_CACHE_MAX_AGE_MS" not in html:
    raise SystemExit("Official source-page cache must expire after 24 hours")
if "function isRecentVenueEventRecord" not in html or "stale:!!stale" not in html:
    raise SystemExit("Persisted event records must track one-month freshness and stale fallback state")
artist_parser = extract_function("venueEventArtistNames")
if "演出およびステージが見えづらい" not in artist_parser or "const noise=" not in artist_parser:
    raise SystemExit("Artist extraction must reject seat notices and unrelated ticket guidance")
if "venue==='Zepp Nagoya'" not in artist_parser or "raw.matchAll(/<(h[1-6])" not in artist_parser or "const m=/(?:出演者一覧" not in artist_parser:
    raise SystemExit("Performer extraction must use official fields and Zepp's explicit performer heading")
if "if(!found.length&&/\\\\b(?:TOUR|SHOWCASE|LIVE|CONCERT|FAN\\\\s*MEETING)" in artist_parser:
    raise SystemExit("Performer extraction must never infer an artist from the event title")
if "前回取得情報・再確認中" not in html or "isVenueEventDetailCandidate" not in java or "detailLimit=" not in java:
    raise SystemExit("Event cache age and venue-specific official detail-page selection must remain visible and bounded")

# The current navigation groups the calendar, reports, analysis and performance
# panels into their dedicated app pages without creating separate event-detail pages.
navigation = extract_function("setupAppNavigation")
for required in (
    "const groups={",
    "home:['currentAdvicePanel','nearbyStationsPanel','railDisruptionPanel','nagoyaShipArrivalsPanel']",
    "performance:['performanceCalendarPanel']",
    "analysis:['homeGoalPanel','analysisOverviewPanel','analysisDetailPanel']",
    "reports:['entry','records','photo']",
    "events:['eventCalendarPanel']",
    "pages[key]=page",
    "setAppPage('home',false)",
):
    if required not in navigation:
        raise SystemExit("Home/page layout assignment is missing: " + required)
if "if(goalPanel&&periodEl)goalPanel.appendChild(periodEl)" not in navigation:
    raise SystemExit("Goal period control must remain inside the analysis goal panel")
if ".app-page.active{display:block}" not in html or 'data-page="home"' not in html:
    raise SystemExit("Dedicated page visibility or home navigation is missing")
reader_path = Path("android/app/src/main/assets/www/information-reading-core.js")
reader_source = reader_path.read_text(encoding="utf-8")

if "function classifyTemporalLabel(label)" not in reader_source or "function reconcileTemporalCandidates(candidates,kind,normalizer)" not in reader_source:
    raise SystemExit("Shared semantic time classification/reconciliation is missing")
if "const matchingContexts=contexts.filter(item=>item.dated&&item.hasTime)" not in html:
    raise SystemExit("Event time parsing must compare all matching event/date contexts")
if "公式情報が不一致" not in html or "times.timeConflicts" not in html:
    raise SystemExit("Conflicting official event times must remain explicitly unresolved")

# Pull requests run the full validation/build job; publishing remains main-only.
if "pull_request:" not in workflow or "github.event_name == 'pull_request'" not in workflow:
    raise SystemExit("Event changes must be validated on pull requests before merge")
publish_job = workflow[workflow.find("  publish:"):]
if "github.ref == 'refs/heads/main'" not in publish_job:
    raise SystemExit("APK publishing must remain restricted to main")

# Event refresh and calendar status remain available without a home event panel.
for required in (
    "let nagoyaEventsFetchTimeout=null;",
    "nagoyaEventsFetchTimeout=setTimeout(",
    "clearTimeout(nagoyaEventsFetchTimeout)",
    "公式情報の取得がタイムアウトしました",
    "const status=document.getElementById('eventCalendarUpdated');",
    "nagoyaEventsFetchInFlight=false;",
):
    if required not in html:
        raise SystemExit("Event refresh recovery contract missing: " + required)
if "detailPageFailures" not in html or "公式詳細ページ取得失敗" not in html or "詳細ページ取得失敗 " not in html:
    raise SystemExit("Per-venue official detail-page fetch failures must be visible in the event page status")
if "個別詳細ページの取得失敗 " not in html or "failure.error||'原因不明'" not in html:
    raise SystemExit("Each failed official detail URL and its reason must be inspectable from the venue card")
for removed in ("nagoyaEventsPanel", "nagoyaVenueEventsList", "nagoyaLocalEventHint", "renderNagoyaHomeEventTop3", "selectNagoyaHomeEventTop3"):
    if removed in html:
        raise SystemExit("Home event TOP3 must be fully removed: " + removed)

# Calendar date -> same-day event list -> inline accordion detail.
# Event details must open within their own row; no separate detail page is used.
for required in (
    'data-event-index="',
    "function toggleEventCalendarDetail(button,event)",
    "button.getAttribute('aria-controls')",
    "document.getElementById(detailsId)",
    "details.innerHTML=",
    "details.classList.toggle('hidden',!opening)",
    "eventTimeLabel(event,'start')",
    "公式情報の掲載ページを開く",
):
    if required not in html:
        raise SystemExit("Inline event accordion contract missing: " + required)

# Seasonal notice must sit beside the month label; the day grid stays readable on phones.
for required in (
    "const SEASONAL_EVENT_CANDIDATES=[",
    "function renderSeasonalEventNotice(prefix)",
    'id="eventCalendarSeasonNotice"',
    'id="eventCalendarSeasonList"',
    "data-season-open",
    "data-season-detail",
    "event-month-navigation",
    "event-month-center",
    "grid-template-columns:repeat(7,minmax(34px,1fr))",
):
    if required not in html:
        raise SystemExit("Seasonal event calendar contract missing: " + required)
month_row = re.search(r'<div class="row event-month-navigation".*?</div>\s*<div id="eventCalendarSeasonList"', html, re.S)
if not month_row:
    raise SystemExit("Seasonal event notice must be placed in the month navigation row")
month_markup = month_row.group(0)
if month_markup.index('id="eventCalendarMonth"') > month_markup.index('id="eventCalendarSeasonNotice"'):
    raise SystemExit("Seasonal event notice must appear beside the displayed month label")

# Detail pages and parser context must match the complete year-month-day, not month/day alone.
date_matcher = extract_function("venueEventDateMatches")
if "const year=match[1]" not in date_matcher or "if(!allowYearless" not in date_matcher:
    raise SystemExit("Event date matcher must require full dates by default and isolate yearless matching to venue time parsing")
if "function venueTextHasExplicitDate(value)" not in html:
    raise SystemExit("Event detail time parser must detect conflicting dates")
cache_loader = extract_function("loadEventCalendarCache")
if "isTrustedVenueEventRecord(x)" not in cache_loader or "isRecentVenueEventRecord(x)" not in cache_loader:
    raise SystemExit("Only evidence-verified and fresh event records may survive the cache migration")
event_renderer = extract_function("renderVenueEventPages")
if "isTrustedVenueEventRecord(e)" not in event_renderer or "if(freshPage){" not in event_renderer or "if(events.length){" not in event_renderer:
    raise SystemExit("Fresh venue parsing must filter candidates and preserve cache fallback when extraction is empty")
if "前回取得情報・再確認中" not in html:
    raise SystemExit("Stale event records must be visibly marked in calendar details")
if "nagoyaVenueEventsList" in event_renderer or "renderNagoyaHomeEventTop3" in html or "selectNagoyaHomeEventTop3" in html:
    raise SystemExit("Event renderer must not depend on removed home TOP3 components")
if "renderEventCalendar();renderEventAssistantAdvice();" not in event_renderer:
    raise SystemExit("Event updates must continue to refresh the calendar and assistant advice")

# Run the actual production parsing helpers against representative plain-text official snippets.
# Calendar and official-source wiring must keep normal and seasonal counts independent.
calendar_renderer = extract_function("renderEventCalendar")
for required in ("normalCounts", "seasonalEventForDate(key).length", "normal-count", "seasonal-count"):
    if required not in calendar_renderer:
        raise SystemExit("Calendar must show normal and seasonal event counts separately")
for required in ("event-calendar-count-legend", "通常イベント", "季節限定イベント"):
    if required not in html:
        raise SystemExit("Calendar count legend is missing: " + required)
if "https://www.zepp.co.jp/hall/nagoya/" not in html:
    raise SystemExit("Zepp source must use the official hall schedule page")
if '"fuyusupo.jp"' not in java or "isVenueEventDetailCandidate" not in java:
    raise SystemExit("Winter Sports organizer links must be eligible trusted event details")
if "detailLinkCard=dateInNode&&validLinks.length===1" not in html or "const evidence=venueEventEvidenceFromNode(dateKey,title,node,venue," not in html:
    raise SystemExit("Zepp event candidates must be tied to one dated official detail link in a verified card")
if "const linkedDates=dateKeys(listingText)" not in html or "method:'official-date-detail-link',dateText:listingText,href" not in html:
    raise SystemExit("Zepp dated event links must be accepted even when their parent container is too large to parse")
event_renderer = extract_function("renderVenueEventPages")
if "dedupeVenueEventRecords(tsubameEventRecords.filter" not in event_renderer:
    raise SystemExit("Existing event cache must be de-duplicated before event updates")
if "const key=eventRecordKey(normalized)" not in html or "const venue=rawVenue.includes" not in html or "venueSameEventRecord" not in html:
    raise SystemExit("Event de-duplication must use normalized date/venue/title keys and safe Zepp title matching")
# The same ¥ellow Bucks Zepp Tour listing may be exposed with/without venue text.
if "title.includes('ellowbucks')&&title.includes('zepptour2026')" not in html:
    raise SystemExit("¥ellow Bucks Zepp Tour cross-source duplicates must collapse by date")
if "flex-direction:column;justify-content:center;align-items:center" not in html:
    raise SystemExit("Calendar normal/seasonal counts must be stacked for phone readability")
if 'onclick="openVenueEventSource(this.dataset.url);return false"' not in html:
    raise SystemExit("Seasonal event official links must use the Android external-link bridge")
if '"portmesse.com".equals(host)' not in java or '"portbase.co.jp".equals(host)' not in java or '"nagoya-congress-center.jp".equals(host)' not in java:
    raise SystemExit("Official venue pages must be allowed by the Android external-link bridge")
if '"sd-milk.com"' not in java or '"nmixxjapan.com"' not in java or "isTrustedVenueEventHost" not in java:
    raise SystemExit("Aichi Sky Expo and Croco Hall official organizer domains must be trusted")
if '"nmixxjapan.com"' not in java or '"クロコくんホール".equals(venue)' not in java:
    raise SystemExit("NMIXX official detail host must be scoped to Croco Hall")
if '"merryrockparade.jp"' not in java:
    raise SystemExit("MERRY ROCK PARADE official detail host must be trusted for Port Messe")
if '"nmixxjapan.com"' not in java:
    raise SystemExit("NMIXX official event host must be trusted for its venue")
if "if(freshPage){" not in event_renderer or "failedVenues++" not in event_renderer or "取得失敗 '+failedVenues+'：" not in event_renderer:
    raise SystemExit("Event page must distinguish missing venue responses from parser failures")
if "if(category==='催事')return;" in event_renderer:
    raise SystemExit("Ordinary registered-venue events must not be filtered out of the event page")
if "venue:source.venue" not in event_renderer:
    raise SystemExit("Official time parsing must receive the venue context")
if "dedupeVenueEventRecords(allEvents.filter(isTrustedVenueEventRecord))" not in event_renderer:
    raise SystemExit("Verified event records must be de-duplicated again before saving")
location_start = java.find("private class LocationBridge")
location_end = java.find("// 海上保安庁", location_start + 1)
location_bridge = java[location_start:location_end if location_end > location_start else len(java)]
if '"fuyusupo.jp".equals(host)' not in location_bridge or '"www.fuyusupo.jp".equals(host)' not in location_bridge:
    raise SystemExit("Winter Sports official source must be allowed by Android external-link bridge")

registry_match = re.search(r"const\s+NAGOYA_VENUE_SOURCES\s*=\s*(\[[\s\S]*?\]);", html)
if not registry_match:
    raise SystemExit("Registered venue source array is missing from the app")
venue_registry = "const NAGOYA_VENUE_SOURCES=" + registry_match.group(1) + ";"
helpers = "global.window = globalThis;\n" + reader_source + "\n" + venue_registry + "\n" + "const EVENT_RECORD_CACHE_MAX_AGE_MS=24*60*60*1000;\n" + "\n".join(
    extract_function(name)
    for name in ("eventRecordKey", "venuePreferredEventTitle", "venueSameEventRecord", "dedupeVenueEventRecords", "eventPriorityScore", "normalizeVenueEventName", "isVenueEventTitleCandidate", "venueEventHasConflictingLocation", "venueMonthContextForNode", "venueEventEvidenceHasDate", "venueEventEvidenceFromNode", "venueEventEvidenceFromTextLine", "isTrustedVenueEventRecord", "venueUpcomingSnippets", "venueEventArtistNames", "venueEventDateAllowed", "normalizeVenueClock", "venueTimeCapture", "venueTextHasExplicitDate", "venueEventDateMatches", "venueEventTitleMatchScore", "venueFindEventDetailPage", "timeMarkerForDetail", "venueWinterSportsTimes", "venueEventStructuredTimes", "eventTimeStatus", "eventTimeLabel", "eventCategory", "isRecentVenueEventRecord", "loadEventCalendarCache")
)
tests = helpers + r"""
const assert = require('assert');
assert.strictEqual(window.TSUBAME_INFORMATION_READER.cleanEventDisplayTitle(
 'TODAY 2026 12.24 THU 応援☆少女ワンマンライブ 応援☆少女ワンマンライブ'
),'応援☆少女ワンマンライブ','Zepp TODAY prefix and repeated event title must be normalized');

// Detail-page title matching tolerates organizer abbreviations and punctuation variants,
// while the full event date must still match exactly.
global.DOMParser = class {
  parseFromString(raw) {
    const text = String(raw || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
    return { body: { textContent: text } };
  }
};
const titleMatchCases = [
  ['M!LK ARENA TOUR 2026-2027「シャカリキ レボリューション」', '<h1>M!LK ARENA TOUR 2026-2027 シャカリキ レボリューション</h1>'],
  ['第5回高校生ロボットシステムインテグレーション競技会/あいちロボフェス', '<h1>第5回 高校生ロボットSI競技会</h1>'],
  ['冬スポ!! WINTER SPORTS FESTA SEASON 26', '<h1>冬スポ WINTER SPORTS FESTA 2026</h1>'],
  ['第14回全国少年少女チャレンジ創造コンテスト', '<h1>全国少年少女チャレンジ創造コンテスト</h1>'],
  ['りそなグループ B.LEAGUE 2026-27 名古屋ダイヤモンドドルフィンズ vs 佐賀バルーナーズ', '<h1>名古屋ダイヤモンドドルフィンズ vs 佐賀バルーナーズ</h1>'],
  ['NMIXX JAPAN DEBUT SHOWCASE “N=MIXX”', '<h1>NMIXX JAPAN DEBUT SHOWCASE N MIXX</h1>']
];
for (const [eventTitle, heading] of titleMatchCases) {
  assert(venueEventTitleMatchScore(heading, eventTitle) > 0, 'abbreviated detail title should match: ' + eventTitle);
  const page = {url:'https://official.example/event', html:heading + '<p>2026年12月12日(土) 開場17:00 開演18:00</p>'};
  assert.strictEqual(venueFindEventDetailPage([page], {title:eventTitle,dateKey:'2026-12-12'}), page,
    'dated official detail page should be selected: ' + eventTitle);
  const wrongYear = {url:page.url, html:heading + '<p>2025年12月12日 開場17:00</p>'};
  assert.strictEqual(venueFindEventDetailPage([wrongYear], {title:eventTitle,dateKey:'2026-12-12'}), null,
    'wrong-year page must be rejected: ' + eventTitle);
}

assert.strictEqual(isVenueEventTitleCandidate('SPORTS','Aichi Sky Expo'),false);
assert.strictEqual(isVenueEventTitleCandidate('OTHER','Zepp Nagoya'),false);
assert.strictEqual(isVenueEventTitleCandidate('Zepp Fukuoka','Zepp Nagoya'),false);
assert.strictEqual(isVenueEventTitleCandidate('M!LK ARENA TOUR 2026-2027','Aichi Sky Expo'),true);
assert.strictEqual(venueEventEvidenceHasDate('2026年12月12日(土)','2026-12-12'),true);
assert.strictEqual(venueEventEvidenceHasDate('2026年12月13日(土)','2026-12-12'),false);
const validEvidence = {evidenceVersion:3,dateKey:'2026-12-12',title:'M!LK ARENA TOUR 2026-2027',evidence:{version:1,method:'official-event-card',dateKey:'2026-12-12',title:'M!LK ARENA TOUR 2026-2027',verified:true}};
assert.strictEqual(isTrustedVenueEventRecord(validEvidence),true);
assert.strictEqual(isTrustedVenueEventRecord({...validEvidence,evidenceVersion:2}),false);
assert.strictEqual(isTrustedVenueEventRecord({...validEvidence,evidence:{...validEvidence.evidence,verified:false}}),false);
const tableEvidence = venueEventEvidenceFromNode('2026-12-12','M!LK ARENA TOUR 2026-2027',{
  tagName:'TR',className:'',textContent:'2026年12月12日 M!LK ARENA TOUR 2026-2027',
  querySelectorAll(selector){return selector===':scope > th,:scope > td'?[{},{}]:[];}
},'Aichi Sky Expo');
assert.strictEqual(tableEvidence.method,'official-event-table-row');
assert.strictEqual(isTrustedVenueEventRecord({...validEvidence,evidence:tableEvidence}),true);
const zeppListingText="2026 12.27 SUN May Forth / かずき山盛り / EVERLONG / Maki / ENTH / Some Life/POT/BACK LIFT / KUZIRA / Track's(Welcome Act) TRUST RECORDS presents TRUST NIGHT 2026 [お問合せ] READ MORE";
const zeppDirectLinkEvidence=venueEventEvidenceFromNode('2026-12-27','May Forth / かずき山盛り / EVERLONG / Maki / ENTH / Some Life/POT/BACK LIFT / KUZIRA / Track\\'s(Welcome Act) TRUST RECORDS presents TRUST NIGHT 2026',{
 tagName:'A',className:'',textContent:zeppListingText,querySelectorAll:()=>[]
},'Zepp Nagoya',{method:'official-date-detail-link',dateText:zeppListingText,href:'/hall/nagoya/schedule/single/?rid=159055'});
assert.strictEqual(zeppDirectLinkEvidence.method,'official-date-detail-link','dated Zepp detail link should be accepted without a small parent card');
const zeppListingText="2026 12.27 SUN May Forth / かずき山盛り / EVERLONG / Maki / ENTH / Some Life/POT/BACK LIFT / KUZIRA / Track's(Welcome Act) TRUST RECORDS presents TRUST NIGHT 2026 [お問合せ] READ MORE";
const zeppDirectLinkEvidence=venueEventEvidenceFromNode('2026-12-27','May Forth / かずき山盛り / EVERLONG / Maki / ENTH / Some Life/POT/BACK LIFT / KUZIRA / Track\'s(Welcome Act) TRUST RECORDS presents TRUST NIGHT 2026',{
 tagName:'A',className:'',textContent:zeppListingText,querySelectorAll:()=>[]
},'Zepp Nagoya',{method:'official-date-detail-link',dateText:zeppListingText,href:'/hall/nagoya/schedule/single/?rid=159055'});
assert.strictEqual(zeppDirectLinkEvidence.method,'official-date-detail-link',
 'a dated Zepp detail link must be accepted without relying on a small parent card');
const strictTextValid = venueUpcomingSnippets('2026年12月12日 M!LK ARENA TOUR 2026-2027','Aichi Sky Expo');
assert.strictEqual(strictTextValid.length,1);
assert.strictEqual(strictTextValid[0].title,'M!LK ARENA TOUR 2026-2027');
assert.strictEqual(isTrustedVenueEventRecord({...strictTextValid[0],evidenceVersion:3}),true);
const strictTextNoise = venueUpcomingSnippets('2026年12月12日 Zepp Fukuoka\n2026年12月12日 SPORTS\n2026年12月12日 MORE NEWS','Zepp Nagoya');
assert.strictEqual(strictTextNoise.length,0,'unrelated venue names and navigation labels must not become events');
const splitText = venueUpcomingSnippets('2026年12月12日\nM!LK ARENA TOUR 2026-2027','Aichi Sky Expo');
assert.strictEqual(splitText.length,0,'plain text must not join a date with an adjacent unrelated line');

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
assert.strictEqual(eventTimeLabel({ endStatus: 'conflict' }, 'end'), '公式情報が不一致');
assert.strictEqual(eventTimeStatus('',false,true,false,true),'conflict');
assert.strictEqual(window.TSUBAME_INFORMATION_READER.classifyTemporalLabel('開場時間').type,'open');
assert.strictEqual(window.TSUBAME_INFORMATION_READER.classifyTemporalLabel('開演').type,'start');
assert.strictEqual(window.TSUBAME_INFORMATION_READER.classifyTemporalLabel('終演').type,'end');
assert.strictEqual(window.TSUBAME_INFORMATION_READER.classifyTemporalLabel('最終入場').type,'lastAdmission');
const conflictingOpen = window.TSUBAME_INFORMATION_READER.reconcileTemporalCandidates([
  {source:'公式会場ページ',label:'開場',value:'16:00'},
  {source:'公式主催者ページ',label:'OPEN',value:'17:00'}
],'open',value=>value);
assert.strictEqual(conflictingOpen.status,'conflict','different official opening times must not be guessed');
const confirmedStart = window.TSUBAME_INFORMATION_READER.reconcileTemporalCandidates([
  {source:'公式会場ページ',label:'開演',value:'18:00'},
  {source:'公式主催者ページ',label:'START',value:'18:00'}
],'start',value=>value);
assert.strictEqual(confirmedStart.status,'confirmed');


assert.strictEqual(venueEventDateMatches('2026-12-12 公演情報', '2026-12-12'), true);
assert.strictEqual(venueEventDateMatches('2026/12/12 公演情報', '2026-12-12'), true);
assert.strictEqual(venueEventDateMatches('2026年12月12日 公演情報', '2026-12-12'), true);
assert.strictEqual(venueEventDateMatches('2025/12/12 公演情報', '2026-12-12'), false);
assert.strictEqual(venueEventDateMatches('12/12 公演情報', '2026-12-12'), false);
assert.strictEqual(venueEventDateMatches('2026/12/11 公演情報', '2026-12-12'), false);
assert.strictEqual(venueEventDateMatches('2026年12月 12日(土) 開催予定', '2026-12-12'), true);
assert.strictEqual(venueEventDateMatches('2026年12月 11日(金) 開催予定', '2026-12-12'), false);
assert.strictEqual(venueEventDateMatches('2026 12.11 FRI ¥ellow Bucks Zepp Tour 2026', '2026-12-11'), true);
assert.strictEqual(venueEventDateMatches('2026 12.12 SAT ¥ellow Bucks Zepp Tour 2026', '2026-12-11'), false);
assert.strictEqual(venueEventDateMatches('12.12 土 冬スポ!!', '2026-12-12'), false);
assert.strictEqual(venueEventDateMatches('12.12 土 冬スポ!! 2025年開催', '2026-12-12'), false);
assert.strictEqual(venueEventDateMatches('11/7(土) 開場15:30 開始18:00 YOASOBI ASIA TOUR 2026-2027','2026-11-07',true),true);
assert.strictEqual(normalizeVenueClock('午前9時30分'), '09:30');
assert.strictEqual(normalizeVenueClock('午後5時'), '17:00');
assert.strictEqual(normalizeVenueClock('午後12時'), '12:00');
assert.strictEqual(normalizeVenueClock('午前12時'), '00:00');
assert.strictEqual(eventTimeLabel({end:'20:00',endType:'last-admission'}, 'end'), '20:00（最終入場）');
assert.strictEqual(eventTimeStatus('18:00',false,true,false),'available');
assert.strictEqual(eventTimeStatus('',false,true,false),'unreadable');
assert.strictEqual(eventTimeStatus('',true,true,false),'unpublished');
assert.strictEqual(eventTimeStatus('',false,false,false),'unreadable');
assert.strictEqual(eventTimeStatus('',false,true,true),'invalid');

// Cached and newly parsed events must remain inside their verified event dates.
assert.strictEqual(venueEventDateAllowed({title:'MERRY ROCK PARADE 2026',dateKey:'2026-12-13'},'Port Messe Nagoya'),false);
assert.strictEqual(venueEventDateAllowed({title:'MERRY ROCK PARADE 2026',dateKey:'2026-12-19'},'Port Messe Nagoya'),true);
assert.strictEqual(venueEventDateAllowed({title:'Multi-day event',dateKey:'2026-12-12',periodStart:'2026-12-11',periodEnd:'2026-12-13'},'Aichi Sky Expo'),true);
assert.strictEqual(venueEventDateAllowed({title:'Multi-day event',dateKey:'2026-12-14',periodStart:'2026-12-11',periodEnd:'2026-12-13'},'Aichi Sky Expo'),false);

// One official detail page may list different times for two dates; each event must use its own row.
const nmixxTwoDaySource = 'NMIXX JAPAN DEBUT SHOWCASE 2026年12月12日（土） 開場17:00 開演18:00 2026年12月13日（日） 開場16:00 開演17:00';
const nmixxDay12Times = venueEventStructuredTimes(nmixxTwoDaySource,{title:'NMIXX JAPAN DEBUT SHOWCASE',dateKey:'2026-12-12',detailPageVerified:true});
const nmixxDay13Times = venueEventStructuredTimes(nmixxTwoDaySource,{title:'NMIXX JAPAN DEBUT SHOWCASE',dateKey:'2026-12-13',detailPageVerified:true});
assert.strictEqual(nmixxDay12Times.open,'17:00');
assert.strictEqual(nmixxDay12Times.start,'18:00');
assert.strictEqual(nmixxDay13Times.open,'16:00');
assert.strictEqual(nmixxDay13Times.start,'17:00');


// The organizer page for Winter Sports lists date-specific ranges without a year.
// The parser must bind the matching date only and label 20:00 as the last admission time.
const winterSource = 'バンテリンドーム ナゴヤ 冬スポ!! WINTER SPORTS FESTA 12.11 金 15:00-20:00 ※上記の終了時刻は最終入場時刻です。';
const winterParsed = venueWinterSportsTimes(winterSource,{title:'冬スポ!! WINTER SPORTS FESTA SEASON 26',venue:'バンテリンドーム ナゴヤ',dateKey:'2026-12-11'});
assert.strictEqual(winterParsed.matched,true);
assert.strictEqual(winterParsed.start,'15:00');
assert.strictEqual(winterParsed.end,'20:00');
assert.strictEqual(winterParsed.endType,'last-admission');
const winterWrongDay = venueWinterSportsTimes(winterSource,{title:'冬スポ!! WINTER SPORTS FESTA SEASON 26',venue:'バンテリンドーム ナゴヤ',dateKey:'2026-12-12'});
assert.strictEqual(winterWrongDay.matched,false);
const winterOfficialPage = {url:'https://www.fuyusupo.jp/event/18_aichi2/',html:'<h1>冬スポ!! WINTER SPORTS FESTA</h1><p>バンテリンドーム ナゴヤ 12.11 金 15:00-20:00 ※終了時刻は最終入場時刻です。</p>'};
const winterOfficialEvent = {title:'冬スポ!! WINTER SPORTS FESTA SEASON 26',venue:'バンテリンドーム ナゴヤ',dateKey:'2026-12-11'};
assert.strictEqual(venueFindEventDetailPage([winterOfficialPage],winterOfficialEvent),winterOfficialPage);
const winterOfficialTimes = venueEventStructuredTimes(winterOfficialPage.html,winterOfficialEvent);
assert.strictEqual(winterOfficialTimes.start,'15:00');
assert.strictEqual(winterOfficialTimes.end,'20:00');
assert.strictEqual(winterOfficialTimes.endType,'last-admission');
const winterSourceUrlOnly = venueWinterSportsTimes(
  '12/12（土） 11:00～20:00',
  {title:'冬スポ!! WINTER SPORTS FESTA SEASON 26',dateKey:'2026-12-12',sourceUrl:'https://www.fuyusupo.jp/event/18_aichi2/'}
);
assert.strictEqual(winterSourceUrlOnly.matched,true);
assert.strictEqual(winterSourceUrlOnly.start,'11:00');
assert.strictEqual(winterSourceUrlOnly.end,'20:00');

// Existing duplicate records must collapse to one event while retaining verified times.
const trustedEventRecord = event => ({...event,evidenceVersion:3,evidence:{version:1,method:'official-event-card',dateKey:event.dateKey,title:event.title,verified:true}});
const duplicateRecords = dedupeVenueEventRecords([
  {dateKey:'2026-12-11',title:'¥ellow Bucks ¥ellow Bucks Zepp Tour 2026 Zepp Nagoya',venue:'Zepp Nagoya',open:'18:00',start:'19:00',url:'https://www.zepp.co.jp/hall/nagoya/'},
  {dateKey:'2026-12-11',title:'¥ellow Bucks ¥ellow Bucks Zepp Tour 2026 Zepp Nagoya',venue:'Zepp Nagoya',open:'',start:'',startStatus:'unreadable'}
].map(trustedEventRecord));
assert.strictEqual(duplicateRecords.length,1);
assert.strictEqual(duplicateRecords[0].open,'18:00');
assert.strictEqual(duplicateRecords[0].start,'19:00');
const yellowBucksCrossSource = dedupeVenueEventRecords([
  {dateKey:'2026-12-11',title:'¥ellow Bucks Zepp Tour 2026',venue:'Zepp Nagoya',open:'18:00',start:'19:00'},
  {dateKey:'2026-12-11',title:'¥ellow Bucks Zepp Tour 2026 Zepp Nagoya',venue:'Zepp Nagoya（別表記）',open:'',start:''}
].map(trustedEventRecord));
assert.strictEqual(yellowBucksCrossSource.length,1);
assert.strictEqual(yellowBucksCrossSource[0].start,'19:00');
const portMesseAliasDuplicates = dedupeVenueEventRecords([
  {dateKey:'2026-12-19',title:'MERRY ROCK PARADE 2026',venue:'Port Messe Nagoya',open:'',start:'',startStatus:'unreadable'},
  {dateKey:'2026-12-19',title:'MERRY ROCK PARADE 2026',venue:'ポートメッセなごや',open:'',start:'',startStatus:'unpublished'}
].map(trustedEventRecord));
assert.strictEqual(portMesseAliasDuplicates.length,1);
assert.strictEqual(portMesseAliasDuplicates[0].startStatus,'unpublished');
const artistMerge = dedupeVenueEventRecords([
  {dateKey:'2026-12-19',title:'MERRY ROCK PARADE 2026',venue:'Port Messe Nagoya',artists:'04 Limited Sazabys'},
  {dateKey:'2026-12-19',title:'MERRY ROCK PARADE 2026',venue:'ポートメッセなごや',artists:''}
].map(trustedEventRecord));
assert.strictEqual(artistMerge.length,1);
assert.strictEqual(artistMerge[0].artists,'04 Limited Sazabys');
const zeppDuplicateTitle='応援☆少女ワンマンライブ';
const zeppDuplicateRecords=dedupeVenueEventRecords([
 {dateKey:'2026-12-24',title:'TODAY 2026 12.24 THU 応援☆少女ワンマンライブ 応援☆少女ワンマンライブ',venue:'Zepp Nagoya',open:'13:30',start:'14:00'},
 {dateKey:'2026-12-24',title:zeppDuplicateTitle,venue:'Zepp Nagoya',open:'',start:'',endStatus:'unpublished'}
].map(trustedEventRecord));
assert.strictEqual(zeppDuplicateRecords.length,1,'same-day Zepp listing/cache titles with date prefix and repeated event name must collapse');
assert.strictEqual(zeppDuplicateRecords[0].title,zeppDuplicateTitle,'clean official event title must be preferred over a decorated duplicate');
assert.strictEqual(zeppDuplicateRecords[0].start,'14:00','deduplication must retain confirmed times');
const distinctZeppRecords=dedupeVenueEventRecords([
 {dateKey:'2026-12-24',title:'応援☆少女ワンマンライブ',venue:'Zepp Nagoya'},
 {dateKey:'2026-12-24',title:'別公演のワンマンライブ',venue:'Zepp Nagoya'}
].map(trustedEventRecord));
assert.strictEqual(distinctZeppRecords.length,2,'different same-day Zepp events must not be merged by shared generic wording');
assert.strictEqual(venueEventArtistNames('<html><body>M!LK ARENA TOUR 2026-2027</body></html>',{title:'M!LK ARENA TOUR 2026-2027'}),'','event title alone must not be treated as a performer');
assert.strictEqual(venueEventArtistNames('<html><body>NMIXX JAPAN DEBUT SHOWCASE “N=MIXX”</body></html>',{title:'NMIXX JAPAN DEBUT SHOWCASE “N=MIXX”'}),'','event title alone must not be treated as a performer');
assert.strictEqual(venueEventArtistNames('<html><body>BUMP OF CHICKEN TOUR 2026-2027 Ratio Clavis</body></html>',{title:'BUMP OF CHICKEN TOUR 2026-2027 Ratio Clavis'}),'','event title alone must not be treated as a performer');
assert.strictEqual(venueEventArtistNames('<html><body>スタイリスティックス Billboard Live presents The Stylistics Japan Tour 2026</body></html>',{title:'スタイリスティックス Billboard Live presents The Stylistics Japan Tour 2026',venue:'Zepp Nagoya'}),'','event title alone must not be treated as a performer');
assert.strictEqual(venueEventArtistNames('BUMP OF CHICKEN TOUR 2026-2027 Ratio Clavis 公演名 BUMP OF CHICKEN TOUR 2026-2027 Ratio Clavis アーティスト BUMP OF CHICKEN 日時 2026年12月19日',{title:'BUMP OF CHICKEN TOUR 2026-2027 Ratio Clavis'}),'BUMP OF CHICKEN','explicit official artist field should be read');
assert.strictEqual(venueEventArtistNames('<html><body><h2>Billboard Live presents The Stylistics Japan Tour 2026</h2><h3>スタイリスティックス</h3><p>時間 [OPEN] 18:00 [START] 19:00</p></body></html>',{title:'スタイリスティックス Billboard Live presents The Stylistics Japan Tour 2026',venue:'Zepp Nagoya'}),'スタイリスティックス','Zepp official performer subheading should be read');
assert.strictEqual(venueEventArtistNames('NMIXX JAPAN DEBUT SHOWCASE “N=MIXX” (NMIXX) 開場時間 17:00',{title:'NMIXX JAPAN DEBUT SHOWCASE “N=MIXX”',venue:'クロコくんホール'}),'NMIXX','Croco-kun official parenthetical performer should be read');

assert.strictEqual(venueEventDateAllowed({title:'MERRY ROCK PARADE 2026',dateKey:'2026-12-13'},'Port Messe Nagoya'),false);
assert.strictEqual(venueEventDateAllowed({title:'MERRY ROCK PARADE 2026',dateKey:'2026-12-19'},'ポートメッセなごや'),true);
const nmixx13 = venueEventStructuredTimes('2026年12月13日(日) NMIXX JAPAN DEBUT SHOWCASE “N=MIXX” 愛知・クロコくんホール 開場16:00 開演17:00',{title:'NMIXX JAPAN DEBUT SHOWCASE “N=MIXX”',dateKey:'2026-12-13'});
assert.strictEqual(nmixx13.open,'16:00');
assert.strictEqual(nmixx13.start,'17:00');
const merry19 = venueEventStructuredTimes('MERRY ROCK PARADE 2026 2026年12月19日(土) & 12月20日(日) 両日とも：開場9:00／開演11:00',{title:'MERRY ROCK PARADE 2026',dateKey:'2026-12-19'});
assert.strictEqual(merry19.open,'09:00');
assert.strictEqual(merry19.start,'11:00');
const nmixxVenueAlias = dedupeVenueEventRecords([
  {dateKey:'2026-12-12',title:'NMIXX JAPAN DEBUT SHOWCASE “N=MIXX”',venue:'日本ガイシホール',open:'',start:'',startStatus:'unreadable'},
  {dateKey:'2026-12-12',title:'NMIXX JAPAN DEBUT SHOWCASE “N=MIXX”',venue:'クロコくんホール',open:'17:00',start:'18:00'}
].map(trustedEventRecord));
assert.strictEqual(nmixxVenueAlias.length,1);
assert.strictEqual(nmixxVenueAlias[0].venue,'クロコくんホール');
assert.strictEqual(nmixxVenueAlias[0].start,'18:00');

// The official Winter Sports page lists the exact date and hours in its venue section.
const actualWinterOfficialText = '開催会場 愛知 バンテリンドーム ナゴヤ アリーナ 12.11 金 15:00-20:00 ※上記の終了時刻は最終入場時刻です。';
const actualWinterTimes = venueEventStructuredTimes(actualWinterOfficialText,{
  title:'冬スポ!! WINTER SPORTS FESTA SEASON 26',
  venue:'バンテリンドーム ナゴヤ',
  dateKey:'2026-12-11'
});
assert.strictEqual(actualWinterTimes.matched,true);
assert.strictEqual(actualWinterTimes.start,'15:00');
assert.strictEqual(actualWinterTimes.end,'20:00');
assert.strictEqual(actualWinterTimes.endType,'last-admission');

const winterEventWithoutVenue = {title:'冬スポ!! WINTER SPORTS FESTA SEASON 26',dateKey:'2026-12-11'};
const winterOfficialDetail = {url:'https://www.fuyusupo.jp/event/18_aichi2/',html:'<h1>開催会場</h1><p>愛知 バンテリンドーム ナゴヤ 12.11 金 15:00-20:00 冬スポ!!</p>'};
assert.strictEqual(venueFindEventDetailPage([winterOfficialDetail],winterEventWithoutVenue),winterOfficialDetail);

// Zepp's official page writes dates as "2026 12.11", then puts OPEN/START beside the event.
const zeppTitle = '¥ellow Bucks Zepp Tour 2026 Zepp Nagoya';
const zeppSource = '2026 12.11 FRI ¥ellow Bucks '+zeppTitle+' [OPEN] 18:00 [START] 19:00';
const zeppParsed = venueEventStructuredTimes(zeppSource,{title:zeppTitle,dateKey:'2026-12-11'});
assert.strictEqual(zeppParsed.matched,true);
assert.strictEqual(zeppParsed.open,'18:00');
assert.strictEqual(zeppParsed.start,'19:00');

// A detail page may omit its date if the event title matches exactly.
// Its official times remain usable, while a conflicting date must be rejected.
const winterTitle = '冬スポ!! WINTER SPORTS FESTA SEASON 26';
const winterEvent = {title:winterTitle,dateKey:'2026-12-12'};
const winterNoDate = {url:'https://official.example/winter-sports',html:'<article><h1>'+winterTitle+'</h1><p>11:00～20:00</p></article>'};
assert.strictEqual(venueFindEventDetailPage([winterNoDate],winterEvent),winterNoDate);
const winterTimes = venueEventStructuredTimes(winterTitle+' 11:00～20:00',winterEvent);
assert.strictEqual(winterTimes.start,'11:00');
assert.strictEqual(winterTimes.end,'20:00');
const winterWrongDate = {url:'https://official.example/winter-sports',html:'<article><h1>'+winterTitle+'</h1><p>2025/12/12 11:00～20:00</p></article>'};
assert.strictEqual(venueFindEventDetailPage([winterWrongDate],winterEvent),null);
assert.strictEqual(venueEventStructuredTimes(winterTitle+' 2025/12/12 11:00～20:00',winterEvent).start,'');

// Legacy event records without evidence are discarded; only evidence-v3 records remain.
const EVENT_CALENDAR_STORAGE_KEY = 'tsubameEventRecordsV1';
const validCacheRecord = {
  dateKey:'2026-12-12',title:'M!LK ARENA TOUR 2026-2027',venue:'Aichi Sky Expo',
  evidenceVersion:3,evidence:{version:1,method:'official-event-card',dateKey:'2026-12-12',title:'M!LK ARENA TOUR 2026-2027',verified:true},
  verifiedAt:new Date().toISOString()
};
let storedEventCache = JSON.stringify([validCacheRecord,{dateKey:'2026-12-12',title:'NEWS',venue:'Zepp Nagoya',evidenceVersion:2}]);
let storedSourceCache = JSON.stringify([{venue:'Aichi Sky Expo',savedAt:new Date().toISOString()}]);
const localStorage = {getItem:key=>key===EVENT_CALENDAR_STORAGE_KEY?storedEventCache:key==='tsubame_nagoya_venue_events_v1'?storedSourceCache:null,setItem:(key,value)=>{if(key===EVENT_CALENDAR_STORAGE_KEY)storedEventCache=value;}};
let tsubameEventRecords = [];
loadEventCalendarCache();
assert.strictEqual(tsubameEventRecords.length,1,'legacy events without source evidence must be discarded');
assert.strictEqual(tsubameEventRecords[0].title,'M!LK ARENA TOUR 2026-2027');
assert.strictEqual(isTrustedVenueEventRecord(tsubameEventRecords[0]),true);
storedEventCache=JSON.stringify([{...validCacheRecord,verifiedAt:new Date(Date.now()-EVENT_RECORD_CACHE_MAX_AGE_MS-1000).toISOString()}]);
loadEventCalendarCache();
assert.strictEqual(tsubameEventRecords.length,1,'expired verified records remain as stale fallback');
assert.strictEqual(tsubameEventRecords[0].stale,true,'expired verified records must be marked stale');
assert.strictEqual(JSON.parse(storedEventCache)[0].stale,true,'stale marker must persist across launches');
storedEventCache=JSON.stringify([{dateKey:'2026-12-12',title:'old unverified event',venue:'Zepp Nagoya'}]);
storedSourceCache='[]';
loadEventCalendarCache();
assert.strictEqual(tsubameEventRecords.length,0,'records without evidence or source timestamp must not be restored');

const milkOfficialPage = {url:'https://sd-milk.com/contents/1135525',html:'<h1>M!LK ARENA TOUR 2026-2027「シャカリキレボリューション」</h1><p>〖愛知〗Aichi Sky Expo ホールA 2026年12月12日(土) 開場16:00／開演17:00</p>'};
const milkOfficialEvent = {title:'M!LK ARENA TOUR 2026-2027「シャカリキ レボリューション」',dateKey:'2026-12-12'};
assert.strictEqual(venueFindEventDetailPage([milkOfficialPage],milkOfficialEvent),milkOfficialPage);
const milkOfficialTimes = venueEventStructuredTimes('M!LK ARENA TOUR 2026-2027「シャカリキレボリューション」 2026年12月12日(土) 開場16:00／開演17:00',milkOfficialEvent);
assert.strictEqual(milkOfficialTimes.open,'16:00');
assert.strictEqual(milkOfficialTimes.start,'17:00');

const nmixxOfficialPage = {url:'https://nmixxjapan.com/s/222o/news/detail/10010',html:'<h1>NMIXX JAPAN DEBUT SHOWCASE “N=MIXX”</h1><p>2026年12月12日（土） 愛知・クロコくんホール 開場17:00 開演18:00</p><p>2026年12月13日（日） 愛知・クロコくんホール 開場16:00 開演17:00</p>'};
const nmixxOfficialEvent = {title:'NMIXX JAPAN DEBUT SHOWCASE “N=MIXX”',dateKey:'2026-12-12'};
assert.strictEqual(venueFindEventDetailPage([nmixxOfficialPage],nmixxOfficialEvent),nmixxOfficialPage);
const nmixxOfficialTimes = venueEventStructuredTimes('NMIXX JAPAN DEBUT SHOWCASE “N=MIXX” 2026年12月12日（土） 愛知・クロコくんホール 開場17:00 開演18:00 2026年12月13日（日） 愛知・クロコくんホール 開場16:00 開演17:00',nmixxOfficialEvent);
assert.strictEqual(nmixxOfficialTimes.open,'17:00');
assert.strictEqual(nmixxOfficialTimes.start,'18:00');

const cases = [
  {
    name: 'M!LK',
    dateKey: '2026-12-12',
    title: 'M!LK ARENA TOUR 2026-2027「シャカリキ レボリューション」',
    source: '2026年12月12日(土) M!LK ARENA TOUR 2026-2027「シャカリキ レボリューション」 開場16:00 開演17:00',
    open: '16:00', start: '17:00', end: ''
  },
  {
    name: 'ロボットSI競技会',
    dateKey: '2026-12-12',
    title: '第5回高校生ロボットシステムインテグレーション競技会/あいちロボフェス',
    source: '2026年12月12日(土) 第5回高校生ロボットシステムインテグレーション競技会 午前9時30分から午後5時まで',
    open: '', start: '09:30', end: '17:00'
  },
  {
    name: 'あいちロボフェス',
    dateKey: '2026-12-12',
    title: '第5回高校生ロボットシステムインテグレーション競技会/あいちロボフェス',
    source: '2026年12月12日(土) あいちロボフェス 10:00〜17:00',
    open: '', start: '10:00', end: '17:00'
  },
  {
    name: 'チャレンジ創造コンテスト',
    dateKey: '2026-12-12',
    title: '第14回全国少年少女チャレンジ創造コンテスト',
    source: '2026年12月12日(土) 第14回全国少年少女チャレンジ創造コンテスト 午前9時50分から午後5時まで 一般来場者開場：午前9時',
    open: '09:00', start: '09:50', end: '17:00'
  },
  {
    name: '冬スポ',
    dateKey: '2026-12-12',
    title: '冬スポ!! WINTER SPORTS FESTA SEASON 26',
    source: '12.12 土 冬スポ!! WINTER SPORTS FESTA SEASON 26 11:00-20:00 上記の終了時刻は最終入場時刻です。',
    open: '', start: '11:00', end: '20:00', endType: 'last-admission'
  },
  {
    name: 'B.LEAGUE',
    dateKey: '2026-12-12',
    title: 'りそなグループ B.LEAGUE 2026-27 名古屋ダイヤモンドドルフィンズ vs 佐賀バルーナーズ',
    source: '2026.12.12 りそなグループ B.LEAGUE 2026-27 名古屋ダイヤモンドドルフィンズ vs 佐賀バルーナーズ 13:05 TIP OFF 15:10頃 試合終了',
    open: '', start: '13:05', end: '15:10'
  },
  {
    name: 'NMIXX',
    dateKey: '2026-12-12',
    title: 'NMIXX JAPAN DEBUT SHOWCASE “N=MIXX”',
    source: '2026年12月12日(土) NMIXX JAPAN DEBUT SHOWCASE “N=MIXX” 開場17:00 開演18:00',
    open: '17:00', start: '18:00', end: ''
  }
  ,
  {
    name: 'IGアリーナ BUMP OF CHICKEN',
    dateKey: '2026-12-19',
    title: 'BUMP OF CHICKEN TOUR 2026-2027 Ratio Clavis',
    source: '2026年12月19日（土） BUMP OF CHICKEN TOUR 2026-2027 Ratio Clavis OPEN / START：17:00 / 18:00',
    open: '17:00', start: '18:00', end: ''
  },
  {
    name: 'バンテリンドーム YOASOBI',
    dateKey: '2026-11-07',
    title: 'YOASOBI ASIA 10-CITY DOME & STADIUM TOUR 2026-2027 超惑星',
    source: '11/7(土) 開場 15:30 ／ 開始 18:00 YOASOBI ASIA 10-CITY DOME & STADIUM TOUR 2026-2027 超惑星',
    open: '15:30', start: '18:00', end: ''
  },
  {
    name: 'Zepp Nagoya Stylistics',
    dateKey: '2026-12-14',
    title: 'スタイリスティックス Billboard Live presents The Stylistics Japan Tour 2026',
    source: '2026 12.14 MON スタイリスティックス Billboard Live presents The Stylistics Japan Tour 2026 [OPEN] 18:00 [START] 19:00',
    open: '18:00', start: '19:00', end: ''
  },
  {
    name: 'COMTEC PORTBASE',
    dateKey: '2026-12-13',
    title: 'GAKUSEI RUNWAY NAGOYA 2026 WINTER',
    source: '2026年12月13日 GAKUSEI RUNWAY NAGOYA 2026 WINTER 優先入場 9:00 / OPEN 9:30 / START 10:00',
    open: '09:30', start: '10:00', end: ''
  },
  {
    name: 'Niterra',
    dateKey: '2026-12-01',
    title: '第104回市民会館名曲シリーズ',
    source: '2026年12月1日(火) 第104回市民会館名曲シリーズ 開演18:45',
    open: '', start: '18:45', end: ''
  }];
for (const item of cases) {
  const parsed = venueEventStructuredTimes(item.source, {title:item.title,dateKey:item.dateKey});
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
console.log('Venue-specific event fixtures, Japanese time formats and date/time safety passed');
console.log('Event parser and status regression tests passed');
"""
with tempfile.NamedTemporaryFile("w", suffix=".cjs", encoding="utf-8") as f:
    f.write(tests)
    f.flush()
    subprocess.run(["node", f.name], check=True)

print("Event detail drill-down, Winter Sports, duplicate-cache and official-link checks passed")


# 1.9.246: start the first official event refresh only after Android WebView is ready.
if "function onAndroidWebViewReady()" not in html or "window.onAndroidWebViewReady" not in java:
    raise SystemExit("Automatic event refresh must wait for the Android WebView bridge-ready callback")
if "refreshNagoyaEvents(true);" in html[html.rfind("updateHeaderDateTime();"):]:
    raise SystemExit("Event refresh must not race Android bridge initialization at the bottom of the HTML")
if "nagoyaEventsInitialRefreshStarted" not in html:
    raise SystemExit("Initial event refresh must be guarded against duplicate WebView-ready callbacks")

# A single malformed venue payload must not abort other venues or event-calendar updates.
renderer = extract_function("renderVenueEventPages")
if "catch(venueError)" not in renderer:
    raise SystemExit("Each venue must isolate parsing errors")
if "nagoyaVenueEventsList" in renderer or "cards.push(" in renderer:
    raise SystemExit("Removed home TOP3 card renderer must not remain")
if "renderEventCalendar();renderEventAssistantAdvice();" not in renderer:
    raise SystemExit("Event parsing failures must recover the calendar and assistant advice")
for removed in ("nagoyaEventsPanel", "renderNagoyaHomeEventTop3", "selectNagoyaHomeEventTop3", "nagoyaVenueEventsList"):
    if removed in html:
        raise SystemExit("Home TOP3 code must be fully removed: " + removed)
print("Evidence-based event parsing, cache migration, calendar-only rendering and failure isolation checks passed")

# 1.9.x: venue progress callbacks must not re-parse and re-render all nine venues.
receive = extract_function("receiveVenueEventPage")
if "updateVenueEventProgress(requestId,completed,total);" not in receive:
    raise SystemExit("Each venue response must still update visible fetch progress")
if "renderVenueEventPages(requestId" in receive:
    raise SystemExit("Partial venue responses must not trigger repeated full-page parsing/rendering")
if "最終応答 renderVenueEventPages(...,false) の1回だけ" not in receive:
    raise SystemExit("Event rendering must be deferred until the final combined venue response")

# Calendar counts and the selected-day list must use the same deduplicated event records.
calendar = extract_function("renderEventCalendar")
if "const calendarRecords=dedupeVenueEventRecords(tsubameEventRecords);" not in calendar:
    raise SystemExit("Calendar counts and daily details must be based on deduplicated event records")
if "calendarRecords.forEach" not in calendar or "calendarRecords.filter" not in calendar:
    raise SystemExit("Calendar counts and daily event list must share the same deduplicated source")
print("Event partial-render performance and deduplicated calendar count checks passed")

# Home startup must remain lightweight: load only compact event records for advice,
# render the calendar and fetch the nine official venue pages only on the Events tab.
ready = extract_function("onAndroidWebViewReady")
if "refreshNagoyaEvents" in ready or "renderEventCalendar" in ready:
    raise SystemExit("Android WebView ready callback must not start event acquisition or calendar rendering on Home")
setup = extract_function("setupAppNavigation")
if "ensureEventCalendarCacheLoaded();" not in setup or "renderEventCalendar();" in setup:
    raise SystemExit("App startup may load compact cached event records for Assy, but must defer calendar rendering")
page_switch = extract_function("setAppPage")
if "ensureEventCalendarRendered();" not in page_switch or "refreshNagoyaEvents(true)" not in page_switch:
    raise SystemExit("Opening the Events tab must initialize its calendar and then refresh official venue data")
cache_loader = extract_function("loadEventCalendarCache")
if "tsubame_nagoya_venue_events_v1" in cache_loader or "sourceCache" in cache_loader:
    raise SystemExit("Home event-cache loading must not parse the large raw official HTML source cache")
if "const verifiedAt=x.verifiedAt||'';" not in cache_loader:
    raise SystemExit("Event freshness must use the timestamp stored with each verified event record")
refresh_fn = extract_function("refresh")
for required in (
    "if(activeAppPage==='analysis')renderAnalytics(rs,p);",
    "if(activeAppPage==='performance')renderPerformanceBrowser();",
    "if(activeAppPage==='reports')renderRecords();",
):
    if required not in refresh_fn:
        raise SystemExit("Hidden page work must be lazy-loaded: " + required)
historical_start = html.find("async function assistantRefreshHistoricalSpots")
historical_end = html.find("\nfunction assistantDateRange", historical_start)
historical = html[historical_start:historical_end]
if historical_start < 0 or historical_end < 0 or "if(!el)return;" not in historical:
    raise SystemExit("Unused historical advice renderer must return before loading saved documents")
advice = extract_function("renderEventAssistantAdvice")
if "e.stale?'（前回取得情報・再確認中）':''" not in advice:
    raise SystemExit("Cached event information without a fresh verification timestamp must be visibly marked stale")
if "setTimeout(()=>{refreshNagoyaShipArrivals();refreshRailDisruptions(true);},900);" not in html:
    raise SystemExit("Noncritical home network refreshes must start after the first UI render")

# Venue-specific event-card context and actionable per-URL diagnostics.
for required in (
    "extractVenueEventContext(html,detailMatcher.start(),pages[index][0])",
    "hasVenueEventDateEvidence",
    "クロコくんホール",
    "Aichi Sky Expo",
    "Port Messe Nagoya",
    'failure.put("requestedUrl",failedUrl)',
    'failure.put("errorType",classifyVenueDetailFailure(failureMessage))',
    'failure.put("failureStage","詳細ページ取得")',
):
    if required not in java:
        raise SystemExit("Venue-specific detail diagnostics contract missing: " + required)
for required in (
    "失敗した公式ページを開く",
    "failure.errorType||'通信・取得エラー'",
    "failure.attempts||'不明'",
    "failure.requestedUrl||failure.url||'不明'",
):
    if required not in html:
        raise SystemExit("Per-URL diagnostic display contract missing: " + required)
print("Venue-specific event-card context and detailed failure diagnostics checks passed")

print("Home startup lazy-loading and event-cache performance checks passed")

# 2026-12-14: current IG/Zepp official markup and Android external venue links.
ig_parser = extract_function("venueParseRegisteredVenueHtml")
if "a.getAttribute('aria-label')" not in ig_parser or "artistSource:doc.body" not in ig_parser:
    raise SystemExit("IG Arena image-only event links and official detail pages must be parsed")
if "Array.from(doc.querySelectorAll('h1,h2,h3,h4'))" not in ig_parser:
    raise SystemExit("Zepp official detail title must support the current h3 markup")
for host in ("portbase.co.jp", "portmesse.com", "nagoya-shimin.hall-info.jp", "nagoya-congress-center.jp"):
    if '"' + host + '".equals(host)' not in java:
        raise SystemExit("Android external official venue link is not allowlisted: " + host)

renderer = extract_function("renderVenueEventPages")
if "noSchedule++" not in renderer or "対象期間の公演情報なし" not in renderer:
    raise SystemExit("Century Hall renovation must not be mislabeled as a parser failure")
