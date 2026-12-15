#!/usr/bin/env python3
"""Extract only Nagoya's last Shinkansen arrivals from JR Central's official directional PDFs."""
import json
import re
import urllib.request
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "android/app/src/main/assets/www/shinkansen-last-arrivals.generated.js"
PDFS = {
    "tokyo": "https://global.jr-central.co.jp/en/info/timetable/_pdf/shinkansen_west_bound2603.pdf",
    "osaka": "https://global.jr-central.co.jp/en/info/timetable/_pdf/shinkansen_east_bound2603.pdf",
}
SOURCE_PAGE = "https://global.jr-central.co.jp/en/info/timetable/"
UA = "Mozilla/5.0 (compatible; TsubameTaxiDailyReport/1.9.149)"
TRAIN_RE = re.compile(r"(のぞみ|ひかり|こだま|みずほ|さくら|つばめ|Nozomi|Hikari|Kodama|Mizuho|Sakura|Tsubame)\s*\d+", re.I)
TIME_RE = re.compile(r"^\d{1,2}:?\d{2}$")


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as response:
        return response.read()


def parse_time(value):
    value = re.sub(r"\s+", "", str(value or ""))
    if not TIME_RE.fullmatch(value):
        return None
    digits = value.replace(":", "")
    hour, minute = int(digits[:-2]), int(digits[-2:])
    if hour > 23 or minute > 59:
        return None
    return hour * 60 + minute + (1440 if hour == 0 else 0)


def fmt(value):
    value %= 1440
    return f"{value // 60:02d}:{value % 60:02d}"


def page_rows(page):
    spans = []
    for block in page.get_text("dict").get("blocks", []):
        for line in block.get("lines", []):
            for span in line.get("spans", []):
                value = str(span.get("text", "")).strip()
                if not value:
                    continue
                x0, y0, x1, y1 = span["bbox"]
                spans.append({"x": (x0 + x1) / 2, "y": (y0 + y1) / 2, "text": value})
    spans.sort(key=lambda item: (item["y"], item["x"]))
    rows = []
    for span in spans:
        row = next((item for item in reversed(rows) if abs(item["y"] - span["y"]) <= 2.8), None)
        if row is None:
            row = {"y": span["y"], "spans": []}
            rows.append(row)
        row["spans"].append(span)
    for row in rows:
        row["spans"].sort(key=lambda item: item["x"])
        row["text"] = " ".join(item["text"] for item in row["spans"])
    return rows


def nearest_text(row, x, tolerance=24):
    matches = [item for item in row["spans"] if abs(item["x"] - x) <= tolerance]
    return " ".join(item["text"] for item in matches)


def parse_page(page, direction, day_values, departure_values, source_url):
    rows = page_rows(page)
    if not rows:
        return 0
    train_rows = [
        row for row in rows
        if sum(bool(TRAIN_RE.search(item["text"])) for item in row["spans"]) >= 5
    ]
    if not train_rows:
        return 0
    count = 0
    for station_row in rows:
        if not any(re.search(r"名古屋|Nagoya", re.sub(r"\s+", "", item["text"]), re.I) for item in station_row["spans"]):
            continue
        station_label = " ".join(item["text"] for item in station_row["spans"])
        is_departure_row = bool(re.search(r"\bDe\.?\b", station_label, re.I) or "発" in station_label)
        is_arrival_row = bool(re.search(r"\bAr\.?\b", station_label, re.I) or "着" in station_label)
        header = max(
            (row for row in train_rows if row["y"] < station_row["y"]),
            key=lambda row: row["y"],
            default=None,
        )
        if header is None:
            continue
        columns = []
        for item in header["spans"]:
            match = TRAIN_RE.search(item["text"])
            if match:
                columns.append((item["x"], match.group(0).replace(" ", "")))
        if not columns:
            continue
        between = [row for row in rows if header["y"] < row["y"] < station_row["y"]]
        run_row = next((row for row in between if "運転日注意" in row["text"]), None)
        dest_row = next((row for row in between if "行先" in row["text"]), None)
        for cell in station_row["spans"]:
            value = parse_time(cell["text"])
            if value is None:
                continue
            x = cell["x"]
            col = min(columns, key=lambda pair: abs(pair[0] - x))
            if abs(col[0] - x) > 26:
                continue
            run_mark = nearest_text(run_row, col[0]) if run_row else ""
            destination = nearest_text(dest_row, col[0]) if dest_row else ""
            if "◆" in run_mark:
                continue
            weekday_ok = "土休日運休" not in destination
            holiday_ok = "平日運休" not in destination
            record = {"time": fmt(value), "train": col[1], "sourceUrl": source_url}
            if is_departure_row and not is_arrival_row:
                if weekday_ok:
                    departure_values[direction]["weekday"].append(record)
                if holiday_ok:
                    departure_values[direction]["holiday"].append(record)
            if weekday_ok and (day_values[direction]["weekday"] is None or value > day_values[direction]["weekday"][0]):
                day_values[direction]["weekday"] = (value, record)
            if holiday_ok and (day_values[direction]["holiday"] is None or value > day_values[direction]["holiday"][0]):
                day_values[direction]["holiday"] = (value, record)
            count += 1
    return count


def main():
    results = {}
    departures = {"to_osaka": {"weekday": [], "holiday": []}, "to_tokyo": {"weekday": [], "holiday": []}}
    diagnostics = {}
    try:
        for direction, url in PDFS.items():
            doc = fitz.open(stream=fetch(url), filetype="pdf")
            day_values = {direction: {"weekday": None, "holiday": None}}
            departure_values = {direction: {"weekday": [], "holiday": []}}
            parsed_cells = 0
            for page in doc:
                parsed_cells += parse_page(page, direction, day_values, departure_values, url)
            diagnostics[direction] = {"pages": doc.page_count, "nagoyaCells": parsed_cells}
            if not parsed_cells:
                raise RuntimeError(f"Nagoya arrival cells not found in official PDF: {direction}")
            results[direction] = {}
            for day_type in ("weekday", "holiday"):
                item = day_values[direction][day_type]
                if item is None:
                    raise RuntimeError(f"No Nagoya arrival candidates: {direction} {day_type}")
                results[direction][day_type] = item[1]
            departure_key = "to_osaka" if direction == "tokyo" else "to_tokyo"
            for day_type in ("weekday", "holiday"):
                unique = {(item["time"], item["train"]): item for item in departure_values[direction][day_type]}
                departures[departure_key][day_type] = sorted(unique.values(), key=lambda item: (parse_time(item["time"]), item["train"]))
                if not departures[departure_key][day_type]:
                    raise RuntimeError(f"No verified Nagoya departure rows in official PDF: {direction} {day_type}")
            print(
                f"JR Central Nagoya arrivals {direction}: "
                f"weekday {results[direction]['weekday']['time']} "
                f"({results[direction]['weekday']['train']}), holiday "
                f"{results[direction]['holiday']['time']} "
                f"({results[direction]['holiday']['train']}); "
                f"parsed cells {parsed_cells}"
            )
        payload = {
            "revision": "2026-03-14",
            "status": "available",
            "sourcePage": SOURCE_PAGE,
            "sourceNote": "JR東海公式時刻表（2026年3月14日改正）の名古屋駅到着時刻。東京方面・新大阪方面からの最終到着列車を表示します。臨時列車や季節・イベントによる変更は公式ページで確認してください。",
            "arrivals": results,
        }
    except Exception as exc:
        payload = {
            "revision": "2026-03-14",
            "status": "unavailable",
            "sourcePage": SOURCE_PAGE,
            "sourceNote": "公式時刻表から名古屋駅の到着・発車時刻を検証できなかったため、未確認時刻は表示しません。公式時刻表ページを確認してください。",
            "arrivals": {},
            "departures": {"to_osaka": {"weekday": [], "holiday": []}, "to_tokyo": {"weekday": [], "holiday": []}},
        }
        print("WARNING: JR Central Nagoya Shinkansen times not extracted; safe empty data written:", repr(exc))
        if diagnostics:
            print("JR Central Shinkansen diagnostics:", json.dumps(diagnostics, ensure_ascii=False))
    OUT.write_text(
        "/* Generated from JR Central official directional Shinkansen timetable PDFs. */\n"
        "window.TSUBAME_SHINKANSEN_GENERATED=" +
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )
    if payload["status"] == "available":
        print("JR Central Shinkansen Nagoya-only directional arrival and next-departure data generated")


if __name__ == "__main__":
    main()
