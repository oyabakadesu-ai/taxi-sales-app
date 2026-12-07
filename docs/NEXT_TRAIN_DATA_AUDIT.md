# Next-train lookup architecture and legacy-data audit

Updated: 2026-12-07

Status: architecture decision recorded; runtime lookup is to be used for **all supported railway groups**, not only Nagoya subway. This document does not claim Android integration or full route coverage is complete.

## Project-wide architecture decision

- Query each operator's official timetable source on demand for the current station, direction, local date/time and service calendar.
- Do not bundle a full timetable database in the Android app.
- Returned rows are transient; short-lived caching is allowed only to reduce repeated requests and must not become a bulk timetable store.
- No paid API or metered AI endpoint.
- The old end-of-day datasets are legacy data and must not be treated as next-train results.
- Scope is **railway stations inside the Nagoya Transport Area (名古屋交通圏) only**. Retain the existing railway groups: Nagoya subway six lines, Meitetsu service-area routes, Kintetsu Nagoya Line service-area stations, JR Central services already in scope, Tokaido Shinkansen at Nagoya Station only, Aonami, Aichi Loop, Linimo and Johoku Line where official sources can be verified. Stations outside the Nagoya Transport Area, bus stops and bus services are excluded. Guideway Bus / ゆとりーとライン is explicitly out of scope. This is not an expansion to all railways nationwide.

The full implementation policy and operator work register are in [NEXT_TRAIN_RUNTIME_LOOKUP_PLAN.md](NEXT_TRAIN_RUNTIME_LOOKUP_PLAN.md).


## Existing station data is already part of the Android build

The project already generates and bundles an offline station asset through the established build pipeline:

- `scripts/build_station_data.py` generates `android/app/src/main/assets/www/station-data.js` by clipping public railway-station GIS points to the configured service-area polygons.
- `index.html` loads that asset, and `.github/workflows/android-apk.yml` runs the generator before the Android build.
- `scripts/build_area_railway_inventory.py` and `scripts/build_area_subway_inventory.py` derive inventories from the same generated station asset.

The generated asset is intentionally build-generated and may not be committed as a source file. Its absence when browsing the repository does not mean the installed APK lacks the station data. The next-train implementation must reuse this station metadata (name/operator/line/coordinates) and existing nearby-station search; it must not create a parallel station database or broaden the geography. Bus stops/services remain excluded.

## Unified display contract

- On app open or manual refresh, use device local date/time and current location.
- Show up to three nearby stations.
- For each supported station/direction, show the earliest official service strictly after now.
- If that service is the final service for its direction and operating date, keep the time visible and add 終電.
- If the complete official timetable proves there is no later service, show 本日の運行終了.
- If the source, day type, direction or completeness cannot be verified, show 時刻表未対応; never infer a time or claim service ended.
- Intermediate stations use official departure times unless the source explicitly provides an arrival time. Do not estimate arrivals.
- Preserve the operator's operating-date rules for after-midnight services.
- When the nearest/selected station is 名古屋駅, show 東海道新幹線 first, followed by all other supported services at that station. Do not hide other lines. Shinkansen remains Nagoya Station only and retains its agreed official-arrival semantics.

## Legacy code/data audit — not a runtime lookup implementation

The following existing scripts/data are legacy end-of-day extractors. They are not suitable as the next-train lookup source and should not be used to answer a current-time query.

| Operator / line group | Existing source/extractor | Legacy retained output | Migration needed |
|---|---|---|---|
| Nagoya subway (6 lines) | Official Nagoya City Transportation Bureau pages; `build_nagoya_subway_end_data.py` | Start/end tables | Runtime official lookup for station/direction/day type |
| Meitetsu | Official route timetable PDFs; `build_meitetsu_arrivals.py` | One maximum time per station/day/direction | Runtime official lookup; retain official departure/arrival meaning and destination |
| Aonami | Official station timetable PDFs; `build_aonami_arrivals.py` | One last stop-time per station/direction/day type | Runtime official lookup |
| Aichi Loop | Official full timetable PDF; `build_aichi_loop_arrivals.py` | One maximum time per station/direction | Runtime official lookup |
| Linimo | Official station-specific departure PDFs; `build_linimo_arrivals.py` | Parser sees all times; generator writes only maximum | Runtime official lookup |
| Kintetsu Nagoya Line | Official T5 station timetable endpoint; `build_kintetsu_arrivals.py` | One last departure per station/direction/day type | Runtime official lookup |
| Tokaido Shinkansen | JR Central official directional PDFs; `build_shinkansen_arrivals.py` | Last arrival at Nagoya only | Runtime official lookup at Nagoya Station; preserve official arrival semantics |
| JR Central conventional rail | Official JR Central station timetable/search pages | No complete offline extractor in current pipeline | Identify/verify official runtime query path |
| Johoku Line | Operator official timetable page | No complete offline extractor in current pipeline | Identify/verify official runtime query path |

These legacy outputs may remain temporarily for unrelated compatibility, but must not be presented as live next-train information. Remove or disable any old UI path that would confuse a last-train-only record with the next departure.

## Official source candidates

These are source entry points, not proof of complete runtime coverage:

- Nagoya subway voice timetable: https://prd.kotsu.city.nagoya.jp/yomiage/subwaydia/
- Nagoya subway direct station input: https://prd.kotsu.city.nagoya.jp/Yomiage/SubWayDia/EkiInputTxtRdDirect
- Meitetsu route timetable: https://www.meitetsu.co.jp/train/timetable/
- Aichi Loop timetable: https://www.aikanrailway.co.jp/timetable/
- Aonami Line: https://www.aonamiline.co.jp/
- Kintetsu, JR Central, Linimo and Johoku Line: use the operator official endpoints/pages already identified by the project; verify each URL and retrieval contract before implementation.

## Required transient result record

Every runtime result should carry:
- operator, line, station, route key and direction;
- official displayed time and timezone-aware instant for a specific operating date;
- operating date / service-day identifier;
- explicit kind: official-departure or official-arrival;
- weekday/holiday/seasonal/special timetable type;
- destination/train type when shown by the source;
- exact official source URL and timetable revision/date;
- completeness status for the station + direction + operating date.

A 終電 badge is permitted only when the source provides a complete timetable for that station/direction/service date and the selected row is the final service.

## Runtime lookup pilot — Nagoya subway only

A controlled official-source pilot previously verified one case:

- Station: 名古屋
- Day type: 平日
- Query time: 23:10
- Direction: 東山線・藤が丘方面
- Filtered result begins at 23:17.
- The official all-times page showed the final listed service at 00:07 (星ヶ丘行き).

The verified flow used GET with session cookie, read the anti-forgery token and day options, POSTed the exact fields read from the form, followed the exact station candidate and direction link, then followed the official all-times link. CI tests cover selector/parser logic for 23:10 -> 23:17, 23:58 -> 00:07 with 終電, after 00:07 -> 本日の運行終了, and rejection of incomplete filtered pages.

This is one station/direction/day-type pilot only. It does not establish full subway coverage, any other operator's coverage, or Android integration.

## Current status

| Work item | Status |
|---|---|
| Project-wide on-demand architecture for all supported railway groups | Documented |
| No bundled timetable database / no paid API | Documented |
| Nagoya Station Shinkansen-first ordering | Documented; not implemented in Android UI |
| Nagoya subway official runtime request flow | One pilot verified |
| Full subway station/direction/calendar coverage | Not verified |
| Meitetsu runtime lookup | Not implemented/verified |
| Kintetsu runtime lookup | Not implemented/verified |
| JR Central conventional runtime lookup | Not implemented/verified |
| Shinkansen runtime lookup | Not implemented/verified |
| Aonami runtime lookup | Not implemented/verified |
| Aichi Loop runtime lookup | Not implemented/verified |
| Linimo runtime lookup | Not implemented/verified |
| Johoku Line runtime lookup | Not implemented/verified |
| Unified Android runtime integration | Not implemented |

## Implementation gates

1. For each operator, verify an official runtime query path, including authentication/session requirements and allowed access pattern.
2. Verify exact station and direction selection, day-type selection and complete timetable retrieval.
3. Test next service, final service, after-midnight service, no-more-service and incomplete-source behavior.
4. Record a station/direction/calendar coverage report with official source references.
5. Integrate only verified adapters into Android; never expose guessed times.
6. Build and test the independent Android app before publishing an APK.

Important: ChatGPT's private assistant runtime cannot be invoked from a standalone Android app for free through an undocumented interface. Assistant-mediated lookup in this conversation and app-automated requests to public official sources are different mechanisms. Do not claim the app is running ChatGPT internally unless a supported free handoff is actually established.
