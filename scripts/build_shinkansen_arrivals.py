#!/usr/bin/env python3
"""Extract the last published Nagoya stop times from JR Central's official Shinkansen basic timetable PDFs.

The PDF tables list station stop times per train. For each direction, only trains
with a scheduled stop on the approach side of Nagoya are considered, so a train
starting at Nagoya is not mistaken for an arrival. Trains marked with a running-day
warning are excluded from the regular baseline.
"""
import json
import re
import urllib.request
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "android/app/src/main/assets/www/shinkansen-last-arrivals.generated.js"
SOURCE_PAGE = "https://global.jr-central.co.jp/en/info/timetable/"
PDFS = {
    "tokyo": "https://global.jr-central.co.jp/en/info/timetable/_pdf/shinkansen_west_bound2603.pdf",
    "osaka": "https://global.jr-central.co.jp/en/info/timetable/_pdf/shinkansen_east_bound2603.pdf",
}
APPROACH_STATIONS = {
    "tokyo": {
        "東京", "品川", "新横浜", "小田原", "熱海", "三島", "新富士",
        "静岡", "掛川", "浜松", "豊橋", "三河安城",
    },
    "osaka": {
        "岐阜羽島", "米原", "京都", "新大阪", "新神戸", "西明石",
        "姫路", "相生", "岡山", "新倉敷", "福山", "新尾道", "三原",
        "東広島", "広島", "新岩国", "徳山", "新山口", "厚狭",
        "新下関", "小倉", "博多", "新鳥栖", "久留米", "筑後船小屋",
        "新大牟田", "新玉名", "熊本", "新八代", "新水俣", "出水",
        "川内", "鹿児島中央",
    },
}
UA = "Mozilla/5.0 (compatible; TsubameTaxiDailyReport/1.9.144)"


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as response:
        return response.read()


def norm(value):
    return re.sub(r"[\s　・･/]", "", str(value or ""))


def parse_time(text):
    value = str(text or "").strip()
    m = re.fullmatch(r"(\d{1,2}):(\d{2})", value)
    if m:
        hour, minute = int(m.group(1)), int(m.group(2))
    else:
        digits = re.sub(r"\D", "", value)
        if not re.fullmatch(r"\d{3,4}", digits):
            return None
        hour, minute = int(digits[:-2]), int(digits[-2:])
    if hour > 23 or minute > 59:
        return None
    return hour * 60 + minute + (1440 if hour == 0 else 0)


def fmt(value):
    value %= 1440
    return f"{value // 60:02d}:{value % 60:02d}"


def col_key(x):
    return round(x / 4)


def extract_rows(page):
    spans = []
    for block in page.get_text("dict").get("blocks", []):
        for line in block.get("lines", []):
            for span in line.get("spans", []):
                text = str(span.get("text", "")).strip()
                if not text:
                    continue
                x0, y0, x1, y1 = span["bbox"]
                spans.append({
                    "x": (x0 + x1) / 2,
                    "y": (y0 + y1) / 2,
                    "text": text,
                })
    spans.sort(key=lambda s: (s["y"], s["x"]))
    rows = []
    for span in spans:
        target = next((r for r in reversed(rows) if abs(r["y"] - span["y"]) <= 2.5), None)
        if target is None:
            target = {"y": span["y"], "spans": []}
            rows.append(target)
        target["spans"].append(span)
    for row in rows:
        row["spans"].sort(key=lambda s: s["x"])
        row["label"] = norm(row["spans"][0]["text"]) if row["spans"] else ""
    return rows


def cells(row):
    return {col_key(s["x"]): s["text"] for s in row["spans"][1:]}


def time_cells(row):
    result = {}
    for span in row["spans"]:
        if span in row["spans"][:1]:
            continue
        value = parse_time(span["text"])
        if value is not None:
            result[col_key(span["x"])] = value
    return result


def parse_direction(pdf_bytes, direction):
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    day_values = {"weekday": [], "holiday": []}
    page_count = 0
    station_row_count = 0
    for page in doc:
        page_count += 1
        rows = extract_rows(page)
        table = None
        tables = []
        for row in rows:
            label = row["label"]
            if "列車名" in label:
                if table is not None:
                    tables.append(table)
                table = {
                    "train_names": cells(row),
                    "destinations": {},
                    "run_marks": {},
                    "records": [],
                }
                continue
            if table is None:
                continue
            if "運転日注意" in label:
                table["run_marks"] = cells(row)
                continue
            if "行先" in label:
                table["destinations"] = cells(row)
                continue
            # Ignore platform/track rows. The ordinary station rows carry the
            # published stop time for each train column.
            if "番線" in label or "TrackNumber" in label:
                continue
            station = None
            for name in APPROACH_STATIONS[direction] | {"名古屋"}:
                if name in label:
                    station = name
                    break
            if station:
                table["records"].append((station, time_cells(row)))
        if table is not None:
            tables.append(table)

        for table in tables:
            origin_columns = set()
            for station, times in table["records"]:
                if station in APPROACH_STATIONS[direction]:
                    origin_columns.update(times.keys())
            if not origin_columns:
                continue
            for station, times in table["records"]:
                if station != "名古屋":
                    continue
                station_row_count += 1
                for column, value in times.items():
                    if column not in origin_columns:
                        continue
                    destination = norm(table["destinations"].get(column, ""))
                    mark = norm(table["run_marks"].get(column, ""))
                    # The official PDF marks exceptional running-day trains
                    # with ◆; do not silently treat them as daily services.
                    if "◆" in mark:
                        continue
                    if "土休日運休" in destination:
                        day_values["weekday"].append((value, table["train_names"].get(column, "")))
                    elif "平日運休" in destination:
                        day_values["holiday"].append((value, table["train_names"].get(column, "")))
                    else:
                        day_values["weekday"].append((value, table["train_names"].get(column, "")))
                        day_values["holiday"].append((value, table["train_names"].get(column, "")))
    result = {}
    for day_type, values in day_values.items():
        if not values:
            print("JR Central Shinkansen diagnostic direction:", direction, "day:", day_type)
            print("JR Central PDF text sample:", repr(doc[0].get_text("text")[:1800]))
            print("JR Central extracted row labels:", [r["label"] for r in extract_rows(doc[0])[:80]])
            raise RuntimeError(f"Shinkansen Nagoya arrival candidates missing: {direction} {day_type}")
        value, train_name = max(values, key=lambda item: item[0])
        result[day_type] = {"time": fmt(value), "train": train_name}
    if station_row_count == 0:
        raise RuntimeError(f"No Nagoya station rows parsed from JR Central PDF: {direction}")
    print(f"JR Central Shinkansen {direction}: {page_count} pages, {station_row_count} Nagoya station rows")
    print(f"JR Central Shinkansen {direction} last arrival: weekday {result['weekday']['time']}, holiday {result['holiday']['time']}")
    return result


def write_payload(payload):
    OUT.write_text(
        "/* Generated from JR Central official Shinkansen basic timetable PDFs. */\n"
        "window.TSUBAME_SHINKANSEN_GENERATED=" +
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )


def main():
    try:
        results = {}
        for direction, url in PDFS.items():
            results[direction] = parse_direction(fetch(url), direction)
        payload = {
            "revision": "2026-03-14",
            "status": "available",
            "sourcePage": SOURCE_PAGE,
            "sourceNote": "JR東海の基本時刻表に掲載された名古屋駅の停車時刻です。運転日注意の列車・臨時列車は含めていません。臨時列車や季節・イベントによる変更は公式ページで確認してください。",
            "arrivals": results,
        }
        write_payload(payload)
        print("JR Central Shinkansen Nagoya directional arrival data generated")
    except Exception as exc:
        # The official PDF may be image-only. Do not block the Android APK and,
        # more importantly, never display a guessed or partially parsed time.
        payload = {
            "revision": "2026-03-14",
            "status": "unavailable",
            "sourcePage": SOURCE_PAGE,
            "sourceNote": "公式PDFが画像形式のため到着時刻を自動抽出できませんでした。未確認の時刻は表示せず、公式時刻表ページを案内します。",
            "arrivals": {},
        }
        write_payload(payload)
        print("WARNING: JR Central Shinkansen times not extracted; safe empty data written:", repr(exc))

if __name__ == "__main__":
    main()
