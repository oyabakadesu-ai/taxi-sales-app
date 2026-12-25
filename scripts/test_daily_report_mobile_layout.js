'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const html=fs.readFileSync('android/app/src/main/assets/www/index.html','utf8');
const start=html.indexOf('function renderReportBatchCombinedReview()');
const end=html.indexOf('function updateReportBatchCombinedCell',start);
assert.ok(start>=0&&end>start,'combined review renderer must exist');
const renderer=html.slice(start,end);
assert.match(renderer,/report-batch-row-card/,'each trip must render as a vertical card');
assert.doesNotMatch(renderer,/min-width:\\s*1080px|overflow-x:\\s*auto/,'combined trip review must not require horizontal scrolling');
for(const label of ['乗車時刻','降車時刻','乗車場所','降車場所','現収','券','カード','印字小計','手書き金額','配車区分','reportBatchFareCompare']){
 assert.ok(renderer.includes(label),'missing mobile row field: '+label);
}
console.log('Daily report combined review mobile row-card layout passed');
