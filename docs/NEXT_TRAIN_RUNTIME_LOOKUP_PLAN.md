# All-railway next-train runtime lookup plan

Updated: 2026-12-07

## Architecture decision — applies to every supported railway operator

The project is switching **all supported railway groups**, not only Nagoya subway, to the same on-demand official-source lookup policy.

- Do not bundle or maintain a full timetable database in the Android app.
- At lookup time, request only the current station, line, direction, local date/time and applicable service calendar from the operator's official source.
- Keep returned timetable rows transient. A short-lived cache may prevent duplicate requests, but must not become a bulk timetable store.
- Older offline/end-of-day datasets may help identify station/line metadata, but their stored last-train values are not next-train results.
- No paid API, paid scraping service or metered AI endpoint may be introduced.

This policy covers **railway stations inside the Nagoya Transport Area (名古屋交通圏) only**. The existing railway scope is retained: Nagoya subway (six lines), Meitetsu service-area routes, Kintetsu Nagoya Line service-area stations, JR Central services already in scope, Tokaido Shinkansen at Nagoya Station only, Aonami Line, Aichi Loop Line, Linimo and Johoku Line, where official sources can be verified. Do not include stations outside the Nagoya Transport Area, bus stops, or bus services. In particular, Guideway Bus / ゆとりーとライン is excluded. This is not an expansion to every railway in Japan.


## Existing offline station asset — reuse, do not rebuild for timetable work

The independent Android project already has an offline station-data pipeline:

- `scripts/build_station_data.py` generates `android/app/src/main/assets/www/station-data.js` from public railway-station GIS points clipped to the configured taxi-service-area polygons.
- The Android HTML loads `./station-data.js`; the Android APK workflow runs the station-data generator before building the app.
- `scripts/build_area_railway_inventory.py` derives a railway operator/line/station inventory from that same clipped asset, and `scripts/build_area_subway_inventory.py` derives the subway-only view.
- The station data includes station name, operator, network/line and coordinates, so it is the source of truth for nearby-station matching and for mapping a nearby result to a supported operator timetable adapter.

Therefore, timetable work must **consume the existing generated station asset and its service-area clipping**. Do not create a second station list, add bus stops, expand to out-of-area stations, or re-download station GIS data just to implement next-train lookup. If the generated asset is missing in a source checkout, use the existing build workflow to generate it; its absence from version control does not mean it is absent from the built APK.

The existing GIS builder's configured municipal boundary list and polygon clipping should be treated as the current app scope, not silently replaced by a newly inferred geography. Any future correction to those boundaries requires a separate explicit scope review.

## Runtime lookup flow

For each of up to three nearby stations:

1. Resolve the exact station/operator/line/direction from supported station metadata.
2. Determine the correct official timetable calendar for the device's local date (weekday, Saturday/holiday, seasonal or special service).
3. Query the official operator source at the current local time.
4. Obtain the complete day timetable for that station and direction where possible, not only a filtered next-train fragment.
5. Select the earliest official service strictly later than the current instant.
6. Determine whether that selected service is the final service for the same operating date.
7. Return source URL, displayed time, destination/train type, service-day, departure/arrival meaning and completeness status.

If a source does not expose a complete schedule or the query path cannot be verified, do not infer. Show 時刻表未対応 or a clearly labelled official-source fallback.

## Unified display contract

- Show the earliest official service strictly after now.
- Keep the official displayed time and destination/train type when supplied.
- At intermediate stations, use the official departure time unless the source explicitly provides an arrival time. Never estimate arrivals.
- Preserve the operating date for after-midnight services exactly as the operator defines it.
- If the next service is the final service in a complete timetable for that direction and operating date, show its time **and** 終電.
- If a complete official timetable proves no later service exists, show 本日の運行終了.
- If lookup, station/direction match, service calendar or completeness is uncertain, show 時刻表未対応; never claim service has ended based on an incomplete filtered page.
- Keep all applicable lines visible. Priority changes ordering only; it must not hide other routes.

## Nearby station and priority rules

- Display up to three nearby stations.
- When the nearest/selected station is 名古屋駅 and multiple services are available, put **東海道新幹線 first**, then show the other supported lines/services.
- The Shinkansen scope remains 名古屋駅 only. Preserve the agreed official-arrival semantics; do not mislabel an arrival as a departure or invent a next-departure time.
- At other stations, retain normal nearby-station ordering unless another explicit priority rule is agreed.

## Operator/source work register

These are official source candidates or existing project source references, not proof of complete runtime coverage.

| Group | Official source candidate / findings | Runtime validation still required |
|---|---|---|
| Nagoya subway: 東山・名城・名港・鶴舞・桜通・上飯田 | City of Nagoya Transportation Bureau voice timetable: https://prd.kotsu.city.nagoya.jp/yomiage/subwaydia/ ; direct input: https://prd.kotsu.city.nagoya.jp/Yomiage/SubWayDia/EkiInputTxtRdDirect | All in-scope stations, directions, weekday/holiday, overnight and completeness |
| Meitetsu | Official route timetable page: https://www.meitetsu.co.jp/train/timetable/ ; currently publishes 2026-03-14 timetable PDFs with weekday and Saturday/holiday sections across multiple lines | Identify exact PDF/page per station/direction, parse all station times, service calendars, train types and revision |
| Kintetsu Nagoya Line | Official timetable selector: https://www.kintetsu.co.jp/tetsudo/zenekijikoku.html ; supports route-map, line-name and station-name selection | Confirm runtime station/direction selection, timetable retrieval, calendar and completeness |
| JR Central conventional rail | Official JR Central access search: https://traininfo.jr-central.co.jp/ ; accepts departure/arrival station and time search | Confirm station timetable query path and all existing in-scope stations/directions; distinguish timetable from live operations |
| Tokaido Shinkansen | JR Central official timetable pages/PDFs and official timetable search | Nagoya Station only; preserve official arrival semantics and train categories |
| Aonami Line | Official station-specific timetables: https://www.aonamiline.co.jp/train ; PDF timetable index: https://www.aonamiline.co.jp/aonamitimetable | Parse each station/direction and weekday/holiday table. Check temporary timetable notices before trusting the base timetable |
| Aichi Loop Line | Official station timetable index: https://www.aikanrailway.co.jp/timetable/index.html ; station selection exposes departure times | All in-scope stations/directions, calendar and service-change notices |
| Linimo | Official station timetable pages/PDFs; official year-end notice is a separate calendar overlay | All in-scope stations/directions, seasonal calendar, special days and overnight handling |
| Johoku Line | Official timetable: https://tkj-i.co.jp/johoku-line/timetable/ ; weekday and Saturday/holiday sections, both directions | Verify image/PDF timetable extraction and all supported stops/directions |



### Aonami Line — HTML timetable structure verified

The official Nagoya Station timetable page is directly readable as HTML and exposes a complete station/direction table:

- The page identifies station AN01 / 名古屋駅 and the 下り（金城ふ頭駅方面） direction.
- It provides separate 平日 and 土日・祝日 columns, with hourly rows and minute values.
- It states the timetable revision date (currently shown as 令和8年3月14日改正ダイヤ).
- The site navigation exposes station-specific timetable pages for all 11 Aonami stations; intermediate pages identify both 名古屋駅方面 and 金城ふ頭駅方面.

This is a promising low-complexity HTML adapter candidate. Implementation still needs to fetch and parse every in-scope station page, verify the reverse-direction station and calendar data, check official temporary notices, and test next/final/no-more-service semantics. Do not treat this one page as complete Aonami coverage.

 
### Aonami Line — runtime acquisition design narrowed

The official AN01 Nagoya timetable page was inspected as live HTML on 2026-12-07:

- URL: https://www.aonamiline.co.jp/train/an01-nagoya/an01-timetable
- The page exposes the station code (AN01), station name, direction heading, and a table with four logical columns: hour / weekday minutes / hour / Saturday-holiday minutes.
- The table includes hours 5 through 23 plus an explicit 00 row; empty minute cells are meaningful and must not be dropped. The currently displayed revision is 2026-03-14.
- The station navigation links directly to the timetable page for each of the 11 stations and identifies the available directions. Each station page must be checked against the existing offline station asset; do not blindly include all 11 if a station is outside the configured taxi service-area clip.

The Android app already has a native HttpURLConnection HTML-download pattern in MainActivity.java for official venue pages (VenueEventsBridge / downloadVenueHtml), including host allowlisting, redirect handling, connection/read timeouts, response-size limits and charset detection. This is a better integration point than browser fetch() from the local file:// WebView, where cross-origin restrictions may block the request. Aonami implementation should reuse the safe native-download pattern but add a separate strict allowlist for www.aonamiline.co.jp and constrain requests to verified station timetable paths. Do not expose a generic arbitrary-URL fetch bridge.

Next adapter steps: (1) derive allowed Aonami station names from TSUBAME_STATION_DATA / TSUBAME_AREA_RAILWAY_INVENTORY; (2) map only those stations to official timetable URLs; (3) fetch the current official page on demand through the native bridge; (4) parse weekday vs Saturday/holiday rows and verify a complete hour range; (5) select the next departure and label 終電 only when the complete direction/day table proves the selected row is final; (6) verify date-specific notices before displaying a result. Until these steps and tests are implemented, Aonami remains source-verified, not app-supported.

### Calendar and exception handling

A normal weekday/holiday timetable is not sufficient when the operator publishes temporary exceptions. The runtime lookup must check official notices for date-specific changes (for example, year-end service calendars, event extras, temporary time changes, suspension or added trains). If a relevant notice cannot be resolved, label the result as unverified rather than silently applying the normal timetable.

Examples confirmed from official source pages during this work:
- Meitetsu's route timetable page distinguishes weekday and Saturday/holiday schedules and publishes a dated timetable revision.
- Aonami's official site exposes station-specific weekday/holiday timetables and separately posts temporary service-change notices.
- Linimo has a dated 2026 year-end notice that changes the service calendar to Saturday/holiday operation for specified dates.
- Johoku Line's official timetable page exposes weekday and Saturday/holiday schedules for both directions.

## Implementation sequence — one subway line at a time

The user has explicitly chosen a strict sequential workflow. Do not start another railway operator or the next subway line while the current line is unfinished.

1. 東山線 — first implementation target; complete and verify all in-scope service-area stations and both directions.
2. 名城線
3. 名港線
4. 鶴舞線
5. 桜通線
6. 上飯田線

Only after all six subway lines meet the completion gates should work resume on Meitetsu, Kintetsu, JR, Shinkansen, Aonami, Aichi Loop, Linimo and Johoku. Other-operator research already recorded above is reference material only; it is not permission to implement those adapters now. In particular, do not continue Aonami implementation during the subway phase.

For each line, the completion gate is: derive the station set from the existing clipped app asset; retrieve official full-day timetables for every in-scope station and direction; validate weekday/holiday and date-specific exceptions; implement next-service, final-service and no-service states; test after-midnight handling and incomplete-source rejection; then integrate and verify the Android display. Move to the next line only after this gate passes.

## 東山線 pilot — additional live official-source evidence (2026-12-07)

The official Nagoya City voice timetable source was rechecked. Its station search result can return a filtered timetable, and the result page exposes a separate 「すべての時刻を表示する」 link. Following that link produced the complete day's timetable for 伏見駅・東山線・高畑方面・平日, including hour sections from 5時 through 0時. This confirms that the source offers a full-day view suitable for checking whether the next train is the final train, rather than relying only on the filtered next-train fragment.

The same official result displayed a temporary service notice: the usual Friday / pre-holiday 東山線終電延長 is not being operated for the time being. Therefore a generic weekday/holiday selector alone is insufficient; the notice must be considered before final-service classification.

This is live source verification for one station, one direction and one day type only. It does not establish coverage of all 東山線 stations or the app's service-area subset. The official 22-station route list is not a substitute for the existing clipped station asset.

## 東山線 official station-page source route — discovery update (2026-12-07)

In addition to the voice-search pilot, the official station timetable page exposes a direct station-code URL pattern:

- Route/station index: `https://www.kotsu.city.nagoya.jp/rp/SUBWAY/`
- Timetable detail: `https://www.kotsu.city.nagoya.jp/rp/SUBWAY/timetable_dtl.html?code=H01&direction=0`
- The official route index lists Higashiyama station codes H01–H22 and station names. The app-side station set must still come exclusively from `area-subway-stations.generated.js`; resolve codes by exact station-name matching against the official route index, rather than adding a parallel hard-coded station list.
- Official timetable pages expose normal, New Year and year-end overnight schedule sections, weekday and Saturday/Sunday/holiday timetable groups, and an end-of-train-extension tab. The page also publishes a notice that the Higashiyama Friday / pre-holiday extension is currently suspended.
- Search-index evidence confirms the H01 direction=0 timetable page and the H08 station page content; direction parameter coverage for all stations still requires live validation.

A new probe script, `scripts/verify_higashiyama_official_pages.py`, was added. It reads only the existing service-area subway inventory, resolves official station codes from the official route page, and checks both direction values (0 and 1) for each in-scope Higashiyama station. It checks for the weekday / holiday and normal timetable markers and records presence of New Year, overnight and extension sections. It does not bundle timetable rows and does not claim next-train parsing is complete.

**Probe status (2026-12-07): passed in GitHub Actions run 47754312148.** The workflow rebuilt the existing clipped station asset, derived the subway inventory, resolved all 22 in-scope Higashiyama stations to official H-codes, and fetched both direction=0 and direction=1 pages for all 22 stations: **22 stations / 44 direction pages passed**. Each page contained the expected weekday, Saturday/Sunday/holiday and normal timetable markers; each had 5 timetable tables and 116 table rows. The workflow also confirmed the existing service-area generator currently yields 22 Higashiyama stations (and 99 subway station records across the six lines). This is page-coverage validation only: it does not yet verify voice-search result parsing, every train time, service-calendar exceptions, next/final-service selection, or Android integration.

## Subway pilot — known limited evidence

A controlled official-source pilot previously verified this one case only:

- Station: 名古屋
- Calendar: 平日
- Query: 23:10
- Direction: 東山線・藤が丘方面
- Filtered result begins at 23:17.
- The all-times page showed a final listed service at 00:07 (星ヶ丘行き).

The form/session flow used GET with session cookie, anti-forgery token and official day options; POST fields were read from the official form; then exact station candidate, direction and all-times links were followed. This does **not** establish full coverage for the subway, much less the other operators.

Existing parser/selector tests cover the pilot logic for 23:10 -> 23:17, 23:58 -> 00:07 with 終電, after 00:07 -> 本日の運行終了, and rejection of incomplete filtered pages. These are code tests, not live verification for every route.

## Validation status at this update

| Work item | Status |
|---|---|
| Unified all-operator on-demand architecture documented | Done |
| No bundled full timetable / no paid API constraint documented | Done |
| Nagoya Station Shinkansen-first ordering documented | Done |
| Subway voice-search request flow | One station/direction/day-type pilot verified |
| 東山線 official timetable page coverage | 22 in-scope stations / 44 direction pages passed; train extraction and runtime integration remain open |
| Subway six-line full coverage | Not yet verified; 東山線 is first in sequence |
| Meitetsu runtime lookup | Official PDF index confirmed; adapter not implemented/verified |
| Kintetsu runtime lookup | Official selector confirmed; adapter not implemented/verified |
| JR conventional runtime lookup | Official search entry confirmed; station timetable adapter not verified |
| Shinkansen runtime lookup | Official source candidates identified; runtime adapter not verified |
| Aonami runtime lookup | Station-specific pages and weekday/holiday schedules confirmed; adapter not implemented/verified |
| Aichi Loop runtime lookup | Official station timetable index confirmed; adapter not implemented/verified |
| Linimo runtime lookup | Special-calendar notice confirmed; adapter not implemented/verified |
| Johoku runtime lookup | Official weekday/holiday timetable page confirmed; adapter not implemented/verified |

| Unified Android integration | Not implemented |

## Critical implementation boundary: ChatGPT assistant vs app-side lookup

A standalone Android app cannot invoke ChatGPT's private assistant runtime for free through an undocumented interface. No paid API should be introduced.

Keep these mechanisms distinct:
1. **Assistant-mediated lookup:** the user asks ChatGPT to retrieve and interpret official data during the conversation.
2. **App-automated lookup:** the Android app itself requests the public operator timetable source at runtime.

App-automated lookup can satisfy the no-bundled-timetable requirement, but it is not literally ChatGPT running inside the app. Do not silently substitute one for the other. The project must validate whether a genuinely free, supported assistant-mediated handoff is possible; otherwise present the distinction clearly and use a safe official-source fallback rather than pretending the app is calling ChatGPT.

## Safety and quality gates

Before a route can display a time or 終電:
- exact station, line and direction match the official result;
- service calendar/day type and any date-specific exception are confirmed;
- complete timetable for that direction and operating date is available;
- time is interpreted using the operator's service-day rules;
- destination/train type and arrival/departure meaning are retained when supplied;
- source URL and timetable revision/date are recorded.

Never mark a route complete merely because an official page returned HTTP 200. Never claim all-operator support until every in-scope operator/station/direction has a coverage report and tests.
