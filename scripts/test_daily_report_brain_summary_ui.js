'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync('android/app/src/main/assets/www/index.html','utf8');
const baseline=JSON.parse(fs.readFileSync('test/fixtures/daily-report-save-contract-main.json','utf8'));
assert.equal((html.match(/id="reportBatchBrainStatus"/g)||[]).length,1,'exactly one compact summary target');
const reviewStart=html.indexOf('function renderReportBatchCombinedReview()'),brainStart=html.indexOf('function renderReportBatchBrainStatus(){'),updateStart=html.indexOf('function updateReportBatchCombinedCell',brainStart);
assert.ok(reviewStart>=0&&brainStart>reviewStart&&updateStart>brainStart,'review and AI renderer order');
const review=html.slice(reviewStart,brainStart),brainSource=html.slice(brainStart,updateStart);
assert.ok(review.includes('id="reportBatchBrainStatus"')&&review.includes('renderReportBatchBrainStatus();'));
assert.match(brainSource,/行ごとの金額・判定は下の乗車カードにまとめています/);
assert.match(brainSource,/<details style="margin-top:7px"><summary>/);assert.doesNotMatch(brainSource,/<details open/);
for(const label of ['一致','不一致','未確認','営業日','保存可否','複数候補'])assert.ok(brainSource.includes(label),'missing '+label);
assert.doesNotMatch(brainSource,/validateReportBatchReady\s*\(|saveReviewedReportBatch\s*\(|reportBatchValidation\s*=/,'AI renderer cannot control save gate');
function extractFn(source,name){const starts=['function '+name+'(','async function '+name+'('].map(x=>source.indexOf(x)).filter(x=>x>=0);assert.ok(starts.length,'missing '+name);const st=Math.min(...starts),ends=[source.indexOf('\nfunction ',st+1),source.indexOf('\nasync function ',st+1)].filter(x=>x>=0);return source.slice(st,ends.length?Math.min(...ends):source.length);}
for(const [name,expected] of Object.entries(baseline.functions)){
 if(name==='updateReportBatchCombinedCell'||name==='validateReportBatchReady'||name==='buildCloudBackupJson')continue;
 assert.equal(extractFn(html,name),expected,name+' unchanged');
}
const cloudBuilder=extractFn(html,'buildCloudBackupJson');
assert.ok(cloudBuilder.includes('formatVersion:2'),'Drive sync must retain the v2 format');
assert.ok(cloudBuilder.includes('structured-only-no-photos-or-memos'),'Drive sync must remain structured-data-only');
assert.match(cloudBuilder,/rawText\|rawOcrText\|ocrText\|recognizedText/,'OCR full text must be excluded from Drive sync');
const saveGate=extractFn(html,'validateReportBatchReady');
assert.ok(saveGate.includes('TSUBAME_DAILY_REPORT_FIELD_VALIDATION'),'save gate must use the shared field validator');
assert.ok(saveGate.includes('validator?.inspectRows?.(detail.rows,30)'),'save gate must validate up to 30 printed detail rows');
assert.ok(saveGate.includes('validator?.validateDetailRow?.(d,h)'),'save gate must validate each printed/handwritten row pair');
assert.ok(saveGate.includes('duplicateDetail.length||duplicateHand.length'),'duplicate rows must block saving');
assert.ok(saveGate.includes('detailAudit?.overflow?.length'),'overflow rows must block saving');
assert.ok(saveGate.includes('invalidFields.length'),'untrusted OCR fields must block saving until corrected');
assert.ok(saveGate.includes('mismatches.length'),'printed and handwritten fare conflicts must block saving');
const updatedCell=extractFn(html,'updateReportBatchCombinedCell');
const legacyCell=updatedCell
 .replace(" if(type==='detail'&&field==='date'){\n  doc.date=String(value||'');\n }else","")
 .replace(" if(type==='detail'&&field==='date')validateReportBatchReady();\n","")
 .replace("   const rawField={boardTime:'boardTimeRaw',alightTime:'alightTimeRaw',boardPlace:'boardPlaceRaw',alightPlace:'alightPlaceRaw',cash:'cashRaw',ticket:'ticketRaw',card:'cardRaw'}[field];\n   if(rawField)row[rawField]=value===''?'':String(value);\n","");
assert.equal(legacyCell,baseline.functions.updateReportBatchCombinedCell,'existing sales and row editing behavior must remain unchanged outside the explicit date-confirmation addition');
assert.ok(updatedCell.includes("if(type==='detail'&&field==='date')"),'printed date confirmation must be handled as a distinct edit path');
assert.ok(updatedCell.includes("if(type==='detail'&&field==='date')validateReportBatchReady();"),'manual date changes must re-run the existing save gate');
assert.ok(html.includes(baseline.cloudBackupKeys),'Drive backup keys unchanged');
const cs=html.indexOf('function confirmReportBatchCombinedResult(){'),ce=html.indexOf('function closeReportBatchCombinedReview()',cs),confirm=html.slice(cs,ce);
assert.ok(confirm.indexOf('validateReportBatchReady();')<confirm.indexOf('renderReportBatchBrainStatus();'),'refresh follows validator');
const render=new Function('window','document','escapeHtml',brainSource+'\nreturn renderReportBatchBrainStatus;');
const result={status:'conflict',structuredRows:[],rowDecisionCounts:{matched:4,conflict:2,pending:3,ambiguous:1,cancelled:0},issues:[{code:'WORK_DATE_CONFLICT'},{code:'FARE_ROW_CONFLICT'}],inputSummary:{documents:[{type:'sales',date:'2026-11-27',rowCount:24,textLength:1111},{type:'detail',date:'',rowCount:19,textLength:1602},{type:'handwritten',date:'',rowCount:3,textLength:671}],front:{uncollectedRevenue:38640,cashRevenue:5280,totalRevenue:null,salaryRevenue:40260}},frontArithmetic:null,reasoning:['日付が一致していません']};
const window={TSUBAME_DAILY_REPORT_BRAIN:{analyze:()=>result},reportBatchParsedDocuments:[{type:'sales'},{type:'detail'},{type:'handwritten'}],reportBatchClassification:[{confirmed:true},{confirmed:true},{confirmed:false}],reportBatchValidation:{ready:true,message:'stale previous result'}};
const docsBefore=JSON.stringify(window.reportBatchParsedDocuments),validationBefore=window.reportBatchValidation,target={innerHTML:''},document={getElementById:id=>id==='reportBatchBrainStatus'?target:null};
const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const run=render(window,document,escapeHtml);run();
assert.match(target.innerHTML,/日報専用AIの照合結果/);assert.match(target.innerHTML,/2026-11-27/);assert.match(target.innerHTML,/印字明細/);
assert.ok(target.innerHTML.includes('2/3枚を確認済み'));assert.match(target.innerHTML,/手動確認後に判定/);assert.doesNotMatch(target.innerHTML,/保存可能/);
assert.ok(target.innerHTML.includes('<details'));assert.doesNotMatch(target.innerHTML,/<details open/);
assert.equal(JSON.stringify(window.reportBatchParsedDocuments),docsBefore);assert.equal(window.reportBatchValidation,validationBefore);
window.reportBatchClassification=[{confirmed:true},{confirmed:true},{confirmed:true}];window.reportBatchValidation={ready:false,message:'印字と手書きの金額が一致しません'};run();
assert.match(target.innerHTML,/保存不可/);assert.match(target.innerHTML,/印字と手書きの金額が一致しません/);
window.reportBatchValidation={ready:true,message:'既存保存条件を通過'};run();assert.match(target.innerHTML,/保存可能/);
require('../android/app/src/main/assets/www/daily-report-brain.js');const actualBrain=globalThis.TSUBAME_DAILY_REPORT_BRAIN;assert.ok(actualBrain&&typeof actualBrain.analyze==='function');
const docs=[{type:'sales',date:'2026-01-15',uncollectedRevenue:1000,cashRevenue:500,totalRevenue:1500,sales:1200},{type:'detail',date:'2026-01-15',layout:'compact',rows:[{rowNo:1,cash:0,ticket:0,card:101},{rowNo:2,cash:0,ticket:0,card:202},{rowNo:3,cash:0,ticket:0,card:303},{rowNo:4,cash:0,ticket:0,card:404},{rowNo:5,cash:0,ticket:0,card:505},{rowNo:6,cash:0,ticket:0,card:606}]},{type:'handwritten',date:'2026-01-15',handwrittenRows:[{rowNo:1,amountText:'101'},{rowNo:2,amountText:'202'},{rowNo:3,amountText:'303'},{rowNo:4,amountText:'404'},{rowNo:5,amountText:'505'},{rowNo:6,amountText:'606'}]}];
const before=JSON.stringify(docs);window.TSUBAME_DAILY_REPORT_BRAIN=actualBrain;window.reportBatchParsedDocuments=docs;window.reportBatchClassification=[{confirmed:true},{confirmed:true},{confirmed:true}];window.reportBatchValidation={ready:true,message:'既存チェックOK'};run();
assert.match(target.innerHTML,/3枚の内容を照合できました/);assert.match(target.innerHTML,/2026-01-15/);assert.match(target.innerHTML,/保存可能/);assert.equal(JSON.stringify(docs),before);
assert.ok(html.includes("id=\"reportBatchAiAmount'+no+'\" type=\"text\" readonly"),'AI amount remains readonly');

// Synthetic mixed-quality batch: the AI must keep matched, conflicting, missing,
// ambiguous and cancelled rows distinct without filling unknown values or rewriting input.
const mixedDocs=[
 {type:'sales',date:'2026-01-15',uncollectedRevenue:1000,cashRevenue:500,totalRevenue:1500,sales:1200},
 {type:'detail',date:'2026-01-15',layout:'compact',rows:[
  {rowNo:1,cash:100,ticket:0,card:0},
  {rowNo:2,cash:200,ticket:0,card:0},
  {rowNo:3,cash:300,ticket:null,card:0},
  {rowNo:4,cash:400,ticket:0,card:0},
  {rowNo:5,isCancelled:true,cash:null,ticket:null,card:null}
 ]},
 {type:'handwritten',date:'2026-01-15',handwrittenRows:[
  {rowNo:1,amountText:'100'},
  {rowNo:2,amountText:'250'},
  {rowNo:3,amountText:'300'},
  {rowNo:4,amountCandidates:[400,450]},
  {rowNo:5,amountText:''}
 ]}
];
const mixedBefore=JSON.stringify(mixedDocs);
const mixed=actualBrain.analyze(mixedDocs,{storage:{getItem:()=>null}});
assert.deepEqual(
 mixed.structuredRows.map(row=>[row.rowNo,row.status]),
 [[1,'matched'],[2,'conflict'],[3,'pending'],[4,'ambiguous'],[5,'cancelled']],
 'synthetic mixed batch must classify each row without collapsing distinct states'
);
assert.deepEqual(mixed.rowDecisionCounts,{matched:1,conflict:1,pending:1,ambiguous:1,cancelled:1});
assert.equal(mixed.structuredRows[2].printedAmountYen,null,'partial printed payment must remain unconfirmed');
assert.deepEqual(mixed.structuredRows[3].handwrittenCandidatesYen,[400,450],'ambiguous candidates must remain visible');
assert.equal(mixed.structuredRows[3].handwrittenAmountYen,null,'ambiguous amount must not be selected automatically');
assert.equal(mixed.structuredRows[4].cancelled,true,'cancelled row must remain outside fare confirmation');
assert.equal(mixed.autoCorrected,false,'the AI must never auto-correct synthetic source data');
assert.equal(JSON.stringify(mixedDocs),mixedBefore,'analysis must not mutate synthetic source documents');
// A printed cancelled row must not become pending when the handwritten sheet omits it.
const cancelledMissingHand=actualBrain.analyze([
 {type:'sales',date:'2026-11-28',uncollectedRevenue:1000,cashRevenue:500,totalRevenue:1500},
 {type:'detail',date:'2026-11-28',rows:[
  {rowNo:1,cash:100,ticket:0,card:0},
  {rowNo:2,cash:200,ticket:0,card:0},
  {rowNo:3,isCancelled:true,cash:null,ticket:null,card:null},
  {rowNo:4,cash:400,ticket:0,card:0},
  {rowNo:5,cash:500,ticket:0,card:0},
  {rowNo:6,cash:600,ticket:0,card:0}
 ]},
 {type:'handwritten',handwrittenRows:[
  {rowNo:1,amountText:'100'},{rowNo:2,amountText:'200'},
  {rowNo:4,amountText:'400'},{rowNo:5,amountText:'500'},{rowNo:6,amountText:'600'}
 ]}
],{storage:{getItem:()=>null}});
assert.equal(cancelledMissingHand.comparison.compared,5,'cancelled row omitted from handwriting must be excluded from denominator');
assert.equal(cancelledMissingHand.comparison.ratio,1,'all active rows match');
assert.equal(cancelledMissingHand.comparison.pending.length,0,'cancelled row must not become pending');
assert.equal(cancelledMissingHand.comparison.printedRows,5);
assert.equal(cancelledMissingHand.comparison.handwrittenRows,5);
assert.ok(!cancelledMissingHand.issues.some(issue=>issue.code==='ROW_COUNT_DIFFERENCE'),'cancelled row omission must not be reported as an active row-count mismatch');
assert.equal(mixed.frontArithmetic.match,true,'front-page arithmetic must be checked independently');
assert.equal(mixed.status,'conflict','a real printed/handwritten mismatch must block overall confirmation');
window.TSUBAME_DAILY_REPORT_BRAIN=actualBrain;
window.reportBatchParsedDocuments=mixedDocs;
window.reportBatchClassification=[{confirmed:true},{confirmed:true},{confirmed:false}];
window.reportBatchValidation={ready:false,message:'印字と手書きの金額が一致しません'};
run();
assert.match(target.innerHTML,/矛盾を検出しました/,'compact summary must surface a conflict');
assert.match(target.innerHTML,/2\/3枚を確認済み/,'manual document confirmation count must remain separate from AI row judgement');
assert.match(target.innerHTML,/営業日/,'summary must include the date comparison');
assert.match(target.innerHTML,/手動確認後に判定/,'incomplete manual confirmation must defer save status to the existing validator');
window.reportBatchClassification=[{confirmed:true},{confirmed:true},{confirmed:true}];
run();
assert.match(target.innerHTML,/保存不可/,'existing validator result must control save availability');
assert.match(target.innerHTML,/印字と手書きの金額が不一致/,'summary must show a concise issue label');
assert.match(target.innerHTML,/複数候補：1行/,'ambiguous rows must be summarized without printing duplicate row detail');
assert.match(target.innerHTML,/判定の根拠・読み取り情報を見る/,'raw evidence must stay behind the collapsed details');
assert.equal(JSON.stringify(mixedDocs),mixedBefore,'rendering the summary must not mutate source documents');
assert.equal(window.reportBatchValidation.message,'印字と手書きの金額が一致しません','AI rendering must not alter the existing save validator');

// A date mismatch must remain a hard conflict even when all three documents are present.
const dateMismatch=[
 {type:'sales',date:'2026-01-15',uncollectedRevenue:1000,cashRevenue:500,totalRevenue:1500},
 {type:'detail',date:'2026-01-16',rows:[{rowNo:1,cash:100,ticket:0,card:0}]},
 {type:'handwritten',date:'2026-01-16',handwrittenRows:[{rowNo:1,amountText:'100'}]}
];
const dateResult=actualBrain.analyze(dateMismatch,{storage:{getItem:()=>null}});
assert.equal(dateResult.status,'conflict','sales/detail date mismatch must block confirmation');
assert.equal(dateResult.workDate,'','conflicting dates must not be promoted to a confirmed work date');
assert.ok(dateResult.issues.some(issue=>issue.code==='WORK_DATE_CONFLICT'),'date conflict must have an explicit issue code');
window.reportBatchParsedDocuments=dateMismatch;
window.reportBatchClassification=[{confirmed:true},{confirmed:true},{confirmed:true}];
window.reportBatchValidation={ready:false,message:'営業日が一致しません'};
run();
assert.match(target.innerHTML,/2026-01-15/);
assert.match(target.innerHTML,/2026-01-16/);
assert.match(target.innerHTML,/表面と印字明細の日付が不一致/);
assert.match(target.innerHTML,/保存不可/);
assert.equal(window.reportBatchValidation.ready,false,'date conflict must not override the existing save gate');

// A handwritten back page has no date. Pair it to the printed detail date when
// at least 80% of comparable row amounts match, while preserving every mismatch.
function pairingDocs(printed,handwritten){
 const sales={type:'sales',date:'2026-11-29',uncollectedRevenue:100,cashRevenue:50,totalRevenue:150};
 const detail={type:'detail',date:'2026-11-29',rows:printed.map((amount,rowNo)=>({rowNo:rowNo+1,cash:amount,ticket:0,card:0}))};
 const hand={type:'handwritten',date:'',handwrittenRows:handwritten.map((amount,rowNo)=>({rowNo:rowNo+1,amountText:String(amount)}))};
 return [sales,detail,hand];
}
const baseAmounts=Array.from({length:22},(_,i)=>1000+i*100);
const oneMismatch=baseAmounts.slice();oneMismatch[0]=1600;
const eightyPercent=baseAmounts.slice(0,5),eightyHand=eightyPercent.slice();eightyHand[0]=1500;
const belowEighty=baseAmounts.slice(0,5),belowHand=[1500,1600,1700,1800,1500];
const realPair=actualBrain.analyze(pairingDocs(baseAmounts,oneMismatch),{storage:{getItem:()=>null}});
assert.equal(realPair.comparison.matched,21,'21 of 22 printed/handwritten rows match');
assert.equal(realPair.comparison.ratio,21/22);
assert.equal(realPair.dates.handwritten,'2026-11-29','blank handwritten date must inherit printed detail date at 21/22');
assert.equal(realPair.workDate,'2026-11-29','80-percent pairing must establish the report date');
assert.equal(realPair.status,'conflict','the No.1 fare mismatch must remain a conflict');
assert.ok(realPair.issues.some(issue=>issue.code==='FARE_ROW_CONFLICT'),'mismatch must not be hidden by date pairing');
assert.equal(realPair.structuredRows[0].status,'conflict','mismatched row remains individually reviewable');
const thresholdPair=actualBrain.analyze(pairingDocs(eightyPercent,eightyHand),{storage:{getItem:()=>null}});
assert.equal(thresholdPair.comparison.ratio,.8);
assert.equal(thresholdPair.dates.handwritten,'2026-11-29','exactly 80 percent is accepted for date pairing');
const weakPair=actualBrain.analyze(pairingDocs(belowEighty,belowHand),{storage:{getItem:()=>null}});
assert.ok(weakPair.comparison.ratio<.8);
assert.equal(weakPair.dates.handwritten,'','below 80 percent must not inherit the date');

console.log('Daily report compact AI summary UI and save-boundary tests passed');
