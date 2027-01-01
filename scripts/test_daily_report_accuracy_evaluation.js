'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
require('../android/app/src/main/assets/www/daily-report-brain.js');
require('../android/app/src/main/assets/www/daily-report-accuracy-evaluation.js');
const api=globalThis.TSUBAME_DAILY_REPORT_ACCURACY;assert.ok(api);
const sharedDocs=[
 {type:'sales',date:'2026-11-27',uncollectedRevenue:1000,cashRevenue:500,totalRevenue:1500,sales:1200},
 {type:'detail',date:'2026-11-27',rows:[{rowNo:1,cash:100,ticket:0,card:0},{rowNo:2,cash:200,ticket:0,card:0},{rowNo:3,cash:100,ticket:0,card:0,isCancelled:true}]},
 {type:'handwritten',date:'2026-11-27',handwrittenRows:[{rowNo:1,amountText:'100',amountCandidates:['100']},{rowNo:2,amountText:'250',amountCandidates:['250']},{rowNo:3,amountText:'7,000 / 1,000',amountCandidates:['7000','1000']}]}
];
globalThis.reportBatchParsedDocuments=sharedDocs;
globalThis.reportBatchClassification=[
 {type:'sales',name:'front.webp',file:{name:'front.webp'},imageWidth:1037,imageHeight:1536,geometry:{data:{words:[{text:'表面'}]}}},
 {type:'detail',name:'printed.webp',file:{name:'printed.webp'},imageWidth:1059,imageHeight:1536,geometry:{data:{words:[{text:'印字'}]}}},
 {type:'handwritten',name:'hand.webp',file:{name:'hand.webp'},imageWidth:1033,imageHeight:1536,geometry:{data:{words:[{text:'手書き'}]}}}
];
const context=api.buildBrainContext();
assert.equal(context.summary.frontArithmetic.match,true,'shared AI pipeline must check the front-page arithmetic');
assert.equal(context.rows.find(x=>x.rowNo===1).handwrittenAmountYen,100,'AI result must come from the parsed handwritten document');
assert.equal(context.rows.find(x=>x.rowNo===2).status,'conflict','AI must expose row-level disagreement');
assert.equal(context.rows.find(x=>x.rowNo===3).status,'cancelled','cancelled rows must be excluded');
sharedDocs[1].date='2026-11-28';
const blocked=api.buildBrainContext();
assert.equal(blocked.rows.length,0,'AI matching must remain blocked when printed date is not confirmed for selected work date');
assert.match(blocked.summary.decision,/日付/,'blocked AI result must explain the date mismatch');
sharedDocs[1].date='2026-11-27';

const source=fs.readFileSync(require.resolve('../android/app/src/main/assets/www/daily-report-accuracy-evaluation.js'),'utf8');
for(const forbidden of ['fetch(','XMLHttpRequest','sendBeacon','WebSocket'])assert.equal(source.includes(forbidden),false,'accuracy evaluator must not use external network APIs: '+forbidden);
assert.match(source,/日報専用AIは未照合：/,'completion status must show why AI matching is blocked');
const entries=[];for(let n=1;n<=24;n++)entries.push({workDate:'2026-11-27',rowNo:n,amountYen:1000+n,status:'confirmed',cropBoxXYXY:[10,10,100,40]});
for(let n=1;n<=25;n++)entries.push({workDate:'2026-11-28',rowNo:n,amountYen:n===20?null:1000+n,status:n===20?'cancelled':'confirmed',cropBoxXYXY:[10,10,100,40]});
const pack={format:'tsubame-daily-report-ground-truth',schemaVersion:1,imageSpecs:{'2026-11-27':{filename:'hand27.webp',width:1033,height:1536},'2026-11-28':{filename:'hand28.webp',width:1099,height:1536}},entries};
assert.deepEqual(api.validate(pack),{ok:true,confirmed:48,cancelled:1});
assert.equal(api.validate({...pack,entries:entries.slice(1)}).ok,false);
assert.equal(api.validate({...pack,entries:entries.map(x=>x.status==='cancelled'?{...x,amountYen:0}:x)}).ok,false);
assert.equal(api.validate({...pack,entries:entries.concat(entries[0])}).ok,false);
assert.deepEqual(api.tokens('金額 １，２００円'),[1200]);
assert.deepEqual(api.tokens('取消 7,000 / 残額 1,000'),[7000,1000]);
assert.deepEqual(api.tokens('文字だけ'),[]);
const s=api.score([{status:'confirmed',amountYen:1200,mlkitPrediction:1200},{status:'confirmed',amountYen:900,mlkitPrediction:800},{status:'confirmed',amountYen:500,mlkitPrediction:null},{status:'cancelled',amountYen:null,mlkitPrediction:0}],'mlkitPrediction');
assert.equal(s.eligible,3);assert.equal(s.decided,2);assert.equal(s.correct,1);assert.equal(s.wrong,1);assert.equal(s.unresolved,1);assert.equal(s.accuracy,.5);assert.equal(s.coverage,2/3);
assert.equal(api.brainValue({amountText:'1,200',amountCandidates:['1200']}),1200);assert.equal(api.brainValue({amountText:'7,000 / 1,000',amountCandidates:['7000','1000']}),null);
assert.equal(api.dateFromText('営業日報 26/11/27'),'2026-11-27');
assert.equal(api.dateFromText('26/11/28'),'2026-11-28');
assert.equal(api.dateFromText('日付不明'),'');
const memoryStorage=(()=>{const data={};return {getItem:k=>Object.prototype.hasOwnProperty.call(data,k)?data[k]:null,setItem:(k,v)=>{data[k]=v;},data};})();
const day27=Array.from({length:24},(_,i)=>({workDate:'2026-11-27',rowNo:i+1,status:'confirmed',amountYen:1000+i,mlkitPrediction:1000+i,brainPrediction:1000+i}));
const day28=Array.from({length:25},(_,i)=>i+1===20?{workDate:'2026-11-28',rowNo:20,status:'cancelled',amountYen:null,mlkitPrediction:null,brainPrediction:null}:{workDate:'2026-11-28',rowNo:i+1,status:'confirmed',amountYen:2000+i,mlkitPrediction:2000+i,brainPrediction:2000+i});
assert.equal(api.writeHistory(memoryStorage,'2026-11-27',day27,{status:'ok'}),true,'day 27 result must persist locally');
assert.equal(api.writeHistory(memoryStorage,'2026-11-28',day28,{status:'ok'}),true,'day 28 result must persist locally');
assert.equal(api.readHistory(memoryStorage,'2026-11-27').rows.length,24,'switching back must restore day 27 rows');
assert.equal(api.readHistory(memoryStorage,'2026-11-28').rows.length,25,'switching to day 28 must restore day 28 including cancellation');
const actualDay28Rows=api.rowsForDate(entries,'2026-11-28');
assert.equal(actualDay28Rows.length,25,'evaluation run must retain all 25 date rows in history');
assert.equal(actualDay28Rows.filter(x=>x.status==='confirmed').length,24,'only 24 active rows should be sent to OCR scoring');
assert.equal(actualDay28Rows.find(x=>x.rowNo===20).status,'cancelled','the canceled No.20 must remain explicitly recorded');
assert.equal(actualDay28Rows.find(x=>x.rowNo===20).mlkitPrediction,null,'canceled rows must never receive an OCR prediction');
const history=JSON.parse(memoryStorage.getItem(api.historyKey));
const combined=api.combinedScore('mlkitPrediction',history,'2026-11-27',day27);
assert.equal(combined.eligible,48,'cancelled row must not enter the scoring denominator');
assert.equal(combined.decided,48);
assert.equal(combined.correct,48);
assert.equal(combined.wrong,0);
assert.equal(combined.uniqueRows,48);
assert.equal(combined.duplicateRows,0);
assert.equal(combined.pass,true,'48/48 with no wrong reading must pass');
const thresholdDay28=day28.map((x,i)=>x.status==='confirmed'&&i>=21?{...x,mlkitPrediction:null}:x);
const threshold=api.combinedScore('mlkitPrediction',{'2026-11-28':{rows:thresholdDay28}},'2026-11-27',day27);
assert.equal(threshold.decided,44);
assert.equal(threshold.correct,44);
assert.equal(threshold.unresolved,4);
assert.equal(threshold.pass,true,'44 correct and four unresolved must meet the threshold');
const wrongRows=day27.map((x,i)=>i===0?{...x,mlkitPrediction:x.amountYen+100}:x);
assert.equal(api.combinedScore('mlkitPrediction',{'2026-11-28':{rows:day28}},'2026-11-27',wrongRows).pass,false,'any decided wrong amount must fail');
const duplicateRows=day27.concat(day27[0]);
const duplicate=api.combinedScore('mlkitPrediction',{'2026-11-28':{rows:day28}},'2026-11-27',duplicateRows);
assert.equal(duplicate.duplicateRows,1);
assert.equal(duplicate.pass,false,'duplicate row numbers must fail even if all 48 keys are represented');
const missingRows=day27.filter(x=>x.rowNo!==1);
assert.equal(api.combinedScore('mlkitPrediction',{'2026-11-28':{rows:day28}},'2026-11-27',missingRows).pass,false,'a missing expected row must fail');
const badCancel=day27;
assert.equal(api.combinedScore('mlkitPrediction',{},'2026-11-27',badCancel).pass,false,'the cancelled row must be explicitly present and excluded');
const extraCancelled=day28.concat({workDate:'2026-11-27',rowNo:99,status:'cancelled',amountYen:null,mlkitPrediction:null,brainPrediction:null});
const extraCancelResult=api.combinedScore('mlkitPrediction',{'2026-11-28':{rows:day28}},'2026-11-27',day27.concat(extraCancelled.filter(x=>x.workDate==='2026-11-27')));
assert.equal(extraCancelResult.unexpectedRows,1,'unexpected cancelled rows must be counted as extra rows');
assert.equal(extraCancelResult.pass,false,'unexpected cancelled rows must fail the 48-row gate');
const wrongCancelStatus=day28.map(x=>x.rowNo===20?{...x,status:'confirmed',amountYen:0,mlkitPrediction:0}:x);
assert.equal(api.combinedScore('mlkitPrediction',{'2026-11-28':{rows:wrongCancelStatus}},'2026-11-27',day27).pass,false,'the expected No.20 cancellation must not be accepted as a confirmed amount');

const mlkitPath=require.resolve('../android/app/src/main/assets/www/mlkit-evaluation.js');
const mlkitSource=fs.readFileSync(mlkitPath,'utf8');
require(mlkitPath);
const sharedOcr=globalThis.TSUBAME_MLKIT_EVALUATION.getResults();
assert.equal(sharedOcr.length,3,'accuracy evaluation must reuse the existing three selected photos');
assert.equal(sharedOcr.find(x=>x.documentType==='手書き裏面').sourceFile.name,'hand.webp','handwritten crop scoring must reuse the original selected file');
assert.equal(sharedOcr.find(x=>x.documentType==='印字明細').words[0].text,'印字','OCR geometry must be reused from the existing batch');
assert.doesNotMatch(mlkitSource,/mlkitEval(Front|Printed|Hand)/,'ML Kit evaluation must not create a second set of photo selectors');
assert.match(mlkitSource,/reportBatchClassification/,'ML Kit evaluation must read the existing report batch');
assert.match(source,/appPage-reports/,'accuracy evaluation must live on the daily report page');
assert.doesNotMatch(source,/hand\.imageWidth!==spec\.width/,'processed ML Kit geometry dimensions must not be compared to original-photo label dimensions');
assert.match(source,/img\.naturalWidth!==spec\.width\|\|img\.naturalHeight!==spec\.height/,'label crop dimensions must be checked against the loaded original photo');
assert.doesNotMatch(source,/appPage-settings/,'accuracy evaluation must not be attached to settings');
assert.ok(source.includes('function setRunStatus(status,message)'), 'evaluation must expose explicit not-run/running/complete/error states');
assert.ok(source.includes("setRunStatus('running'"), 'evaluation must mark its running state');
assert.ok(source.includes("setRunStatus('complete'"), 'evaluation must mark completion');
assert.ok(source.includes("setRunStatus('error'"), 'evaluation must mark failures');
console.log('Daily report local accuracy evaluation tests passed');
