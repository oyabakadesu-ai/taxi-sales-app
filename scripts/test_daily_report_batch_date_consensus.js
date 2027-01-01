'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('assert');
const html=fs.readFileSync('android/app/src/main/assets/www/index.html','utf8');
const start=html.indexOf('function parseNativeReportDateText(value){');
const end=html.indexOf('async function classifyReportBatchFiles(){',start);
assert(start>=0&&end>start,'date consensus and order-independent composition helpers must exist');
const scope={normalizeOcrDigits:value=>String(value||'')};
vm.runInNewContext(html.slice(start,end),scope,{filename:'report-batch-date-helpers.js'});
const parseHeaderDate=scope.parseNativeReportDateText;
assert.strictEqual(typeof parseHeaderDate,'function');
assert.strictEqual(parseHeaderDate('26/11/28'),'2026-11-28','printed date OCR must parse the complete 26/11/28 form');
assert.strictEqual(parseHeaderDate('26/1/28'),'2026-01-28','single-digit month candidates remain explicit');
assert.strictEqual(parseHeaderDate('26/13/28'),'','invalid month must be rejected');
const reconcile=scope.reconcileReportDateCandidates;
assert.strictEqual(typeof reconcile,'function');
let result=reconcile('2026-11-28','2026-11-28');
assert.strictEqual(result.status,'confirmed');
assert.strictEqual(result.date,'2026-11-28');
result=reconcile('2026-11-28','2026-01-28');
assert.strictEqual(result.status,'conflict');
assert.strictEqual(result.date,'','conflicting dates must never be selected');
result=reconcile('2026-11-28','');
assert.strictEqual(result.status,'unconfirmed');
assert.strictEqual(result.date,'','a missing independent candidate must remain unconfirmed');
result=reconcile('2026-02-30','2026-02-30');
assert.strictEqual(result.status,'unconfirmed','invalid calendar dates must not be accepted');
assert.strictEqual(parseHeaderDate('2026/11/28'),'2026-11-28','four-digit western dates must be parsed');
assert.strictEqual(parseHeaderDate('2026年11月28日'),'2026-11-28','Japanese year/month/day date must be parsed');
assert.strictEqual(parseHeaderDate('令和8年11月28日'),'2026-11-28','Reiwa date must be parsed');
assert.strictEqual(parseHeaderDate('R8年11月28日'),'2026-11-28','short Reiwa era notation must be parsed');
assert.strictEqual(parseHeaderDate('2026/13/28'),'','invalid four-digit dates must be rejected');
assert.strictEqual(parseHeaderDate('令和8年2月30日'),'','invalid Reiwa calendar dates must be rejected');
const headerReaderStart=html.indexOf('async function readNativeDetailHeaderDate(file,status,rotationDegrees=0)');
const headerReaderEnd=html.indexOf('function normalizeReportDateCandidate',headerReaderStart);
assert(headerReaderStart>=0&&headerReaderEnd>headerReaderStart,'header date OCR reader must remain available for diagnostics');
const headerReader=html.slice(headerReaderStart,headerReaderEnd);
assert(headerReader.includes('rawText:result.text'),'header OCR raw text must be preserved for diagnosis');
assert(!headerReader.includes('if(date)return date'),'both crop candidates must be checked before choosing a date');
assert(html.includes('ページ内判定：'),'page-region conflict reason must be visible');
assert(html.includes('ページ内OCR原文：'),'page-region raw OCR must be visible in the local review');
assert(headerReader.includes('buildFullPageDateScanRegions(source.width,source.height)'),'initial batch date OCR must scan the page-wide region grid');
assert(!headerReader.includes("x:.64,y:0,w:.23,h:.055"),'initial batch date OCR must not remain restricted to the old narrow upper-right crop');
assert(!headerReader.includes("x:.61,y:0,w:.30,h:.065"),'initial batch date OCR must not remain restricted to the old wide upper-right crop');
const reconcileHeader=scope.reconcileHeaderDateCandidates;
assert.strictEqual(typeof reconcileHeader,'function');
let headerResult=reconcileHeader([{region:'narrow',rawText:'2026/11/28'},{region:'wide',rawText:'26/11/28'}]);
assert.strictEqual(headerResult.date,'2026-11-28','matching crop readings may provide one header candidate');
headerResult=reconcileHeader([{region:'narrow',rawText:'26/11/28'},{region:'wide',rawText:'26/11/29'}]);
assert.strictEqual(headerResult.date,'','conflicting crop readings must not select the first date');
assert.strictEqual(headerResult.status,'conflict');
assert.strictEqual(scope.reportPageReason('confirmed','',''), '','confirmed rectification must not show an unconfirmed fallback reason');
assert.strictEqual(scope.reportPageReason('unconfirmed','',''), '用紙補正の結果が未確認です','unconfirmed rectification keeps a useful reason');
assert.strictEqual(scope.reportPageReason('failed','四隅を検出できません',{}), '四隅を検出できません','failure reason remains visible');
const docs=[
 {name:'surface',type:'sales',date:'2026-11-28'},
 {name:'printed',type:'detail',date:'2026-11-28'},
 {name:'handwritten',type:'handwritten',date:''}
];
const permutations=[
 [0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]
];
for(const order of permutations){
 const composition=scope.resolveReportBatchComposition(order.map(i=>docs[i]));
 assert.strictEqual(composition.valid,true,'all photo selection orders must produce the same valid composition');
 assert.strictEqual(composition.byType.sales[0].name,'surface');
 assert.strictEqual(composition.byType.detail[0].name,'printed');
 assert.strictEqual(composition.byType.handwritten[0].name,'handwritten');
}
const duplicate=scope.resolveReportBatchComposition([docs[0],docs[0],docs[2]]);
assert.strictEqual(duplicate.valid,false,'duplicate document types must remain blocked');

const reviewFlow=html.slice(html.indexOf('async function classifyReportBatchFiles(){'),html.indexOf('function reportBatchDocByType('));
assert(reviewFlow.includes('const compositionReviewable=composition.oneEach;'),'three classified documents must be reviewable even when date OCR is unresolved');
assert(reviewFlow.includes('combinedButton.disabled=!compositionReviewable'),'date OCR failure must not block opening the review screen');
assert(reviewFlow.includes('if(compositionReviewable){await openReportBatchCombinedReview();}'),'the three-document review must open for manual date confirmation');
assert(reviewFlow.includes('印字明細の日付（原本で確認）'),'the review must expose a manual printed-date field');
const rowEditor=html.slice(html.indexOf('function renderReportBatchCombinedReview(){'),html.indexOf('function renderReportBatchBrainStatus(){'));
assert(rowEditor.includes('Math.max(24,'),'the review must render 24 editable row slots even when OCR geometry is unavailable');
const cellUpdater=html.slice(html.indexOf('function updateReportBatchCombinedCell('),html.indexOf('function confirmReportBatchCombinedResult('));
assert(cellUpdater.includes("type==='detail'&&field==='date'"),'manual printed date must update the detail document date, not create row zero');
assert(cellUpdater.includes('validateReportBatchReady()'),'manual date edits must immediately re-run the save gate');

console.log('Daily report date consensus and all six photo-selection orders passed');
