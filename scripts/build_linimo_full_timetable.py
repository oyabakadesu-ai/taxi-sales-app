#!/usr/bin/env python3
"""Extract every official Linimo station departure into a separate pilot dataset.

This is preparation data only; it is not loaded by the Android app.
"""
import json
import re
import urllib.request
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data/linimo-full-timetable.generated.js"
INVENTORY = ROOT / "android/app/src/main/assets/www/area-railway-inventory.generated.js"
PAGE = "https://www.linimo.jp/language/en/ride/timetable.php"
BASE = "https://www.linimo.jp/language/en/assets/file/"
REVISION = "Official timetable page checked 2026-12-07"
STATIONS = [
    "藤が丘", "はなみずき通", "杁ヶ池公園", "長久手古戦場",
    "芸大通", "公園西", "愛・地球博記念公園", "陶磁資料館南", "八草"
]
SLUGS = [
    "fujigaoka", "hanamizukidori", "irigaikekoen", "nagakutekosenjo",
    "geidaidori", "koennishi", "aichikyuhakukinenkoen",
    "tojishiryokanminami", "yakusa"
]
UA = "Mozilla/5.0 (compatible; TsubameTaxiDailyReport timetable preparation)"


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as response:
        return response.read()


def color_type(color):
    r = (color >> 16) & 255
    g = (color >> 8) & 255
    b = color & 255
    if g > r * 1.35 and g > b * 1.35:
        return "green"
    if r > g * 1.35 and r > b * 1.35:
        return "red"
    return "black"


def format_time(value):
    value %= 1440
    return f"{value // 60:02d}:{value % 60:02d}"


def parse_pdf(pdf_bytes):
    """Return every timetable time, preserving a detected midnight rollover."""
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    if not doc:
        raise RuntimeError("Linimo timetable PDF has no pages")
    page = doc[0]
    hour_marks = []
    time_rows = {}
    for block in page.get_text("dict").get("blocks", []):
        for line in block.get("lines", []):
            for span in line.get("spans", []):
                value = str(span.get("text", "")).strip()
                x0 = span["bbox"][0]
                y = (span["bbox"][1] + span["bbox"][3]) / 2
                if y < 100 or y > page.rect.height - 35:
                    continue
                if x0 < 135 and re.fullmatch(r"\d{1,2}", value):
                    hour = int(value)
                    if 0 <= hour <= 23:
                        hour_marks.append((y, hour))
                elif x0 >= 135:
                    tokens = re.findall(r"(?<!\d)(\d{1,2})(?!\d)", value)
                    if not tokens:
                        continue
                    key = round(y / 2) * 2
                    row = time_rows.setdefault(key, {"y": y, "values": []})
                    kind = color_type(int(span.get("color", 0)))
                    for token in tokens:
                        minute = int(token)
                        if 0 <= minute <= 59:
                            row["values"].append((minute, kind))
    if not hour_marks or not time_rows:
        raise RuntimeError("Linimo timetable PDF hour/time rows could not be extracted")

    hour_marks.sort()
    schedules = {"weekday1": [], "weekday2": [], "holiday": []}
    previous_clock = None
    day_offset = 0
    for row in sorted(time_rows.values(), key=lambda item: item["y"]):
        hour = min(hour_marks, key=lambda mark: abs(mark[0] - row["y"]))[1]
        for minute, kind in row["values"]:
            clock = hour * 60 + minute
            # Detect an explicit chronological reset in the printed timetable.
            # This keeps 00:xx services attached to the preceding operating day.
            if previous_clock is not None and clock < previous_clock - 360:
                day_offset += 1440
            service_minute = clock + day_offset
            previous_clock = clock
            record = {"time": format_time(service_minute), "serviceMinute": service_minute}
            if kind == "black":
                for key in schedules:
                    schedules[key].append(record)
            elif kind == "green":
                schedules["weekday1"].append(record)
            elif kind == "red":
                schedules["weekday2"].append(record)
                schedules["holiday"].append(record)

    for key, rows in schedules.items():
        unique = {row["serviceMinute"]: row for row in rows}
        schedules[key] = [unique[value] for value in sorted(unique)]
        if not schedules[key]:
            raise RuntimeError(f"Linimo timetable schedule is empty: {key}")
    return schedules


def pdf_url(index, direction):
    suffix = "01" if direction == "up" else "02"
    return BASE + SLUGS[index] + suffix + ".pdf"


def load_service_station_names():
    source = INVENTORY.read_text(encoding="utf-8")
    match = re.search(r"window\\.TSUBAME_AREA_RAILWAY_INVENTORY\\s*=\\s*(\\{.*\\})\\s*;", source, re.S)
    if not match:
        raise RuntimeError("営業圏内の鉄道駅インベントリを読み取れません")
    inventory = json.loads(match.group(1))
    operator = next((item for item in inventory.get("operators", [])
                     if item.get("name") == "愛知高速交通"), None)
    if not operator:
        raise RuntimeError("営業圏内インベントリに愛知高速交通がありません")
    names = sorted({name for line in operator.get("lines", [])
                    for name in line.get("stations", [])})
    if len(names) != 7:
        raise RuntimeError(f"リニモの営業圏内駅は7駅を想定しています。実際: {len(names)}駅")
    unknown = sorted(set(names) - set(STATIONS))
    if unknown:
        raise RuntimeError("リニモ公式時刻表駅リストに未登録の営業圏内駅: " + ", ".join(unknown))
    return names


def build_payload(fetcher=fetch, station_names=None):
    selected_stations = list(station_names if station_names is not None else STATIONS)
    if not selected_stations or len(set(selected_stations)) != len(selected_stations):
        raise RuntimeError("Linimo station selection is empty or contains duplicates")
    unknown = sorted(set(selected_stations) - set(STATIONS))
    if unknown:
        raise RuntimeError("Unknown Linimo stations requested: " + ", ".join(unknown))
    schedules = {
    for station in selected_stations:
        index = STATIONS.index(station)
        directions = {}
        for direction in ("up", "down"):
            if (direction == "up" and index == 0) or (direction == "down" and index == len(STATIONS) - 1):
                continue
            url = pdf_url(index, direction)
            parsed = parse_pdf(fetcher(url))
            directions[direction] = {"sourceUrl": url, "schedules": parsed}
        schedules[station] = directions

    payload = {}
    for station in selected_stations:
        index = STATIONS.index(station)
        payload[station] = {}
        for schedule_key in ("weekday1", "weekday2", "holiday"):
            direction_rows = []
            for direction, label in (("up", "藤が丘方面"), ("down", "八草方面")):
                if direction not in schedules[station]:
                    continue
                source = schedules[station][direction]
                rows = source["schedules"][schedule_key]
                direction_rows.append({
                    "direction": label,
                    "sourceUrl": source["sourceUrl"],
                    "kind": "official-departure",
                    "complete": True,
                    "trains": rows
                })
            if not direction_rows:
                raise RuntimeError(f"Linimo timetable missing: {station} {schedule_key}")
            payload[station][schedule_key] = direction_rows
    return payload


def main():
    OUT.parent.mkdir(parents=True, exist_ok=True)
    service_stations = load_service_station_names()
    payload = build_payload(station_names=service_stations)
    data = {
        "revision": REVISION,
        "sourcePage": PAGE,
        "scope": "Linimo full official station departures; taxi service-area stations only; preparation-only dataset",
        "serviceAreaStations": service_stations,
        "stations": payload
    }
    OUT.write_text(
        "window.TSUBAME_LINIMO_FULL_TIMETABLE=" +
        json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8"
    )
    train_count = sum(
        len(direction["trains"])
        for station in payload.values()
        for schedule in station.values()
        for direction in schedule
    )
    print(f"Linimo full official timetable pilot: {len(payload)} stations / {train_count} train entries")


if __name__ == "__main__":
    main()
