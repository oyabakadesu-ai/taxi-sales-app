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

# Camera and file selection must feed one shared three-photo batch flow.
camera_fn = re.search(r"async function openGuidedCamera\(\)\s*\{(.*?)\n\}", source, re.S)
capture_fn = re.search(r"async function captureGuidedPhoto\(\)\s*\{(.*?)\n\}", source, re.S)
if not camera_fn or not capture_fn:
    raise SystemExit("Guided three-photo camera functions are missing")
for item in ("sales-front", "printed-detail", "handwritten-back"):
    if item not in capture_fn.group(1):
        raise SystemExit("Camera capture is missing required report photo: " + item)
for item in ("guidedCameraBatchFiles.length<3", "new DataTransfer()", "input.files=transfer.files", "persistReportBatchSelection(guidedCameraBatchFiles)", "renderReportFilesPreview()", "classifyReportBatchFiles"):
    if item not in capture_fn.group(1) + source[source.find("function classifyReportBatchFiles"):source.find("function classifyReportBatchFiles") + 12000]:
        raise SystemExit("Camera photos are not connected to the shared batch flow: " + item)
if 'document.getElementById(\'reportFiles\').click()' not in source:
    raise SystemExit("File picker must use the same reportFiles input as camera capture")
legacy_photo_at = source.find('id="reportPhoto"')
if legacy_photo_at >= 0:
    hidden_editor_at = source.rfind('class="hidden" aria-hidden="true"', 0, legacy_photo_at)
    if hidden_editor_at < 0 or legacy_photo_at - hidden_editor_at > 1200:
        raise SystemExit("Legacy single-photo picker is still visible in the daily-report entry")

# Ignore script-like snippets embedded in HTML templates; they are not executable blocks.
scripts = re.findall(r"<script\b([^>]*)>(.*?)</script\s*>", source, re.I | re.S)
checked = 0
for index, (attrs, js) in enumerate(scripts):
    if re.search(r"\bsrc\s*=", attrs, re.I) or not js.strip() or "<script" in js.lower():
        continue
    with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8") as tmp:
        tmp.write(js)
        tmp.flush()
        result = subprocess.run(["node", "--check", tmp.name], capture_output=True, text=True)
    if result.returncode:
        raise SystemExit(f"Inline JavaScript block {index + 1} has a syntax error:\\n{result.stderr}")
    checked += 1

print(f"Android UI regression checks passed; {checked} inline JavaScript blocks syntax-checked.")
