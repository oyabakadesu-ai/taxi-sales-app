#!/usr/bin/env python3
"""Build an inventory limited strictly to railway stations inside taxi service polygons."""
import json
import re
from pathlib import Path

SOURCE = Path("android/app/src/main/assets/www/station-data.js")
OUTPUT = Path("android/app/src/main/assets/www/area-railway-inventory.generated.js")


def build_inventory(stations):
    grouped = {}
    for station in stations:
        operator = str(station.get("operator") or "").strip()
        line = str(station.get("network") or station.get("line") or "").strip()
        name = str(station.get("name") or "").strip()
        # Defense in depth: never expose guideway-bus stops as railway stations.
        if not operator or not name or "ガイドウェイバス" in operator:
            continue
        grouped.setdefault(operator, {}).setdefault(line or "路線情報未登録", set()).add(name)
    if not grouped:
        raise RuntimeError("営業圏内の鉄道会社・路線を特定できません")
    operators = []
    for operator, lines in sorted(grouped.items()):
        entries = [{"name": line, "stationCount": len(names), "stations": sorted(names)}
                   for line, names in sorted(lines.items())]
        all_names = set()
        for names in lines.values():
            all_names.update(names)
        operators.append({"name": operator, "lineCount": len(entries),
                          "stationCount": len(all_names), "lines": entries})
    return {
        "scope": "つばめタクシー営業圏内の鉄道のみ（ガイドウェイバス除外）",
        "stationCount": len({str(s.get("name", "")).strip() for s in stations
                             if s.get("name") and "ガイドウェイバス" not in str(s.get("operator") or "")}),
        "operatorCount": len(operators),
        "lineCount": sum(x["lineCount"] for x in operators),
        "operators": operators,
    }


def main():
    source = SOURCE.read_text(encoding="utf-8")
    match = re.search(r"window\\.TSUBAME_STATION_DATA\\s*=\\s*(\\{.*\\})\\s*;", source, re.S)
    if not match:
        raise RuntimeError("station-data.js の駅データを読み取れません")
    data = json.loads(match.group(1))
    result = build_inventory(data.get("stations") or [])
    OUTPUT.write_text(
        "/* Generated only from the service-area-clipped railway station-data.js. */\\n"
        "window.TSUBAME_AREA_RAILWAY_INVENTORY=" +
        json.dumps(result, ensure_ascii=False, separators=(",", ":")) + ";\\n",
        encoding="utf-8",
    )
    print("営業圏内の鉄道対象:", result["operatorCount"], "社 /",
          result["lineCount"], "路線 /", result["stationCount"], "駅")
    for operator in result["operators"]:
        print("営業圏内:", operator["name"], operator["lineCount"], "路線",
              operator["stationCount"], "駅")

if __name__ == "__main__":
    main()
