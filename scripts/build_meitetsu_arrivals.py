#!/usr/bin/env python3
"""Build verified offline Meitetsu last-arrival schedules from official route PDFs.

The timetable matrix is read by station row and train-time cells. Only times
printed on the station's own row are considered; explicit departure-only cells
marked 発 are excluded. No third-party timetable or departure-time substitution.
"""
import html.parser
import json
import re
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import fitz

ROOT = "https://www.meitetsu.co.jp/train/timetable/"
REVISION = "2026-03-14"
OUT = Path("android/app/src/main/assets/www/meitetsu-last-arrivals.generated.js")
STATION_FILE = Path("android/app/src/main/assets/www/station-data.js")
UA = "Mozilla/5.0 (compatible; TsubameTaxiDailyReport/1.9.140; +https://github.com/oyabakadesu-ai/taxi-sales-app)"


class Links(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.hrefs = []
    def handle_starttag(self, tag, attrs):
        if tag.lower() == "a":
            href = dict(attrs).get("href")
            if href:
                self.hrefs.append(href)


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=45) as response:
        return response.read()


def norm(value):
    return re.sub(r"[\s　・･]", "", str(value or "")).replace("ヶ", "ケ")


def parse_time_token(token):
    token = str(token).strip()
    if "発" in token:
        return None
    match = re.fullmatch(r"(\d{3,4})(?:着)?", token)
    if not match:
        match = re.fullmatch(r"(\d{1,2}):(\d{2})(?:着)?", token)
        if not match:
            return None
        hour, minute = int(match.group(1)), int(match.group(2))
    else:
        digits = match.group(1)
        hour = int(digits[:-2])
        minute = int(digits[-2:])
    if minute >= 60 or hour > 29:
        return None
    return hour * 60 + minute


def fmt_time(minutes):
    minutes %= 1440
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def cluster_words(words, tolerance=3.5):
    rows = []
    for word in sorted(words, key=lambda w: ((w[1] + w[3]) / 2, w[0])):
        y = (word[1] + word[3]) / 2
        if not rows or abs(y - rows[-1][0]) > tolerance:
            rows.append([y, [word]])
        else:
            rows[-1][1].append(word)
            rows[-1][0] = sum((w[1] + w[3]) / 2 for w in rows[-1][1]) / len(rows[-1][1])
    return [sorted(items, key=lambda w: w[0]) for _, items in rows]


def route_metadata(pdf, filename):
    title = ""
    origin = ""
    destination = ""
    for page in pdf:
        text = page.get_text("text")[:2500]
        if text.strip():
            title = next((line.strip() for line in text.splitlines() if "線" in line and "→" in line), "")
            match = re.search(r"（([^）]*→[^）]*)）", text)
            if match:
                parts = [p.strip() for p in match.group(1).split("→") if p.strip()]
                if parts:
                    origin = parts[0]
                    destination = parts[-1]
            if title or origin:
                break
    line = re.sub(r"（.*", "", title).strip()
    if not line:
        line = re.sub(r"^20260314_|_[WH][12]\.pdf$", "", filename)
    suffix = re.search(r"_([WH])([12])(?:_\d+)?\.pdf$", filename)
    if not suffix:
        return None
    normalized_filename = filename[4:] if filename.startswith("kai_") else filename
    route_code = normalized_filename.split("_")[1] if "_" in normalized_filename else ""
    route_origin_overrides = {
        "IY": {"1": "名鉄名古屋", "2": "名鉄岐阜"},
        "BS": {"1": "名鉄一宮", "2": "津島"},
    }
    if suffix.group(2) in route_origin_overrides.get(route_code, {}):
        origin = route_origin_overrides[route_code][suffix.group(2)]
    elif origin == "神宮前":
        origin = "名鉄名古屋"
    if not origin:
        origin = line
    day_type = "weekday" if suffix.group(1) == "W" else "holiday"
    return line, f"{origin}方面から到着", day_type, f"{destination or line}方面"


def station_times(pdf, station_names):
    targets = [(name, norm(name)) for name in station_names if norm(name)]
    targets.sort(key=lambda item: len(item[1]), reverse=True)
    found = {}
    for page in pdf:
        words = page.get_text("words")
        if not words:
            continue
        # Keep close 着/発 lines separate. On some official pages the station
        # label is vertically centered across the two rows rather than printed
        # on either row; in that case the upper 着 row is the arrival.
        rows = []
        for row_words in cluster_words(words, tolerance=1.35):
            row_text = norm("".join(w[4] for w in row_words))
            y = sum((w[1] + w[3]) / 2 for w in row_words) / len(row_words)
            values = []
            for word in row_words:
                value = parse_time_token(word[4])
                if value is not None:
                    if value < 4 * 60:
                        value += 1440
                    values.append(value)
            rows.append({
                "words": row_words,
                "text": row_text,
                "y": y,
                "values": values,
                "arrival": any(norm(w[4]) == "着" for w in row_words),
                "departure": any(norm(w[4]) == "発" for w in row_words),
            })

        for label_row in rows:
            matched = next((name for name, key in targets if key in label_row["text"]), None)
            if not matched:
                continue
            # A station printed on its own timetable row has an unambiguous
            # value. Never borrow a neighboring station's 着 row when this
            # station's own row is blank/レ (no service).
            if label_row["values"]:
                chosen = label_row
            else:
                label_words = [
                    w for w in label_row["words"]
                    if norm(w[4]) and (norm(w[4]) in norm(matched) or norm(matched) in norm(w[4]))
                ]
                label_y = (
                    sum((w[1] + w[3]) / 2 for w in label_words) / len(label_words)
                    if label_words else label_row["y"]
                )
                before = [
                    row for row in rows
                    if row["values"] and row["y"] < label_y and label_y - row["y"] <= 9.0
                ]
                after = [
                    row for row in rows
                    if row["values"] and row["y"] > label_y and row["y"] - label_y <= 9.0
                ]
                # A merged station label for a two-line 着/発 pair sits
                # between those two rows. Use the upper arrival row only.
                if not before or not after:
                    continue
                upper = max(before, key=lambda row: row["y"])
                lower = min(after, key=lambda row: row["y"])
                if upper["arrival"]:
                    chosen = upper
                elif lower["arrival"]:
                    chosen = lower
                else:
                    chosen = upper
            values = chosen["values"]
            if values:
                last = max(values)
                found[matched] = max(found.get(matched, -1), last)
    return found


def station_departure_times(pdf, station_names):
    """Extract only official departure rows (発), or the station's single time row."""
    targets = [(name, norm(name)) for name in station_names if norm(name)]
    targets.sort(key=lambda item: len(item[1]), reverse=True)
    found = defaultdict(set)
    for page in pdf:
        words = page.get_text("words")
        if not words:
            continue
        rows = []
        for row_words in cluster_words(words, tolerance=1.35):
            row_text = norm("".join(w[4] for w in row_words))
            y = sum((w[1] + w[3]) / 2 for w in row_words) / len(row_words)
            values = []
            for word in row_words:
                value = parse_time_token(word[4])
                if value is not None:
                    if value < 4 * 60:
                        value += 1440
                    values.append(value)
            rows.append({
                "words": row_words,
                "text": row_text,
                "y": y,
                "values": values,
                "arrival": any(norm(w[4]) == "着" for w in row_words),
                "departure": any(norm(w[4]) == "発" for w in row_words),
            })
        for label_row in rows:
            matched = next((name for name, key in targets if key in label_row["text"]), None)
            if not matched:
                continue
            if label_row["values"]:
                if label_row["arrival"] and not label_row["departure"]:
                    continue
                chosen = label_row
            else:
                label_words = [
                    w for w in label_row["words"]
                    if norm(w[4]) and (norm(w[4]) in norm(matched) or norm(matched) in norm(w[4]))
                ]
                label_y = (
                    sum((w[1] + w[3]) / 2 for w in label_words) / len(label_words)
                    if label_words else label_row["y"]
                )
                nearby = [
                    row for row in rows
                    if row["values"] and abs(row["y"] - label_y) <= 9.0
                ]
                departures = [row for row in nearby if row["departure"]]
                if not departures:
                    continue
                chosen = min(departures, key=lambda row: abs(row["y"] - label_y))
            found[matched].update(chosen["values"])
    return {name: sorted(values) for name, values in found.items() if values}


def load_station_names():
    text = STATION_FILE.read_text(encoding="utf-8")
    match = re.search(r"window\.TSUBAME_STATION_DATA\s*=\s*(\{.*\})\s*;", text, re.S)
    if not match:
        raise RuntimeError("station-data.js の JSON を読み取れません")
    data = json.loads(match.group(1))
    names = sorted({
        str(st.get("name", "")).strip()
        for st in data.get("stations", [])
        if st.get("name") and re.search(r"名古屋鉄道|名鉄|Meitetsu", str(st.get("operator", "")))
    })
    if len(names) < 10:
        raise RuntimeError(f"営業圏内の名鉄駅が不足しています: {len(names)}")
    return names


def main():
    names = load_station_names()
    page = fetch(ROOT)
    parser = Links()
    parser.feed(page.decode("utf-8", "replace"))
    links = sorted({
        urllib.parse.urljoin(ROOT, href)
        for href in parser.hrefs
        if re.search(rf"/(?:kai_)?{REVISION.replace('-', '')}_.*_[WH][12](?:_\d+)?\.pdf(?:$|[?#])", href)
    })
    if len(links) < 10:
        raise RuntimeError(f"公式時刻表PDFの取得リンクが不足しています: {len(links)}")

    schedules = defaultdict(lambda: {"line": "", "weekday": {}, "holiday": {}})
    departure_schedules = defaultdict(lambda: {"weekday": {}, "holiday": {}})
    downloaded = 0
    def download_pdf(url):
        try:
            return url, fetch(url), None
        except Exception as exc:
            return url, None, exc

    # Fetch the official PDFs in a small bounded pool; parsing remains serial
    # so the station merge order and output stay deterministic.
    with ThreadPoolExecutor(max_workers=4) as pool:
        downloaded_pdfs = list(pool.map(download_pdf, links))

    for url, raw, download_error in downloaded_pdfs:
        filename = urllib.parse.urlparse(url).path.rsplit("/", 1)[-1]
        if download_error is not None:
            print(f"WARN {filename}: {download_error}", file=sys.stderr)
            continue
        try:
            pdf = fitz.open(stream=raw, filetype="pdf")
            meta = route_metadata(pdf, filename)
            if not meta:
                print("SKIP: timetable direction not identified:", filename)
                continue
            line, direction, day_type, departure_direction = meta
            found = station_times(pdf, names)
            departure_found = station_departure_times(pdf, names)
            for station, times in departure_found.items():
                key = (line, departure_direction)
                entry = departure_schedules[station][day_type].setdefault(key, {
                    "line": line,
                    "direction": departure_direction,
                    "pdf": filename,
                    "times": set(),
                })
                entry["times"].update(times)
            for station, minutes in found.items():
                item = schedules[station]
                item["line"] = item["line"] or line
                key = (line, direction)
                current = item[day_type].get(key)
                if current is None or minutes > current["minutes"]:
                    item[day_type][key] = {
                        "minutes": minutes,
                        "pdf": filename,
                        "line": line,
                        "direction": direction,
                    }
            downloaded += 1
            print(f"OK {filename}: {len(found)} station rows / {len(pdf)} pages")
        except Exception as exc:
            print(f"WARN {filename}: {exc}", file=sys.stderr)

    result = {}
    for station, item in schedules.items():
        entry = {"line": item["line"]}
        for day_type in ("weekday", "holiday"):
            rows = []
            for value in sorted(item[day_type].values(), key=lambda v: (v["line"], v["direction"])):
                rows.append({
                    "direction": value["direction"],
                    "time": fmt_time(value["minutes"]),
                    "pdf": value["pdf"],
                })
            if rows:
                entry[day_type] = rows
        if entry.get("weekday") or entry.get("holiday"):
            result[station] = entry

    departure_result = {}
    for station, item in departure_schedules.items():
        entry = {}
        for day_type in ("weekday", "holiday"):
            rows = []
            for value in sorted(item[day_type].values(), key=lambda v: (v["line"], v["direction"])):
                rows.append({
                    "direction": value["direction"],
                    "times": [fmt_time(minutes) for minutes in sorted(value["times"])],
                    "sourceUrl": SOURCE_ROOT + value["pdf"],
                })
            if rows:
                entry[day_type] = rows
        if entry:
            departure_result[station] = entry

    if downloaded < 10 or len(result) < 10:
        raise RuntimeError(f"公式PDF処理または駅時刻表の生成が不足: PDFs={downloaded}, stations={len(result)}")
    missing_area_stations = sorted(set(names) - set(result))
    missing_day_types = sorted(name for name in names if name in result and (not result[name].get("weekday") or not result[name].get("holiday")))
    print(f"Meitetsu service-area station coverage: {len(result)}/{len(names)}")
    print(f"Meitetsu weekday/holiday timetable coverage: {len(names)-len(missing_day_types)}/{len(names)}")
    if missing_area_stations:
        raise RuntimeError("営業圏内の名鉄駅で時刻表が未生成です: " + ", ".join(missing_area_stations))
    if missing_day_types:
        raise RuntimeError("平日または土休日の時刻表が未生成の名鉄駅があります: " + ", ".join(missing_day_types))
    required = ("徳重・名古屋芸大", "西春", "渕高")
    missing = [name for name in required if name not in result]
    if missing:
        raise RuntimeError("既存の照合駅が生成データにありません: " + ", ".join(missing))

    OUT.write_text(
        "/* Generated from Meitetsu official 2026-03-14 route timetable PDFs. */\n"
        "window.TSUBAME_MEITETSU_GENERATED=" + json.dumps({**result, "_departures": departure_result}, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )
    print(f"Generated {len(result)} Meitetsu station schedules from {downloaded} official PDFs ({OUT.stat().st_size} bytes)")
    for name in required:
        print("KNOWN-STATION", name, json.dumps(result[name], ensure_ascii=False))


if __name__ == "__main__":
    main()
