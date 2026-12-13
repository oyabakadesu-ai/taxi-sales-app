#!/usr/bin/env python3
"""Static regression checks for the Android WebView UI."""
from pathlib import Path
from html.parser import HTMLParser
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

# Verify that every fixed direct child of <main> has an explicit destination.
class MainChildParser(HTMLParser):
    VOID_TAGS = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.in_main = False
        self.stack = []
        self.children = []
        self.current = None
        self.capture_heading = False

    def handle_starttag(self, tag, attrs):
        if not self.in_main:
            if tag == "main":
                self.in_main = True
            return
        if not self.stack:
            values = dict(attrs)
            self.current = {
                "tag": tag,
                "id": values.get("id", ""),
                "heading": "",
            }
            self.children.append(self.current)
        if tag == "h2" and len(self.stack) == 1:
            self.capture_heading = True
        if tag not in self.VOID_TAGS:
            self.stack.append(tag)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_data(self, data):
        if self.capture_heading and self.current is not None:
            self.current["heading"] += data

    def handle_endtag(self, tag):
        if not self.in_main:
            return
        if tag == "main" and not self.stack:
            self.in_main = False
            self.current = None
            return
        if tag == "h2":
            self.capture_heading = False
        for index in range(len(self.stack) - 1, -1, -1):
            if self.stack[index] == tag:
                del self.stack[index:]
                break
        if not self.stack:
            self.current = None


layout_parser = MainChildParser()
layout_parser.feed(source)
if not layout_parser.children:
    raise SystemExit("Could not inspect direct children of the Android main element")

navigation = re.search(r"function setupAppNavigation\\(\\)\\s*\\{(.*?)\\n\\}", source, re.S)
if not navigation:
    raise SystemExit("Android page navigation setup is missing")
navigation = navigation.group(1)

expected_destinations = {
    "currentAdvicePanel": "home",
    "eventCalendarPanel": "events",
    "nearbyStationsPanel": "home",
    "railDisruptionPanel": "home",
    "nagoyaShipArrivalsPanel": "home",
    "cloudBackupSettingsPanel": "settings",
    "period": "homeGoalPanel",
    "homeGoalPanel": "home",
    "recentWorkPanel": "home",
    "analytics": "analysisDetailContent",
    "analysisDetailPanel": "analysis",
    "dispatchAnalysisPanel": "analysisDetailContent",
    "entry": "reports",
    "cameraGuide": "body",
    "records": "reports",
    "photo": "reports",
}
for child in layout_parser.children:
    if child["tag"] == "footer":  # Shared footer stays outside the six page containers.
        continue
    child_id = child["id"]
    if child_id == "":  # The quick-action section is identified by its heading.
        if child["tag"] == "section" and child["heading"].strip() == "メニュー":
            if "pages.settings.appendChild(menuSection)" not in navigation:
                raise SystemExit("Home quick actions must be moved to the settings page")
            continue
        raise SystemExit(f"Unassigned direct child of <main>: <{child['tag']}>")
    destination = expected_destinations.get(child_id)
    if destination is None:
        raise SystemExit(f"Unmapped direct child of <main>: #{child_id}")
    if destination == "homeGoalPanel" and "if(goalPanel&&periodEl)goalPanel.appendChild(periodEl)" not in navigation:
        raise SystemExit("The period selector must stay inside the home sales-goal panel")
    if destination == "body" and "document.body.appendChild(camera)" not in navigation:
        raise SystemExit("The camera guide must be moved outside the page containers")
    if destination == "analysisDetailContent" and "['analytics','dispatchAnalysisPanel'].forEach(id=>{const el=document.getElementById(id);if(el&&detailContent)detailContent.appendChild(el)})" not in navigation:
        raise SystemExit("Analysis source panels must be moved into the analysis page detail container")
    if destination not in ("homeGoalPanel", "body", "analysisDetailContent"):
        direct = f"move('{child_id}','{destination}')"
        grouped = f"move(id,'{destination}')"
        if direct not in navigation and not (grouped in navigation and child_id in navigation):
            raise SystemExit(f"Direct child #{child_id} is not assigned to page '{destination}'")

required_page_contracts = (
    "const pageContracts={",
    "home:['currentAdvicePanel','homeGoalPanel','recentWorkPanel','nearbyStationsPanel','railDisruptionPanel','nagoyaShipArrivalsPanel']",
    "events:['eventCalendarPanel']",
    "reports:['entry','records','photo']",
    "analysis:['analysisOverviewPanel','analysisDetailPanel']",
    "performance:['performanceCalendarPanel']",
    "settings:['cloudBackupSettingsPanel']",
    "owningPage(el)!==page",
)
for contract in required_page_contracts:
    if contract not in navigation:
        raise SystemExit("Runtime page ownership check is incomplete: " + contract)

if "appUnassignedWarning" not in navigation or "pages.home.appendChild(el)" not in navigation:
    raise SystemExit("Unassigned content must remain visible with a warning instead of being hidden")
if "bucket.hidden=true" in navigation or "appUnassignedContent" in navigation:
    raise SystemExit("Unassigned content must not be silently hidden in a detached bucket")
for page in ("home", "events", "reports", "analysis", "performance", "settings"):
    if f'data-page="{page}"' not in source:
        raise SystemExit(f"Navigation button is missing for page: {page}")
if "window.addEventListener('popstate'" not in navigation:
    raise SystemExit("Android page back navigation must restore the previous page")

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
