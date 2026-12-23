#!/usr/bin/env python3
"""Focused regression checks for the registered priority-venue aliases."""
from pathlib import Path
import re
import subprocess
import tempfile

html = Path("android/app/src/main/assets/www/index.html").read_text(encoding="utf-8")

def extract_function(name):
    match = re.search(r"function " + re.escape(name) + r"\([^)]*\)\s*\{.*?\n\}", html, re.S)
    if not match:
        raise SystemExit("Missing event helper: " + name)
    return match.group(0)

venues = re.search(r"const NAGOYA_VENUE_SOURCES=\[(.*?)\];", html, re.S)
if not venues:
    raise SystemExit("Priority venue source list is missing")
registered = re.findall(r"\{venue:'([^']+)',url:'([^']+)'\}", venues.group(1))
if len(registered) != 9:
    raise SystemExit(f"Expected nine registered priority venues, got {len(registered)}")
if not any(name == "クロコくんホール" for name, _ in registered):
    raise SystemExit("Current Croco-kun Hall name is missing from the registered venue list")

helpers = "\n".join(extract_function(name) for name in (
    "eventCategory", "eventPriorityScore", "normalizeVenueEventName",
    "eventRecordKey", "venuePreferredEventTitle", "venueZeppEventIdentityTitle", "venueSameEventRecord",
    "isVenueEventTitleCandidate", "venueEventDateAllowed",
    "dedupeVenueEventRecords", "isTrustedVenueEventRecord"
))
tests = r"""
const assert = require('assert');
assert.strictEqual(normalizeVenueEventName('日本ガイシホール'), 'クロコくんホール');
assert.strictEqual(normalizeVenueEventName('クロコくんホール'), 'クロコくんホール');
assert.strictEqual(normalizeVenueEventName('ポートメッセなごや'), 'Port Messe Nagoya');
assert.strictEqual(eventCategory('通常公演', 'クロコくんホール'), '音楽',
  'Croco-kun Hall must retain the legacy music-venue classification');
const priority = eventPriorityScore({venue:'クロコくんホール', category:'音楽', title:'通常公演'});
assert(priority >= 6, 'Croco-kun Hall must retain venue priority: ' + priority);
const evidence = (dateKey,title) => ({version:1,method:'official-event-card',dateKey,title,verified:true});
const probe = {dateKey:'2026-12-20',title:'NMIXX JAPAN DEBUT SHOWCASE',venue:'日本ガイシホール',evidenceVersion:3,evidence:evidence('2026-12-20','NMIXX JAPAN DEBUT SHOWCASE')};
assert.strictEqual(normalizeVenueEventName(probe.venue), 'クロコくんホール');
assert.strictEqual(isTrustedVenueEventRecord(probe), true, 'official evidence should be trusted');
assert.strictEqual(isVenueEventTitleCandidate(probe.title, probe.venue), true, 'concert title should be eligible');
assert.strictEqual(venueEventDateAllowed(probe, probe.venue), true, 'registered venue/date should be eligible');
const records = dedupeVenueEventRecords([
  {dateKey:'2026-12-20', title:'NMIXX JAPAN DEBUT SHOWCASE', venue:'日本ガイシホール', open:'17:00', start:'18:00', priority:3, evidenceVersion:3, evidence:evidence('2026-12-20','NMIXX JAPAN DEBUT SHOWCASE')},
  {dateKey:'2026-12-20', title:'NMIXX JAPAN DEBUT SHOWCASE', venue:'クロコくんホール', start:'', end:'20:00', priority:0, evidenceVersion:3, evidence:evidence('2026-12-20','NMIXX JAPAN DEBUT SHOWCASE')},
  {dateKey:'2026-12-20', title:'対象外イベント', venue:'未登録会場', start:'10:00', evidenceVersion:3, evidence:evidence('2026-12-20','対象外イベント')}
]);
assert.strictEqual(records.length, 1, 'legacy/current venue duplicates must collapse and unregistered venues must be removed');
assert.strictEqual(records[0].venue, 'クロコくんホール');
assert.strictEqual(records[0].open, '17:00', 'non-empty official times must survive duplicate merging');
assert.strictEqual(records[0].start, '18:00', 'blank duplicate times must not erase official times');
assert.strictEqual(records[0].end, '20:00');
assert.strictEqual(records[0].priority, 3);
console.log('Priority venue alias, category, ranking and cache deduplication checks passed');
"""
with tempfile.NamedTemporaryFile("w", suffix=".cjs", encoding="utf-8") as f:
    f.write("const NAGOYA_VENUE_SOURCES=[" + ",".join("{venue:" + repr(name) + ",url:" + repr(url) + "}" for name, url in registered) + "];\n")
    f.write(helpers + "\n" + tests)
    f.flush()
    subprocess.run(["node", f.name], check=True)
print("Priority venue regression checks passed")
