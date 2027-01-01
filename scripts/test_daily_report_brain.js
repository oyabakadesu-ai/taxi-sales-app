'use strict';
const assert=require('node:assert/strict');
require('../android/app/src/main/assets/www/daily-report-brain.js');
const brain=globalThis.TSUBAME_DAILY_REPORT_BRAIN;
assert.ok(brain,'daily report brain must be exposed');
const sales={type:'sales',date:'2026-01-15',uncollectedRevenue:1000,cashRevenue:500,totalRevenue:1500,sales:1200};
const detail={type:'detail',date:'2026-01-15',layout:'compact',rows:[
 {rowNo:1,cash:0,ticket:0,card:101,boardTime:'06:00',alightTime:'06:10',boardPlace:'地点A',alightPlace:'地点B',dispatchMark:'迎'},{rowNo:2,cash:null,ticket:0,card:202},
 {rowNo:3,cash:0,ticket:120,card:183},{rowNo:4,cash:0,ticket:0,card:404},
 {rowNo:5,cash:0,ticket:0,card:505},{rowNo:6,cash:0,ticket:0,card:606}
]};
const hand={type:'handwritten',handwrittenRows:[
 {rowNo:1,amountText:'101',dispatchProvider:'Uber',dispatchStatus:'read',dispatchEvidence:['check_mark:✓','row_text:GO']},{rowNo:2,amountText:'202',sRidePassengerCount:3},{rowNo:3,amountText:'303'},
 {rowNo:4,amountText:'404'},{rowNo:5,amountText:'404'},{rowNo:6,amountText:'606'}
]};
const good=brain.analyze([sales,detail,hand]);
assert.equal(good.status,'conflict','real row mismatch must never be hidden');
assert.equal(good.comparison.conflicts[0].rowNo,5,'row mismatch must retain the exact row number');
assert.equal(good.frontArithmetic.match,true,'front arithmetic must be checked independently');
assert.equal(good.autoCorrected,false,'brain must never silently rewrite a fare');
assert.equal(good.structuredRows.length,6,'brain must return one structured decision per row number');
assert.equal(good.structuredRows.find(row=>row.rowNo===1).status,'matched','brain must expose a matching row decision');
assert.equal(good.structuredRows.find(row=>row.rowNo===5).status,'conflict','brain must expose the conflicting row decision');
assert.equal(good.inputSummary.documents.length,3,'brain must report all three actual document inputs');
assert.equal(good.inputSummary.front.totalRevenue,1500,'brain input summary must include front-page totals');
assert.ok(good.reasoning.length>=3,'brain must explain its reconciliation rules');
assert.equal(good.structuredRows.find(row=>row.rowNo===1).dispatchProvider,'Uber','integrated row must retain the checkmark-mapped dispatch service');
assert.equal(good.structuredRows.find(row=>row.rowNo===1).boardTime,'06:00','integrated AI row must retain printed boarding time');
assert.equal(good.structuredRows.find(row=>row.rowNo===1).alightPlace,'地点B','integrated AI row must retain printed destination');
assert.equal(good.structuredRows.find(row=>row.rowNo===1).printedDispatchMark,'迎','printed pickup mark must remain separate from dispatch service');
assert.equal(good.structuredRows.find(row=>row.rowNo===1).businessCategory,undefined,'unrequested business category must not be emitted');
assert.equal(good.structuredRows.find(row=>row.rowNo===1).paymentMethod,'カード/プリペイド','payment method must be summarized separately from dispatch provider');
assert.equal(good.structuredRows.find(row=>row.rowNo===2).paymentMethod,'一部確認（カード/プリペイド）','partially read payment columns must not be presented as complete');
assert.equal(good.structuredRows.find(row=>row.rowNo===1).dispatchService,'Uber');

assert.equal(good.structuredRows.find(row=>row.rowNo===1).dispatchEvidence.length,1,'only check-mark evidence may be carried into the brain result');
assert.equal(good.structuredRows.find(row=>row.rowNo===1).dispatchEvidence[0],'check_mark:✓');
assert.equal(good.structuredRows.find(row=>row.rowNo===2).dispatchProvider,'','S.RIDE passenger counts are not dispatch evidence');
assert.ok(good.reasoning.some(line=>line.includes('S.RIDE欄の数字')),'brain must explain that S.RIDE digits are passenger counts');
assert.ok(good.reasoning.some(line=>line.includes('手上げは手書きのレ点なしと印字の迎マークなしを両方確認')),'hand-up classification must require confirmed absence in both source documents');

const cancelled=brain.analyze([sales,{...detail,rows:[{rowNo:1,cash:100,ticket:0,card:0,isCancelled:true}]},{type:'handwritten',date:'2026-01-15',handwrittenRows:[{rowNo:1,amountCandidates:['7000','1000'],amountText:'7,000 / 1,000'}]}]);
assert.equal(cancelled.structuredRows[0].status,'cancelled','cancelled rows must be explicitly excluded from AI reconciliation');
assert.equal(cancelled.structuredRows[0].handwrittenAmountYen,null,'ambiguous cancelled amounts must not become a value');

// Date pairing must count unresolved paired rows in the denominator, not inflate the ratio.
const unresolvedPair=brain.analyze([
 sales,
 {type:'detail',date:'2026-01-15',rows:[1,2,3,4,5,6].map(rowNo=>({rowNo,cash:100,ticket:0,card:0}))},
 {type:'handwritten',handwrittenRows:[
  {rowNo:1,amountText:'100'},{rowNo:2,amountText:'100'},
  {rowNo:3,amountText:'100'},{rowNo:4,amountText:'100'},
  {rowNo:5,amountText:''},{rowNo:6,amountText:''}
 ]}
],{storage:{getItem:()=>null}});
assert.equal(unresolvedPair.comparison.matched,4);
assert.equal(unresolvedPair.comparison.compared,6,'pending rows must remain in the date-pairing denominator');
assert.equal(unresolvedPair.comparison.ratio,4/6,'unread rows must not inflate the 80-percent match ratio');
assert.equal(unresolvedPair.dates.handwritten,'','four matches plus two unresolved rows must not inherit a date');

// 11/27-like case: one fare disagreement is preserved among 24 non-cancelled rows.
const day27Printed=Array.from({length:24},(_,i)=>1000+i*100);
const day27Hand=day27Printed.slice();day27Hand[4]=900;
const day27=brain.analyze([
 sales,
 {type:'detail',date:'2026-11-27',rows:day27Printed.map((value,i)=>({rowNo:i+1,cash:value,ticket:0,card:0}))},
 {type:'handwritten',handwrittenRows:day27Hand.map((value,i)=>({rowNo:i+1,amountText:String(value)}))}
],{storage:{getItem:()=>null}});
assert.equal(day27.comparison.matched,23);
assert.equal(day27.comparison.compared,24);
assert.equal(day27.comparison.ratio,23/24);
assert.equal(day27.structuredRows.find(row=>row.rowNo===5).status,'conflict');

// 11/28-like case: cancelled No.20 is excluded; an overwritten No.8 stays ambiguous.
const day28Printed=Array.from({length:25},(_,i)=>({rowNo:i+1,cash:1000+i*100,ticket:0,card:0}));
day28Printed[19]={rowNo:20,isCancelled:true,cash:null,ticket:null,card:null};
const day28Hand=day28Printed.map((row,i)=>({rowNo:i+1,amountText:row.isCancelled?'':String(row.cash)}));
day28Hand[7]={rowNo:8,amountCandidates:[7000,1000],amountText:'7,000 / 1,000'};
const day28=brain.analyze([
 sales,
 {type:'detail',date:'2026-11-28',rows:day28Printed},
 {type:'handwritten',handwrittenRows:day28Hand}
],{storage:{getItem:()=>null}});
assert.equal(day28.structuredRows.find(row=>row.rowNo===20).status,'cancelled');
assert.equal(day28.structuredRows.find(row=>row.rowNo===8).status,'ambiguous','overwritten values must not be auto-selected');
assert.equal(day28.comparison.compared,24,'cancelled No.20 is excluded while unresolved No.8 remains counted');
assert.equal(day28.comparison.pending.length,1);
assert.equal(day28.dates.handwritten,'2026-11-28','the remaining readable rows still exceed the 80-percent pairing threshold');
assert.equal(day28.autoCorrected,false);

// 11/29-like case: one mismatch among 22 rows remains visible after date pairing.
const day29Printed=Array.from({length:22},(_,i)=>1000+i*100);
const day29Hand=day29Printed.slice();day29Hand[0]=1600;
const day29=brain.analyze([
 sales,
 {type:'detail',date:'2026-11-29',rows:day29Printed.map((value,i)=>({rowNo:i+1,cash:value,ticket:0,card:0}))},
 {type:'handwritten',handwrittenRows:day29Hand.map((value,i)=>({rowNo:i+1,amountText:String(value)}))}
],{storage:{getItem:()=>null}});
assert.equal(day29.comparison.matched,21);
assert.equal(day29.comparison.compared,22);
assert.equal(day29.structuredRows.find(row=>row.rowNo===1).status,'conflict');
assert.equal(day29.dates.handwritten,'2026-11-29');
assert.equal(day29.autoCorrected,false);

const matching=brain.analyze([sales,{...detail,rows:detail.rows.map((row,index)=>({...row,card:[101,202,303,404,404,606][index],ticket:0,cash:0}))},hand]);
assert.equal(matching.status,'confirmed','matching, complete documents with valid front arithmetic should confirm');
const partial=brain.printedAmount({cash:100,ticket:null,card:null});
assert.equal(partial.value,null,'blank payment columns must not become zero');
assert.equal(partial.complete,false,'partial payment rows must stay pending');
const small=brain.analyze([sales,{...detail,rows:[{rowNo:1,cash:1,ticket:0,card:0}]},{type:'handwritten',handwrittenRows:[{rowNo:1,amountText:'1'}]}]);
assert.ok(small.issues.some(issue=>issue.code==='SUSPICIOUS_AMOUNT'),'one-yen reads must be flagged for review');
assert.equal(small.autoCorrected,false,'suspicious values must not be auto-corrected');
const memory={value:null,getItem(){return this.value},setItem(_key,value){this.value=value}};
const original=[{type:'detail',layout:'compact',rows:[{rowNo:1,cash:1,ticket:0,card:0}]}];
const corrected=[{type:'detail',layout:'compact',rows:[{rowNo:1,cash:100,ticket:0,card:0}]}];
assert.equal(brain.learnFromConfirmedBatch(memory,original,corrected,{confirmed:true,saved:false}).saved,0,'unsaved changes must not train the brain');
for(let i=0;i<3;i++)brain.learnFromConfirmedBatch(memory,original,corrected,{confirmed:true,saved:true});
const suggestion=brain.suggestCorrection(memory,{field:'cash',layout:'compact',observed:1});
assert.equal(suggestion.available,true,'three confirmed local corrections should create a suggestion');
assert.equal(suggestion.candidate,'100');
assert.equal(suggestion.autoApply,false,'learned values must remain suggestions until human confirmation');
assert.equal(brain.getLearningStats(memory).observations,3);
const learnedReview=brain.analyze([sales,{...detail,rows:[{rowNo:1,cash:1,ticket:0,card:0}]},{type:'handwritten',handwrittenRows:[{rowNo:1,amountText:'100'}]}],{storage:memory});
assert.equal(learnedReview.anomalies[0].suggestion.candidate,'100','the reasoning brain should surface a learned suggestion for human review');
assert.equal(learnedReview.anomalies[0].suggestion.autoApply,false,'learned suggestions must never be silently applied');
// Missing row numbers must never be inferred from array position.
const missingNumberPrinted=Array.from({length:6},(_,i)=>({rowNo:i+1,cash:100*(i+1),ticket:0,card:0}));
delete missingNumberPrinted[2].rowNo;
const missingNumberHand=Array.from({length:6},(_,i)=>({rowNo:i+1,amountText:String(100*(i+1))}));
const missingNumber=brain.analyze([
 sales,
 {type:'detail',date:'2026-01-15',rows:missingNumberPrinted},
 {type:'handwritten',handwrittenRows:missingNumberHand}
],{storage:{getItem:()=>null}});
assert.equal(missingNumber.comparison.matched,5,'five explicitly numbered rows may still match');
assert.equal(missingNumber.comparison.pending.length,2,'the unnumbered printed row and unmatched handwritten row remain separate pending items');
assert.equal(missingNumber.comparison.compared,7,'missing row number must not be paired by array position');
assert.equal(missingNumber.dates.handwritten,'','unresolved row identity must lower the date-pairing ratio');
assert.ok(missingNumber.structuredRows.some(row=>row.rowNo===null&&row.status==='pending'&&row.reason.includes('行番号')),'unnumbered row must be visible as pending');
assert.equal(missingNumber.autoCorrected,false);
const missingHandNumberRows=Array.from({length:6},(_,i)=>({rowNo:i+1,amountText:String(100*(i+1))}));
delete missingHandNumberRows[2].rowNo;
const missingHandNumber=brain.analyze([
 sales,
 {type:'detail',date:'2026-01-15',rows:Array.from({length:6},(_,i)=>({rowNo:i+1,cash:100*(i+1),ticket:0,card:0}))},
 {type:'handwritten',handwrittenRows:missingHandNumberRows}
],{storage:{getItem:()=>null}});
assert.equal(missingHandNumber.comparison.matched,5);
assert.equal(missingHandNumber.comparison.pending.length,2,'missing handwritten row number must not be inferred from its array position');
assert.equal(missingHandNumber.comparison.compared,7);
assert.equal(missingHandNumber.dates.handwritten,'','missing handwritten row number must not create a false date pairing');


// Duplicate row numbers on either side must not be collapsed by Map or arbitrarily paired.
const duplicatePrinted=Array.from({length:6},(_,i)=>({rowNo:i+1,cash:100*(i+1),ticket:0,card:0}));
duplicatePrinted.splice(2,1,{rowNo:3,cash:300,ticket:0,card:0},{rowNo:3,cash:301,ticket:0,card:0});
const duplicateHand=Array.from({length:6},(_,i)=>({rowNo:i+1,amountText:String(100*(i+1))}));
const duplicate=brain.analyze([
 sales,
 {type:'detail',date:'2026-01-15',rows:duplicatePrinted},
 {type:'handwritten',handwrittenRows:duplicateHand}
],{storage:{getItem:()=>null}});
assert.equal(duplicate.comparison.matched,5,'only unique row numbers may be compared');
assert.equal(duplicate.comparison.pending.length,2,'duplicate printed rows must remain unresolved');
assert.equal(duplicate.comparison.compared,7,'duplicate rows must remain in the denominator');
assert.equal(duplicate.dates.handwritten,'','duplicate row numbers must not create a false date pairing');
assert.ok(duplicate.structuredRows.some(row=>row.rowNo===3&&row.status==='pending'&&row.duplicateRowNo),'duplicate row number must be explicitly marked pending');
assert.equal(duplicate.autoCorrected,false);

// Duplicate handwritten row numbers are also unresolved, not silently overwritten.
const duplicateHandRows=Array.from({length:6},(_,i)=>({rowNo:i+1,amountText:String(100*(i+1))}));
duplicateHandRows.splice(2,1,{rowNo:3,amountText:'300'},{rowNo:3,amountText:'301'});
const duplicateHandResult=brain.analyze([
 sales,
 {type:'detail',date:'2026-01-15',rows:Array.from({length:6},(_,i)=>({rowNo:i+1,cash:100*(i+1),ticket:0,card:0}))},
 {type:'handwritten',handwrittenRows:duplicateHandRows}
],{storage:{getItem:()=>null}});
assert.equal(duplicateHandResult.comparison.matched,5);
assert.equal(duplicateHandResult.comparison.pending.length,2);
assert.equal(duplicateHandResult.comparison.compared,7);
assert.equal(duplicateHandResult.dates.handwritten,'','duplicate handwritten row numbers must not be paired by last-write-wins');

// A cancellation in the middle of the sequence is excluded without shifting later rows.
const middleCancelPrinted=Array.from({length:7},(_,i)=>({rowNo:i+1,cash:100*(i+1),ticket:0,card:0}));
middleCancelPrinted[3]={rowNo:4,isCancelled:true,cash:null,ticket:null,card:null};
const middleCancelHand=middleCancelPrinted.filter(row=>!row.isCancelled).map(row=>({rowNo:row.rowNo,amountText:String(row.cash)}));
const middleCancel=brain.analyze([
 sales,
 {type:'detail',date:'2026-01-15',rows:middleCancelPrinted},
 {type:'handwritten',handwrittenRows:middleCancelHand}
],{storage:{getItem:()=>null}});
assert.equal(middleCancel.comparison.matched,6);
assert.equal(middleCancel.comparison.compared,6);
assert.equal(middleCancel.comparison.pending.length,0);
assert.equal(middleCancel.comparison.printedRows,6);
assert.equal(middleCancel.comparison.handwrittenRows,6);
assert.equal(middleCancel.dates.handwritten,'2026-01-15','unique cancelled row must not shift later row associations');

// A duplicate cancelled/active row number is ambiguous; cancellation must not hide the active duplicate.
const duplicateCancel=brain.analyze([
 sales,
 {type:'detail',date:'2026-01-15',rows:[
  {rowNo:1,cash:100,ticket:0,card:0},
  {rowNo:2,cash:200,ticket:0,card:0},
  {rowNo:3,isCancelled:true,cash:null,ticket:null,card:null},
  {rowNo:3,cash:300,ticket:0,card:0},
  {rowNo:4,cash:400,ticket:0,card:0},
  {rowNo:5,cash:500,ticket:0,card:0},
  {rowNo:6,cash:600,ticket:0,card:0}
 ]},
 {type:'handwritten',handwrittenRows:[1,2,3,4,5,6].map(rowNo=>({rowNo,amountText:String(rowNo*100)}))}
],{storage:{getItem:()=>null}});
assert.equal(duplicateCancel.comparison.matched,5);
assert.equal(duplicateCancel.comparison.pending.length,2,'duplicate cancellation and active row must stay unresolved');
assert.ok(duplicateCancel.comparison.pending.every(row=>row.rowNo===3));
assert.equal(duplicateCancel.dates.handwritten,'','ambiguous cancellation must not be silently excluded');

// Missing row numbers must not train cross-page corrections by positional coincidence.
const noNumberOriginal=[{type:'detail',rows:[{cash:1,ticket:0,card:0}]}];
const noNumberCorrected=[{type:'detail',rows:[{cash:100,ticket:0,card:0}]}];
assert.equal(brain.learnFromConfirmedBatch({getItem:()=>null,setItem:()=>{}},noNumberOriginal,noNumberCorrected,{confirmed:true,saved:true}).saved,0,'learning requires an explicit stable row number');
const noNumberHandOriginal=[{type:'handwritten',handwrittenRows:[{amountText:'100'}]}];
const noNumberHandCorrected=[{type:'handwritten',handwrittenRows:[{amountText:'200'}]}];
assert.equal(brain.learnFromConfirmedBatch({getItem:()=>null,setItem:()=>{}},noNumberHandOriginal,noNumberHandCorrected,{confirmed:true,saved:true}).saved,0,'handwritten learning also requires an explicit stable row number');

// Duplicate row numbers on either side must not create correction-learning pairs.
const duplicateDetailBefore=[{type:'detail',rows:[{rowNo:1,cash:1,ticket:0,card:0},{rowNo:1,cash:2,ticket:0,card:0}]}];
const duplicateDetailAfter=[{type:'detail',rows:[{rowNo:1,cash:100,ticket:0,card:0},{rowNo:1,cash:200,ticket:0,card:0}]}];
const duplicateHandBefore=[{type:'handwritten',handwrittenRows:[{rowNo:1,amountText:'100'},{rowNo:1,amountText:'200'}]}];
const duplicateHandAfter=[{type:'handwritten',handwrittenRows:[{rowNo:1,amountText:'300'},{rowNo:1,amountText:'400'}]}];
const duplicateLearningStore={getItem:()=>null,setItem:()=>{}};
assert.equal(brain.learnFromConfirmedBatch(duplicateLearningStore,duplicateDetailBefore,duplicateDetailAfter,{confirmed:true,saved:true}).saved,0,'duplicate printed row numbers must not train positional corrections');
assert.equal(brain.learnFromConfirmedBatch(duplicateLearningStore,duplicateHandBefore,duplicateHandAfter,{confirmed:true,saved:true}).saved,0,'duplicate handwritten row numbers must not train positional corrections');

console.log('Daily report understanding brain tests passed');
