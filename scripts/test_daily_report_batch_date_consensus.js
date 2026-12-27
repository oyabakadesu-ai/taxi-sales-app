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
console.log('Daily report date consensus and all six photo-selection orders passed');
