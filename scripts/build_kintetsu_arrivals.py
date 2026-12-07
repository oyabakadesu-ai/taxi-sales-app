#!/usr/bin/env python3
"""Extract Kintetsu Nagoya Line official station departure times for taxi-area stations.

The official T5 timetable is queried for each supported station, direction and
service day. Only the final printed departure in each direction is retained.
No estimated arrival times are generated. Terminal arrival handling is separate.
"""
import html.parser
import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

BASE = "https://eki.kintetsu.co.jp/english/T5"
REVISION = "2026-03-14"
OUT = Path("android/app/src/main/assets/www/kintetsu-last-arrivals.generated.js")
# Official Kintetsu English T5 endpoint station codes (413-1 through 413-11).
# The English timetable page exposes a stable station heading and is also
# indexed with readable train destination/minute labels.
STATIONS = [
    ("近鉄名古屋", "413-1"),
    ("米野", "413-2"),
    ("黄金", "413-3"),
    ("烏森", "413-4"),
    ("近鉄八田", "413-5"),
    ("伏屋", "413-6"),
    ("戸田", "413-7"),
    ("近鉄蟹江", "413-8"),
    ("富吉", "413-9"),
    ("佐古木", "413-10"),
    ("近鉄弥富", "413-11"),
]
UA = "Mozilla/5.0 (compatible; TsubameTaxiDailyReport; +https://github.com/oyabakadesu-ai/taxi-sales-app)"


class TimetableParser(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.events = []
        self.heading = []
        self._in_heading = False
        self._in_anchor = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag.lower() in ("h1", "h2", "h3", "h4"):
            self._in_heading = True
        if tag.lower() == "a":
            self._in_anchor = True
        # Some official page variants expose timetable labels as image text.
        for key in ("alt", "title", "aria-label"):
            value = attrs.get(key, "").strip()
            if value:
                self.events.append(("item", value))

    def handle_endtag(self, tag):
        if tag.lower() == "a":
            self._in_anchor = False
        if tag.lower() in ("h1", "h2", "h3", "h4"):
            self._in_heading = False

    def handle_data(self, data):
        value = " ".join(data.split())
        if value:
            kind = "item" if self._in_anchor else ("heading" if self._in_heading else "text")
            self.events.append((kind, value))


def fetch_page(station_code, direction, day_type):
    params = {
        "USR": "PC", "d": str(direction),
        "dw": "0" if day_type == "weekday" else "1",
        "slCode": station_code,
    }
    url = BASE + "?" + urllib.parse.urlencode(params)
    request = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(request, timeout=45) as response:
        raw = response.read()
        charset = response.headers.get_content_charset()
        if not charset:
            meta = re.search(br"<meta[^>]+charset=[\\x22\\x27]?([A-Za-z0-9._-]+)", raw, re.I)
            charset = meta.group(1).decode("ascii") if meta else "utf-8"
        candidates = [charset, "utf-8", "cp932", "euc_jp"]
        html = ""
        for candidate in dict.fromkeys(candidates):
            try:
                decoded = raw.decode(candidate, "replace")
            except LookupError:
                continue
            if "時刻表" in decoded or "名古屋線" in decoded or "駅" in decoded:
                html = decoded
                break
        if not html:
            html = raw.decode("utf-8", "replace")
        return html, url


def parse_last_departure(html, station, direction_label):
    parser = TimetableParser()
    parser.feed(html)
    # Keep the event stream in document order so each minute belongs to the
    # immediately preceding hour label. Ignore menu controls and explanatory
    # legend values; a valid train entry must contain a destination/type label.
    hour = None
    candidates = []
    for kind, value in parser.events:
        if kind == "text":
            match = re.fullmatch(r"([0-2]?\d)\s*\|?", value)
            if match:
                possible = int(match.group(1))
                if 0 <= possible <= 29:
                    hour = possible
            continue
        if kind != "item":
            continue
        match = re.search(r"(?:^|\s)(\d{1,2})(?:\s*C)?\s*$", value)
        if not match or hour is None:
            continue
        minute = int(match.group(1))
        if minute >= 60:
            continue
        # A time label includes a destination or train class, not merely a
        # number. Exclude legend and accessibility-only labels.
        if not re.search(r"[ぁ-んァ-ヶ一-龠A-Za-z]", value):
            continue
        total = hour * 60 + minute
        # The official timetable's 0–3 hour rows belong to the following
        # service day; roll them forward before selecting the last train.
        if hour <= 3:
            total += 24 * 60
        candidates.append(total)
    if not candidates:
        raise RuntimeError(f"{station} {direction_label}: official departure entries not parsed")
    minutes = max(candidates)
    minutes %= 1440
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def main():
    result = {"revision": REVISION, "sourcePage": BASE, "stations": {}}
    for station, code in STATIONS:
        entry = {"line": "近鉄名古屋線"}
        for day_type in ("weekday", "holiday"):
            rows = []
            for direction, label in ((1, "近鉄名古屋方面"), (2, "伊勢中川方面")):
                html, url = fetch_page(code, direction, day_type)
                english_names = {
                    "近鉄名古屋": "Kintetsu-Nagoya",
                    "米野": "Komeno",
                    "黄金": "Kogane",
                    "烏森": "Karasumori",
                    "近鉄八田": "Kintetsu-Hatta",
                    "伏屋": "Fushiya",
                    "戸田": "Toda",
                    "近鉄蟹江": "Kintetsu-Kanie",
                    "富吉": "Tomiyoshi",
                    "佐古木": "Sakogi",
                    "近鉄弥富": "Kintetsu-Yatomi",
                }
                expected = english_names[station]
                if expected.lower() not in html.lower():
                    raise RuntimeError(f"公式ページの駅名照合に失敗: {station} ({expected}) {url}")
                time = parse_last_departure(html, station, label)
                rows.append({"direction": label, "time": time, "sourceUrl": url, "kind": "official-departure"})
                print(f"{station} {day_type} {label}: {time}")
            entry[day_type] = rows
        result["stations"][station] = entry
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(
        "/* Generated from Kintetsu official T5 station timetables, revision 2026-03-14. */\n"
        "window.TSUBAME_KINTETSU_GENERATED=" +
        json.dumps(result, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )
    print(f"Generated official Kintetsu timetable data: {len(result['stations'])}/{len(STATIONS)} stations")


if __name__ == "__main__":
    main()
