#!/usr/bin/env python3
"""Build a bundled Japanese public-holiday date list from the Cabinet Office CSV."""
from __future__ import annotations
import argparse
import csv
import json
import urllib.request
from datetime import datetime
from pathlib import Path

SOURCE = "https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv"
USER_AGENT = "TsubameTaxiApp/1.0 (public holiday calendar; contact via repository)"

def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default="android/app/src/main/assets/www/japan-holidays.generated.js")
    args = parser.parse_args()
    request = urllib.request.Request(SOURCE, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=20) as response:
        if response.geturl() != SOURCE:
            raise RuntimeError("Unexpected holiday CSV redirect")
        raw = response.read(256 * 1024 + 1)
    if len(raw) > 256 * 1024:
        raise RuntimeError("Holiday CSV exceeded size limit")
    rows = csv.reader(raw.decode("cp932").splitlines())
    header = next(rows, [])
    if len(header) < 2 or "月日" not in header[0] or "名称" not in header[1]:
        raise RuntimeError(f"Unexpected Cabinet Office CSV header: {header!r}")
    dates = []
    for row in rows:
        if len(row) < 2 or not row[0].strip():
            continue
        parsed = datetime.strptime(row[0].strip(), "%Y/%m/%d").date()
        dates.append(parsed.isoformat())
    if len(dates) < 1000 or len(dates) != len(set(dates)):
        raise RuntimeError(f"Holiday CSV validation failed: {len(dates)} rows")
    dates.sort()
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(
        "/* Generated from Cabinet Office official holiday CSV; do not edit. */\\n"
        + "window.TSUBAME_JAPAN_HOLIDAY_DATES="
        + json.dumps(dates, ensure_ascii=False, separators=(",", ":"))
        + ";\\n",
        encoding="utf-8",
    )
    print(f"Generated {len(dates)} official holiday dates from {SOURCE}")

if __name__ == "__main__":
    main()
