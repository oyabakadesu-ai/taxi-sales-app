#!/usr/bin/env python3
"""Regression checks for strict venue-scoped event extraction."""
from pathlib import Path
import re
import subprocess

html = Path("android/app/src/main/assets/www/index.html").read_text(encoding="utf-8")

def extract_function(name):
    match = re.search(r"^function " + re.escape(name) + r"\([^)]*\)\s*\{.*?^\}", html, re.S | re.M)
    if not match:
        raise SystemExit("Missing event evidence helper: " + name)
    return match.group(0)

sources = re.search(r"const NAGOYA_VENUE_SOURCES=\[(.*?)\];", html, re.S)
if not sources:
    raise SystemExit("Priority venue registry is missing")
venues = re.findall(r"\{venue:'([^']+)',url:'([^']+)'\}", sources.group(1))
expected_venues = [
    "IGアリーナ", "バンテリンドーム ナゴヤ", "Port Messe Nagoya", "Aichi Sky Expo",
    "クロコくんホール", "Zepp Nagoya", "COMTEC PORTBASE",
    "Niterra日本特殊陶業市民会館", "センチュリーホール",
]
if [name for name, _ in venues] != expected_venues:
    raise SystemExit("Registered priority venues or their order do not match the approved nine venues")

parser = extract_function("venueParseRegisteredVenueHtml")
for venue in ("IGアリーナ", "バンテリンドーム ナゴヤ", "Port Messe Nagoya", "Aichi Sky Expo",
              "クロコくんホール", "Zepp Nagoya", "COMTEC PORTBASE",
              "Niterra日本特殊陶業市民会館", "センチュリーホール"):
    if "case '" + venue + "'" not in parser:
        raise SystemExit("Venue-specific parser missing: " + venue)
if "全文テキストの汎用抽出は別会場リンク・ニュースを拾うため使わない" not in parser:
    raise SystemExit("Parser must not fall back to unscoped full-page text extraction")

multi_day_parser = extract_function("venueParseMultiDayHtml")
if "venue||''" not in multi_day_parser or "official-multi-day-card" not in multi_day_parser:
    raise SystemExit("Multi-day evidence must be checked against the registered venue")
renderer = extract_function("renderVenueEventPages")
if "if(!freshPage){" not in renderer or "if(!freshPage&&page&&page.error)" in renderer:
    raise SystemExit("Missing venue responses must also fall back to the previous official cache")
if "Array.isArray(activePage.detailPages)" not in renderer or "venueParseRegisteredVenueHtml(detail.html,source.venue)" not in renderer:
    raise SystemExit("Official venue detail pages must also be parsed for event dates and titles")
if renderer.count("venueParseMultiDayHtml(activePage.html,events,source.venue)") < 2:
    raise SystemExit("Fresh and cached multi-day HTML parsing must receive its registered venue")
if renderer.count("venueParseMultiDayHtml(activePage.text,events,source.venue)") < 2:
    raise SystemExit("Fresh and cached multi-day text parsing must receive its registered venue")
if "isTrustedVenueEventRecord({...ev,evidenceVersion:3})" not in renderer:
    raise SystemExit("Event renderer must reject candidates without official evidence")
if "evidenceVersion:3,evidence:ev.evidence" not in renderer:
    raise SystemExit("Verified event evidence must be saved with every event")
if "venueEventDateAllowed(ev,source.venue)" not in renderer:
    raise SystemExit("Event date and venue scope must be checked before saving")
if "venueParseOfficialHtml" in renderer or "venueUpcomingSnippets(activePage.text" in renderer:
    raise SystemExit("Legacy generic parser or text-only fallback is still active")

cache_loader = extract_function("loadEventCalendarCache")
if "isTrustedVenueEventRecord(x)" not in cache_loader:
    raise SystemExit("Old cache records without official evidence must be removed")
if "isRecentVenueEventRecord(x)" not in cache_loader or "||x.stale" in cache_loader:
    raise SystemExit("Expired or unknown-age event records must be removed, not retained as stale")
if "(isRecentVenueEventRecord(e)||e.stale)" in renderer:
    raise SystemExit("Stale event records must not bypass the one-month expiry during rendering")

helpers = "\n".join(extract_function(name) for name in (
    "isVenueEventTitleCandidate", "isVenueNavigationHref", "venueEventHasConflictingLocation",
    "venueMonthContextForNode", "venueEventEvidenceHasDate", "venueEventEvidenceHasDateRange",
    "venueEventEvidenceFromNode", "venueEventEvidenceFromTextLine", "venueMergeTimeValue",
    "isRecentVenueEventRecord",
    "isTrustedVenueEventRecord", "venueEventTitleMatchScore"
))
parser_source = parser
if "venueMergeTimeValue(result[at].startTime,record.startTime)" not in parser_source:
    raise SystemExit("Niterra parser must prefer richer multi-time start values")
if "venueMonthContextForNode(table,yearMonth)" not in parser_source:
    raise SystemExit("Niterra monthly table rows must inherit the table month context")
if "venueMonthContextForNode(node,yearMonth)" not in parser_source:
    raise SystemExit("Venue event rows must inherit their surrounding month heading")
tests = r"""
const assert = require('assert');
assert.strictEqual(isVenueEventTitleCandidate('MORE NEWS','Zepp Nagoya'), false);
assert.strictEqual(isVenueEventTitleCandidate('OTHER','Zepp Nagoya'), false);
assert.strictEqual(isVenueEventTitleCandidate('Zepp Fukuoka','Zepp Nagoya'), false);
for (const title of [
  'KT Zepp Yokohama','Zepp Asia (Zeppアジア) 最新情報','Zepp Divercity (TOKYO)',
  'Zepp Fukuoka','Zepp Hall（中止）','Zepp Kuala Lumpur','Zepp Sapporo',
  'Zepp Shinjuku (TOKYO)','NEWS（中止）','Zeppオフィシャルグッズ オンラインショップ閉鎖のお知らせ',
  'Zeppがアパレルブランド「ZPZP」を始動！','冬季休館のお知らせ'
]) assert.strictEqual(isVenueEventTitleCandidate(title,'Zepp Nagoya'), false, 'noise must be rejected: '+title);
assert.strictEqual(isVenueEventTitleCandidate('M!LK ARENA TOUR 2026-2027','Aichi Sky Expo'), true);
assert.strictEqual(venueEventEvidenceHasDate('2026年12月12日(土)','2026-12-12'), true);
assert.strictEqual(venueEventEvidenceHasDate('2026年12月13日(土)','2026-12-12'), false);
assert.strictEqual(venueEventEvidenceHasDate('12日 公演名','2026-12-12',{year:2026,month:12}), true,
  'day-only official table row must match its explicit December 2026 heading');
assert.strictEqual(venueEventEvidenceHasDate('12日 公演名','2026-11-12',{year:2026,month:12}), false,
  'December day-only row must not match November');
assert.strictEqual(venueEventEvidenceHasDate('12日 公演名','2025-12-12',{year:2026,month:12}), false,
  'day-only row must not match another year');
assert.strictEqual(venueEventEvidenceHasDate('11月12日 公演名','2026-12-12',{year:2026,month:12}), false,
  'explicit conflicting month must override surrounding month context');

// A parent/child DOM fixture: the month heading precedes the table row,
// while a later heading belongs to the next month and must be ignored.
function makeElement(tag,text,children=[]) {
  const el={tagName:String(tag).toUpperCase(),className:'',_text:text||'',children,parentNode:null,ownerDocument:null};
  children.forEach(child=>child.parentNode=el);
  Object.defineProperty(el,'textContent',{get(){return this._text+this.children.map(child=>child.textContent).join('');}});
  el.querySelectorAll=function(selector){
    const selectors=selector.split(',').map(value=>value.trim()),found=[];
    const matches=node=>selectors.some(part=>{
      if(/^[a-z0-9]+$/i.test(part))return node.tagName.toLowerCase()===part.toLowerCase();
      if(part==='[class*="month"]')return String(node.className||'').includes('month');
      if(part==='[class*="Month"]')return String(node.className||'').includes('Month');
      return false;
    });
    const visit=node=>node.children.forEach(child=>{if(matches(child))found.push(child);visit(child);});
    visit(this);return found;
  };
  el.querySelector=function(selector){return this.querySelectorAll(selector)[0]||null;};
  el.closest=function(selector){
    let current=this;
    while(current){if(selector==='table'&&current.tagName==='TABLE')return current;current=current.parentNode;}
    return null;
  };
  el.compareDocumentPosition=function(other){
    const ordered=[];
    const visit=node=>{ordered.push(node);node.children.forEach(visit);};
    visit(this.ownerDocument.documentElement);
    return ordered.indexOf(other)>ordered.indexOf(this)?4:2;
  };
  return el;
}
const priorHeading=makeElement('h2','2026年12月');
const rowNode=makeElement('tr','',[makeElement('td','12日 公演名')]);
const tableNode=makeElement('table','',[makeElement('tbody','',[rowNode])]);
const laterHeading=makeElement('h2','2027年1月');
const rootNode=makeElement('main','',[priorHeading,tableNode,laterHeading]);
const documentNode={documentElement:rootNode,querySelectorAll(selector){return rootNode.querySelectorAll(selector);}};
function attachDocument(node){node.ownerDocument=documentNode;node.children.forEach(attachDocument);}
attachDocument(rootNode);
assert.deepStrictEqual(venueMonthContextForNode(rowNode,{year:2026,month:1}),{year:2026,month:12},
  'a table row must inherit the preceding 2026 December heading, not the following January heading');

assert.strictEqual(isRecentVenueEventRecord({verifiedAt:'2026-01-31T00:00:00Z'},Date.parse('2026-02-28T00:00:00Z')),true,
  'January month-end cache remains valid through the clamped February month-end');
assert.strictEqual(isRecentVenueEventRecord({verifiedAt:'2026-01-31T00:00:00Z'},Date.parse('2026-03-01T00:00:00Z')),false,
  'January month-end cache expires after one calendar month');
assert.strictEqual(isRecentVenueEventRecord({verifiedAt:'2026-01-15T00:00:00Z'},Date.parse('2026-02-15T00:00:00Z')+1),false,
  'cache must expire immediately after its one-month deadline');
assert.strictEqual(isRecentVenueEventRecord({verifiedAt:''},Date.parse('2026-02-15T00:00:00Z')),false,
  'records without a verification timestamp must not be retained');
assert.strictEqual(venueMergeTimeValue('18:00','13:00、18:00'),'13:00、18:00',
  'multiple Niterra start times must replace a single time');
assert.strictEqual(venueMergeTimeValue('13:00、18:00','18:00'),'13:00、18:00',
  'a later single time must not erase multiple Niterra start times');
assert.strictEqual(venueMergeTimeValue('13:00','18:00'),'13:00',
  'equal-information single times must retain stable first-source ordering');

assert.strictEqual(venueEventEvidenceHasDateRange('2026年12月18日～2026年12月20日','2026-12-19'), true);
assert.strictEqual(venueEventEvidenceHasDateRange('2026年12月18日～2026年12月20日','2026-12-21'), false);
assert.strictEqual(venueEventEvidenceHasDateRange('12月18日～20日','2026-12-19'), true);
assert.strictEqual(venueEventHasConflictingLocation('2026年12月12日 M!LK ARENA TOUR Aichi Sky Expo','Aichi Sky Expo'), true);
assert.strictEqual(venueEventHasConflictingLocation('2026年12月12日 M!LK ARENA TOUR Port Messe Nagoya','Aichi Sky Expo'), false);
assert.strictEqual(venueEventHasConflictingLocation('2026年12月12日 Concert Zepp Fukuoka','Zepp Nagoya'), false);
assert.strictEqual(venueEventHasConflictingLocation('会場：名古屋国際会議場','センチュリーホール'), false, 'The whole congress center must not be mistaken for Century Hall');
assert.strictEqual(venueEventHasConflictingLocation('会場：名古屋国際会議場 センチュリーホール','センチュリーホール'), true, 'Century Hall must be explicitly named');
const row = {
  tagName:'TR', className:'',
  textContent:'2026年12月12日 M!LK ARENA TOUR 2026-2027',
  querySelectorAll(selector) {
    if (selector === ':scope > th,:scope > td') return [{},{}];
    return [];
  }
};
const evidence = venueEventEvidenceFromNode('2026-12-12','M!LK ARENA TOUR 2026-2027',row,'Aichi Sky Expo');
assert(evidence && evidence.method === 'official-event-table-row');
const foreignRow = {...row,textContent:'2026年12月12日 Concert Port Messe Nagoya'};
assert.strictEqual(venueEventEvidenceFromNode('2026-12-12','Concert Port Messe Nagoya',foreignRow,'Aichi Sky Expo'), null);
const trusted = {evidenceVersion:3,dateKey:'2026-12-12',title:'M!LK ARENA TOUR 2026-2027',
 evidence:{version:1,method:'official-event-table-row',dateKey:'2026-12-12',title:'M!LK ARENA TOUR 2026-2027',verified:true}};
assert.strictEqual(isTrustedVenueEventRecord(trusted), true);
assert.strictEqual(isTrustedVenueEventRecord({...trusted,evidenceVersion:2}), false);
assert.strictEqual(isTrustedVenueEventRecord({...trusted,evidence:{...trusted.evidence,verified:false}}), false);
assert.strictEqual(isTrustedVenueEventRecord({...trusted,evidence:{...trusted.evidence,method:'official-text-line'}}), false, 'old whole-page text fallback evidence must be discarded');
console.log('Strict venue evidence tests passed');
"""
subprocess.run(["node", "-e", helpers + "\n" + tests], check=True)
print("9-venue source registry, venue-specific parsers, strict cache migration and event filtering validated")
