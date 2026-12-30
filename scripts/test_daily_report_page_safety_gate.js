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
  if(ch==='"'||ch==="'"||ch===String.fromCharCode(96)){quote=ch;continue;}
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
assert.ok(classify.includes('canUseReportPageCoordinates(pageStatus)&&geometryData'));
assert.ok(classify.includes('pageStatus,pageEvidence,pageReason'));
const combined=extract('async function openReportBatchCombinedReview()');
assert.ok(combined.includes("if(type==='sales'&&pageCoordinatesAllowed)"));
assert.ok(combined.includes("if(type==='handwritten'&&pageCoordinatesAllowed)"));
assert.ok(combined.includes('currentOcrGeometryData=pageCoordinatesAllowed&&item.geometry?.data'));
const analyze=extract('function analyzeDocumentText(options={})');
assert.ok(analyze.includes('const pageCoordinatesAllowed=canUseReportPageCoordinates'));
assert.ok(analyze.includes('pageCoordinatesAllowed?buildDetailRowsFromGeometry'));
assert.ok(analyze.includes('pageCoordinatesAllowed?buildHandwrittenRowsFromGeometry'));
assert.ok(analyze.includes('page_geometry_unconfirmed'));
assert.ok(analyze.includes('const dateConfirmed=!!fullPageDate&&!!headerDate&&fullPageDate===headerDate'));
const crops=extract('async function readHandwrittenRowsByCrop(item,fullPageOcrData)');
assert.ok(crops.includes('if(!canUseReportPageCoordinates(item?.pageStatus))return [];'));
const sales=extract('async function readBatchSalesCoordinateFields(item)');
assert.ok(sales.includes("if(!canUseReportPageCoordinates(item?.pageStatus))return {status:'page_unconfirmed',values:{}};"));
const reread=extract('async function readReportPhoto()');
assert.ok(reread.includes('if(activeReportBatchIndex===null){currentOcrPageStatus=\'not_applicable\''));
assert.ok(reread.includes('if(type===\'detail\'&&canUseReportPageCoordinates(currentOcrPageStatus))'));
assert.ok(reread.includes('canUseReportPageCoordinates(currentOcrPageStatus)?x.data:null'));
assert.ok(reread.includes('if(type===\'sales\'&&canUseReportPageCoordinates(currentOcrPageStatus)'));
const confirm=extract('function confirmReportBatchResult()');
assert.ok(confirm.includes('原本写真と全文OCRを照合'));
const combinedConfirm=extract('function confirmReportBatchCombinedResult()');
assert.ok(combinedConfirm.includes('3枚それぞれの原本と全文OCRを照合'));
assert.ok(combinedConfirm.includes('pageReviewConfirmed=true'));
const ready=extract('function validateReportBatchReady()');
assert.ok(ready.includes('doc.pageReviewConfirmed!==true'));
assert.ok(java.includes('static Point[] orderCorners'));
assert.ok(java.includes('Math.atan2'));
assert.ok(java.includes('isConvexCyclic'));
assert.ok(java.includes('evidence.put("qualityScore"'));
assert.ok(bridge.includes('payload.put("status","confirmed"'));
assert.ok(bridge.includes('payload.put("status","unconfirmed"'));
assert.ok(bridge.includes('payload.put("status","failed"'));
assert.ok(bridge.includes('payload.put("qualityScore"'));
assert.ok(workflow.includes('test_daily_report_page_safety_gate.js'));
assert.ok(workflow.includes('test_daily_report_opencv_synthetic.py'));
assert.ok(workflow.includes('testDebugUnitTest'));
assert.ok(!workflow.includes('connectedDebugAndroidTest'),'CI must not build/install a debug APK in this no-APK phase');
console.log('Daily report page-state safety gates and canonical bridge contract passed');
