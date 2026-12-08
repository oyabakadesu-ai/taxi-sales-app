#!/usr/bin/env python3
"""Static regression checks for the Android WebView UI."""
from pathlib import Path
import re
import subprocess
import tempfile

html_path = Path("android/app/src/main/assets/www/index.html")
source = html_path.read_text(encoding="utf-8")

required = [
    'id="analysisOverviewPanel"',
    'id="analysisDayInline"',
    "function renderDailyShiftRanking",
    "function renderRideRanking",
    "function openAnalysisDay",
    "function openAnalysisDetail",
    "analysisInline_",
    "tiles.insertAdjacentElement('afterend',panel)",
]
missing = [item for item in required if item not in source]
if missing:
    raise SystemExit("Missing analysis UI contract: " + ", ".join(missing))

daily_rank = re.search(r"function renderDailyShiftRanking\(rs,shift\)\s*\{(.*?)\n\}", source, re.S)
if not daily_rank or "openAnalysisDay(" not in daily_rank.group(1):
    raise SystemExit("Daily-shift ranking must open its details inline in the analysis page")

detail_fn = re.search(r"function openAnalysisDetail\(type\)\s*\{(.*?)\n\}", source, re.S)
if not detail_fn or "document.createElement('details')" not in detail_fn.group(1):
    raise SystemExit("Analysis detail tiles must expand inline instead of navigating to another page")

ride_fn = re.search(r"function renderRideRanking\(rides,shift\)\s*\{(.*?)\n\}", source, re.S)
for field in ("boardTime", "alightTime", "boardPlace", "alightPlace", "distance"):
    if not ride_fn or field not in ride_fn.group(1):
        raise SystemExit(f"Ride ranking is missing inline detail field: {field}")

# Ignore script-like snippets embedded in HTML templates; they are not executable blocks.
scripts = re.findall(r"<script\\b([^>]*)>(.*?)</script\\s*>", source, re.I | re.S)
checked = 0
for index, (attrs, js) in enumerate(scripts):
    if re.search(r"\\bsrc\\s*=", attrs, re.I) or not js.strip() or "<script" in js.lower():
        continue
    with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8") as tmp:
        tmp.write(js)
        tmp.flush()
        result = subprocess.run(["node", "--check", tmp.name], capture_output=True, text=True)
    if result.returncode:
        raise SystemExit(f"Inline JavaScript block {index + 1} has a syntax error:\\n{result.stderr}")
    checked += 1

# Duplicate detection regression tests exercise the same helper source used by the app.
helper_start = source.find("function assistantDuplicateScalar(")
helper_end = source.find("async function saveDocument(){", helper_start)
if helper_start < 0 or helper_end < 0:
    raise SystemExit("Report duplicate detection helper is missing")
duplicate_helper = source[helper_start:helper_end]
duplicate_tests = r"""
const assert = require('node:assert/strict');
const sales = {id:1,type:'sales',date:'2026-11-28',sales:36800,totalRevenue:40410,
  uncollectedRevenue:32710,cashRevenue:7700,operatingCount:24,dispatch:15,startTime:'05:44',endTime:'16:21'};
const exact = {...sales,id:2};
const exactResult = assistantFindDuplicateDocument(exact,[sales]);
assert.equal(exactResult.kind,'exact','identical sales document must be an exact duplicate');
assert.equal(exactResult.doc.id,1);
const near = {...sales,id:3,dispatch:14};
const nearResult = assistantFindDuplicateDocument(near,[sales]);
assert.equal(nearResult.kind,'similar','same-day sales with one differing field must be a similar duplicate');
assert.equal(assistantFindDuplicateDocument({...near,date:'2026-11-29'},[sales]),null,
  'different business dates must not be flagged as duplicates');
const detail = {id:4,type:'detail',date:'2026-11-28',rows:[1000,1200,1400,1600,1800,2000].map((fare,i)=>({lineNo:i+1,fare}))};
const detailNear = {id:5,type:'detail',date:'2026-11-28',rows:[1000,1200,1400,1600,1800,2500].map((fare,i)=>({lineNo:i+1,fare}))};
assert.equal(assistantFindDuplicateDocument(detailNear,[detail]).kind,'similar',
  'detail sheets with at least 80 percent of row amounts matching must be similar duplicates');
const hand = {id:6,type:'handwritten',date:'2026-11-28',handwrittenRows:[1000,1200,1400,1600,1800,2000].map((amount,i)=>({rowNo:i+1,amount}))};
const handNear = {id:7,type:'handwritten',date:'2026-11-28',handwrittenRows:[1000,1200,1400,1600,1800,2100].map((amount,i)=>({rowNo:i+1,amount}))};
assert.equal(assistantFindDuplicateDocument(handNear,[hand]).kind,'similar',
  'handwritten sheets with at least 80 percent of amounts matching must be similar duplicates');
console.log('Report duplicate detection tests passed');
"""
with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8") as tmp:
    tmp.write(duplicate_helper + "\n" + duplicate_tests)
    tmp.flush()
    result = subprocess.run(["node", tmp.name], capture_output=True, text=True)
if result.returncode:
    raise SystemExit("Report duplicate detection tests failed:\\n" + result.stderr)

# The three-report summary must apply the user's revenue rule and show differences without confirming the data.
reconcile_start = source.find("function assistantRenderDailyReconciliation(")
reconcile_end = source.find("function assistantRenderSources(", reconcile_start)
if reconcile_start < 0 or reconcile_end < 0:
    raise SystemExit("Daily three-report reconciliation view is missing")
reconcile_helper = source[reconcile_start:reconcile_end]
reconcile_tests = r"""
function yen(v){return Number(v).toLocaleString('ja-JP')+'円'}
function escapeHtml(v){return String(v)}
function assistantInRange(){return true}
function assistantDateLabel(v){return v}
const html = assistantRenderDailyReconciliation({range:{},docs:[
 {id:11,type:'sales',date:'2026-11-28',uncollectedRevenue:32710,cashRevenue:7700,sales:36800},
 {id:12,type:'detail',date:'2026-11-28',rows:[700,900,2300,900,1400,900,4400,1000,1700,1400,2200,900,1400,2300,2200,500,1400,1000,830,{fare:0,isCancelled:true},2700,1100,1800,5380,1500].map((value,i)=>typeof value==='number'?({fare:value,lineNo:i+1}):({...value,lineNo:i+1}))},
 {id:13,type:'handwritten',date:'2026-11-28',pairingMessage:'照合候補：金額 6/6件一致（最終確認前）'}
]});
assert(html.includes('40,410円'),'surface total must be uncollected plus cash, not salary target revenue');
assert(html.includes('40,810円'),'actual 24 active printed detail rows must total 40,810 yen');
assert(html.includes('+400円'),'difference between printed detail and surface totals must be visible');
assert(html.includes('最終確認ではありません'),'the UI must leave final confirmation to the user');
console.log('Three-report reconciliation display tests passed');
"""
with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8") as tmp:
    tmp.write("const assert = require('node:assert/strict');\n" + reconcile_helper + "\n" + reconcile_tests)
    tmp.flush()
    result = subprocess.run(["node", tmp.name], capture_output=True, text=True)
if result.returncode:
    raise SystemExit("Three-report reconciliation tests failed:\\n" + result.stderr)

print(f"Android UI regression checks passed; {checked} inline JavaScript blocks syntax-checked.")
