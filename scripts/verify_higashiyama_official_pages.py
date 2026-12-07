#!/usr/bin/env python3
"""Verify official Higashiyama timetable pages for stations already clipped to the taxi service area.

This is a source-coverage probe only. It does not bundle timetables or create a second
station inventory. Station names come from area-subway-stations.generated.js; official
H-codes are resolved from Nagoya City Transportation Bureau's route page.
"""
import json
import re
import sys
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

INVENTORY = Path("android/app/src/main/assets/www/area-subway-stations.generated.js")
SOURCE_ROOT = "https://www.kotsu.city.nagoya.jp"
ROUTE_PAGE = SOURCE_ROOT + "/rp/SUBWAY/"
TIMETABLE_PAGE = SOURCE_ROOT + "/rp/SUBWAY/timetable_dtl.html"
UA = "Mozilla/5.0 (compatible; TsubameTaxiDailyReport/1.9.150)"
MAX_BYTES = 2_000_000


class PageText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.table_rows = 0
        self.table_count = 0
        self._in_table = 0

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag == "table":
            self.table_count += 1
            self._in_table += 1
        elif tag == "tr" and self._in_table:
            self.table_rows += 1

    def handle_endtag(self, tag):
        if tag.lower() == "table" and self._in_table:
            self._in_table -= 1

    def handle_data(self, data):
        value = " ".join(data.split())
        if value:
            self.parts.append(value)

    @property
    def text(self):
        return " ".join(self.parts)


def fetch(url):
    req = urllib.request.Request(url, headers={
        "User-Agent": UA,
        "Accept": "text/html,application/xhtml+xml",
    })
    with urllib.request.urlopen(req, timeout=25) as response:
        if response.status < 200 or response.status >= 300:
            raise RuntimeError("HTTP " + str(response.status) + ": " + url)
        raw = response.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise RuntimeError("official page exceeds size limit: " + url)
        charset = response.headers.get_content_charset() or "utf-8"
    return raw.decode(charset, "replace")


def load_inventory():
    source = INVENTORY.read_text(encoding="utf-8")
    prefix = "window.TSUBAME_AREA_SUBWAY_STATIONS="
    start = source.find(prefix)
    if start < 0:
        raise RuntimeError("営業圏内地下鉄駅アセットが見つかりません")
    raw = source[start + len(prefix):].split(";", 1)[0]
    data = json.loads(raw)
    stations = data.get("lines", {}).get("東山線") or []
    if not stations:
        raise RuntimeError("既存の営業圏内駅データに東山線がありません")
    return stations


def resolve_official_codes(route_html, target_names):
    parser = PageText()
    parser.feed(route_html)
    text = parser.text
    # The official route page renders each station as e.g. "H 01 高畑".
    pairs = re.findall(r"\\bH\\s*0?(\\d{1,2})\\s+([^\\s]+)", text)
    resolved = {}
    for number, name in pairs:
        if name in target_names:
            code = "H" + str(int(number)).zfill(2)
            if name in resolved and resolved[name] != code:
                raise RuntimeError("公式駅コードが重複しています: " + name)
            resolved[name] = code
    missing = sorted(target_names - set(resolved))
    if missing:
        raise RuntimeError("公式路線一覧から駅コードを解決できません: " + "、".join(missing))
    return resolved


def verify_timetable_page(code, direction):
    query = urllib.parse.urlencode({"code": code, "direction": str(direction)})
    url = TIMETABLE_PAGE + "?" + query
    html = fetch(url)
    parser = PageText()
    parser.feed(html)
    text = parser.text
    required = ("平日", "土曜・日曜・休日", "通常ダイヤ")
    missing = [marker for marker in required if marker not in text]
    if missing:
        raise RuntimeError(code + " direction=" + str(direction) +
                           " official page lacks markers: " + ", ".join(missing))
    if parser.table_count < 2 or parser.table_rows < 20:
        raise RuntimeError(code + " direction=" + str(direction) +
                           " timetable tables look incomplete (tables=" +
                           str(parser.table_count) + ", rows=" + str(parser.table_rows) + ")")
    return {
        "code": code,
        "direction": direction,
        "url": url,
        "tableCount": parser.table_count,
        "tableRows": parser.table_rows,
        "hasNewYearSchedule": "正月ダイヤ" in text,
        "hasAllNightSchedule": "終夜ダイヤ" in text,
        "hasExtensionTab": "終電延長ダイヤ" in text,
        "extensionSuspensionNotice": "終電延長を行いません" in text,
    }


def main():
    stations = load_inventory()
    names = {str(item.get("name") or "").strip() for item in stations}
    names.discard("")
    route_html = fetch(ROUTE_PAGE)
    codes = resolve_official_codes(route_html, names)
    report = []
    for station in stations:
        name = str(station.get("name") or "").strip()
        code = codes[name]
        directions = [verify_timetable_page(code, direction) for direction in (0, 1)]
        report.append({"station": name, "code": code, "directions": directions})
        print("東山線公式時刻表確認:", name, code,
              "direction0/1 OK",
              "tables", sum(x["tableCount"] for x in directions),
              "rows", sum(x["tableRows"] for x in directions))
    print("東山線公式ページ確認完了:", len(report), "営業圏内駅 /",
          sum(len(x["directions"]) for x in report), "方面ページ")
    print("注意: この確認はページ到達性・ダイヤ区分の存在確認です。全列車の抽出・時刻選択・終電判定の完成を意味しません。")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("東山線公式時刻表の確認失敗:", exc, file=sys.stderr)
        raise
