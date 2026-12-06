#!/usr/bin/env python3
"""Inspect Nagoya City official subway timetable ZIP resources concurrently."""
import io
import json
import urllib.request
import zipfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed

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

def fetch(url, timeout):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return response.read()

def inspect(line, resource_id):
    output = [f"\n=== {line} / {resource_id} ==="]
    try:
        metadata = json.loads(fetch(API + resource_id, 15).decode("utf-8"))
        if not metadata.get("success"):
            raise RuntimeError("CKAN resource_show returned success=false")
        resource = metadata["result"]
        output.append("resource last_modified: " + str(resource.get("last_modified")))
        output.append("resource created: " + str(resource.get("created")))
        raw = fetch(resource["url"], 25)
        output.append("ZIP bytes: " + str(len(raw)))
        with zipfile.ZipFile(io.BytesIO(raw), metadata_encoding="cp932") as archive:
            names = [n for n in archive.namelist() if not n.endswith("/")]
            extensions = Counter((n.rsplit(".", 1)[-1].lower() if "." in n else "(none)") for n in names)
            output.append("files: " + str(len(names)) + " extensions: " + repr(dict(extensions)))
            output.append("file samples: " + repr(names[:24]))
            # Inspect every station workbook, not just the first two examples.
            for name in [n for n in names if n.lower().endswith(".xlsx")]:
                book = openpyxl.load_workbook(io.BytesIO(archive.read(name)), data_only=True, read_only=False)
                station_code = name.rsplit("/", 1)[-1].split("_")[-1].replace(".xlsx", "")
                for sheet in book.worksheets:
                    rows = list(sheet.iter_rows(values_only=True))
                    for day_name, hour_col, minute_cols in (
                        ("weekday", 2, list(range(4, 47, 3))),
                        ("holiday", 50, list(range(52, 95, 3))),
                    ):
                        candidates = []
                        current_hour = None
                        for row in rows:
                            hour_value = row[hour_col - 1] if len(row) >= hour_col else None
                            if hour_value is not None:
                                try:
                                    parsed_hour = int(str(hour_value).strip())
                                    if 0 <= parsed_hour <= 29:
                                        current_hour = parsed_hour
                                except (TypeError, ValueError):
                                    pass
                            if current_hour is None:
                                continue
                            for col in minute_cols:
                                if col >= len(row):
                                    continue
                                value = row[col]
                                try:
                                    minute = int(str(value).strip())
                                except (TypeError, ValueError):
                                    continue
                                if 0 <= minute <= 59:
                                    candidates.append((current_hour * 60 + minute, current_hour, minute))
                        if candidates:
                            last = max(candidates, key=lambda item: item[0])
                            output.append(
                                "LAST_DEPARTURE_CANDIDATE: " + station_code + " / " +
                                sheet.title + " / " + day_name + " / " +
                                f"{last[1]:02d}:{last[2]:02d} / source_file=" + name
                            )
                        else:
                            output.append("NO_TIMES: " + station_code + " / " + sheet.title + " / " + day_name)
                book = openpyxl.load_workbook(io.BytesIO(archive.read(name)), data_only=True, read_only=False)
                output.append("XLSX: " + name + " sheets: " + repr(book.sheetnames))
                for sheet in book.worksheets[:2]:
                    output.append(" SHEET: " + sheet.title + " dimensions: " + str(sheet.max_row) + "x" + str(sheet.max_column))
                    rows = list(sheet.iter_rows(values_only=True))
                    for row_idx, row in enumerate(rows, 1):
                        row_text = "".join(str(v) for v in row if v is not None)
                        if any(marker in row_text for marker in ("平日", "土休日", "休日", "日曜")):
                            output.append("  DAY MARKER: " + str(row_idx) + " " + repr(row_text))
                    output.append("  MERGED: " + repr([str(x) for x in list(sheet.merged_cells.ranges)[:30]]))
                    sample_rows = list(range(1, min(14, len(rows)) + 1)) + list(range(max(15, len(rows) - 16), len(rows) + 1))
                    for row_idx in sample_rows:
                        row = rows[row_idx - 1]
                        cells = [(openpyxl.utils.get_column_letter(i + 1), str(v)) for i, v in enumerate(row) if v is not None]
                        if cells:
                            output.append("  ROW " + str(row_idx) + " CELLS: " + repr(cells))
            for name in [n for n in names if n.lower().endswith(".pdf")][:5]:
                doc = fitz.open(stream=archive.read(name), filetype="pdf")
                text = "\n".join(page.get_text("text") for page in doc)
                output.append("PDF: " + name + " pages: " + str(doc.page_count) + " text_chars: " + str(len(text)))
                output.append(" PDF_SAMPLE: " + repr(text[:650]))
    except Exception as exc:
        output.append("INSPECTION ERROR: " + repr(exc))
    return "\n".join(output)

def main():
    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = {pool.submit(inspect, line, rid): line for line, rid in RESOURCES.items()}
        for future in as_completed(futures):
            print(future.result(), flush=True)

if __name__ == "__main__":
    main()
