'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('android/app/src/main/assets/www/index.html','utf8');
function extract(name,asyncMode=false){
 const signature=(asyncMode?'async function ':'function ')+name+'(';
 const start=html.indexOf(signature);assert.notEqual(start,-1,'missing '+signature);
 const brace=html.indexOf('{',start);let depth=0,quote=null,escaped=false;
 for(let i=brace;i<html.length;i++){
  const ch=html[i];
  if(quote){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch===quote)quote=null;continue;}
  if(ch==='"'||ch==="'"){quote=ch;continue;}
  if(ch==='{')depth++;
  else if(ch==='}'&&--depth===0)return html.slice(start,i+1);
 }
 throw new Error('unterminated '+name);
}
const keyMatch=html.match(/const KEY='([^']+)';[\s\S]*?const GOAL_KEY='([^']+)';[\s\S]*?const WORK_GOALS_KEY='([^']+)';[\s\S]*?const CLOSE_DAY_KEY='([^']+)';[\s\S]*?const DOCUMENT_KEY='([^']+)'/);
assert.ok(keyMatch,'storage keys must exist');
const [KEY,GOAL_KEY,WORK_GOALS_KEY,CLOSE_DAY_KEY,DOCUMENT_KEY]=keyMatch.slice(1);
const CLOUD_BACKUP_KEYS=[KEY,GOAL_KEY,WORK_GOALS_KEY,CLOSE_DAY_KEY,DOCUMENT_KEY];
function makeRows(count){
 return Array.from({length:count},(_,i)=>({
  rowNo:i+1,boardTime:'06:05',alightTime:'06:15',boardPlace:'名古屋駅',alightPlace:'栄',
  boardTimeRaw:'06:05',alightTimeRaw:'06:15',boardPlaceRaw:'名古屋駅',alightPlaceRaw:'栄',
  cash:i===count-1?null:1030,ticket:100,card:0,
  cashRaw:i===count-1?'':'1030',ticketRaw:'100',cardRaw:'0',
  fare:i===count-1?null:1130
 }));
}
function makeV2(count){
 const rows=makeRows(count);
 rows[0].cash=1030;rows[0].ticket=100;rows[0].card=0;
 return {app:'tsubame-taxi-sales',formatVersion:2,dataType:'structured-only-no-photos-or-memos',
  updatedAt:'2027-01-02T00:00:00.000Z',localStorage:{
   [KEY]:JSON.stringify([{date:'2026-11-27',sales:12000}]),
   [GOAL_KEY]:'500000',[WORK_GOALS_KEY]:JSON.stringify({work:22,day:11,night:11}),
   [CLOSE_DAY_KEY]:'15',
   [DOCUMENT_KEY]:JSON.stringify([
    {id:'detail-'+count,type:'detail',date:'2026-11-27',rows},
    {id:'hand-'+count,type:'handwritten',date:'2026-11-27',
     handwrittenRows:[{rowNo:1,amountText:'1130',dispatchProvider:'GO',dispatchStatus:'manual'}]}
   ])
  }};
}
function runtime(existingDocs=[]){
 const store={
  [KEY]:JSON.stringify([{date:'2026-11-26',sales:9000}]),
  [DOCUMENT_KEY]:JSON.stringify(existingDocs),
  [GOAL_KEY]:'existing-goal'
 };
 const localStorage={
  getItem:k=>Object.prototype.hasOwnProperty.call(store,k)?store[k]:null,
  setItem:(k,v)=>{store[k]=String(v)},
  removeItem:k=>{delete store[k]}
 };
 const elements={cloudSyncStatus:{textContent:''},cloudBackupImportFile:{value:'selected.json'}};
 const context={
  KEY,GOAL_KEY,WORK_GOALS_KEY,CLOSE_DAY_KEY,DOCUMENT_KEY,CLOUD_BACKUP_KEYS,
  localStorage,document:{getElementById:id=>elements[id]||null},
  console:{error:()=>{}},JSON,Date,confirm:()=>true,load:()=>JSON.parse(localStorage.getItem(KEY)||'[]'),
  getSavedDocuments:()=>JSON.parse(localStorage.getItem(DOCUMENT_KEY)||'[]'),
  mergeBackupArray:(a,b,keyFn)=>{const m=new Map();[...a,...b].forEach((x,i)=>m.set(String(keyFn(x,i)),x));return [...m.values()]},
  refresh:()=>{},restoreEntryDraft:()=>{},renderSavedDocuments:()=>{}
 };
 vm.createContext(context);
 vm.runInContext(extract('importCloudBackupV2',true),context);
 return {context,store,elements};
}
async function restore(count){
 const old={id:'legacy-doc',type:'detail',date:'2026-11-26',rows:[{rowNo:1,cash:500}]};
 const r=runtime([old]),b=makeV2(count);
 await r.context.importCloudBackupV2({size:JSON.stringify(b).length,text:async()=>JSON.stringify(b)});
 const docs=JSON.parse(r.store[DOCUMENT_KEY]);
 const d=docs.find(x=>x.id==='detail-'+count),h=docs.find(x=>x.id==='hand-'+count);
 assert.ok(d);assert.ok(h);assert.equal(d.rows.length,count);
 assert.equal(d.rows[0].boardTime,'06:05');assert.equal(d.rows[0].boardPlace,'名古屋駅');
 assert.equal(d.rows[0].cash,1030);assert.equal(d.rows[0].ticket,100);assert.equal(d.rows[0].card,0);
 assert.equal(d.rows[count-1].cash,null,'unknown must remain null');
 assert.equal(d.rows[count-1].cashRaw,'','unknown raw must remain blank');
 assert.equal(d.rows[count-1].card,0,'explicit zero must remain zero');
 assert.equal(h.handwrittenRows[0].amountText,'1130');assert.equal(h.handwrittenRows[0].dispatchProvider,'GO');
 assert.equal(docs.find(x=>x.id==='legacy-doc').rows[0].cash,500,'legacy data must remain');
 assert.equal(docs.filter(x=>x.id===d.id).length,1,'same ID must not duplicate');
 assert.equal(r.store[GOAL_KEY],'existing-goal','existing settings must not be overwritten');
 assert.match(r.elements.cloudSyncStatus.textContent,/復元しました/);
 assert.equal(r.elements.cloudBackupImportFile.value,'');
}
async function rejectsWithoutMutation(payload,pattern){
 const r=runtime([]),before=JSON.stringify(r.store);
 await r.context.importCloudBackupV2({size:JSON.stringify(payload).length,text:async()=>JSON.stringify(payload)});
 assert.match(r.elements.cloudSyncStatus.textContent,pattern);
 assert.equal(JSON.stringify(r.store),before,'rejected import must not mutate existing data');
}
(async()=>{
 await restore(24);await restore(30);
 const bad=makeV2(24);const rows=JSON.parse(bad.localStorage[DOCUMENT_KEY]);rows[0].rows[1].rowNo=1;bad.localStorage[DOCUMENT_KEY]=JSON.stringify(rows);
 await rejectsWithoutMutation(bad,/重複/);
 const v1={app:'tsubame-taxi-sales',formatVersion:1,localStorage:{}};
 await rejectsWithoutMutation(v1,/v2バックアップ/);
 const withPhotos=makeV2(24);withPhotos.photos=[];
 await rejectsWithoutMutation(withPhotos,/写真を含む/);
 const overflow=makeV2(24);const overflowDocs=JSON.parse(overflow.localStorage[DOCUMENT_KEY]);for(let rowNo=25;rowNo<=31;rowNo++)overflowDocs[0].rows.push({rowNo,cash:1});overflow.localStorage[DOCUMENT_KEY]=JSON.stringify(overflowDocs);
 await rejectsWithoutMutation(overflow,/30行まで/);
 const cancelled=runtime([]);cancelled.context.confirm=()=>false;
 const before=JSON.stringify(cancelled.store),b=makeV2(24);
 await cancelled.context.importCloudBackupV2({size:JSON.stringify(b).length,text:async()=>JSON.stringify(b)});
 assert.equal(JSON.stringify(cancelled.store),before,'cancel must not mutate data');
 console.log('Google Drive v2 restore tests passed: 24/30 rows, manual edits, null vs zero, legacy preservation, duplicate protection, v1 separation, photos rejection and cancellation.');
})().catch(error=>{console.error(error);process.exitCode=1;});
