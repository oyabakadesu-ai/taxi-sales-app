import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import build_station_data as builder


def polygon_feature(name, ring=None):
    return {
        "attributes": {"KEN": "愛知県", "SEIREI": name if name == "名古屋市" else "", "SIKUCHOSON": name},
        "geometry": {"rings": ring or [[[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]]]},
    }


def station(name, line="路線A", operator="事業者", lon=0.0, lat=0.0):
    return {
        "attributes": {"N02_005": name, "N02_004": operator, "N02_003": line},
        "geometry": {"x": lon, "y": lat},
    }


class StationDataTests(unittest.TestCase):
    def test_st01_gis_failure_stops_generation(self):
        with patch.object(builder, "fetch_features", side_effect=RuntimeError("GIS offline")):
            with self.assertRaisesRegex(RuntimeError, "GIS offline"):
                builder.main()

    def test_st02_target_17_municipalities_are_requested(self):
        captured = {}
        names = ["瀬戸市", "津島市", "尾張旭市", "豊明市", "日進市", "愛西市",
                 "清須市", "北名古屋市", "弥富市", "あま市", "長久手市",
                 "東郷町", "豊山町", "大治町", "蟹江町", "飛島村", "名古屋市"]
        areas = [polygon_feature(n) for n in names]
        # main() builds the WHERE clause from the configured 16 non-Nagoya municipalities
        # and adds Nagoya separately as SEIREI.
        with tempfile.TemporaryDirectory() as tmp:
            with patch.object(builder, "OUT", Path(tmp) / "station-data.js"), \
                 patch.object(builder, "fetch_features", side_effect=lambda url, params: (
                     captured.setdefault("params", params) or areas
                 ) if "市区町村界" in url else [station("新清洲"), station("愛・地球博記念公園")] + [
                     station("架空駅" + str(i), lon=0.1 + i * 0.001) for i in range(20)
                 ]):
                # Use a direct query assertion as the area response is intentionally synthetic.
                try:
                    builder.main()
                except Exception:
                    # Required only to inspect the query; test generation is covered separately.
                    pass
        where = captured.get("params", {}).get("where", "")
        for name in names[:-1]:
            self.assertIn(name, where)
        self.assertIn("SEIREI='名古屋市'", where)

    def test_st03_sukaguchi_two_lines_are_not_collapsed(self):
        areas = [{"name": "test", "rings": [[[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]]]}]
        rows = builder.build_station_records([
            station("須ヶ口", "名古屋本線"),
            station("須ヶ口", "津島線"),
        ], areas)
        self.assertEqual(len(rows), 2)
        self.assertEqual({row["line"] for row in rows}, {"名古屋本線", "津島線"})

    def test_st04_kiyosu_exception_is_included_outside_polygon(self):
        areas = [{"name": "test", "rings": [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]}]
        rows = builder.build_station_records([station("清洲", lon=2, lat=2)], areas)
        self.assertEqual([row["name"] for row in rows], ["清洲"])

    def test_st05_required_and_excluded_station_names(self):
        areas = [{"name": "test", "rings": [[[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]]]}]
        rows = builder.build_station_records([
            station("新清洲"), station("愛・地球博記念公園"),
            station("陶磁資料館南"), station("八草")
        ], areas)
        names = {row["name"] for row in rows}
        self.assertTrue({"新清洲", "愛・地球博記念公園"}.issubset(names))
        self.assertTrue({"陶磁資料館南", "八草"}.isdisjoint(names))

    def test_st06_missing_municipality_polygons_stop_build(self):
        with patch.object(builder, "fetch_features", return_value=[]):
            with self.assertRaisesRegex(RuntimeError, "境界を取得"):
                builder.main()

    def test_st07_generated_station_schema(self):
        areas = [{"name": "test", "rings": [[[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]]]}]
        row = builder.build_station_records([station("テスト駅")], areas)[0]
        self.assertEqual(set(row), {"name", "operator", "network", "line", "lat", "lon"})
        self.assertIsInstance(row["lat"], float)
        self.assertIsInstance(row["lon"], float)

    def test_st08_station_asset_is_generated_before_android_compile(self):
        workflow = Path(".github/workflows/android-apk.yml").read_text(encoding="utf-8")
        self.assertIn("python3 scripts/build_station_data.py", workflow)
        self.assertLess(workflow.index("python3 scripts/build_station_data.py"),
                        workflow.index("gradle -p android compileReleaseJavaWithJavac"))

    def test_st09_app_loads_bundled_station_data_without_network_fallback(self):
        html = Path("android/app/src/main/assets/www/index.html").read_text(encoding="utf-8")
        self.assertIn('<script src="./station-data.js"></script>', html)
        self.assertIn("window.TSUBAME_STATION_DATA", html)
        self.assertIn("通信による代替取得は行わず", html)

    def test_st10_nearest_three_and_route_identity_are_preserved(self):
        html = Path("android/app/src/main/assets/www/index.html").read_text(encoding="utf-8")
        start = html.index("function groupNearbyStationRoutes")
        end = html.index("function renderNearbyStationRouteResults", start)
        function = html[start:end]
        self.assertIn(".slice(0,3)", function)
        self.assertIn("st.operator,st.network,st.brand,st.line", function)


if __name__ == "__main__":
    unittest.main()
