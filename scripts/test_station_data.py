import base64
import csv
import gzip
import io
import json
import unittest
from pathlib import Path
from unittest.mock import patch

import build_station_data as builder
from build_station_data import (
    ALLOWED, GUIDEWAY, build_station_records, compare_with_baseline, fetch_features,
    municipality_name, point_in_rings, validate_areas, validate_station_regressions,
)

RING = [[136,34],[138,34],[138,36],[136,36],[136,34]]


def area(name):
    return {"attributes":{"SEIREI":"","SIKUCHOSON":name},"geometry":{"rings":[RING]}}


def station(name, operator="名古屋鉄道", line="津島線", lon=137, lat=35):
    return {"attributes":{"N02_005":name,"N02_004":operator,"N02_003":line},
            "geometry":{"x":lon,"y":lat}}


class GisFetchTests(unittest.TestCase):
    def test_server_object_id_field_and_complete_ids(self):
        responses=[
            {"objectIdFieldName":"FID","objectIds":[2,1]},
            {"features":[{"attributes":{"FID":2}},{"attributes":{"FID":1}}]},
        ]
        with patch.object(builder,"request_json",side_effect=responses) as request:
            self.assertEqual(len(fetch_features("https://example.invalid/query",{"outFields":"NAME"})),2)
        self.assertIn("FID",request.call_args_list[1].args[1]["outFields"])

    def test_incomplete_batch_fails(self):
        responses=[
            {"objectIdFieldName":"OID","objectIds":[1,2]},
            {"features":[{"attributes":{"OID":1}}]},
        ]
        with patch.object(builder,"request_json",side_effect=responses):
            with self.assertRaisesRegex(RuntimeError,"batch count mismatch"):
                fetch_features("https://example.invalid/query",{"outFields":"NAME"})


class MunicipalityTests(unittest.TestCase):
    def test_trim_seirei(self):
        self.assertEqual(municipality_name({"SEIREI":" 名古屋市 ","SIKUCHOSON":"中区"}),"名古屋市")

    def test_whitespace_seirei_falls_back(self):
        self.assertEqual(municipality_name({"SEIREI":"  ","SIKUCHOSON":" 清須市 "}),"清須市")

    def test_both_blank_fails(self):
        with self.assertRaises(RuntimeError):
            municipality_name({"SEIREI":" ","SIKUCHOSON":None})

    def test_all_17_required(self):
        self.assertEqual(len(ALLOWED),17)
        self.assertIn("清須市",ALLOWED)
        features=[area(x) for x in ALLOWED]
        self.assertEqual(len(validate_areas(features)),17)
        with self.assertRaisesRegex(RuntimeError,"Missing municipalities"):
            validate_areas(features[:-1])

    def test_unknown_municipality_fails(self):
        with self.assertRaisesRegex(RuntimeError,"Unexpected municipality"):
            validate_areas([area(x) for x in ALLOWED]+[area("岐阜市")])

    def test_invalid_or_unclosed_geometry_fails(self):
        bad=area("清須市")
        bad["geometry"]["rings"]=[]
        with self.assertRaises(RuntimeError):
            validate_areas([bad])
        bad=area("清須市")
        bad["geometry"]["rings"]=[RING[:-1]]
        with self.assertRaises(RuntimeError):
            validate_areas([bad])


class StationTests(unittest.TestCase):
    def test_point_in_polygon(self):
        self.assertTrue(point_in_rings(137,35,[RING]))

    def test_guideway_excluded(self):
        records,stats=build_station_records(
            [station("鉄道駅"),station("バス駅","名古屋ガイドウェイバス","ガイドウェイバス志段味線")],
            [{"name":"test","rings":[RING]}])
        self.assertEqual([x["name"] for x in records],["鉄道駅"])
        self.assertEqual(stats["excludedGuidewayBusCount"],1)

    def test_same_station_and_operator_on_different_lines_are_preserved(self):
        records,_=build_station_records(
            [station("金山","名古屋市","4号線名城線"),
             station("金山","名古屋市","2号線名港線")],
            [{"name":"test","rings":[RING]}])
        self.assertEqual(len(records),2)
        self.assertEqual({x["network"] for x in records},{"4号線名城線","2号線名港線"})

    def test_in_area_missing_fields_fails(self):
        bad={"attributes":{"N02_005":"駅名"},"geometry":{"x":137,"y":35}}
        with self.assertRaisesRegex(RuntimeError,"incomplete"):
            build_station_records([bad],[{"name":"test","rings":[RING]}])

    def test_station_regressions(self):
        valid=[{"name":"新清洲"},{"name":"愛・地球博記念公園"}]
        validate_station_regressions(valid)
        for name in ("清洲","清洲駅","陶磁資料館南","八草"):
            with self.subTest(name=name), self.assertRaisesRegex(RuntimeError,"Forbidden"):
                validate_station_regressions(valid+[{"name":name}])

    def test_guideway_in_final_data_fails(self):
        with self.assertRaisesRegex(RuntimeError,"Guideway"):
            validate_station_regressions([{"name":"新清洲"},{"name":"愛・地球博記念公園"},
                {"name":"大曽根","operator":"名古屋ガイドウェイバス"}])


class HistoricalBaselineTests(unittest.TestCase):
    def setUp(self):
        meta_path=Path("scripts/fixtures/station-baseline-v1.9.104.meta.json")
        self.meta=json.loads(meta_path.read_text(encoding="utf-8"))
        encoded=Path("scripts/fixtures/station-baseline-v1.9.104.csv.gz.b64").read_text(encoding="ascii")
        csv_text=gzip.decompress(base64.b64decode(encoded)).decode("utf-8")
        self.historical=list(csv.DictReader(io.StringIO(csv_text)))
        for x in self.historical:
            x["lat"]=float(x["lat"]); x["lon"]=float(x["lon"])
        self.railway=[x.copy() for x in self.historical if GUIDEWAY not in x["operator"]]

    def test_237_records_and_9_guideway_exclusions(self):
        self.assertEqual(self.meta["historicalStationCount"],237)
        self.assertEqual(self.meta["historicalGuidewayBusCount"],9)
        self.assertEqual(len(self.railway),228)
        self.assertEqual(self.meta["comparisonStationCount"],228)

    def test_historical_station_names_and_line_fields(self):
        names={x["name"] for x in self.historical}
        self.assertIn("新清洲",names)
        self.assertIn("愛・地球博記念公園",names)
        for name in ("清洲","陶磁資料館南","八草"):
            self.assertNotIn(name,names)
        self.assertTrue(all(x["network"]==x["line"] for x in self.historical))

    def test_all_228_historical_railway_records_match(self):
        report=compare_with_baseline(self.railway)
        self.assertEqual(report["matched"],228)
        self.assertEqual(report["missing"],[])
        self.assertEqual(report["coordinateDriftOver50m"],[])
        self.assertEqual(report["added"],[])

    def test_new_record_is_reported(self):
        current=self.railway+[{"name":"追加駅","operator":"テスト鉄道","network":"テスト線","line":"テスト線","lat":35,"lon":137}]
        self.assertEqual(len(compare_with_baseline(current)["added"]),1)

    def test_missing_historical_record_fails(self):
        with self.assertRaisesRegex(RuntimeError,"Historical railway stations missing"):
            compare_with_baseline(self.railway[1:])

    def test_coordinate_drift_over_50m_fails(self):
        current=[x.copy() for x in self.railway]
        current[0]["lat"]+=0.001
        with self.assertRaisesRegex(RuntimeError,"coordinates moved over 50m"):
            compare_with_baseline(current)


if __name__=="__main__":
    unittest.main(verbosity=2)
