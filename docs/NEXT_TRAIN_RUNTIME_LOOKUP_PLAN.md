# Nagoya subway next-train runtime lookup plan

Updated: 2026-12-07

## Architecture decision

Use an on-demand official-source lookup. Do **not** bundle a complete timetable database in the Android app. The app should request only the current station, service date/day type, time, line and direction needed for the current display. Results are transient and may be cached briefly only to avoid duplicate requests; they are not a timetable archive.

The official Nagoya City Transportation Bureau voice timetable is the first lookup candidate:

- Entry page: https://prd.kotsu.city.nagoya.jp/yomiage/subwaydia/
- Direct station input: https://prd.kotsu.city.nagoya.jp/Yomiage/SubWayDia/EkiInputTxtRdDirect
- Official general subway station/line listing: https://www.kotsu.city.nagoya.jp/rp/SUBWAY/

The official entry page describes station-based timetable search. A previously controlled pilot verified the form/session flow for one case (名古屋駅・平日・東山線・藤が丘方面). That single pilot is not evidence that all stations, directions or calendar variants work.

## Runtime response contract

For each nearby station (maximum three), query each relevant direction using the device's current local date/time and the correct official timetable day type.

Return:
- earliest official service strictly later than now;
- the official displayed time and destination/train type when supplied;
- an explicit departure/arrival kind (intermediate stations use the published departure time; never estimate an arrival);
- operating date, including official after-midnight service-day treatment;
- source URL and timetable/day-type marker;
- a completeness flag for the full station + direction + operating date.

Display rules:
- If the next service is also the final service in a complete official timetable, show its time and 終電.
- If a complete official timetable proves no later service exists, show 本日の運行終了.
- If lookup, direction matching, day type, or completeness cannot be verified, show 時刻表未対応.
- Never infer a time or mark service ended from a filtered-after-time result alone.

## Nearby-station and line display priority

- Show up to three nearby stations, as already specified.
- When the selected/nearest station is 名古屋駅 and multiple rail lines or services are available there, put **東海道新幹線 first** in the displayed results.
- Keep the other available lines/services visible after it; priority changes ordering only and must not hide or discard them.
- Within the Shinkansen entry, keep the established scope: 名古屋駅 only, and show the official final arrival time as previously requested. Do not fabricate a Shinkansen departure/next-train time from the subway lookup.
- For other stations, retain the normal distance/nearby ordering unless another explicit priority rule is added.
- The Shinkansen priority applies only when the station is 名古屋駅; do not promote Shinkansen at other stations.

## Subway scope

The six lines to validate, in this order:

1. 東山線
2. 名城線
3. 名港線
4. 鶴舞線
5. 桜通線
6. 上飯田線

名城線・名港線 are separate user-visible line groups even if the official site presents related information together. Station and direction coverage must be taken from the official selector/results, not inferred from approximate station counts.

## Validation matrix (status at update)

| Validation item | Status |
|---|---|
| Official voice-search entry page exists | Confirmed |
| Form/session + station candidate + direction + all-times flow | Pilot verified for one case |
| 23:10 query returns 23:17 in the pilot | Confirmed for pilot case only |
| 23:58 -> 00:07 and 終電 | Parser/selector test exists; broader live source verification pending |
| After 00:07 -> 本日の運行終了 | Parser/selector test exists; broader live source verification pending |
| 東山線 all stations/directions | Not yet verified |
| 名城線 / 名港線 all stations/directions | Not yet verified |
| 鶴舞線 all stations/directions | Not yet verified |
| 桜通線 all stations/directions | Not yet verified |
| 上飯田線 all stations/directions | Not yet verified |
| Weekday vs Saturday/holiday for every station/direction | Not yet verified |
| Special operating calendars / year-end schedules | Not yet verified |
| Android runtime integration | Not implemented |
| 名古屋駅で新幹線を先頭表示し、他路線も残す | Display priority specified; Android implementation not yet done |

## Important implementation boundary

A standalone Android app cannot call ChatGPT's private assistant runtime for free through an undocumented interface. No paid API should be introduced. Therefore, keep two mechanisms distinct until an explicit product decision is made:

1. Assistant-mediated lookup: the user asks ChatGPT to look up official data during the conversation.
2. App-automated lookup: the Android app itself requests the public official timetable site directly at runtime.

The second can still meet the no-bundled-timetable requirement, but it is not literally the ChatGPT assistant running inside the app. Do not silently substitute one for the other. If the official source flow cannot be reliably handled in-app, show a safe official-source fallback and do not guess.

## Official reference

The City of Nagoya Transportation Bureau's current subway listing names the six lines and links to station information. The voice timetable page is an official station-based search entry point. The app must retain source links and timetable day-type metadata for every result.
