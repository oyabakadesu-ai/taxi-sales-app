'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const html=fs.readFileSync('android/app/src/main/assets/www/index.html','utf8');
function extract(name){
 const signature='function '+name+'(';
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
const match=html.match(/const KEY='([^']+)';[\s\S]*?const GOAL_KEY='([^']+)';[\s\S]*?const WORK_GOALS_KEY='([^']+)';[\s\S]*?const CLOSE_DAY_KEY='([^']+)';[\s\S]*?const DOCUMENT_KEY='([^']+)'/);
assert.ok(match,'storage keys missing');
const [KEY,GOAL,WORK,CLOSE,DOC]=match.slice(1);
const keys=[KEY,GOAL,WORK,CLOSE,DOC];
function makeRows(n){
 return Array.from({length:n},(_,i)=>({
  rowNo:i+1,lineNo:i+1,
  boardTime:'06:05',alightTime:'06:15',
  boardPlace:'名古屋駅',alightPlace:'栄',
  boardTimeRaw:'06:05',alightTimeRaw:'06:15',
  boardPlaceRaw:'名古屋駅',alightPlaceRaw:'栄',
  cash:i===n-1?null:1030,ticket:100,card:0,
  cashRaw:i===n-1?'':'1030',ticketRaw:'100',cardRaw:'0',
  fare:i===n-1?null:1130
 }));
}
function makeDocs(n){
 const rows=makeRows(n);
 rows[0].boardTime='06:12';rows[0].boardTimeRaw='06:12';
 rows[0].boardPlace='金山';rows[0].boardPlaceRaw='金山';
 rows[0].cash=1250;rows[0].cashRaw='1250';rows[0].ticket=200;rows[0].card=0;rows[0].fare=1450;
 return [
  {id:'detail-'+n,type:'detail',date:'2026-11-27',rows,rawText:'private OCR source'},
  {id:'hand-'+n,type:'handwritten',date:'2026-11-27',handwrittenRows:[{rowNo:1,amountText:'1450',dispatchProvider:'GO',dispatchStatus:'manual'}]}
 ];
}
function buildCloud(n){
 const docs=makeDocs(n);
 const values={
  [KEY]:JSON.stringify([{date:'2026-11-27',sales:14500,shift:'日勤',memo:'private note'}]),
  [GOAL]:'500000',[WORK]:JSON.stringify({day:12,night:10}),[CLOSE]:'15',[DOC]:JSON.stringify(docs)
 };
 const build=new Function('CLOUD_BACKUP_KEYS','localStorage','Date','return ('+extract('buildCloudBackupJson')+')')(
  keys,{getItem:k=>values[k]??null},Date);
 const json=build(),parsed=JSON.parse(json);
 assert.equal(parsed.formatVersion,2);
 assert.equal(parsed.dataType,'structured-only-no-photos-or-memos');
 const saved=JSON.parse(parsed.localStorage[DOC]);
 assert.equal(saved[0].rows.length,n);
 assert.equal(saved[0].rows[0].boardTime,'06:12');
 assert.equal(saved[0].rows[0].boardPlace,'金山');
 assert.equal(saved[0].rows[0].cash,1250);
 assert.equal(saved[0].rows[0].ticket,200);
 assert.equal(saved[0].rows[0].card,0);
 assert.equal(saved[0].rows[n-1].cash,null);
 assert.equal(saved[0].rawText,undefined,'raw OCR text must not leave device');
 assert.equal(parsed.photos,undefined);
 assert.equal(JSON.parse(parsed.localStorage[KEY])[0].memo,undefined,'personal memo must not leave device');
 return json;
}
function runtime(existingDocs=[],existingRecords=[],confirmResult=true){
 const store={[KEY]:JSON.stringify(existingRecords),[DOC]:JSON.stringify(existingDocs)};
 const ls={getItem:k=>Object.prototype.hasOwnProperty.call(store,k)?store[k]:null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
 const el={cloudSyncStatus:{textContent:''}};
 const document={getElementById:id=>el[id]||null};
 let records=existingRecords.slice(),refreshCount=0,renderCount=0;
 const confirm=()=>confirmResult;
 const factory=new Function('KEY','GOAL_KEY','WORK_GOALS_KEY','CLOSE_DAY_KEY','DOCUMENT_KEY','CLOUD_BACKUP_KEYS','localStorage','document','load','getSavedDocuments','mergeBackupArray','confirm','refresh','renderSavedDocuments','cloudBackupStatus','console','return ('+extract('importCloudBackupJson')+')');
 const merge=new Function('return ('+extract('mergeBackupArray')+')')();
 const importer=factory(KEY,GOAL,WORK,CLOSE,DOC,keys,ls,document,
  ()=>JSON.parse(ls.getItem(KEY)||'[]'),()=>JSON.parse(ls.getItem(DOC)||'[]'),
  merge,confirm,()=>{refreshCount++},()=>{renderCount++},(ok,message)=>{el.cloudSyncStatus.textContent=message},{error:()=>{}});
 return {store,el,importer,get refreshCount(){return refreshCount},get renderCount(){return renderCount}};
}
async function checkRoundTrip(n){
 const old={id:'legacy-doc',type:'detail',date:'2026-11-26',rows:[{rowNo:1,cash:500}]};
 const stale={id:'detail-'+n,type:'detail',date:'2026-11-27',rows:[{rowNo:1,cash:1}]};
 const oldRecord={date:'2026-11-26',sales:9000,shift:'夜勤'};
 const rt=runtime([old,stale],[oldRecord]);
 const json=buildCloud(n);
 await rt.importer(json);
 const docs=JSON.parse(rt.store[DOC]),records=JSON.parse(rt.store[KEY]);
 const detail=docs.find(x=>x.id==='detail-'+n),hand=docs.find(x=>x.id==='hand-'+n);
 assert.ok(detail&&hand);
 assert.equal(detail.rows.length,n);
 assert.equal(detail.rows[0].boardTime,'06:12');
 assert.equal(detail.rows[0].boardPlace,'金山');
 assert.equal(detail.rows[0].cash,1250);
 assert.equal(detail.rows[0].ticket,200);
 assert.equal(detail.rows[0].card,0,'explicit zero remains zero');
 assert.equal(detail.rows[n-1].cash,null,'unknown stays null');
 assert.equal(detail.rows[n-1].cashRaw,'');
 assert.equal(hand.handwrittenRows[0].amountText,'1450');
 assert.equal(hand.handwrittenRows[0].dispatchProvider,'GO');
 assert.ok(docs.some(x=>x.id==='legacy-doc'),'legacy document preserved');
 assert.equal(docs.filter(x=>x.id==='detail-'+n).length,1,'same ID merged once');
 assert.ok(records.some(x=>x.date==='2026-11-26'),'legacy record preserved');
 assert.equal(records.find(x=>x.date==='2026-11-27').sales,14500);
 assert.equal(rt.refreshCount,1);assert.equal(rt.renderCount,1);
 assert.match(rt.el.cloudSyncStatus.textContent,/復元しました/);
}
async function checkRejected(){
 const beforeDocs=[{id:'keep',type:'detail',date:'2026-11-26',rows:[]}];
 const rt=runtime(beforeDocs,[{date:'2026-11-26',sales:9}]);
 const before=JSON.stringify(rt.store);
 const v1=JSON.stringify({app:'tsubame-taxi-sales',formatVersion:1,localStorage:{}});
 await rt.importer(v1);
 assert.equal(JSON.stringify(rt.store),before,'v1 must not be accepted by v2 importer');
 const invalid=JSON.parse(buildCloud(24));invalid.localStorage['unexpected']='[]';
 await rt.importer(JSON.stringify(invalid));
 assert.equal(JSON.stringify(rt.store),before,'unknown keys must not mutate data');
 const tooMany=JSON.parse(buildCloud(30));const tooManyDocs=JSON.parse(tooMany.localStorage[DOC]);tooManyDocs[0].rows.push({rowNo:31,cash:100});tooMany.localStorage[DOC]=JSON.stringify(tooManyDocs);
 await rt.importer(JSON.stringify(tooMany));assert.equal(JSON.stringify(rt.store),before,'row 31 must be rejected without mutation');
 const duplicate=JSON.parse(buildCloud(24));const duplicateDocs=JSON.parse(duplicate.localStorage[DOC]);duplicateDocs[0].rows[1].rowNo=1;duplicate.localStorage[DOC]=JSON.stringify(duplicateDocs);
 await rt.importer(JSON.stringify(duplicate));assert.equal(JSON.stringify(rt.store),before,'duplicate row numbers must be rejected without mutation');
 const cancelled=runtime(beforeDocs,[{date:'2026-11-26',sales:9}],false);
 const cancelBefore=JSON.stringify(cancelled.store);
 await cancelled.importer(buildCloud(24));
 assert.equal(JSON.stringify(cancelled.store),cancelBefore,'cancel must not mutate data');
}
(async()=>{
 await checkRoundTrip(24);await checkRoundTrip(30);await checkRejected();
 console.log('Google Drive v2 restore tests passed: 24/30 rows, manual edits, dispatch, legacy merge, unknown/null, explicit zero, rejection and cancel safety.');
})().catch(e=>{console.error(e);process.exitCode=1;});
