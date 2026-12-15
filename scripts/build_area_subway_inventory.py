#!/usr/bin/env python3
"""Report only Nagoya subway stations that survive the taxi service-area polygon clip."""
import json
from pathlib import Path

STATIONS = Path("android/app/src/main/assets/www/station-data.js")
INVENTORY = Path("android/app/src/main/assets/www/area-railway-inventory.generated.js")
OUT = Path("android/app/src/main/assets/www/area-subway-stations.generated.js")

LINES = ("東山線", "名城線", "名港線", "鶴舞線", "桜通線", "上飯田線")
OPERATOR_MARKERS = ("名古屋市交通局", "名古屋市営地下鉄", "名古屋市地下鉄", "名古屋市")


def load_assignment(path, name):
    source = path.read_text(encoding="utf-8")
    prefix = "window." + name + "="
    start = source.find(prefix)
    if start < 0:
        raise RuntimeError(str(path) + " に " + name + " がありません")
    raw = source[start + len(prefix):].split(";", 1)[0]
    return json.loads(raw)


def main():
    station_data = load_assignment(STATIONS, "TSUBAME_STATION_DATA")
    inventory = load_assignment(INVENTORY, "TSUBAME_AREA_RAILWAY_INVENTORY")
    clipped = station_data.get("stations") or []
    # Cross-check GIS station records against the already service-area-clipped
    # railway inventory. Both sources must agree on operator, line, and station.
    inventory_names = set()
    for operator_entry in inventory.get("operators") or []:
        operator_name = str(operator_entry.get("name") or "")
        if not any(marker in operator_name for marker in OPERATOR_MARKERS):
            continue
        for line_entry in operator_entry.get("lines") or []:
            line_name = str(line_entry.get("name") or "")
            for station_name in line_entry.get("stations") or []:
                inventory_names.add((line_name, str(station_name).strip()))

    result = {}
    for line in LINES:
        matches = []
        for station in clipped:
            operator = str(station.get("operator") or "")
            network = str(station.get("network") or station.get("line") or "")
            name = str(station.get("name") or "").strip()
            if not any(x in operator for x in OPERATOR_MARKERS):
                continue
            if line not in network or not any(line in inventory_line and station_name == name for inventory_line, station_name in inventory_names):
                continue
            matches.append({
                "name": name,
                "operator": operator,
                "network": network,
                "lat": station.get("lat"),
                "lon": station.get("lon"),
            })
        # Deduplicate station names but retain separate interchange/operator records only once.
        unique = {}
        for item in matches:
            if item["name"]:
                unique[item["name"]] = item
        result[line] = sorted(unique.values(), key=lambda x: x["name"])
    total = sum(len(v) for v in result.values())
    if total == 0:
        # Fail closed: never publish a guessed list if source GIS attributes differ.
        raise RuntimeError("営業圏内に含まれる地下鉄駅を特定できません。属性を確認するまで生成を停止します")
    payload = {
        "scope": "つばめタクシー営業圏内のみ",
        "source": "station-data.js の営業圏ポリゴン内駅データ",
        "lines": result,
        "stationCountByLine": {k: len(v) for k, v in result.items()},
        "stationRecordCount": total,
    }
    OUT.write_text("/* Strict service-area-only subway station inventory. */\nwindow.TSUBAME_AREA_SUBWAY_STATIONS=" +
                   json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    print("営業圏内の地下鉄駅:", total, "駅レコード")
    for line, stations in result.items():
        print("営業圏内地下鉄:", line, len(stations), "駅 /", "、".join(x["name"] for x in stations))
    print("他社・営業圏外の駅はこのデータに含めません")


if __name__ == "__main__":
    main()
