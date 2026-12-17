#!/usr/bin/env python3
"""Validate station source assets, historical parity, derived inventories and APK payload."""
import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path

from build_station_data import ALLOWED, GUIDEWAY, compare_with_baseline, validate_station_regressions

WWW=Path("android/app/src/main/assets/www")


def load_assignment(path,variable):
    source=path.read_text(encoding="utf-8")
    match=re.search(r"window\."+re.escape(variable)+r"\s*=\s*(\{.*\})\s*;\s*$",source,re.S)
    if not match: raise RuntimeError(f"{path} has no window.{variable} assignment")
    return json.loads(match.group(1))


def validate_apk(apk_path):
    apk=Path(apk_path)
    if not apk.is_file() or apk.stat().st_size<=0: raise RuntimeError(f"APK missing or empty: {apk}")
    assets=("station-data.js","area-railway-inventory.generated.js","area-subway-stations.generated.js")
    with zipfile.ZipFile(apk) as archive:
        names=set(archive.namelist())
        for name in assets:
            path="assets/www/"+name
            if path not in names: raise RuntimeError("APK missing "+path)
            actual=archive.read(path)
            if actual!=(WWW/name).read_bytes(): raise RuntimeError("APK asset differs from generated file: "+name)
            print(f"APK asset verified: {name} sha256={hashlib.sha256(actual).hexdigest()}")
    print(f"Station payload verified in {apk} ({apk.stat().st_size:,} bytes)")


def main():
    station_data=load_assignment(WWW/"station-data.js","TSUBAME_STATION_DATA")
    areas=station_data.get("areas")
    stations=station_data.get("stations")
    if not isinstance(areas,list) or not areas or not isinstance(stations,list) or not stations:
        raise RuntimeError("station-data.js has no areas or stations")
    area_names={str(x.get("name") or "").strip() for x in areas}
    if area_names!=ALLOWED or len(area_names)!=17:
        raise RuntimeError("Expected exactly the 17 registered municipalities")
    for i,x in enumerate(stations):
        if not all(str(x.get(k) or "").strip() for k in ("name","operator","network","line")):
            raise RuntimeError(f"Station {i} has blank name/operator/network/line")
        if x["network"]!=x["line"]: raise RuntimeError(f"Station {i} network/line mismatch")
        if not isinstance(x.get("lat"),(int,float)) or not isinstance(x.get("lon"),(int,float)):
            raise RuntimeError(f"Station {i} has invalid coordinates")
        if not 30<=x["lat"]<=40 or not 130<=x["lon"]<=145:
            raise RuntimeError(f"Station {i} coordinates outside Japan")
    validate_station_regressions(stations)
    comparison=compare_with_baseline(stations)

    railway=load_assignment(WWW/"area-railway-inventory.generated.js","TSUBAME_AREA_RAILWAY_INVENTORY")
    subway=load_assignment(WWW/"area-subway-stations.generated.js","TSUBAME_AREA_SUBWAY_STATIONS")
    operators=railway.get("operators")
    if not isinstance(operators,list) or not operators: raise RuntimeError("Railway inventory has no operators")
    railway_names=set()
    for operator in operators:
        name=str(operator.get("name") or "")
        if GUIDEWAY in name: raise RuntimeError("Guideway Bus found in railway inventory")
        for line in operator.get("lines") or []: railway_names.update(str(x) for x in line.get("stations") or [])
    source_names={x["name"] for x in stations}
    if railway_names!=source_names: raise RuntimeError("Railway inventory does not match station source names")
    lines=subway.get("lines")
    if not isinstance(lines,dict) or not lines: raise RuntimeError("Subway inventory has no lines")
    if sum(len(x) for x in lines.values())!=subway.get("stationRecordCount"):
        raise RuntimeError("Subway stationRecordCount mismatch")
    for line,records in lines.items():
        for item in records:
            if not str(item.get("name") or "").strip(): raise RuntimeError(f"Blank subway station in {line}")
            if GUIDEWAY in str(item.get("operator") or ""): raise RuntimeError("Guideway Bus found in subway inventory")

    report={"municipalityCount":len(area_names),"areaPolygonCount":len(areas),"stationRecordCount":len(stations),
        "railwayOperatorCount":len(operators),"railwayUniqueStationNames":len(railway_names),
        "subwayStationRecordCount":subway.get("stationRecordCount"),"historicalComparison":comparison}
    out=Path("build/station-comparison.json")
    out.parent.mkdir(parents=True,exist_ok=True)
    out.write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(json.dumps(report,ensure_ascii=False,indent=2))
    if len(sys.argv)>1:
        if len(sys.argv)!=2: raise SystemExit("Usage: python3 scripts/validate_station_data.py [path/to.apk]")
        validate_apk(sys.argv[1])


if __name__=="__main__":
    main()
