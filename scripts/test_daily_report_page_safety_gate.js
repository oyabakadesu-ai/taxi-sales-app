'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('android/app/src/main/assets/www/index.html','utf8');
const java=fs.readFileSync('android/app/src/main/java/jp/co/tsubame/taxi/OpenCvPageRectifier.java','utf8');
const bridge=fs.readFileSync('android/app/src/main/java/jp/co/tsubame/taxi/MainActivity.java','utf8');
const workflow=fs.readFileSync('.github/workflows/android-apk.yml','utf8');
function extract(signature){
 const start=html.indexOf(signature);assert.notEqual(start,-1,'missing '+signature);
 const close=html.indexOf(')',start),bodyStart=html.indexOf('{',close);
 assert.ok(bodyStart>0,'missing body '+signature);
 let depth=0,quote=null,escaped=false;
 for(let i=bodyStart;i<html.length;i++){
  const ch=html[i];
  if(quote){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch===quote)quote=null;continue;}
  if(ch==='"'||ch==="'"||ch==='\\x60'){quote=ch;continue;}
  if(ch==='{')depth++;else if(ch==='}'&&--depth===0)return html.slice(start,i+1);
 }
 throw new Error('unterminated '+signature);
}
const gate=extract('function canUseReportPageCoordinates(status)');
const context={};vm.runInNewContext(gate+';this.canUse=canUseReportPageCoordinates;',context);
assert.equal(context.canUse('confirmed'),true);
assert.equal(context.canUse('not_applicable'),true,'legacy single-photo OCR path must remain compatible');
assert.equal(context.canUse('unconfirmed'),false);
assert.equal(context.canUse('failed'),false);
const classify=extract('function classifyReportBatchFiles()');
assert.match(classify,/canUseReportPageCoordinates\\(pageStatus\\).*?buildHandwrittenRowsFromGeometry/s);
assert.match(classify,/pageStatus,pageReason,pageEvidence/);
const combined=extract('async function openReportBatchCombinedReview()');
assert.match(combined,/if\\(type==='sales'&&pageCoordinatesAllowed\\)/);
assert.match(combined,/if\\(type==='handwritten'&&pageCoordinatesAllowed\\)/);
assert.match(combined,/currentOcrGeometryData=pageCoordinatesAllowed&&item\\.geometry/);
const analyze=extract('function analyzeDocumentText(options={})');
assert.match(analyze,/const pageCoordinatesAllowed=canUseReportPageCoordinates/);
assert.match(analyze,/pageCoordinatesAllowed\\?buildDetailRowsFromGeometry/);
assert.match(analyze,/pageCoordinatesAllowed\\?buildHandwrittenRowsFromGeometry/);
assert.match(analyze,/page_geometry_unconfirmed/);
const crops=extract('async function readHandwrittenRowsByCrop(item,fullPageOcrData)');
assert.match(crops,/canUseReportPageCoordinates\\(item\\?\\.pageStatus\\)/);
const sales=extract('async function readBatchSalesCoordinateFields(item)');
assert.match(sales,/canUseReportPageCoordinates\\(item\\?\\.pageStatus\\)/);
const confirm=extract('function confirmReportBatchResult()');
assert.match(confirm,/原本写真と全文OCRを照合/);
assert.match(java,/static Point\\[\\] orderCorners/);
assert.match(java,/Math\\.atan2/);
assert.match(java,/isConvexCyclic/);
assert.match(java,/evidence\\.put\\("qualityScore"/);
assert.match(bridge,/payload\\.put\\("status","confirmed"/);
assert.match(bridge,/payload\\.put\\("status","unconfirmed"/);
assert.match(bridge,/payload\\.put\\("status","failed"/);
assert.match(bridge,/payload\\.put\\("qualityScore"/);
assert.match(workflow,/test_daily_report_page_safety_gate\\.js/);
assert.match(workflow,/connectedDebugAndroidTest/);
console.log('Daily report page-state safety gates and canonical bridge contract passed');
