#!/usr/bin/env python3
"""Fetch and preserve every station/direction row from Nagoya City official subway end-time pages.

This stage preserves official rows exactly. Downstream display distinguishes
official departures from explicit arrival cells marked 着; no arrival estimates
are calculated from neighboring stations.
"""
import json
import re
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

PAGES = {
    "東山線": "https://www.kotsu.city.nagoya.jp/rp/subway/TRP0000188.htm",
    "名城線・名港線": "https://www.kotsu.city.nagoya.jp/rp/subway/TRP0000189.htm",
    "鶴舞線": "https://www.kotsu.city.nagoya.jp/rp/subway/TRP0000190.htm",
    "桜通線": "https://map.kotsu.city.nagoya.jp/rp/subway/TRP0000191.htm",
    "上飯田線": "https://www.kotsu.city.nagoya.jp/rp/subway/TRP0000192.htm",
}
OUT = Path("android/app/src/main/assets/www/nagoya-subway-end-data.generated.js")
UA = "Mozilla/5.0 (compatible; TsubameTaxiDailyReport/1.9.150)"


class OfficialTables(HTMLParser):
    def __init__(self):
        super().__init__()
        self.depth = 0
        self.tables = []
        self.rows = []
        self.row = None
        self.cell = None
        self.headings = {}
        self.heading_tag = None
        self.heading_buffer = []
        self.page_text = []

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag in ("h1", "h2", "h3", "h4"):
            self.heading_tag = tag
            self.heading_buffer = []
        if tag == "table":
            if self.depth == 0:
                self.rows = []
            self.depth += 1
        elif self.depth == 1 and tag == "tr":
            self.row = []
        elif self.depth == 1 and tag in ("td", "th"):
            self.cell = []

    def handle_data(self, data):
        value = " ".join(data.split())
        if not value:
            return
        self.page_text.append(value)
        if self.heading_tag:
            self.heading_buffer.append(value)
        if self.depth == 1 and self.cell is not None:
            self.cell.append(value)

    def handle_endtag(self, tag):
        tag = tag.lower()
        if self.depth == 1 and tag in ("td", "th") and self.cell is not None:
            self.row.append(" ".join(self.cell).strip())
            self.cell = None
        elif self.depth == 1 and tag == "tr" and self.row is not None:
            if self.row:
                self.rows.append(self.row)
            self.row = None
        elif tag == "table" and self.depth:
            self.depth -= 1
            if self.depth == 0:
                if self.rows:
                    context = " / ".join(self.headings[k] for k in ("h1", "h2", "h3", "h4") if k in self.headings)
                    self.tables.append({"context": context, "rows": self.rows})
        if self.heading_tag == tag:
            self.headings[tag] = " ".join(self.heading_buffer).strip()
            for deeper in ("h4", "h3", "h2", "h1"):
                if deeper == tag:
                    break
                self.headings.pop(deeper, None)
            self.heading_tag = None
            self.heading_buffer = []


def fetch_page(line, url):
    request = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(request, timeout=45) as response:
        html = response.read().decode("utf-8", "replace")
    parser = OfficialTables()
    parser.feed(html)
    text = " ".join(parser.page_text)
    if "終発" not in text:
        raise RuntimeError(line + ": official page does not contain 終発 marker")
    if not parser.tables:
        raise RuntimeError(line + ": no HTML tables found")
    end_tables = [table for table in parser.tables if "終発" in table.get("context", "")]
    if line == "鶴舞線":
        # Official through-service final times are paragraph content, not HTML tables.
        end_tables.extend(extract_tsurumai_through_services(parser))
    if len(end_tables) < 2:
        raise RuntimeError(line + ": official end-of-service tables were not identified from headings")
    rows = sum(len(t["rows"]) for t in end_tables)
    if rows < 2:
        raise RuntimeError(line + ": official end-of-service table rows are incomplete")
    return {
        "line": line,
        "sourceUrl": url,
        "retrievedAtBuild": True,
        "tables": parser.tables,
        "endTables": end_tables,
        "tableCount": len(parser.tables),
        "endTableCount": len(end_tables),
        "rowCount": rows,
    }


def extract_tsurumai_through_services(parser):
    """Capture official through-service final-train notices outside HTML tables."""
    if not any("上小田井駅から豊田市方面行き始発・終発時刻" in x for x in parser.page_text):
        return []
    text = parser.page_text
    specifications = (
        ("上小田井駅から豊田市方面行き始発・終発時刻", "豊田市"),
        ("赤池駅から犬山方面行き始発・終発時刻", "犬山"),
    )
    result = []
    for heading, destination in specifications:
        try:
            start = next(i for i, value in enumerate(text) if heading in value)
        except StopIteration:
            raise RuntimeError("鶴舞線: official through-service heading missing: " + heading)
        end = len(text)
        for i in range(start + 1, len(text)):
            if any(next_heading in text[i] for next_heading, _ in specifications if next_heading != heading):
                end = i
                break
            if "鶴舞線運転間隔" in text[i]:
                end = i
                break
        section = text[start:end]
        final_value = ""
        for i, value in enumerate(section):
            stripped = value.strip()
            if not (stripped == "終発" or re.match(r"^終発(?:\\s|[|:：])", stripped)):
                continue
            inline = re.sub(r"^終発", "", stripped, count=1).strip(" :：|　")
            if re.search(r"\\d{1,2}\\s*時\\s*\\d{1,2}\\s*分", inline):
                final_value = inline
                break
            final_value = next((item.strip() for item in section[i + 1:]
                                if re.search(r"\\d{1,2}\\s*時\\s*\\d{1,2}\\s*分", item)), "")
            if final_value:
                break
        if not final_value:
            raise RuntimeError("鶴舞線: final time missing under " + heading)
        result.append({
            "context": "鶴舞線 / " + heading + " / 終発",
            "rows": [["始発", ""], ["終発", final_value]],
        })
    return result

def main():
    result = {}
    for line, url in PAGES.items():
        data = fetch_page(line, url)
        result[line] = data
        print("公式地下鉄終発データ:", line, "tables=", data["tableCount"], "rows=", data["rowCount"])
    payload = {
        "scope": "名古屋市営地下鉄6路線の公式終発表（営業圏内駅への反映前データ）",
        "sourceNote": "公式表の中間駅の時刻は発車時刻。到着時刻として直接表示しない。",
        "lines": result,
    }
    OUT.write_text(
        "/* Generated from Nagoya City Transportation Bureau official last-train tables. */\n"
        "window.TSUBAME_NAGOYA_SUBWAY_END_DATA=" +
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )
    print("公式地下鉄終発表の全行を保存:", sum(x["rowCount"] for x in result.values()), "行")


if __name__ == "__main__":
    main()
