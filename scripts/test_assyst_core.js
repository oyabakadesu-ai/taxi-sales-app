'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('assert');
const source=fs.readFileSync('android/app/src/main/assets/www/assyst-core.js','utf8');
const scope={};vm.runInNewContext(source,scope,{filename:'assyst-core.js'});
const core=scope.TSUBAME_ASSYST_CORE;
assert(core&&core.version===1);
const base=[
 {type:'sales',id:'s1',date:'2026-12-21',sales:15000,cashRevenue:10000,uncollectedRevenue:2000,savedAt:'2026-12-21T01:00:00Z'},
 {type:'detail',id:'d1',date:'2026-12-21',rows:Array.from({length:5},(_,i)=>({rowNo:i+1,fare:3000,cash:2000,ticket:500,card:500,uncollected:400}))},
 {type:'handwritten',id:'h1',date:'2026-12-21',handwrittenRows:Array.from({length:5},(_,i)=>({rowNo:i+1,fare:3000}))}
];
let result=core.reconcileDailyReport(base);
assert.strictEqual(result.status,'confirmed');
assert.strictEqual(result.analysisEligible,true);
assert.strictEqual(result.fareComparison.ratio,1);
const wrongDate=base.map(x=>({...x}));wrongDate[2].date='2026-12-20';
result=core.reconcileDailyReport(wrongDate);
assert.strictEqual(result.status,'conflict');
assert.strictEqual(result.analysisEligible,false);
assert(result.issues.some(x=>x.code==='WORK_DATE_MISMATCH'));
const wrongFare=base.map(x=>({...x}));wrongFare[2]={...wrongFare[2],handwrittenRows:wrongFare[2].handwrittenRows.map((r,i)=>({...r,fare:i===0?2500:r.fare}))};
result=core.reconcileDailyReport(wrongFare);
assert.strictEqual(result.status,'conflict');
assert(result.issues.some(x=>x.code==='FARE_MISMATCH'));
const incomplete=core.reconcileDailyReport(base.slice(0,2));
assert.strictEqual(incomplete.analysisEligible,false);
assert.strictEqual(incomplete.status,'partial');
const memory=new Map();
const storage={getItem:k=>memory.has(k)?memory.get(k):null,setItem:(k,v)=>memory.set(k,v)};
const app=core.create({storage,getDocuments:()=>base});
const saved=app.connect();
assert.strictEqual(saved.saveStatus,'保存成功');
assert.strictEqual(app.snapshot().historyCount,1);
assert.strictEqual(app.snapshot().latest.data.analysisEligible,true);
const events=app.setEvents([{evidenceVersion:3,evidence:{version:1,verified:true},title:'公式確認イベント'}],{source:'official'});
assert.strictEqual(events.confirmed,1);
const stations=app.setStations([{name:'名古屋駅',lat:35.17,lon:136.88}],{source:'station-data',status:'confirmed'});
assert.strictEqual(stations.count,1);
assert.strictEqual(app.snapshot().eventCount,1);
assert.strictEqual(app.snapshot().stationCount,1);
const advice=app.buildAdvice({dailyReports:[saved],events:[],stations:[]});
assert.strictEqual(advice.status,'insufficient');
const failing=core.create({storage:{getItem:()=>null,setItem:()=>{throw new Error('quota')}}});
assert.strictEqual(failing.ingestDocuments(base).saveStatus,'保存失敗');
assert.strictEqual(core.normalizeDate('2026-02-30'),'');
assert.strictEqual(core.normalizeAmount('12,300円'),12300);
console.log('Assyst core reconciliation, evidence history, event/station adapters and storage-failure tests passed');
