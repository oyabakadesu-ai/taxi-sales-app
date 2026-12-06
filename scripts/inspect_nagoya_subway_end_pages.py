#!/usr/bin/env python3
"""Inspect official Nagoya City subway last-train HTML tables for parser design."""
import urllib.request
from html.parser import HTMLParser

PAGES = {
    "東山線": "https://www.kotsu.city.nagoya.jp/rp/subway/TRP0000188.htm",
    "名城線・名港線": "https://www.kotsu.city.nagoya.jp/rp/subway/TRP0000189.htm",
    "鶴舞線": "https://www.kotsu.city.nagoya.jp/jp/trp_redirect.html?trp=trp0000190",
    "桜通線": "https://map.kotsu.city.nagoya.jp/rp/subway/TRP0000191.htm",
    "上飯田線": "https://www.kotsu.city.nagoya.jp/rp/subway/TRP0000192.htm",
}
UA = "Mozilla/5.0 (compatible; TsubameTaxiDailyReport/1.9.148)"

class Tables(HTMLParser):
    def __init__(self):
        super().__init__()
        self.depth = 0
        self.tables = []
        self.rows = []
        self.row = None
        self.cell = None
    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag == "table":
            if self.depth == 0:
                self.rows = []
            self.depth += 1
        elif self.depth == 1 and tag == "tr":
            self.row = []
        elif self.depth == 1 and tag in ("td", "th"):
            self.cell = []
    def handle_data(self, data):
        if self.depth == 1 and self.cell is not None:
            value = " ".join(data.split())
            if value:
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
                self.tables.append(self.rows)

def main():
    for line, url in PAGES.items():
        print("\n=== " + line + " ===")
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=35) as response:
            html = response.read().decode("utf-8", "replace")
        parser = Tables()
        parser.feed(html)
        print("HTML bytes:", len(html.encode("utf-8")), "tables:", len(parser.tables))
        if not parser.tables:
            print("NO TABLE HTML SAMPLE:", repr(html[:500]))
        for i, rows in enumerate(parser.tables):
            print("TABLE", i, "rows", len(rows))
            for row in rows[:35]:
                print(" | ".join(row))
            if len(rows) > 35:
                print("... rows omitted:", len(rows)-35)

if __name__ == "__main__":
    main()
