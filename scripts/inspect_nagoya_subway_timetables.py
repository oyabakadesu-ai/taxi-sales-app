#!/usr/bin/env python3
"""Inspect Nagoya City official subway pocket-timetable ZIP resources."""
import io
import json
import urllib.request
import zipfile
from collections import Counter

import fitz
import openpyxl

RESOURCES = {
    "東山線": "46beb3f0-6707-46ee-9d9d-2b3bb2567965",
    "名城線": "e6fb0551-8fba-49fd-b0ef-c2dc5e2444e4",
    "名港線": "5e684b8c-81d4-4df3-b325-795325e0773c",
    "鶴舞線": "4b864d8c-4652-4133-b3d2-1445d0c12ca4",
    "桜通線": "874b00d8-ec39-4401-8cd2-0d1c535aa4c1",
    "上飯田線": "b0a77882-daae-45ee-b07a-8ed7d51f1bde",
}
API = "https://data.bodik.jp/api/3/action/resource_show?id="
UA = "Mozilla/5.0 (compatible; TsubameTaxiDailyReport/1.9.148)"


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=45) as response:
        return response.read()


def main():
    for line, resource_id in RESOURCES.items():
        print(f"\n=== {line} / {resource_id} ===")
        try:
            metadata = json.loads(fetch(API + resource_id).decode("utf-8"))
            if not metadata.get("success"):
                raise RuntimeError("CKAN resource_show returned success=false")
            resource = metadata["result"]
            url = resource["url"]
            print("resource last_modified:", resource.get("last_modified"))
            print("resource created:", resource.get("created"))
            print("download URL:", url)
            raw = fetch(url)
            print("ZIP bytes:", len(raw))
            with zipfile.ZipFile(io.BytesIO(raw), metadata_encoding='cp932') as archive:
                names = [n for n in archive.namelist() if not n.endswith("/")]
                extensions = Counter((n.rsplit(".", 1)[-1].lower() if "." in n else "(none)") for n in names)
                print("files:", len(names), "extensions:", dict(extensions))
                print("file samples:", names[:18])
                workbooks = [n for n in names if n.lower().endswith(".xlsx")]
                for name in workbooks[:2]:
                    data = archive.read(name)
                    try:
                        book = openpyxl.load_workbook(io.BytesIO(data), data_only=True, read_only=True)
                        print("XLSX:", name, "bytes:", len(data), "sheets:", book.sheetnames)
                        for sheet in book.worksheets[:2]:
                            print(" SHEET:", sheet.title, "dimensions:", sheet.max_row, "x", sheet.max_column)
                            for row_idx in range(1, sheet.max_row + 1):
                                row = [sheet.cell(row_idx, col).value for col in range(1, sheet.max_column + 1)]
                                row_text = "".join(str(v) for v in row if v is not None)
                                if any(marker in row_text for marker in ("平日", "土休日", "休日", "日曜")):
                                    print("  DAY MARKER:", row_idx, repr(row_text))
                            sample_rows = list(range(1, min(14, sheet.max_row) + 1)) + list(range(max(15, sheet.max_row - 8), sheet.max_row + 1))
                            for row_idx in sample_rows:
                                row = [sheet.cell(row_idx, col).value for col in range(1, sheet.max_column + 1)]
                                cells = [(openpyxl.utils.get_column_letter(i + 1), str(v)) for i, v in enumerate(row) if v is not None]
                                if cells:
                                    print("  ROW", row_idx, "CELLS:", repr(cells))
                    except Exception as exc:
                        print("XLSX inspect error:", name, repr(exc))
                pdfs = [n for n in names if n.lower().endswith(".pdf")]
                for name in pdfs[:4]:
                    data = archive.read(name)
                    try:
                        doc = fitz.open(stream=data, filetype="pdf")
                        sample = doc[0].get_text("text")[:500] if doc.page_count else ""
                        total_chars = sum(len(page.get_text("text")) for page in doc)
                        print("PDF:", name, "bytes:", len(data), "pages:", doc.page_count,
                              "text_chars:", total_chars, "sample:", repr(sample[:250]))
                    except Exception as exc:
                        print("PDF inspect error:", name, repr(exc))
        except Exception as exc:
            print("INSPECTION ERROR:", line, repr(exc))


if __name__ == "__main__":
    main()
