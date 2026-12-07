#!/usr/bin/env python3
"""Extract the official 2026-12-31 Nagoya subway overnight PDFs for service-area stations.

The PDFs are the authoritative source. PyMuPDF word coordinates are used to pair
station labels with the times on the same printed table row. Any missing station,
missing time row, or ambiguous match fails the build rather than guessing.
"""
import json
import re
import urllib.request
from pathlib import Path

import fitz

INVENTORY = Path("android/app/src/main/assets/www/area-subway-stations.generated.js")
OUT = Path("android/app/src/main/assets/www/nagoya-subway-overnight.generated.js")
PAGE_URL = "https://www.kotsu.city.nagoya.jp/rp/bussubtic/TRP0002665.htm"
BASE = "https://www.kotsu.city.nagoya.jp/rp/bussubtic/TRP0002665/"
UA = "Mozilla/5.0 (compatible; TsubameTaxiDailyReport/1.9.163)"
FILES = [
    ("東山線", "高畑行き", "東山線（高畑行き）.pdf"),
    ("東山線", "藤が丘行き", "東山線（藤が丘行き）.pdf"),
    ("名城線", "右回り", "名城線（右回り）.pdf"),
    ("名城線", "左回り", "名城線（左回り）.pdf"),
    ("名港線", "金山行き", "名港線（金山行き）.pdf"),
    ("名港線", "名古屋港行き", "名港線（名古屋港行き）.pdf"),
    ("鶴舞線", "上小田井行き", "鶴舞線（上小田井行き）.pdf"),
    ("鶴舞線", "赤池行き", "鶴舞線（赤池行き）.pdf"),
    ("桜通線", "太閤通行き", "桜通線（太閤通行き）.pdf"),
    ("桜通線", "徳重行き", "桜通線（徳重行き）.pdf"),
]
TIME_RE = re.compile(r"(?<![0-9])(?:[01]?[0-9]|2[0-3]):[0-5][0-9](?![0-9])")


def assignment(path, name):
    source = path.read_text(encoding="utf-8")
    prefix = "window." + name + "="
    start = source.find(prefix)
    if start < 0:
        raise RuntimeError(f"{path}: {name} not found")
    raw = source[start + len(prefix):].split(";", 1)[0]
    return json.loads(raw)


def norm(value):
    return re.sub(r"[\s　駅()（）]", "", str(value or ""))


def download(url):
    request = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(request, timeout=60) as response:
        data = response.read()
    if not data.startswith(b"%PDF"):
        raise RuntimeError("official timetable URL did not return a PDF: " + url)
    return data


def row_groups(words):
    words = sorted(words, key=lambda w: ((w[1] + w[3]) / 2, w[0]))
    groups = []
    for word in words:
        cy = (word[1] + word[3]) / 2
        if not groups or abs(cy - groups[-1][0]) > 3.5:
            groups.append([cy, [word]])
        else:
            groups[-1][1].append(word)
            groups[-1][0] = sum((w[1] + w[3]) / 2 for w in groups[-1][1]) / len(groups[-1][1])
    return groups


def extract_pdf(line, direction, filename, target_names):
    url = BASE + urllib.parse.quote(filename)
    doc = fitz.open(stream=download(url), filetype="pdf")
    if doc.page_count != 1:
        raise RuntimeError(filename + ": expected one official timetable page")
    page = doc[0]
    width = page.rect.width
    found = {}
    words = page.get_text("words")
    # Official PDFs place station labels in the left/right edge columns.
    # The center columns also contain destination annotations (e.g. "大曽根行き"),
    # so searching the whole row creates false duplicate station matches.
    side_words = [w for w in words if w[0] < width * 0.12 or w[0] > width * 0.88]
    # The PDF is laid out as two independent timetable columns. Pair each
    # column's times only with the station labels on that same outer edge;
    # grouping both halves together can attach one station's times to another.
    time_rows_by_side = {}
    for side, predicate in (
        ("left", lambda w: width * 0.12 <= w[0] < width * 0.50),
        ("right", lambda w: width * 0.50 <= w[0] <= width * 0.88),
    ):
        side_time_words = [w for w in words if predicate(w) and TIME_RE.search(w[4])]
        rows = []
        for y, group in row_groups(side_time_words):
            values = []
            for word in sorted(group, key=lambda w: w[0]):
                values.extend(TIME_RE.findall(word[4]))
            if values:
                rows.append((y, values))
        time_rows_by_side[side] = rows
    terminal_by_direction = {
        "高畑行き": "高畑", "藤が丘行き": "藤が丘",
        "金山行き": "金山", "名古屋港行き": "名古屋港",
        "上小田井行き": "上小田井", "赤池行き": "赤池",
        "太閤通行き": "太閤通", "徳重行き": "徳重",
    }
    # Station names can wrap onto two PDF text lines. Match each timetable
    # half independently and resolve overlapping vertical bands by choosing
    # the closest time row for each station.
    candidates_by_station = {}
    for side, rows in time_rows_by_side.items():
        edge_words = [w for w in side_words if (w[0] < width * 0.12 if side == "left" else w[0] > width * 0.88)]
        for y, times in rows:
            # Some long Japanese station labels sit slightly farther from the
            # timetable row baseline in the PDF text layer. Use a wider search
            # band, then rank candidates by the actual label-to-row distance
            # instead of preferring the longest string in an overlapping band.
            band = [w for w in edge_words if abs(((w[1] + w[3]) / 2) - y) <= 20]
            # Match complete station-name substrings across the nearby PDF
            # glyphs, while retaining each glyph's y-coordinate. This supports
            # long labels split across text fragments and distinguishes prefix
            # pairs such as 八事 / 八事日赤 by their actual printed positions.
            ordered_band = sorted(band, key=lambda w: ((w[1] + w[3]) / 2, w[0]))
            label_text_parts = []
            char_centers = []
            for word in ordered_band:
                token = norm(word[4])
                if not token:
                    continue
                center = (word[1] + word[3]) / 2
                label_text_parts.append(token)
                char_centers.extend([center] * len(token))
            label_text = "".join(label_text_parts)
            ranked = []
            for station_name in target_names:
                normalized_station = norm(station_name)
                if not normalized_station:
                    continue
                search_from = 0
                while True:
                    position = label_text.find(normalized_station, search_from)
                    if position < 0:
                        break
                    matched_centers = char_centers[position:position + len(normalized_station)]
                    if matched_centers:
                        suffix = label_text[position + len(normalized_station):]
                        # Do not count a short station name embedded at the
                        # start of a longer inventory name (e.g. 八事 inside
                        # 八事日赤). The longer station is matched separately.
                        is_prefix_of_another_station = any(
                            other != normalized_station and
                            other.startswith(normalized_station) and
                            suffix.startswith(other[len(normalized_station):])
                            for other in map(norm, target_names)
                        )
                        # Circular Meijo timetables also print a terminal
                        # arrival row marked 着. It is not a departure row.
                        if suffix.startswith("着") or is_prefix_of_another_station:
                            search_from = position + 1
                            continue
                        label_center = sum(matched_centers) / len(matched_centers)
                        ranked.append((abs(label_center - y), station_name))
                    search_from = position + 1
            if not ranked:
                continue
            distance, station = min(ranked, key=lambda item: item[0])
            candidates_by_station.setdefault(station, []).append((distance, y, times, side))
    for station, candidates in candidates_by_station.items():
        if any(item[0] >= 999 for item in candidates):
            raise RuntimeError(f"{filename}: station label position could not be resolved for {station}")
        # The official page prints the same station labels at both outer
        # edges. Those are the labels for the left and right timetable panels,
        # not competing detections. Keep the closest row in each panel and
        # combine its times; duplicates are removed and sorted chronologically.
        selected = []
        for side in ("left", "right"):
            side_candidates = sorted((x for x in candidates if x[3] == side), key=lambda x: x[0])
            if not side_candidates:
                continue
            if len(side_candidates) > 1 and abs(side_candidates[0][0] - side_candidates[1][0]) < 0.5:
                raise RuntimeError(f"{filename}: ambiguous {side} station row for {station}; candidates=" +
                                   repr([(round(x[0], 1), round(x[1], 1)) for x in side_candidates[:4]]))
            selected.append(side_candidates[0])
        if not selected:
            raise RuntimeError(f"{filename}: no timetable row selected for {station}")
        times = sorted(
            {value for item in selected for value in item[2]},
            key=lambda value: int(value.split(":")[0]) * 60 + int(value.split(":")[1])
        )
        found[station] = {
            "direction": direction,
            "times": times,
            "arrivalOnly": terminal_by_direction.get(direction) == station,
            "sourceUrl": url,
        }
    missing = set(target_names) - set(found)
    # The terminal row is explicitly an arrival (着), not a departure. It is
    # supplied as a departure by the opposite-direction PDF, so do not demand
    # an arrival-only row from this direction.
    terminal = terminal_by_direction.get(direction)
    if terminal in missing:
        missing.remove(terminal)
    if missing:
        raise RuntimeError(f"{filename}: official PDF rows missing service-area stations: " + "、".join(sorted(missing)))
    return found


def main():
    inventory = assignment(INVENTORY, "TSUBAME_AREA_SUBWAY_STATIONS")
    result = {line: {"stations": {}} for line in ("東山線", "名城線", "名港線", "鶴舞線", "桜通線")}
    for line, direction, filename in FILES:
        target_names = [str(x.get("name") or "").strip() for x in inventory.get("lines", {}).get(line, [])]
        if not target_names:
            raise RuntimeError(line + ": service-area station inventory is empty")
        rows = extract_pdf(line, direction, filename, target_names)
        for station, record in rows.items():
            result[line]["stations"].setdefault(station, []).append(record)
        print(f"公式終夜時刻表: {line} {direction} {len(rows)}駅")
    for line in ("東山線", "名城線", "名港線", "鶴舞線", "桜通線"):
        expected = {str(x.get("name") or "").strip() for x in inventory.get("lines", {}).get(line, [])}
        actual = set(result[line]["stations"])
        if expected != actual:
            raise RuntimeError(line + ": generated station inventory does not match the service-area inventory")
    payload = {
        "serviceDateStart": "2026-12-31",
        "serviceDateEnd": "2027-01-01",
        "sourceUrl": PAGE_URL,
        "sourceNote": "名古屋市交通局が公開した令和8年大みそか終夜運転PDF。駅別・方向別の公式発車時刻。着表示の駅は到着専用で次発候補から除外。",
        "scope": "つばめタクシー営業圏内の地下鉄駅のみ",
        "lines": result,
        "stationCountByLine": {line: len(value["stations"]) for line, value in result.items()},
    }
    OUT.write_text("/* Generated from official Nagoya City subway overnight PDFs. */\nwindow.TSUBAME_NAGOYA_SUBWAY_OVERNIGHT_DATA=" +
                   json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    print("営業圏内の終夜運転駅別データ:", sum(len(v["stations"]) for v in result.values()), "駅")


if __name__ == "__main__":
    import urllib.parse
    main()
