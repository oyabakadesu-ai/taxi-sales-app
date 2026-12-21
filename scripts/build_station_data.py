#!/usr/bin/env python3
"""Build validated offline railway-station and taxi-service-area assets from ArcGIS."""
import base64
import csv
import datetime as dt
import gzip
import hashlib
import io
import json
import math
import urllib.parse
import urllib.request
from pathlib import Path

BASE = "https://services.arcgis.com"
STATIONS = BASE + "/wlVTGRSYTzAbjjiC/arcgis/rest/services/RailwayStationPoint/FeatureServer/12/query"
MUNICIPALITIES = BASE + "/wlVTGRSYTzAbjjiC/ArcGIS/rest/services/" + urllib.parse.quote("全国市区町村界データ2022") + "/FeatureServer/0/query"
ALLOWED = {"名古屋市","清須市","北名古屋市","津島市","愛西市","弥富市","あま市","蟹江町","瀬戸市","尾張旭市","豊明市","日進市","長久手市","東郷町","豊山町","大治町","飛島村"}
OUT = Path("android/app/src/main/assets/www/station-data.js")
BASELINE = Path("scripts/fixtures/station-baseline-v1.9.104.csv.gz.b64")
BASELINE_META = Path("scripts/fixtures/station-baseline-v1.9.104.meta.json")
EXPECTED = {"新清洲","愛・地球博記念公園"}
FORBIDDEN = {"清洲","清洲駅","陶磁資料館南","八草"}
GUIDEWAY = "ガイドウェイバス"
MAX_DRIFT_M = 50.0


def request_json(url, params):
    req = urllib.request.Request(url+"?"+urllib.parse.urlencode(params,doseq=True),headers={"User-Agent":"TsubameTaxiStationDataBuilder/1.1"})
    try:
        with urllib.request.urlopen(req,timeout=45) as response:
            data=json.loads(response.read().decode("utf-8"))
    except Exception as exc:
        detail=""
        if hasattr(exc,"read"):
            try: detail=exc.read().decode("utf-8","replace")[:500]
            except Exception: pass
        raise RuntimeError(f"GIS request failed: {req.full_url} :: {exc} :: {detail}") from exc
    if not isinstance(data,dict): raise RuntimeError("GIS response is not a JSON object")
    if "error" in data: raise RuntimeError("ArcGIS error: "+json.dumps(data["error"],ensure_ascii=False))
    return data


def fetch_features(url, params, batch=40):
    ids_result=request_json(url,{**params,"returnIdsOnly":"true","returnGeometry":"false","f":"json"})
    ids=ids_result.get("objectIds")
    oid=ids_result.get("objectIdFieldName")
    if not isinstance(ids,list) or not ids: raise RuntimeError("GIS returned no object IDs")
    if not isinstance(oid,str) or not oid.strip(): raise RuntimeError("GIS did not identify its object ID field")
    ids=sorted(ids,key=str)
    fields=[x.strip() for x in str(params.get("outFields","*")).split(",") if x.strip()]
    if "*" not in fields and oid not in fields: fields.append(oid)
    features=[]
    for start in range(0,len(ids),batch):
        chunk=ids[start:start+batch]
        result=request_json(url,{**params,"outFields":",".join(fields),"objectIds":",".join(map(str,chunk)),
            "returnIdsOnly":"false","returnGeometry":"true","outSR":"4326","f":"json"})
        got=result.get("features")
        if not isinstance(got,list) or len(got)!=len(chunk):
            raise RuntimeError(f"GIS batch count mismatch: requested={len(chunk)} returned={len(got) if isinstance(got,list) else 'invalid'}")
        features.extend(got)
    returned=[]
    for i,feature in enumerate(features):
        attrs=feature.get("attributes")
        if not isinstance(attrs,dict) or oid not in attrs: raise RuntimeError(f"GIS feature {i} missing object ID {oid}")
        returned.append(str(attrs[oid]))
    if len(set(returned))!=len(returned) or set(returned)!={str(x) for x in ids}:
        raise RuntimeError("GIS returned object IDs do not match the requested IDs")
    return features


def point_in_ring(lon,lat,ring):
    inside=False
    j=len(ring)-1
    for i in range(len(ring)):
        xi,yi=ring[i][0],ring[i][1]
        xj,yj=ring[j][0],ring[j][1]
        if ((yi>lat)!=(yj>lat)) and lon<(xj-xi)*(lat-yi)/((yj-yi) or 1e-30)+xi: inside=not inside
        j=i
    return inside


def point_in_rings(lon,lat,rings):
    return sum(1 for ring in rings if len(ring)>=4 and point_in_ring(lon,lat,ring))%2==1


def municipality_name(attrs):
    seirei=str(attrs.get("SEIREI") or "").strip()
    sikuchoson=str(attrs.get("SIKUCHOSON") or "").strip()
    name=seirei or sikuchoson
    if not name: raise RuntimeError("Municipality has neither SEIREI nor SIKUCHOSON")
    return name


def validate_areas(features):
    areas=[]
    names=set()
    for i,feature in enumerate(features):
        attrs=feature.get("attributes")
        geom=feature.get("geometry")
        if not isinstance(attrs,dict) or not isinstance(geom,dict): raise RuntimeError(f"Municipality {i} missing attributes/geometry")
        name=municipality_name(attrs)
        if name not in ALLOWED: raise RuntimeError("Unexpected municipality: "+name)
        rings=geom.get("rings")
        if not isinstance(rings,list) or not rings: raise RuntimeError(f"Municipality {name} has no polygon rings")
        for ri,ring in enumerate(rings):
            if not isinstance(ring,list) or len(ring)<4: raise RuntimeError(f"Invalid ring: {name}/{ri}")
            for point in ring:
                if not isinstance(point,list) or len(point)<2: raise RuntimeError(f"Invalid polygon point: {name}/{ri}")
                lon,lat=point[:2]
                if not isinstance(lon,(int,float)) or not isinstance(lat,(int,float)) or not math.isfinite(lon) or not math.isfinite(lat) or not 130<=lon<=145 or not 30<=lat<=40:
                    raise RuntimeError(f"Invalid polygon coordinate: {name}/{ri}")
            if ring[0][:2]!=ring[-1][:2]: raise RuntimeError(f"Unclosed polygon ring: {name}/{ri}")
        names.add(name)
        areas.append({"name":name,"rings":rings})
    missing=ALLOWED-names
    extra=names-ALLOWED
    if missing: raise RuntimeError("Missing municipalities: "+", ".join(sorted(missing)))
    if extra: raise RuntimeError("Unexpected municipalities: "+", ".join(sorted(extra)))
    return areas


def build_station_records(features,areas):
    unique={}
    inside=0
    excluded=0
    for i,feature in enumerate(features):
        attrs=feature.get("attributes")
        geom=feature.get("geometry")
        if not isinstance(attrs,dict) or not isinstance(geom,dict): raise RuntimeError(f"Station feature {i} missing attributes/geometry")
        lon,lat=geom.get("x"),geom.get("y")
        if not isinstance(lon,(int,float)) or not isinstance(lat,(int,float)) or not math.isfinite(lon) or not math.isfinite(lat) or not 130<=lon<=145 or not 30<=lat<=40:
            raise RuntimeError(f"Station feature {i} has invalid point geometry")
        if not any(point_in_rings(lon,lat,a["rings"]) for a in areas): continue
        inside+=1
        name=str(attrs.get("N02_005") or attrs.get("NAME") or "").strip()
        operator=str(attrs.get("N02_004") or "").strip()
        network=str(attrs.get("N02_003") or "").strip()
        if not name or not operator or not network: raise RuntimeError(f"Station feature {i} inside service area has incomplete name/operator/line")
        if GUIDEWAY in operator or GUIDEWAY in network:
            excluded+=1
            continue
        item={"name":name,"operator":operator,"network":network,"line":network,"lat":round(float(lat),7),"lon":round(float(lon),7)}
        key=(name,operator,network,round(float(lat),5),round(float(lon),5))
        unique[key]=item
    stations=sorted(unique.values(),key=lambda x:(x["name"],x["operator"],x["network"],x["lat"],x["lon"]))
    if not stations: raise RuntimeError("No railway stations remained after clipping and exclusions")
    return stations,{"insidePointCount":inside,"excludedGuidewayBusCount":excluded,"deduplicatedStationCount":inside-excluded-len(stations)}


def validate_station_regressions(stations):
    names={x["name"] for x in stations}
    missing=EXPECTED-names
    forbidden=FORBIDDEN&names
    guideway=[x for x in stations if GUIDEWAY in str(x.get("operator",""))]
    if missing: raise RuntimeError("Required stations missing: "+", ".join(sorted(missing)))
    if forbidden: raise RuntimeError("Forbidden stations present: "+", ".join(sorted(forbidden)))
    if guideway: raise RuntimeError("Guideway Bus records must be excluded")


def station_distance_m(a,b):
    r=6371000.0
    p1,p2=math.radians(float(a["lat"])),math.radians(float(b["lat"]))
    dp=p2-p1
    dl=math.radians(float(b["lon"])-float(a["lon"]))
    h=math.sin(dp/2)**2+math.cos(p1)*math.cos(p2)*math.sin(dl/2)**2
    return 2*r*math.asin(min(1.0,math.sqrt(h)))


def compare_with_baseline(stations,baseline_path=BASELINE):
    meta=json.loads(BASELINE_META.read_text(encoding="utf-8"))
    compressed=base64.b64decode(Path(baseline_path).read_text(encoding="ascii"))
    csv_bytes=gzip.decompress(compressed)
    if hashlib.sha256(csv_bytes).hexdigest()!=meta.get("baselineCsvSha256") or hashlib.sha256(compressed).hexdigest()!=meta.get("baselineGzipSha256"):
        raise RuntimeError("Historical station baseline fixture hash mismatch")
    csv_text=csv_bytes.decode("utf-8")
    historical=list(csv.DictReader(io.StringIO(csv_text)))
    for x in historical:
        x["lat"]=float(x["lat"]); x["lon"]=float(x["lon"])
    bus=sum(GUIDEWAY in x["operator"] for x in historical)
    railway=[x for x in historical if GUIDEWAY not in x["operator"]]
    if (len(historical),bus,len(railway),meta.get("historicalStationCount"),meta.get("historicalGuidewayBusCount"),meta.get("comparisonStationCount"))!=(237,9,228,237,9,228):
        raise RuntimeError("Historical v1.9.104 baseline integrity check failed")
    current={}
    for x in stations: current.setdefault((x["name"],x["operator"],x["network"],x["line"]),[]).append(x)
    missing=[]
    moved=[]
    matched=0
    for old in railway:
        key=(old["name"],old["operator"],old["network"],old["line"])
        candidates=current.get(key,[])
        if not candidates:
            missing.append({"name":old["name"],"operator":old["operator"],"network":old["network"],"line":old["line"]})
            continue
        nearest=min(candidates,key=lambda x:station_distance_m(old,x))
        candidates.remove(nearest)
        distance=station_distance_m(old,nearest)
        matched+=1
        if distance>MAX_DRIFT_M: moved.append({"name":old["name"],"operator":old["operator"],"network":old["network"],"line":old["line"],"distanceMeters":round(distance,2)})
    added=[{"name":x["name"],"operator":x["operator"],"network":x["network"],"line":x["line"],"lat":x["lat"],"lon":x["lon"]} for values in current.values() for x in values]
    report={"baselineTag":meta["releaseTag"],"historicalRecords":len(historical),"historicalGuidewayBusExcluded":bus,
        "baselineRailwayRecords":len(railway),"matched":matched,"missing":missing,"coordinateDriftOver50m":moved,
        "added":added,"coordinateToleranceMeters":MAX_DRIFT_M}
    if missing: raise RuntimeError("Historical railway stations missing: "+json.dumps(missing,ensure_ascii=False))
    if moved: raise RuntimeError("Historical station coordinates moved over 50m: "+json.dumps(moved,ensure_ascii=False))
    return report


def main():
    names=",".join("'"+x.replace("'","''")+"'" for x in sorted(ALLOWED-{"名古屋市"}))
    where="KEN='愛知県' AND (SEIREI='名古屋市' OR SIKUCHOSON IN ("+names+"))"
    area_features=fetch_features(MUNICIPALITIES,{"where":where,"outFields":"KEN,SEIREI,SIKUCHOSON"})
    areas=validate_areas(area_features)
    station_features=fetch_features(STATIONS,{"where":"1=1","geometry":"136.35,34.55,137.65,35.65",
        "geometryType":"esriGeometryEnvelope","inSR":"4326","spatialRel":"esriSpatialRelIntersects",
        "outFields":"N02_003,N02_004,N02_005,NAME"})
    stations,stats=build_station_records(station_features,areas)
    validate_station_regressions(stations)
    comparison=compare_with_baseline(stations)
    payload={"source":"国土交通省 国土数値情報 鉄道データ（N02）2025年版 / ESRIジャパン駅位置データ",
        "boundarySource":"ESRIジャパン 全国市区町村界データ2022（ArcGIS FeatureServer）",
        "generatedAt":dt.datetime.now(dt.timezone.utc).isoformat(),"areas":areas,"stations":stations}
    OUT.parent.mkdir(parents=True,exist_ok=True)
    OUT.write_text("/* Public GIS data; offline station search and service-area check. */\nwindow.TSUBAME_STATION_DATA="+json.dumps(payload,ensure_ascii=False,separators=(",",":"))+";\n",encoding="utf-8")
    print(f"Built {len(stations)} railway stations / {len(areas)} polygons / {len({x['name'] for x in areas})} municipalities")
    print("Extraction:",json.dumps(stats,ensure_ascii=False))
    print("Historical comparison:",json.dumps(comparison,ensure_ascii=False))


if __name__=="__main__":
    main()
