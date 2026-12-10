#!/usr/bin/env python3
"""Regression tests for railway-only station membership generation."""
import json
import re
import sys
import unittest
from pathlib import Path

from build_station_data import build_station_records, point_in_rings
from build_area_railway_inventory import build_inventory


AREA = {"name": "test", "rings": [[[136.0, 34.0], [138.0, 34.0],
                                      [138.0, 36.0], [136.0, 36.0],
                                      [136.0, 34.0]]]}

EXPECTED_MEMBERSHIPS = {
    ("須ヶ口", "名古屋鉄道", "津島線"),
    ("津島", "名古屋鉄道", "津島線"),
    ("神宮前", "名古屋鉄道", "常滑線"),
    ("大江", "名古屋鉄道", "常滑線"),
    ("金山", "名古屋市", "2号線名港線"),
    ("名古屋", "東海旅客鉄道", "中央線"),
}


def feature(name, operator, line, lon=137.0, lat=35.0):
    return {
        "attributes": {
            "N02_005": name,
            "N02_004": operator,
            "N02_003": line,
        },
        "geometry": {"x": lon, "y": lat},
    }


def load_assignment(path, variable):
    source = Path(path).read_text(encoding="utf-8")
    match = re.search(r"window\." + re.escape(variable) + r"\s*=\s*(\{.*\})\s*;", source, re.S)
    if not match:
        raise AssertionError(str(path) + " missing " + variable)
    return json.loads(match.group(1))


def verify_generated_assets():
    station_path = Path("android/app/src/main/assets/www/station-data.js")
    inventory_path = Path("android/app/src/main/assets/www/area-railway-inventory.generated.js")
    data = load_assignment(station_path, "TSUBAME_STATION_DATA")
    inventory = load_assignment(inventory_path, "TSUBAME_AREA_RAILWAY_INVENTORY")
    stations = data.get("stations") or []
    areas = data.get("areas") or []

    if any("ガイドウェイバス" in str(item.get("operator") or "") for item in stations):
        raise AssertionError("Guideway Bus records remain in station-data.js")
    if any("ガイドウェイバス" in str(op.get("name") or "") for op in inventory.get("operators", [])):
        raise AssertionError("Guideway Bus operator remains in railway inventory")
    if any("ガイドウェイバス" in str(line.get("name") or "")
           for op in inventory.get("operators", []) for line in op.get("lines", [])):
        raise AssertionError("Guideway Bus line remains in railway inventory")

    for station in stations:
        if not any(point_in_rings(float(station["lon"]), float(station["lat"]), area["rings"])
                   for area in areas):
            raise AssertionError("Station outside service area: " + str(station.get("name")))

    station_memberships = {
        (str(item.get("name") or "").strip(),
         str(item.get("operator") or "").strip(),
         str(item.get("network") or item.get("line") or "").strip())
        for item in stations
    }
    missing = EXPECTED_MEMBERSHIPS - station_memberships
    if missing:
        raise AssertionError("Missing station-data line memberships: " + repr(sorted(missing)))

    inventory_memberships = set()
    for operator in inventory.get("operators") or []:
        for line in operator.get("lines") or []:
            for name in line.get("stations") or []:
                inventory_memberships.add((str(name).strip(), str(operator.get("name")).strip(),
                                           str(line.get("name")).strip()))
    missing_inventory = EXPECTED_MEMBERSHIPS - inventory_memberships
    if missing_inventory:
        raise AssertionError("Missing railway inventory memberships: " + repr(sorted(missing_inventory)))

    expected_station_count = len({str(item.get("name") or "").strip() for item in stations})
    if inventory.get("stationCount") != expected_station_count:
        raise AssertionError("Inventory distinct station count does not match station data")
    print("Generated station assets verified:", len(stations), "line records /",
          expected_station_count, "distinct railway stations; six shared-line memberships present; "
          "guideway bus absent; all stations inside service-area polygons.")


class RailwayStationMembershipTests(unittest.TestCase):
    def test_shared_stations_keep_each_line_membership(self):
        features = [
            feature(name, operator, line)
            for name, operator, line in sorted(EXPECTED_MEMBERSHIPS)
        ]
        features.extend([
            feature("須ヶ口", "名古屋鉄道", "名古屋本線"),
            feature("津島", "名古屋鉄道", "尾西線"),
            feature("神宮前", "名古屋鉄道", "名古屋本線"),
            feature("大江", "名古屋鉄道", "築港線"),
            feature("金山", "名古屋市", "4号線名城線"),
            feature("名古屋", "東海旅客鉄道", "東海道線"),
            feature("須ヶ口", "名古屋鉄道", "津島線"),
        ])
        records = build_station_records(features, [AREA])
        memberships = {(item["name"], item["operator"], item["network"]) for item in records}
        self.assertTrue(EXPECTED_MEMBERSHIPS.issubset(memberships))
        self.assertEqual(len(records), 12)

    def test_guideway_bus_is_excluded_from_station_data_and_inventory(self):
        records = build_station_records([
            feature("大曽根", "名古屋市", "名城線"),
            feature("小幡緑地", "名古屋ガイドウェイバス", "ガイドウェイバス志段味線"),
        ], [AREA])
        self.assertEqual(len(records), 1)
        inventory = build_inventory([
            {"name": "大曽根", "operator": "名古屋市", "network": "名城線"},
            {"name": "小幡緑地", "operator": "名古屋ガイドウェイバス",
             "network": "ガイドウェイバス志段味線"},
        ])
        self.assertEqual({item["name"] for item in inventory["operators"]}, {"名古屋市"})
        self.assertEqual(inventory["stationCount"], 1)

    def test_outside_service_area_station_is_excluded(self):
        outside = feature("範囲外駅", "名古屋鉄道", "名古屋本線", lon=139.0, lat=36.0)
        self.assertEqual(build_station_records([outside], [AREA]), [])


if __name__ == "__main__":
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(RailwayStationMembershipTests)
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    if not result.wasSuccessful():
        raise SystemExit(1)
    if "--verify-generated" in sys.argv:
        verify_generated_assets()
