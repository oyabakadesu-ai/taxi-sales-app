'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
const html=fs.readFileSync('android/app/src/main/assets/www/index.html','utf8');
const java=fs.readFileSync('android/app/src/main/java/jp/co/tsubame/taxi/MainActivity.java','utf8');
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
const keys=html.match(/const KEY='([^']+)';[\s\S]*?const GOAL_KEY='([^']+)';[\s\S]*?const WORK_GOALS_KEY='([^']+)';[\s\S]*?const CLOSE_DAY_KEY='([^']+)';[\s\S]*?const DOCUMENT_KEY='([^']+)'/);
assert.ok(keys);const [KEY,GOAL_KEY,WORK_GOALS_KEY,CLOSE_DAY_KEY,DOCUMENT_KEY]=keys.slice(1);
const manifest=JSON.parse(fs.readFileSync('android/app/src/main/assets/www/version.json','utf8'));
assert.equal(manifest.htmlSha256,crypto.createHash('sha256').update(html,'utf8').digest('hex'),'bundled HTML integrity hash must match');
const CLOUD_BACKUP_KEYS=[KEY,GOAL_KEY,WORK_GOALS_KEY,CLOSE_DAY_KEY,DOCUMENT_KEY];
function makeV2(){
 const rows=Array.from({length:24},(_,i)=>({rowNo:i+1,boardTime:'06:05',boardPlace:'名古屋駅',
  cash:i===23?null:1030,ticket:100,card:0,cashRaw:i===23?'':'1030',ticketRaw:'100',cardRaw:'0'}));
 return {app:'tsubame-taxi-sales',formatVersion:2,dataType:'structured-only-no-photos-or-memos',
  updatedAt:'2027-01-02T00:00:00.000Z',localStorage:{
   [KEY]:JSON.stringify([{date:'2026-11-27',sales:12000}]),
   [DOCUMENT_KEY]:JSON.stringify([{id:'detail-24',type:'detail',date:'2026-11-27',rows}])
  }};
}
function runtime({failOnceKey=null}={}){
 const store={
  [KEY]:JSON.stringify([{date:'2026-11-26',sales:9000}]),
  [DOCUMENT_KEY]:JSON.stringify([{id:'legacy',type:'detail',rows:[{rowNo:1,cash:500}]}]),
  [GOAL_KEY]:'existing-goal'
 };
 let failKey=failOnceKey;
 const localStorage={
  getItem:k=>Object.prototype.hasOwnProperty.call(store,k)?store[k]:null,
  setItem:(k,v)=>{if(k===failKey){failKey=null;throw new Error('QuotaExceededError: synthetic storage full');}store[k]=String(v)},
  removeItem:k=>{delete store[k]}
 };
 const elements={cloudSyncStatus:{textContent:''}};
 let chosenId=null;
 const context={
  KEY,GOAL_KEY,WORK_GOALS_KEY,CLOSE_DAY_KEY,DOCUMENT_KEY,CLOUD_BACKUP_KEYS,
  localStorage,document:{getElementById:id=>elements[id]||null},
  cloudBackupFileCallbackId:0,cloudBackupFileCallbacks:Object.create(null),
  console:{error:()=>{}},JSON,Date,TextEncoder,confirm:()=>true,records:[],
  window:{AndroidCloudBackupBridge:{}},
  AndroidCloudBackupBridge:{chooseBackupFile:id=>{chosenId=id}},
  load:()=>JSON.parse(localStorage.getItem(KEY)||'[]'),
  getSavedDocuments:()=>JSON.parse(localStorage.getItem(DOCUMENT_KEY)||'[]'),
  mergeBackupArray:(a,b,keyFn)=>{const m=new Map();[...a,...b].forEach((x,i)=>m.set(String(keyFn(x,i)),x));return [...m.values()]},
  refresh:()=>{},restoreEntryDraft:()=>{},renderSavedDocuments:()=>{}
 };
 vm.createContext(context);
 for(const name of ['importCloudBackupV2','receiveCloudBackupFile','chooseCloudBackupFile'])
  vm.runInContext(extract(name,name==='importCloudBackupV2'),context);
 return {context,store,elements,getChosenId:()=>chosenId};
}
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
async function selectFile(r,json,error=null){
 r.context.chooseCloudBackupFile();
 const id=r.getChosenId();assert.ok(id,'native picker should receive callback id');
 r.context.receiveCloudBackupFile(id,json,error);
 await tick();await tick();
}
(async()=>{
 // Static Android SAF contract: explicit document picker, bounded read, and cancel callback.
 assert.match(java,/PICK_CLOUD_BACKUP_FILE\s*=\s*45/);
 assert.match(java,/new Intent\(Intent\.ACTION_OPEN_DOCUMENT\)/);
 assert.match(java,/Intent\.EXTRA_MIME_TYPES/);
 assert.match(java,/total>8L\*1024L\*1024L/);
 assert.match(java,/ファイル選択をキャンセルしました/);
 assert.match(java,/deliverCloudBackupFile\(callbackId,json,null\)/);
 assert.match(java,/openInputStream\(source\)/);
 assert.match(java,/StandardCharsets\.UTF_8/);

 // Successful SAF selection restores data while preserving legacy data and null vs zero.
 const ok=runtime();await selectFile(ok,JSON.stringify(makeV2()));
 const docs=JSON.parse(ok.store[DOCUMENT_KEY]);
 const detail=docs.find(x=>x.id==='detail-24');
 assert.equal(detail.rows.length,24);
 assert.equal(detail.rows[0].cash,1030);
 assert.equal(detail.rows[0].card,0);
 assert.equal(detail.rows[23].cash,null);
 assert.equal(detail.rows[23].cashRaw,'');
 assert.equal(docs.find(x=>x.id==='legacy').rows[0].cash,500);
 assert.match(ok.elements.cloudSyncStatus.textContent,/復元しました/);

 // Picker cancellation and unreadable/malformed content do not mutate storage.
 const cancelled=runtime(),beforeCancel=JSON.stringify(cancelled.store);
 await selectFile(cancelled,'','ファイル選択をキャンセルしました');
 assert.equal(JSON.stringify(cancelled.store),beforeCancel);
 assert.match(cancelled.elements.cloudSyncStatus.textContent,/キャンセル/);
 const broken=runtime(),beforeBroken=JSON.stringify(broken.store);
 await selectFile(broken,'{broken json');
 assert.equal(JSON.stringify(broken.store),beforeBroken);
 assert.match(broken.elements.cloudSyncStatus.textContent,/復元失敗/);

 // JS-side size guard also rejects oversized content without changing storage.
 const huge=runtime(),beforeHuge=JSON.stringify(huge.store);
 await selectFile(huge,'x'.repeat(8*1024*1024+1));
 assert.equal(JSON.stringify(huge.store),beforeHuge);
 assert.match(huge.elements.cloudSyncStatus.textContent,/8MB/);

 // Simulate a quota exception on the second key write; the first key must roll back.
 const quota=runtime({failOnceKey:DOCUMENT_KEY}),beforeQuota=JSON.stringify(quota.store);
 await selectFile(quota,JSON.stringify(makeV2()));
 assert.equal(JSON.stringify(quota.store),beforeQuota,'quota failure must restore every prior key');
 assert.match(quota.elements.cloudSyncStatus.textContent,/復元前のデータに戻しました/);

 // Existing v1 import route remains present and separate.
 assert.match(html,/async function importFullBackup\(file\)/);
 assert.match(html,/b\.formatVersion!==1/);
 assert.match(html,/function chooseCloudBackupFile\(\)/);
 assert.doesNotMatch(html,/id="cloudBackupImportFile"/);
 console.log('Google Drive Android picker safety tests passed: SAF selection, cancel, malformed JSON, 8MB limit, quota rollback, legacy preservation and v1 separation.');
})().catch(error=>{console.error(error);process.exitCode=1;});
