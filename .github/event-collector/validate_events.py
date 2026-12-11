#!/usr/bin/env python3
"""Validate generated monthly event JSON before it is committed for delivery."""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

REQUIRED = ("dateKey", "title", "venue", "url", "category", "open", "start", "end")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--directory", default="events")
    args = parser.parse_args()
    root = Path(args.directory)
    index = root / "index.json"
    if not index.is_file():
        raise SystemExit("events/index.json is missing")
    index_data = json.loads(index.read_text(encoding="utf-8"))
    months = index_data.get("months")
    if not isinstance(months, list) or not months:
        raise SystemExit("events/index.json must contain a non-empty months array")
    seen_months: set[str] = set()
    for month in months:
        if not isinstance(month, str) or not re.fullmatch(r"20\d{2}-(0[1-9]|1[0-2])", month):
            raise SystemExit(f"Invalid month key: {month!r}")
        if month in seen_months:
            raise SystemExit(f"Duplicate month key: {month}")
        seen_months.add(month)
        path = root / month[:4] / month[5:7] / "index.json"
        if not path.is_file():
            raise SystemExit(f"Monthly file listed in index is missing: {path}")
        data = json.loads(path.read_text(encoding="utf-8"))
        if data.get("month") != month or not isinstance(data.get("events"), list):
            raise SystemExit(f"Invalid monthly payload metadata: {path}")
        seen: set[str] = set()
        for number, event in enumerate(data["events"], 1):
            missing = [field for field in REQUIRED if field not in event]
            if missing:
                raise SystemExit(f"{path}: event #{number} missing fields: {', '.join(missing)}")
            if not re.fullmatch(r"20\d{2}-\d{2}-\d{2}", str(event["dateKey"])):
                raise SystemExit(f"{path}: event #{number} has invalid dateKey")
            if not str(event["dateKey"]).startswith(month):
                raise SystemExit(f"{path}: event #{number} is outside its month")
            if not str(event["title"]).strip() or not str(event["venue"]).strip():
                raise SystemExit(f"{path}: event #{number} has empty title or venue")
            if not str(event["url"]).startswith("https://"):
                raise SystemExit(f"{path}: event #{number} URL must use HTTPS")
            key = str(event.get("id") or f"{event['dateKey']}|{event['venue']}|{event['title']}")
            if key in seen:
                raise SystemExit(f"{path}: duplicate event: {key}")
            seen.add(key)
    print(f"Validated {len(seen_months)} month(s) of event data.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
