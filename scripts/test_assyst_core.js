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
assert.strictEqual(result.status,'partial');
assert.strictEqual(result.analysisEligible,false);
assert.strictEqual(result.groupCount,2,'different work dates must remain separate groups');
assert(result.groups.every(group=>group.analysisEligible===false),'split reports must not be combined into an eligible report');
const wrongFare=base.map(x=>({...x}));wrongFare[2]={...wrongFare[2],handwrittenRows:wrongFare[2].handwrittenRows.map((r,i)=>({...r,fare:i<2?2500:r.fare}))};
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
const events=app.setEvents([{evidenceVersion:3,evidence:{version:1,verified:true},title:'公式確認イベント',sourceUrl:'https://venue.example/event',dateKey:'2026-12-22',checkedAt:'2026-12-21T08:00:00Z'}],{source:'official'});
assert.strictEqual(events.confirmed,1);
const stations=app.setStations([{name:'名古屋駅',lat:35.17,lon:136.88}],{source:'station-data',status:'confirmed'});
assert.strictEqual(stations.count,1);
assert.strictEqual(app.snapshot().eventCount,1);
assert.strictEqual(app.snapshot().stationCount,1);
const advice=app.buildAdvice({dailyReports:[saved],events:[],stations:[]});
assert.strictEqual(advice.status,'insufficient');
const integratedMemory=new Map([['tsubameEventRecordsV1',JSON.stringify([{evidenceVersion:3,evidence:{version:1,verified:true},title:'保存済み公式イベント',sourceUrl:'https://venue.example/event',dateKey:'2026-12-22',checkedAt:'2026-12-21T08:00:00Z'}])]]);
const integratedStorage={getItem:k=>integratedMemory.has(k)?integratedMemory.get(k):null,setItem:(k,v)=>integratedMemory.set(k,v)};
const integratedScope={getSavedDocuments:()=>base,TSUBAME_STATION_DATA:{stations:[{name:'名古屋駅',lat:35.17,lon:136.88}]},localStorage:integratedStorage};
vm.runInNewContext(source,integratedScope,{filename:'assyst-core-integration.js'});
const integrated=integratedScope.TSUBAME_ASSYST_CORE.create({storage:integratedStorage});
const integratedResult=integrated.connect();
assert.strictEqual(integratedResult.saveStatus,'保存成功');
assert.strictEqual(integrated.snapshot().verifiedEventCount,1);
assert.strictEqual(integrated.snapshot().stationCount,1);
const snapshotAdvice=integrated.buildAdvice({dailyReports:[integratedResult,integratedResult],events:integrated.snapshot().events,stations:integrated.snapshot().stations});
assert(snapshotAdvice.evidence.some(item=>item.title==='保存済み公式イベント'));
const failing=core.create({storage:{getItem:()=>null,setItem:()=>{throw new Error('quota')}}});
assert.strictEqual(failing.ingestDocuments(base).saveStatus,'保存失敗');
assert.strictEqual(core.normalizeDate('2026-02-30'),'');
assert.strictEqual(core.normalizeAmount('12,300円'),12300);
const multi=[...base.map(x=>({...x})),...base.map(x=>({...x,id:x.id+'-2',date:'2026-12-20',rows:x.rows&&x.rows.map(r=>({...r})),handwrittenRows:x.handwrittenRows&&x.handwrittenRows.map(r=>({...r}))}))];
const multiResult=core.reconcileDailyReports(multi);
assert.strictEqual(multiResult.groupCount,2,'multi-day reports must be grouped separately');
assert.deepStrictEqual(Array.from(multiResult.groups.map(x=>x.workDate)),['2026-12-20','2026-12-21']);
assert(multiResult.groups.every(x=>x.documentIds.length===3));
const historyMemory=new Map(),historyStorage={getItem:k=>historyMemory.get(k)||null,setItem:(k,v)=>historyMemory.set(k,v)};
const historyApp=core.create({storage:historyStorage});
const firstIngest=historyApp.ingestDocuments(base);
assert.strictEqual(firstIngest.saveStatus,'保存成功');
const historyCountAfterFirst=historyApp.snapshot().historyCount;
const repeatedIngest=historyApp.ingestDocuments(base);
assert.strictEqual(repeatedIngest.duplicate,true,'same documents must not append duplicate history');
assert.strictEqual(historyApp.snapshot().historyCount,historyCountAfterFirst);
const revised=base.map(x=>({...x}));revised[0].sales=15100;
const revisionResult=historyApp.ingestDocuments(revised);
assert.strictEqual(revisionResult.revision,2,'changed content must create a new revision');
assert.strictEqual(historyApp.snapshot().historyCount,2);
const currentDate=new Date(),dateText=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const today=dateText(currentDate),lastWeek=new Date(currentDate);lastWeek.setDate(lastWeek.getDate()-7);
const priorDate=dateText(lastWeek),slotHour=Math.floor(currentDate.getHours()/2)*2,slotTime=String(slotHour).padStart(2,'0')+':10';
const makeEligibleDocs=(date,suffix)=>[
 {type:'sales',id:'s-'+suffix,date,sales:15000,cashRevenue:10000,uncollectedRevenue:2000},
 {type:'detail',id:'d-'+suffix,date,rows:Array.from({length:5},(_,i)=>({rowNo:i+1,boardTime:slotTime,boardPlace:'名古屋駅',fare:3000,cash:2000,ticket:500,card:500,uncollected:400}))},
 {type:'handwritten',id:'h-'+suffix,date,handwrittenRows:Array.from({length:5},(_,i)=>({rowNo:i+1,fare:3000}))}
];
const eligibleOne=core.reconcileDailyReports(makeEligibleDocs(today,'now'));
const eligibleTwo=core.reconcileDailyReports(makeEligibleDocs(priorDate,'prev'));
const adviceApp=core.create({storage:{getItem:()=>null,setItem:()=>{}}});
const limited=adviceApp.buildAdvice({dailyReports:[eligibleOne,eligibleTwo],events:[],stations:[]});
assert.strictEqual(limited.status,'limited','repeated same-weekday/time pickup should produce a cautious reference');
assert.strictEqual(limited.place,'名古屋駅');
assert(limited.reason.includes('複数日'));

const advisorSource=fs.readFileSync('android/app/src/main/assets/www/time-location-advisor.js','utf8');
assert(advisorSource.includes('eligibleDocumentIds'),'advisor must accept eligibility evidence');
assert(advisorSource.includes('doc.analysisEligible===true'),'advisor must reject unqualified documents');
assert(advisorSource.includes("assystAdvice.status==='insufficient'"),'live view must show Assyst insufficient state');
const integratedHtml=fs.readFileSync('android/app/src/main/assets/www/index.html','utf8');
assert(integratedHtml.includes('assyst.buildAdvice'),'home refresh must call Assyst buildAdvice');
assert(integratedHtml.includes('eligibleIds'),'home/history view must pass eligible document IDs');
const coreSource=fs.readFileSync('android/app/src/main/assets/www/assyst-core.js','utf8');
assert(coreSource.includes('instance.connect();\n     try{'),'save wrapper must refresh evidence before refreshing advice');
assert(coreSource.includes("root.assistantRefreshCurrentAdvice==='function'"),'saved reports must refresh current advice');
assert(coreSource.includes("root.assistantRefreshHistoricalSpots==='function'"),'saved reports must refresh historical spots');

console.log('Assyst core reconciliation, evidence history, event/station adapters and storage-failure tests passed');
