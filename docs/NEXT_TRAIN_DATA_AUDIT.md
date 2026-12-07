# Next-train timetable data audit

Status: preparation only. This audit does not change the Android app UI or enable next-train display.

## Display contract

- On app open or manual refresh, use the device's current local date/time.
- For each nearby station (maximum three) and each supported direction, show the earliest official service strictly after the current instant.
- If that service is the final service for its direction and operating date, keep its time visible and add the 終電 badge.
- If the complete official timetable proves there is no later service, show 本日の運行終了.
- If the timetable is incomplete or unverified, show 時刻表未対応; never infer a time or claim service has ended.
- Keep intermediate-station official times as departures unless the source explicitly marks an arrival. Do not estimate arrival times.
- Keep after-midnight services attached to the operating date shown by the source.

## Current code audit

The existing railway adapters are end-of-day extractors, not next-train datasets. They must not be reused as if they contain all services.

| Operator / line group | Existing source/extractor | Current retained data | Work needed for next-train |
|---|---|---|---|
| Nagoya subway (6 lines) | Official Nagoya City Transportation Bureau pages; `build_nagoya_subway_end_data.py` | Start/end tables only | Find/parse full station-direction timetables for weekday and holiday calendars; preserve all services and through trains |
| Meitetsu (9 lines) | Official route timetable PDFs; `build_meitetsu_arrivals.py` | Parser sees station rows but output collapses each station/day/direction to the maximum time | Preserve every official station time, destinations/train types and weekday/holiday variants; validate 72 service-area stations |
| Aonami | Official station timetable PDFs; `build_aonami_arrivals.py` | One last stop-time per station/direction/day type | Preserve every station-row time and distinguish station departure from explicitly printed arrival |
| Aichi Loop | Official full timetable PDF; `build_aichi_loop_arrivals.py` | One maximum time per station/direction | Preserve all station-row times; validate four service-area stations and both directions |
| Linimo | Official station-specific departure PDFs; `build_linimo_arrivals.py` | Parser extracts all times, but generator writes only `max(times)` | Pilot candidate: retain all times by direction and timetable bucket; test overnight rollover and seasonal weekday variants |
| Kintetsu Nagoya Line | Official T5 station timetable endpoint; `build_kintetsu_arrivals.py` | One last departure per station/direction/day type | Parse all departure rows; investigate official reverse-direction/terminal arrival source where selector is unavailable |
| Tokaido Shinkansen | JR Central official directional PDFs; `build_shinkansen_arrivals.py` | Last arrival at Nagoya only | Retain every official Nagoya stop time, with explicit arrival semantics; Nagoya only remains the scope |
| JR Central conventional rail | Official JR Central station timetable/search pages | No complete offline extractor in current pipeline | Identify a stable official source and data format; extract only service-area stations |
| Johoku Line / Guideway Bus | Operator official timetable pages | No complete offline extractor in current pipeline | Identify official downloadable/structured schedules and station/stop coverage |

## Confirmed official source entry points (checked 2026-12-07)

- Meitetsu route timetable page: https://www.meitetsu.co.jp/train/timetable/ (2026-03-14 timetable PDFs, weekday and Saturday/holiday pages).
- Nagoya City Transportation Bureau station timetable selector: https://www.kotsu.city.nagoya.jp/rp/subway/timetable.html
- Aichi Loop timetable page: https://www.aikanrailway.co.jp/timetable/ (station departure times and printable full timetable).
- Aonami station/timetable index: https://www.aonamiline.co.jp/ (station-specific timetable links).

These entry points confirm source discovery only; they do not yet prove complete extraction, day-type coverage, or station-level correctness.

## Required data record

Every extracted service should carry at least:
- operator, line, station, route key and direction;
- official displayed time and a timezone-aware departure/arrival instant for a specific operating date;
- operating date / service-day identifier;
- explicit `kind` (`official-departure` or `official-arrival`);
- weekday/holiday/seasonal timetable type;
- destination/train type when shown by the source;
- exact official source URL and timetable revision;
- completeness status for the station + direction + service date.

A last-train badge is permitted only when the station/direction/service-date dataset is explicitly marked complete and the selected row is the last row in that complete set.

## Release gate

Do not load the selector into the Android app, change the nearby-station UI, or publish an APK until:
1. Full official timetable extraction is implemented for the intended service-area coverage.
2. Every station/direction/day-type has a coverage report and source URL.
3. Overnight, holiday, special-day, destination, and explicit arrival/departure semantics pass tests.
4. The existing Android CI version metadata mismatch is fixed separately.
5. The complete app integration test suite and APK build pass.

## Runtime lookup pilot: Nagoya subway voice timetable search

Checked on 2026-12-07:
- Official entry page: https://prd.kotsu.city.nagoya.jp/yomiage/subwaydia/
- Direct station-input page: https://prd.kotsu.city.nagoya.jp/Yomiage/SubWayDia/EkiInputTxtRdDirect
- The published page asks for station name, day type, and a four-digit 24-hour search time. This is a promising runtime-query interface, but the page's actual form action, field names, submission method, response structure, and coverage of final services have not yet been verified.
- Added `scripts/inspect_nagoya_subway_voice_form.py` to inspect the live form's action/method/field names without submitting a search or guessing parameter names.
- No Android bridge or app UI has been changed. Do not implement a request adapter until the inspector confirms the exact request contract and a real response has been validated against an official timetable.
- If the form is dynamically generated or requires session state that cannot be handled safely, retain the official page as a user-visible fallback rather than guessing. Do not inject a privileged JavaScript bridge into the third-party official page.

## Verified official runtime search path (pilot)

A live, controlled query against the official Nagoya City Transportation Bureau site succeeded on 2026-12-07:

1. GET the official direct-input page and retain its session cookie.
2. Read the anti-forgery token and official day options (`1` = 平日, `2` = 土曜・休日).
3. POST `StationName`, `SelectedDayOfWeek`, `SearchTargetTime`, and `__RequestVerificationToken`.
4. The first response may be an autocomplete candidate list (for example, 名古屋 returns four candidates). Select the exact station candidate by its official candidate link, not by partial-name guessing.
5. The station then returns a route/direction selection page. Select the exact route direction using the app's known station/line/direction metadata.
6. Fetch the direction result page, then follow the official all-times link (alldia=true) to obtain the complete day timetable.

Pilot example (test query, not a claim about a train running now):
- Station: 名古屋
- Day: 平日
- Query time: 23:10
- Direction: 東山線・藤が丘方面
- Filtered result begins at 23:17.
- The official all-times page includes the entire day and shows the last listed service at 00:07 (星ヶ丘行き).
- The page explicitly identifies the timetable day type. The full-day parser uses that marker to distinguish a complete timetable from a filtered after-query-time page.

The initial form POST and follow-up station/direction/all-times GET requests all returned HTTP 200 in CI. Dedicated parser and selector tests cover 23:10 -> 23:17, 23:58 -> 00:07 with 終電, after 00:07 -> 本日の運行終了, and rejection of incomplete filtered pages.

Important: this validates one station/direction/day-type flow only. It does not yet validate all subway stations, all directions, holiday variants, or other railway operators. No Android app bridge or UI has been integrated; native session/cookie handling and route selection remain to be implemented and audited.
