'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const html=fs.readFileSync('android/app/src/main/assets/www/index.html','utf8');
const start=html.indexOf('function renderReportBatchCombinedReview()');
const end=html.indexOf('function updateReportBatchCombinedCell',start);
assert.ok(start>=0&&end>start,'combined review renderer must exist');
const renderer=html.slice(start,end);
assert.match(renderer,/report-batch-row-card/,'each trip must render as a vertical card');
assert.doesNotMatch(renderer,/min-width:\s*1080px|overflow-x:\s*auto/,'combined trip review must not require horizontal scrolling');
for(const label of ['乗車時刻','降車時刻','乗車場所','降車場所','現収','チケット','カード','印字小計','手書き金額','手書き裏面の配車区分（レ点を確認して選択）','印字日報の迎マーク','配車の判定結果','reportBatchFareCompare']){
 assert.ok(renderer.includes(label),'missing mobile row field: '+label);
}
assert.ok(renderer.includes('手書き日報の配車欄にレ点がないことを原本で確認'),'handwritten no-check evidence must be available in the combined review');
assert.ok(renderer.includes('なし（原本で確認）') && renderer.includes('OCRで見つからなかっただけでは「なし」にしません。原本を見て選択してください。'),'printed no-迎 evidence must be explicitly confirmed from the original document');
assert.ok(renderer.includes('手書き日報の配車欄にレ点がないことを原本で確認') && renderer.includes('上の迎マーク欄で「なし」を原本確認した場合だけ「手上げ」'),'hand-up classification must require both original-document confirmations');
const brainStart=html.indexOf('function renderReportBatchBrainStatus(){');
const brainEnd=html.indexOf('function updateReportBatchCombinedCell',brainStart);
assert.ok(brainStart>=0&&brainEnd>brainStart,'combined AI summary renderer must exist');
const brain=html.slice(brainStart,brainEnd);
assert.match(brain,/行ごとの金額・判定は下の乗車カードにまとめています/,'AI summary must point to the single row-card display');
assert.doesNotMatch(brain,/<details open/,'AI evidence details must be collapsed by default');
assert.doesNotMatch(brain,/AIが整理した行ごとの結果|印字OCR：|手書きOCR：/,'duplicate per-row OCR/AI output must not be rendered in the AI summary');
assert.match(brain,/判定の根拠・読み取り情報を見る/,'detailed evidence must remain available on demand');
console.log('Daily report combined review mobile layout and single-source row display passed');
