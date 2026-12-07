#!/usr/bin/env python3
"""Normalize Nagoya City official Higashiyama Line Excel timetables.

The normalized JSON is a CI inspection artifact, not bundled into the APK.
The Android app will later fetch the official resource and apply equivalent
parsing locally so that timetable data is not hard-coded into the app package.
"""
from __future__ import annotations

import argparse
import io
import json
import re
import urllib.request
import zipfile
from pathlib import Path
from typing import Any, Iterable

import openpyxl

SOURCE_URL = (
    "https://data.bodik.jp/dataset/"
    "e4b42f45-e415-4a48-9ff3-20faeb7c3400/resource/"
    "46beb3f0-6707-46ee-9d9d-2b3bb2567965/download/"
    "20250329_subway-timetable-higashiyamaline_.zip"
)
REVISION = "2025-03-29"
MAX_ARCHIVE_BYTES = 5 * 1024 * 1024
MAX_UNCOMPRESSED_BYTES = 25 * 1024 * 1024
MAX_MEMBERS = 100
SHORT_TURN_DESTINATIONS = {"星": "星ヶ丘", "岩": "岩塚"}
PANELS = (
    ("weekday", 1, 4, 48),
    ("holiday", 49, 52, 96),
)


def parse_integer(value: Any, minimum: int, maximum: int) -> int | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)) and int(value) == value:
        number = int(value)
    elif isinstance(value, str) and re.fullmatch(r"\s*\d{1,2}\s*", value):
        number = int(value.strip())
    else:
        return None
    return number if minimum <= number <= maximum else None


def parse_station_and_destination(rows: list[list[Any]]) -> tuple[str, str]:
    if not rows:
        raise ValueError("Worksheet is empty")
    heading = next(
        (value for value in rows[0] if isinstance(value, str) and "駅" in value),
        None,
    )
    if not heading:
        raise ValueError("Could not find station heading in first row")
    match = re.search(r"^\s*(.+?)駅\s*（(.+?)方面）", heading)
    if not match:
        raise ValueError(f"Unexpected station heading: {heading!r}")
    station = match.group(1).strip()
    via = match.group(2).strip()
    destination = via.split("・")[-1].strip()
    if not station or not destination:
        raise ValueError(f"Incomplete station/destination heading: {heading!r}")
    return station, destination


def parse_panel(
    rows: list[list[Any]],
    hour_column: int,
    minute_start: int,
    minute_end: int,
    station: str,
    destination: str,
    schedule_kind: str,
) -> list[dict[str, Any]]:
    current_hour: int | None = None
    departures: list[dict[str, Any]] = []
    for row_number, row in enumerate(rows, start=1):
        hour_value = row[hour_column] if len(row) > hour_column else None
        hour = parse_integer(hour_value, 0, 23)
        if hour is not None:
            current_hour = hour
        if current_hour is None:
            continue

        for column in range(minute_start, minute_end):
            value = row[column] if len(row) > column else None
            minute = parse_integer(value, 0, 59)
            if minute is None:
                continue

            marker = row[column - 1] if column > 0 and column - 1 < len(row) else None
            marker = marker.strip() if isinstance(marker, str) else marker
            if marker is not None and marker not in SHORT_TURN_DESTINATIONS:
                if isinstance(marker, str) and marker.strip():
                    raise ValueError(
                        f"Unknown destination marker {marker!r} at "
                        f"{station}/{schedule_kind}, row {row_number}, column {column + 1}"
                    )
            actual_hour = current_hour if current_hour >= 4 else current_hour + 24
            item: dict[str, Any] = {
                "time": f"{actual_hour:02d}:{minute:02d}",
                "nextDay": actual_hour >= 24,
                "destination": SHORT_TURN_DESTINATIONS.get(marker, destination),
            }
            if marker in SHORT_TURN_DESTINATIONS:
                item["shortTurnMarker"] = marker
            departures.append(item)

    departures.sort(key=lambda item: item["time"])
    times = [item["time"] for item in departures]
    if len(times) != len(set(times)):
        raise ValueError(
            f"Duplicate departures found at {station}/{destination}/{schedule_kind}"
        )
    if not departures:
        raise ValueError(
            f"No departures parsed at {station}/{destination}/{schedule_kind}"
        )
    return departures


def parse_worksheets(
    worksheets: Iterable[tuple[str, list[list[Any]]]],
    source_url: str,
    archive_bytes: int | None,
) -> dict[str, Any]:
    stations: dict[str, dict[str, Any]] = {}
    worksheet_count = 0
    schedule_count = 0
    for sheet_name, rows in worksheets:
        worksheet_count += 1
        station, destination = parse_station_and_destination(rows)
        station_data = stations.setdefault(station, {"directions": {}})
        if destination in station_data["directions"]:
            raise ValueError(f"Duplicate direction for {station}: {destination}")

        schedules: dict[str, list[dict[str, Any]]] = {}
        for kind, hour_column, minute_start, minute_end in PANELS:
            schedules[kind] = parse_panel(
                rows,
                hour_column,
                minute_start,
                minute_end,
                station,
                destination,
                kind,
            )
            schedule_count += 1

        station_data["directions"][destination] = {
            "sheet": sheet_name,
            "schedules": schedules,
        }

    direction_count = sum(len(item["directions"]) for item in stations.values())
    if len(stations) != 22:
        raise ValueError(f"Expected 22 stations, parsed {len(stations)}")
    if direction_count != 42:
        raise ValueError(f"Expected 42 station directions, parsed {direction_count}")
    if worksheet_count != 42 or schedule_count != 84:
        raise ValueError(
            f"Expected 42 worksheets and 84 schedules, got "
            f"{worksheet_count} worksheets and {schedule_count} schedules"
        )

    for station, station_data in stations.items():
        for destination, direction_data in station_data["directions"].items():
            if set(direction_data["schedules"]) != {"weekday", "holiday"}:
                raise ValueError(f"Missing weekday/holiday schedule: {station}/{destination}")

    return {
        "schemaVersion": 1,
        "line": "東山線",
        "revision": REVISION,
        "sourceUrl": source_url,
        "archiveBytes": archive_bytes,
        "stationCount": len(stations),
        "directionCount": direction_count,
        "worksheetCount": worksheet_count,
        "scheduleCount": schedule_count,
        "stations": stations,
    }


def read_official_zip() -> tuple[list[tuple[str, list[list[Any]]]], str, int]:
    request = urllib.request.Request(
        SOURCE_URL,
        headers={"User-Agent": "Mozilla/5.0 (compatible; TsubameTaxiDailyReport/1.9)"},
    )
    with urllib.request.urlopen(request, timeout=45) as response:
        final_url = response.geturl()
        if not final_url.startswith("https://data.bodik.jp/"):
            raise RuntimeError("Official ZIP redirected outside data.bodik.jp")
        archive = response.read(MAX_ARCHIVE_BYTES + 1)
    if len(archive) > MAX_ARCHIVE_BYTES:
        raise RuntimeError("Official ZIP exceeds 5 MB safety limit")
    if not archive.startswith(b"PK"):
        raise RuntimeError("Official resource did not return a ZIP archive")

    worksheets: list[tuple[str, list[list[Any]]]] = []
    with zipfile.ZipFile(io.BytesIO(archive)) as bundle:
        members = [item for item in bundle.infolist() if not item.is_dir()]
        if len(members) > MAX_MEMBERS:
            raise RuntimeError(f"ZIP contains too many members: {len(members)}")
        expanded_size = sum(item.file_size for item in members)
        if expanded_size > MAX_UNCOMPRESSED_BYTES:
            raise RuntimeError("Official ZIP expands beyond 25 MB safety limit")
        workbooks = [item for item in members if item.filename.lower().endswith(".xlsx")]
        if len(workbooks) != 22:
            raise RuntimeError(f"Expected 22 station workbooks, found {len(workbooks)}")

        for item in workbooks:
            workbook = openpyxl.load_workbook(
                io.BytesIO(bundle.read(item)), read_only=True, data_only=True
            )
            try:
                for sheet in workbook.worksheets:
                    rows = [list(row) for row in sheet.iter_rows(values_only=True)]
                    worksheets.append((sheet.title, rows))
            finally:
                workbook.close()
    return worksheets, final_url, len(archive)


def read_inspection(path: Path) -> tuple[list[tuple[str, list[list[Any]]]], str, int | None]:
    data = json.loads(path.read_text(encoding="utf-8"))
    worksheets = []
    for workbook in data["workbooks"]:
        for sheet in workbook["sheets"]:
            worksheets.append((sheet["name"], sheet["rows"]))
    return worksheets, data.get("sourceUrl", SOURCE_URL), data.get("archiveBytes")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--inspection-json", type=Path)
    parser.add_argument("--output", type=Path, default=Path("higashiyama-timetable-normalized.json"))
    parser.add_argument("--js-output", type=Path, default=Path("android/app/src/main/assets/www/higashiyama-timetable.generated.js"))
    args = parser.parse_args()

    if args.inspection_json:
        worksheets, source_url, archive_bytes = read_inspection(args.inspection_json)
    else:
        worksheets, source_url, archive_bytes = read_official_zip()

    result = parse_worksheets(worksheets, source_url, archive_bytes)
    compact = json.dumps(result, ensure_ascii=False, separators=(",", ":"))
    args.output.write_text(compact, encoding="utf-8")
    args.js_output.parent.mkdir(parents=True, exist_ok=True)
    args.js_output.write_text(
        "/* Generated from Nagoya City official Higashiyama Line XLSX timetable. */\\n"
        + "window.TSUBAME_HIGASHIYAMA_TIMETABLE_DATA=" + compact + ";\\n",
        encoding="utf-8",
    )

    weekday_total = sum(
        len(direction["schedules"]["weekday"])
        for station in result["stations"].values()
        for direction in station["directions"].values()
    )
    holiday_total = sum(
        len(direction["schedules"]["holiday"])
        for station in result["stations"].values()
        for direction in station["directions"].values()
    )
    next_day_total = sum(
        1
        for station in result["stations"].values()
        for direction in station["directions"].values()
        for schedule in direction["schedules"].values()
        for departure in schedule
        if departure["nextDay"]
    )
    short_turn_total = sum(
        1
        for station in result["stations"].values()
        for direction in station["directions"].values()
        for schedule in direction["schedules"].values()
        for departure in schedule
        if "shortTurnMarker" in departure
    )
    print(
        f"Validated {result['stationCount']} stations, "
        f"{result['directionCount']} directions, "
        f"{result['scheduleCount']} weekday/holiday schedules"
    )
    print(
        f"Departures: weekday={weekday_total}, holiday={holiday_total}, "
        f"after-midnight={next_day_total}, short-turn={short_turn_total}"
    )
    print(f"Normalized timetable written to {args.output}")
    print(f"App timetable asset written to {args.js_output}")


if __name__ == "__main__":
    main()
