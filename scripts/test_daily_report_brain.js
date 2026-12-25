'use strict';
const assert=require('node:assert/strict');
require('../android/app/src/main/assets/www/daily-report-brain.js');
const brain=globalThis.TSUBAME_DAILY_REPORT_BRAIN;
assert.ok(brain,'daily report brain must be exposed');
const sales={type:'sales',date:'2026-11-27',uncollectedRevenue:38640,cashRevenue:5280,totalRevenue:43920,sales:40260};
const detail={type:'detail',date:'2026-11-27',layout:'compact',rows:[
 {rowNo:1,cash:0,ticket:0,card:2500},{rowNo:2,cash:0,ticket:0,card:2100},
 {rowNo:3,cash:0,ticket:120,card:1180},{rowNo:4,cash:0,ticket:0,card:900},
 {rowNo:5,cash:0,ticket:0,card:1000},{rowNo:6,cash:0,ticket:0,card:800}
]};
const hand={type:'handwritten',handwrittenRows:[
 {rowNo:1,amountText:'2500'},{rowNo:2,amountText:'2100'},{rowNo:3,amountText:'1300'},
 {rowNo:4,amountText:'900'},{rowNo:5,amountText:'900'},{rowNo:6,amountText:'800'}
]};
const good=brain.analyze([sales,detail,hand]);
assert.equal(good.status,'conflict','real row mismatch must never be hidden');
assert.equal(good.comparison.conflicts[0].rowNo,5,'row mismatch must retain the exact row number');
assert.equal(good.frontArithmetic.match,true,'front arithmetic must be checked independently');
assert.equal(good.autoCorrected,false,'brain must never silently rewrite a fare');
const matching=brain.analyze([sales,{...detail,rows:detail.rows.map((row,index)=>({...row,card:[2500,2100,1300,900,900,800][index],ticket:0,cash:0}))},hand]);
assert.equal(matching.status,'confirmed','matching, complete documents with valid front arithmetic should confirm');
const partial=brain.printedAmount({cash:100,ticket:null,card:null});
assert.equal(partial.value,null,'blank payment columns must not become zero');
assert.equal(partial.complete,false,'partial payment rows must stay pending');
const small=brain.analyze([sales,{...detail,rows:[{rowNo:1,cash:0,ticket:0,card:1}]},{type:'handwritten',handwrittenRows:[{rowNo:1,amountText:'1'}]}]);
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
const learnedReview=brain.analyze([sales,{...detail,rows:[{rowNo:1,cash:0,ticket:0,card:1}]},{type:'handwritten',handwrittenRows:[{rowNo:1,amountText:'100'}]}],{storage:memory});
assert.equal(learnedReview.anomalies[0].suggestion.candidate,'100','the reasoning brain should surface a learned suggestion for human review');
assert.equal(learnedReview.anomalies[0].suggestion.autoApply,false,'learned suggestions must never be silently applied');
console.log('Daily report understanding brain tests passed');
