#!/usr/bin/env python3
"""Build a compact offline station and taxi-service-area asset from public GIS data.

Sources:
- MLIT National Land Numerical Information railway station dataset (N02, 2025 point view)
- Esri Japan free municipal boundary sample derived from Geospatial Information Authority data (2021)
The resulting file is bundled in the Android APK; runtime station lookup needs no network.
"""
import json
import urllib.parse
import urllib.request
from pathlib import Path

BASE = "https://services.arcgis.com"
STATIONS = BASE + "/wlVTGRSYTzAbjjiC/arcgis/rest/services/RailwayStationPoint/FeatureServer/12/query"
MUNICIPALITIES = BASE + "/wlVTGRSYTzAbjjiC/ArcGIS/rest/services/" + urllib.parse.quote("全国市区町村界データ2022") + "/FeatureServer/0/query"
ALLOWED = [
    "瀬戸市", "津島市", "尾張旭市", "豊明市", "日進市", "愛西市",
    "清須市", "北名古屋市", "弥富市", "あま市", "長久手市",
    "東郷町", "豊山町", "大治町", "蟹江町", "飛島村"
]
OUT = Path("android/app/src/main/assets/www/station-data.js")


def request_json(url, params):
    query = urllib.parse.urlencode(params, doseq=True)
    req = urllib.request.Request(url + "?" + query, headers={"User-Agent": "TsubameTaxiDailyReport/1.9.104 (offline station asset builder)"})
    try:
        with urllib.request.urlopen(req, timeout=45) as response:
            data = json.loads(response.read().decode("utf-8"))
    except Exception as exc:
        detail = ""
        if hasattr(exc, "read"):
            try:
                detail = exc.read().decode("utf-8", "replace")[:500]
            except Exception:
                pass
        raise RuntimeError("GIS request failed: " + req.full_url + " :: " + str(exc) + " :: " + detail) from exc
    if "error" in data:
        raise RuntimeError("ArcGIS error: " + json.dumps(data["error"], ensure_ascii=False))
    return data


def fetch_features(url, params, batch=40):
    ids = request_json(url, {**params, "returnIdsOnly": "true", "returnGeometry": "false", "f": "json"}).get("objectIds") or []
    ids = sorted(ids)
    features = []
    for start in range(0, len(ids), batch):
        chunk = ids[start:start + batch]
        result = request_json(url, {
            **params,
            "objectIds": ",".join(map(str, chunk)),
            "returnIdsOnly": "false",
            "returnGeometry": "true",
            "outSR": "4326",
            "f": "json"
        })
        features.extend(result.get("features") or [])
    return features


def point_in_ring(lon, lat, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > lat) != (yj > lat)) and (lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-30) + xi):
            inside = not inside
        j = i
    return inside


def point_in_rings(lon, lat, rings):
    # ArcGIS polygon rings use even/odd fill semantics, including holes.
    return sum(1 for ring in rings if len(ring) >= 4 and point_in_ring(lon, lat, ring)) % 2 == 1


def build_station_records(station_features, areas):
    """Keep each operator/line membership while deduplicating repeated GIS features."""
    unique = {}
    for feature in station_features:
        attrs = feature.get("attributes") or {}
        geom = feature.get("geometry") or {}
        lon, lat = geom.get("x"), geom.get("y")
        if not isinstance(lon, (int, float)) or not isinstance(lat, (int, float)):
            continue
        if not any(point_in_rings(lon, lat, area["rings"]) for area in areas):
            continue
        name = attrs.get("N02_005") or attrs.get("NAME")
        operator = attrs.get("N02_004") or ""
        # Guideway Bus is a dedicated-road transit system, not a railway.
        # It is intentionally excluded from this railway-only station dataset.
        if not name or "ガイドウェイバス" in operator:
            continue
        network = attrs.get("N02_003") or ""
        item = {
            "name": name,
            "operator": operator,
            "network": network,
            "line": network,
            "lat": round(float(lat), 7),
            "lon": round(float(lon), 7),
        }
        # A physical station may belong to multiple lines of one operator.
        # Include the line/network in the key so interchange memberships survive.
        key = (item["name"], item["operator"], item["network"],
               round(item["lat"], 5), round(item["lon"], 5))
        unique[key] = item
    return sorted(unique.values(), key=lambda x: (x["name"], x["operator"], x["network"]))


def main():
    city_names = ",".join("'" + name.replace("'", "''") + "'" for name in ALLOWED)
    city_where = "KEN='愛知県' AND (SEIREI='名古屋市' OR SIKUCHOSON IN (" + city_names + "))"
    areas_raw = fetch_features(MUNICIPALITIES, {
        "where": city_where,
        "outFields": "KEN,SEIREI,SIKUCHOSON",
    })
    areas = []
    for feature in areas_raw:
        attrs = feature.get("attributes") or {}
        geometry = feature.get("geometry") or {}
        rings = geometry.get("rings") or []
        if rings:
            city = attrs.get("SEIREI") or attrs.get("SIKUCHOSON") or "愛知県"
            areas.append({"name": city, "rings": rings})
    if not areas:
        raise RuntimeError("対象営業圏の市区町村境界を取得できませんでした")

    station_raw = fetch_features(STATIONS, {
        "where": "1=1",
        "geometry": "136.35,34.55,137.65,35.65",
        "geometryType": "esriGeometryEnvelope",
        "inSR": "4326",
        "spatialRel": "esriSpatialRelIntersects",
        "outFields": "N02_003,N02_004,N02_005,NAME",
    })
    stations = build_station_records(station_raw, areas)
    if len(stations) < 20:
        raise RuntimeError("営業圏内の駅データが不足しています（" + str(len(stations)) + "件）。誤った範囲でAPKを作らないためビルドを停止します")
    data = {
        "source": "国土交通省 国土数値情報 鉄道データ（N02）2025年版 / ESRIジャパン駅位置データ",
        "boundarySource": "ESRIジャパン 全国市区町村界データ（国土地理院資料を基に作成）",
        "generatedAt": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
        "stations": sorted(stations, key=lambda x: (x["name"], x["operator"], x["network"])),
        "areas": areas,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("/* Public GIS data; station search and service-area check run offline. */\nwindow.TSUBAME_STATION_DATA=" + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    print("Built offline station asset:", len(stations), "stations /", len(areas), "service-area polygons /", OUT.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
