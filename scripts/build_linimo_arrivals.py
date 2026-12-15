#!/usr/bin/env python3
"""Build Linimo next-departure schedules and last-arrival estimates from official PDFs.

Full station departure rows are retained for next-train lookup. Arrival estimates
remain a separate derived dataset based on the previous station and segment time.
"""
import json
import re
import urllib.request
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "android/app/src/main/assets/www/linimo-last-arrivals.generated.js"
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
SEGMENTS = [3, 2, 2, 2, 2, 2, 2, 2]
UA = "Mozilla/5.0 (compatible; TsubameTaxiDailyReport/1.9.137)"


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


def service_minute(hour, minute):
    value = hour * 60 + minute
    return value + 1440 if hour < 4 else value


def format_time(value):
    value %= 1440
    return f"{value // 60:02d}:{value % 60:02d}"


def parse_pdf(pdf_bytes):
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    if not doc:
        raise RuntimeError("Linimo timetable PDF has no pages")
    page = doc[0]
    hour_marks = []
    time_rows = {}
    for block in page.get_text("dict").get("blocks", []):
        for line in block.get("lines", []):
            for span in line.get("spans", []):
                text = str(span.get("text", "")).strip()
                x0 = span["bbox"][0]
                y = (span["bbox"][1] + span["bbox"][3]) / 2
                if y < 100 or y > page.rect.height - 35:
                    continue
                if x0 < 135 and re.fullmatch(r"\d{1,2}", text):
                    hour = int(text)
                    if 0 <= hour <= 23:
                        hour_marks.append((y, hour))
                elif x0 >= 135:
                    values = re.findall(r"(?<!\d)(\d{1,2})(?!\d)", text)
                    if not values:
                        continue
                    key = round(y / 2) * 2
                    row = time_rows.setdefault(key, {"y": y, "values": []})
                    kind = color_type(int(span.get("color", 0)))
                    for token in values:
                        minute = int(token)
                        if 0 <= minute <= 59:
                            row["values"].append((minute, kind))
    if not hour_marks or not time_rows:
        raise RuntimeError("Linimo timetable PDF hour/time rows could not be extracted")
    hour_marks.sort()
    schedules = {"weekday1": [], "weekday2": [], "holiday": []}
    for row in sorted(time_rows.values(), key=lambda item: item["y"]):
        hour = min(hour_marks, key=lambda mark: abs(mark[0] - row["y"]))[1]
        for minute, kind in row["values"]:
            value = service_minute(hour, minute)
            if kind == "black":
                for key in schedules:
                    schedules[key].append(value)
            elif kind == "green":
                schedules["weekday1"].append(value)
            elif kind == "red":
                schedules["weekday2"].append(value)
                schedules["holiday"].append(value)
    for key in schedules:
        schedules[key] = sorted(set(schedules[key]))
        if not schedules[key]:
            raise RuntimeError(f"Linimo timetable schedule is empty: {key}")
    return schedules

def pdf_url(index, direction):
    # 01 = toward Fujigaoka; 02 = toward Yakusa.
    suffix = "01" if direction == "up" else "02"
    return BASE + SLUGS[index] + suffix + ".pdf"


def main():
    departures = {}
    for index, station in enumerate(STATIONS):
        directions = {}
        for direction in ("up", "down"):
            if (direction == "up" and index == 0) or (direction == "down" and index == len(STATIONS) - 1):
                continue
            url = pdf_url(index, direction)
            directions[direction] = parse_pdf(fetch(url))
            print("Linimo official departure PDF parsed:", station, direction, url)
        departures[station] = directions

    next_departures = {}
    for index, station in enumerate(STATIONS):
        next_departures[station] = {}
        for direction, schedules in departures[station].items():
            next_departures[station][direction] = {
                "sourceUrl": pdf_url(index, direction),
                "schedules": {
                    key: [format_time(value) for value in values]
                    for key, values in schedules.items()
                },
            }

    payload = {}
    for index, station in enumerate(STATIONS):
        payload[station] = {}
        for schedule_key in ("weekday1", "weekday2", "holiday"):
            trains = []
            if index > 0:
                previous = STATIONS[index - 1]
                source = pdf_url(index - 1, "down")
                times = departures[previous]["down"][schedule_key]
                last = max(times) + SEGMENTS[index - 1]
                trains.append({
                    "direction": "藤が丘方面から到着",
                    "time": format_time(last),
                    "previousStation": previous,
                    "travelMinutes": SEGMENTS[index - 1],
                    "sourceUrl": source,
                    "sourceType": "概算",
                })
            if index < len(STATIONS) - 1:
                previous = STATIONS[index + 1]
                source = pdf_url(index + 1, "up")
                times = departures[previous]["up"][schedule_key]
                last = max(times) + SEGMENTS[index]
                trains.append({
                    "direction": "八草方面から到着",
                    "time": format_time(last),
                    "previousStation": previous,
                    "travelMinutes": SEGMENTS[index],
                    "sourceUrl": source,
                    "sourceType": "概算",
                })
            if not trains:
                raise RuntimeError(f"Linimo arrival directions missing: {station} {schedule_key}")
            payload[station][schedule_key] = trains

    js = (
        "/* Generated from official Linimo station departure PDFs; arrivals are estimated "
        "using the previous station's departure plus published segment running time. */\n"
        "window.TSUBAME_LINIMO_GENERATED=" +
        json.dumps({
            "revision": REVISION,
            "sourcePage": PAGE,
            "stations": payload,
            "departures": next_departures,
            "segmentMinutes": SEGMENTS,
        }, ensure_ascii=False, separators=(",", ":")) + ";\n"
    )
    OUT.write_text(js, encoding="utf-8")
    print("Linimo official timetable data generated:", len(payload), "stations / full departure times + 3 arrival-estimate timetable types")


if __name__ == "__main__":
    main()
