# All-railway next-train runtime lookup plan

Updated: 2026-12-07

## Architecture decision — applies to every supported railway operator

The project is switching **all supported railway groups**, not only Nagoya subway, to the same on-demand official-source lookup policy.

- Do not bundle or maintain a full timetable database in the Android app.
- At lookup time, request only the current station, line, direction, local date/time and applicable service calendar from the operator's official source.
- Keep returned timetable rows transient. A short-lived cache may prevent duplicate requests, but must not become a bulk timetable store.
- Do not mix this policy with the older offline/end-of-day datasets. Those datasets may help identify station/line metadata, but their stored last-train values are not next-train results.
- No paid API, paid scraping service or metered AI endpoint may be introduced.

This policy covers the existing project scope: Nagoya subway (six lines), Meitetsu service-area routes, Kintetsu Nagoya Line service-area stations, JR Central services already in scope, Tokaido Shinkansen at Nagoya Station, Aonami Line, Aichi Loop Line, Linimo, Johoku Line and Guideway Bus where official sources can be verified. It does not silently expand the project to every railway in Japan.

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
- Keep explicit departure/arrival semantics. At intermediate stations, use the official departure time unless the source explicitly provides an arrival time. Never estimate an arrival time.
- Preserve the operating date for after-midnight services exactly as the operator defines it.
- If the next service is the final service in a complete timetable for that direction and operating date, show its time **and** 終電.
- If a complete official timetable proves no later service exists, show 本日の運行終了.
- If lookup, station/direction match, service calendar or completeness is uncertain, show 時刻表未対応; never claim service has ended based on an incomplete filtered page.
- Keep all applicable lines visible. Priority changes ordering only; it must not hide other routes.

## Nearby station and priority rules

- Display up to three nearby stations.
- When the nearest/selected station is 名古屋駅 and multiple services are available, put **東海道新幹線 first**, then show the other supported lines/services.
- The Shinkansen scope remains 名古屋駅 only, as previously defined. Use the official arrival time semantics already agreed for the Shinkansen display; do not mislabel an arrival as a departure or invent a next-departure time.
- At other stations, retain the normal nearby-station ordering unless a separate priority rule is agreed.

## Operator/source work register

The following are the existing project groups to migrate to runtime lookup. A source being listed means it is a candidate/known official entry point, not that every station/direction has been validated.

| Group | Official source candidate / existing source knowledge | Runtime validation still required |
|---|---|---|
| Nagoya subway: 東山・名城・名港・鶴舞・桜通・上飯田 | City of Nagoya Transportation Bureau voice timetable: https://prd.kotsu.city.nagoya.jp/yomiage/subwaydia/ ; direct input: https://prd.kotsu.city.nagoya.jp/Yomiage/SubWayDia/EkiInputTxtRdDirect | All in-scope stations, directions, weekday/holiday, overnight and completeness |
| Meitetsu | https://www.meitetsu.co.jp/train/timetable/ | All existing in-scope lines/stations, route/direction, destinations, weekday/holiday and source revision |
| Kintetsu Nagoya Line | Existing official T5 station timetable endpoint used by the project | All in-scope stations/directions, timetable calendar and completeness |
| JR Central conventional rail | JR Central official station timetable/search pages | Confirm stable official query path and all existing in-scope stations/directions |
| Tokaido Shinkansen | JR Central official timetable PDFs/pages | Nagoya Station only; preserve official arrival semantics and relevant train categories |
| Aonami Line | https://www.aonamiline.co.jp/ | All in-scope stations/directions, calendar and official time semantics |
| Aichi Loop Line | https://www.aikanrailway.co.jp/timetable/ | All in-scope service-area stations/directions and calendar |
| Linimo | Official station-specific timetable pages/PDFs previously identified | All in-scope stations/directions, seasonal calendar and overnight handling |
| Johoku Line | Operator official timetable pages | Confirm source format, supported stops/directions and service calendar |
| Guideway Bus | Operator official timetable pages | Confirm source format, supported stops/directions and service calendar |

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
| Subway six-line full coverage | Not yet verified |
| Meitetsu runtime lookup | Not yet implemented/verified |
| Kintetsu runtime lookup | Not yet implemented/verified |
| JR conventional runtime lookup | Not yet implemented/verified |
| Shinkansen runtime lookup | Not yet implemented/verified |
| Aonami runtime lookup | Not yet implemented/verified |
| Aichi Loop runtime lookup | Not yet implemented/verified |
| Linimo runtime lookup | Not yet implemented/verified |
| Johoku / Guideway Bus runtime lookup | Not yet implemented/verified |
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
- service calendar/day type is confirmed;
- complete timetable for that direction and operating date is available;
- time is interpreted using the operator's service-day rules;
- destination/train type and arrival/departure meaning are retained when supplied;
- source URL and timetable revision/date are recorded.

Never mark a route complete merely because an official page returned HTTP 200. Never claim all-operator support until every in-scope operator/station/direction has a coverage report and tests.
