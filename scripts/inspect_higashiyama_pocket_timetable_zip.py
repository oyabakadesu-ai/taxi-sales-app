#!/usr/bin/env python3
"""Inspect the official Higashiyama timetable Excel workbooks in memory."""
from __future__ import annotations

import io
import json
from pathlib import Path
import urllib.request
import zipfile

import openpyxl

URL = (
    "https://data.bodik.jp/dataset/"
    "e4b42f45-e415-4a48-9ff3-20faeb7c3400/resource/"
    "46beb3f0-6707-46ee-9d9d-2b3bb2567965/download/"
    "20250329_subway-timetable-higashiyamaline_.zip"
)
MAX_ARCHIVE_BYTES = 5 * 1024 * 1024
MAX_UNCOMPRESSED_BYTES = 25 * 1024 * 1024
MAX_MEMBERS = 100
REPORT = Path("higashiyama-workbooks-inspection.json")


def main() -> None:
    request = urllib.request.Request(
        URL,
        headers={"User-Agent": "Mozilla/5.0 (compatible; TsubameTaxiDailyReport/1.9)"},
    )
    with urllib.request.urlopen(request, timeout=45) as response:
        final_url = response.geturl()
        if not final_url.startswith("https://data.bodik.jp/"):
            raise RuntimeError("ZIP download redirected outside the official BODIK host")
        archive = response.read(MAX_ARCHIVE_BYTES + 1)

    if len(archive) > MAX_ARCHIVE_BYTES:
        raise RuntimeError("Official ZIP exceeds the 5 MB safety limit")
    if not archive.startswith(b"PK"):
        raise RuntimeError("Official resource did not return a ZIP archive")

    with zipfile.ZipFile(io.BytesIO(archive)) as bundle:
        members = [item for item in bundle.infolist() if not item.is_dir()]
        if len(members) > MAX_MEMBERS:
            raise RuntimeError(f"ZIP contains too many members: {len(members)}")
        total_size = sum(item.file_size for item in members)
        if total_size > MAX_UNCOMPRESSED_BYTES:
            raise RuntimeError(f"ZIP expands beyond safety limit: {total_size} bytes")

        workbooks = [item for item in members if item.filename.lower().endswith(".xlsx")]
        print(f"Official resource: {final_url}")
        print(f"Archive bytes: {len(archive)}")
        print(f"Members: {len(members)} / Excel workbooks: {len(workbooks)}")
        print(f"Uncompressed bytes: {total_size}")

        if len(workbooks) != 22:
            raise RuntimeError(f"Expected 22 station workbooks, found {len(workbooks)}")

        report = {"sourceUrl": final_url, "archiveBytes": len(archive), "workbookCount": len(workbooks), "workbooks": []}
        for item in workbooks:
            try:
                workbook = openpyxl.load_workbook(
                    io.BytesIO(bundle.read(item)), read_only=True, data_only=True
                )
                print("\\nWORKBOOK:", item.filename, "| sheets:", workbook.sheetnames)
                workbook_data = {"file": item.filename, "sheets": []}
                for sheet in workbook.worksheets:
                    print(
                        "SHEET:", sheet.title,
                        "| rows:", sheet.max_row,
                        "| columns:", sheet.max_column,
                    )
                    rows = []
                    for row in sheet.iter_rows(values_only=True):
                        values = list(row)
                        if any(value is not None for value in values):
                            rows.append(values)
                    workbook_data["sheets"].append({"name": sheet.title, "maxRow": sheet.max_row, "maxColumn": sheet.max_column, "rows": rows})
                    for values in rows[:18]:
                        print("ROW:", repr([value for value in values if value is not None][:14]))
                report["workbooks"].append(workbook_data)
                workbook.close()
            except Exception as exc:
                raise RuntimeError(
                    f"Could not inspect Excel workbook {item.filename}: {exc}"
                ) from exc
        REPORT.write_text(json.dumps(report, ensure_ascii=False, default=str), encoding="utf-8")
        print(f"Full workbook inspection written to {REPORT}")


if __name__ == "__main__":
    main()
