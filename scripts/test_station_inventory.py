#!/usr/bin/env python3
"""Regression tests for railway-only station membership generation."""
import unittest

from build_station_data import build_station_records
from build_area_railway_inventory import build_inventory


AREA = {"name": "test", "rings": [[[136.0, 34.0], [138.0, 34.0],
                                      [138.0, 36.0], [136.0, 36.0],
                                      [136.0, 34.0]]]}


def feature(name, operator, line, lon=137.0, lat=35.0):
    return {
        "attributes": {
            "N02_005": name,
            "N02_004": operator,
            "N02_003": line,
        },
        "geometry": {"x": lon, "y": lat},
    }


class RailwayStationMembershipTests(unittest.TestCase):
    def test_shared_stations_keep_each_line_membership(self):
        expected = {
            ("須ケ口", "名古屋鉄道", "津島線"),
            ("津島", "名古屋鉄道", "津島線"),
            ("神宮前", "名古屋鉄道", "常滑線"),
            ("大江", "名古屋鉄道", "常滑線"),
            ("金山", "名古屋市", "2号線名港線"),
            ("名古屋", "東海旅客鉄道", "中央線"),
        }
        features = [
            feature(name, operator, line)
            for name, operator, line in sorted(expected)
        ]
        # Same physical station on another line must survive as a second record.
        features.extend([
            feature("須ケ口", "名古屋鉄道", "名古屋本線"),
            feature("津島", "名古屋鉄道", "尾西線"),
            feature("神宮前", "名古屋鉄道", "名古屋本線"),
            feature("大江", "名古屋鉄道", "築港線"),
            feature("金山", "名古屋市", "2号線名城線"),
            feature("名古屋", "東海旅客鉄道", "東海道線"),
            # Exact duplicate of one GIS row must still be deduplicated.
            feature("須ケ口", "名古屋鉄道", "津島線"),
        ])
        records = build_station_records(features, [AREA])
        memberships = {
            (item["name"], item["operator"], item["network"])
            for item in records
        }
        self.assertTrue(expected.issubset(memberships))
        self.assertEqual(len(records), 12)

    def test_guideway_bus_is_excluded_from_station_data_and_inventory(self):
        records = build_station_records([
            feature("大曽根", "名古屋市", "名城線"),
            feature("小幡緑地", "名古屋ガイドウェイバス", "ガイドウェイバス志段味線"),
        ], [AREA])
        self.assertEqual(len(records), 1)
        self.assertNotIn("ガイドウェイバス", records[0]["operator"])

        inventory = build_inventory([
            {"name": "大曽根", "operator": "名古屋市", "network": "名城線"},
            {"name": "小幡緑地", "operator": "名古屋ガイドウェイバス",
             "network": "ガイドウェイバス志段味線"},
        ])
        operator_names = {item["name"] for item in inventory["operators"]}
        self.assertEqual(operator_names, {"名古屋市"})
        self.assertEqual(inventory["stationCount"], 1)
        self.assertNotIn("ガイドウェイバス", " ".join(operator_names))

    def test_outside_service_area_station_is_excluded(self):
        outside = feature("範囲外駅", "名古屋鉄道", "名古屋本線", lon=139.0, lat=36.0)
        self.assertEqual(build_station_records([outside], [AREA]), [])


if __name__ == "__main__":
    unittest.main()
