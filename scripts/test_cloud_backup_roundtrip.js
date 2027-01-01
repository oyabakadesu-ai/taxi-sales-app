'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('android/app/src/main/assets/www/index.html','utf8');
function extract(name,asyncMode=false){
 const signature=(asyncMode?'async function ':'function ')+name+'(';
 const start=html.indexOf(signature);assert.notEqual(start,-1,'missing '+signature);
 if(name==='importFullBackup'){const end=html.indexOf('\n\nconst CLOUD_BACKUP_KEYS=',start);assert.notEqual(end,-1,'missing import boundary');return html.slice(start,end);}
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
assert.ok(keyMatch,'backup storage keys must remain defined');
const [KEY,GOAL_KEY,WORK_GOALS_KEY,CLOSE_DAY_KEY,DOCUMENT_KEY]=keyMatch.slice(1);
const CLOUD_BACKUP_KEYS=[KEY,GOAL_KEY,WORK_GOALS_KEY,CLOSE_DAY_KEY,DOCUMENT_KEY];
function makeRows(count){
 const rows=[];
 for(let no=1;no<=count;no++)rows.push({
  rowNo:no,lineNo:no,boardTime:'06:05',alightTime:'06:15',
  boardPlace:'名古屋駅',alightPlace:'栄',
  boardTimeRaw:'06:05',alightTimeRaw:'06:15',
  boardPlaceRaw:'名古屋駅',alightPlaceRaw:'栄',
  cash:no===count?null:1030,ticket:100,card:0,
  cashRaw:no===count?'':'1030',ticketRaw:'100',cardRaw:'0',
  fare:no===count?null:1130
 });
 return rows;
}
function makeStored(count){
 const detail={id:'detail-'+count,type:'detail',date:'2026-11-27',rows:makeRows(count),rawText:'synthetic only'};
 const hand={id:'hand-'+count,type:'handwritten',date:'2026-11-27',
  handwrittenRows:[{rowNo:1,amountText:'1130',dispatchProvider:'GO',dispatchStatus:'manual'}]};
 return {detail,hand};
}
function runCloudExport(count){
 const {detail,hand}=makeStored(count);
 const storage={
  [KEY]:JSON.stringify([{date:'2026-11-27',sales:12000}]),
  [GOAL_KEY]:'500000',[WORK_GOALS_KEY]:JSON.stringify({work:22,day:11,night:11}),
  [CLOSE_DAY_KEY]:'15',[DOCUMENT_KEY]:JSON.stringify([detail,hand])
 };
 const context={CLOUD_BACKUP_KEYS,localStorage:{getItem:k=>storage[k]??null},Date,JSON};
 vm.createContext(context);
 vm.runInContext(extract('buildCloudBackupJson'),context);
 const backup=JSON.parse(context.buildCloudBackupJson());
 assert.equal(backup.formatVersion,2);
 assert.equal(backup.dataType,'structured-only-no-photos-or-memos');
 const docs=JSON.parse(backup.localStorage[DOCUMENT_KEY]);
 const savedDetail=docs.find(x=>x.type==='detail');
 const savedHand=docs.find(x=>x.type==='handwritten');
 assert.equal(savedDetail.rows.length,count);
 assert.equal(savedDetail.rows[0].cash,1030);
 assert.equal(savedDetail.rows[0].ticket,100);
 assert.equal(savedDetail.rows[0].card,0);
 assert.equal(savedDetail.rows[count-1].cash,null,'unknown must remain null');
 assert.equal(savedDetail.rows[count-1].cashRaw,'','unknown raw text must remain blank');
 assert.equal(savedHand.handwrittenRows[0].amountText,'1130');
 assert.equal(savedHand.handwrittenRows[0].dispatchProvider,'GO');
 assert.equal(savedDetail.rows[0].boardPlaceRaw,'名古屋駅');
 assert.equal(savedDetail.rows[0].boardTimeRaw,'06:05');
 assert.equal(savedDetail.rawText,undefined,'raw OCR text is not part of cloud sync');
 assert.equal(backup.photos,undefined,'photos must not be cloud-synced');
 return backup;
}
function makeImportRuntime(existingDocs=[]){
 const store={};
 store[KEY]=JSON.stringify([{date:'2026-11-26',sales:9000}]);
 store[DOCUMENT_KEY]=JSON.stringify(existingDocs);
 const localStorage={
  getItem:k=>Object.prototype.hasOwnProperty.call(store,k)?store[k]:null,
  setItem:(k,v)=>{store[k]=String(v)},
  removeItem:k=>{delete store[k]}
 };
 const elements={notice:{textContent:''},backupImportFile:{value:'selected.json'}};
 const document={getElementById:id=>elements[id]||null};
 const context={
  KEY,DOCUMENT_KEY,GOAL_KEY,WORK_GOALS_KEY,CLOSE_DAY_KEY,
  BACKUP_LOCAL_KEYS:[KEY,GOAL_KEY,WORK_GOALS_KEY,CLOSE_DAY_KEY,DOCUMENT_KEY,'taxiSalesEntryDraftV1','taxiSalesOcrDraftV1'],
  localStorage,document,console,JSON,Date,Blob,Uint8Array,atob:s=>Buffer.from(s,'base64').toString('binary'),
  confirm:()=>true,
  load:()=>JSON.parse(localStorage.getItem(KEY)||'[]'),
  getSavedDocuments:()=>JSON.parse(localStorage.getItem(DOCUMENT_KEY)||'[]'),
  dataUrlToBlob:()=>{throw new Error('no photos expected')},
  getStoredPhotoIfPresent:async()=>null,
  writeRestoredPhotos:async entries=>{assert.equal(entries.length,0)},
  refresh:()=>{},
  restoreEntryDraft:()=>{},
  renderSavedDocuments:()=>{}
 };
 vm.createContext(context);
 vm.runInContext(extract('mergeBackupArray'),context);
 vm.runInContext(extract('importFullBackup',true),context);
 return {context,store,elements};
}
async function runRestore(count){
 const {detail,hand}=makeStored(count);
 const legacy={id:'legacy-detail',type:'detail',date:'2026-11-26',rows:[{rowNo:1,cash:500}]};
 const runtime=makeImportRuntime([legacy]);
 const incoming={
  [KEY]:JSON.stringify([{date:'2026-11-27',sales:12000}]),
  [DOCUMENT_KEY]:JSON.stringify([detail,hand])
 };
 const backup={app:'tsubame-taxi-sales',formatVersion:1,createdAt:'2027-01-02T00:00:00.000Z',localStorage:incoming};
 await runtime.context.importFullBackup({size:JSON.stringify(backup).length,text:async()=>JSON.stringify(backup)});
 const docs=JSON.parse(runtime.store[DOCUMENT_KEY]);
 const restored=docs.find(x=>x.id===detail.id);
 const restoredHand=docs.find(x=>x.id===hand.id);
 assert.ok(restored,'detail document must be restored');
 assert.ok(restoredHand,'handwritten document must be restored');
 assert.equal(restored.rows.length,count);
 assert.equal(restored.rows[0].cash,1030);
 assert.equal(restored.rows[0].ticket,100);
 assert.equal(restored.rows[0].card,0);
 assert.equal(restored.rows[count-1].cash,null,'unknown must remain null after restore');
 assert.equal(restored.rows[count-1].ticket,100);
 assert.equal(restoredHand.handwrittenRows[0].amountText,'1130');
 assert.equal(restoredHand.handwrittenRows[0].dispatchProvider,'GO');
 assert.equal(docs.find(x=>x.id==='legacy-detail').rows[0].cash,500,'legacy documents must remain');
 assert.equal(docs.filter(x=>x.id===detail.id).length,1,'restore must not duplicate an existing ID');
 assert.match(runtime.elements.notice.textContent,/取り込み完了/);
}
async function runVersionBoundary(){
 const runtime=makeImportRuntime([]);
 const cloud=runCloudExport(24);
 let confirmed=false;
 runtime.context.confirm=()=>{confirmed=true;return true};
 await runtime.context.importFullBackup({size:JSON.stringify(cloud).length,text:async()=>JSON.stringify(cloud)});
 assert.equal(confirmed,false,'v2 Drive sync data must not be mistaken for v1 full backup');
 assert.match(runtime.elements.notice.textContent,/対応していないバックアップ/);
 assert.deepEqual(JSON.parse(runtime.store[DOCUMENT_KEY]),[],'rejected v2 file must not modify local data');
}
(async()=>{
 runCloudExport(24);runCloudExport(30);
 await runRestore(24);await runRestore(30);
 await runVersionBoundary();
 console.log('Google Drive structured export and full-backup restore round-trip tests passed for 24 and 30 rows, manual edits, legacy records, null and explicit zero.');
})().catch(error=>{console.error(error);process.exitCode=1;});
