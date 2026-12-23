'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('assert');
const html=fs.readFileSync('android/app/src/main/assets/www/index.html','utf8');
function extract(name){
 const m=new RegExp('function\\s+'+name+'\\s*\\(').exec(html);assert(m,'missing '+name);
 const a=html.indexOf('{',m.index);let d=0,q='',esc=false;
 for(let i=a;i<html.length;i++){const c=html[i];if(q){if(esc)esc=false;else if(c==='\\')esc=true;else if(c===q)q='';continue}
  if(c==="'"||c==='"'||c==='\`'){q=c;continue}if(c==='{')d++;else if(c==='}'&&--d===0)return html.slice(m.index,i+1)}
 throw Error('unterminated '+name);
}
const keys=html.match(/const KEY='([^']+)';[\s\S]*?const GOAL_KEY='([^']+)';[\s\S]*?const WORK_GOALS_KEY='([^']+)';[\s\S]*?const CLOSE_DAY_KEY='([^']+)';[\s\S]*?const DOCUMENT_KEY='([^']+)'/);
assert(keys,'backup storage keys must remain defined');
const [KEY,GOAL_KEY,WORK_GOALS_KEY,CLOSE_DAY_KEY,DOCUMENT_KEY]=keys.slice(1);
const CLOUD_BACKUP_KEYS=[KEY,GOAL_KEY,WORK_GOALS_KEY,CLOSE_DAY_KEY,DOCUMENT_KEY];
const store={
 [KEY]:JSON.stringify([{date:'2026-12-23',sales:12000,memo:'private note',privateMemo:'private'}]),
 [GOAL_KEY]:'500000',[WORK_GOALS_KEY]:JSON.stringify({work:22,day:11,night:11}),
 [CLOSE_DAY_KEY]:'15',[DOCUMENT_KEY]:JSON.stringify([{type:'sales',id:'doc1',memo:'secret'}])
};
const localStorage={getItem:k=>Object.prototype.hasOwnProperty.call(store,k)?store[k]:null};
const context={CLOUD_BACKUP_KEYS,localStorage,Date,JSON,window:{},console};
vm.createContext(context);
vm.runInContext(extract('buildCloudBackupJson'),context);
const backup=JSON.parse(context.buildCloudBackupJson());

// GD-01: Drive backup format remains structured-only v2.
assert.strictEqual(backup.app,'tsubame-taxi-sales');
assert.strictEqual(backup.formatVersion,2);
assert.strictEqual(backup.dataType,'structured-only-no-photos-or-memos');

// GD-03 / GD-04: required structured data is included, photos and private notes are excluded.
for(const k of CLOUD_BACKUP_KEYS)assert.ok(Object.prototype.hasOwnProperty.call(backup.localStorage,k),'missing '+k);
assert.strictEqual(backup.photos,undefined);
const records=JSON.parse(backup.localStorage[KEY]);
assert.strictEqual(records[0].sales,12000);
assert.strictEqual(records[0].memo,undefined);
assert.strictEqual(records[0].privateMemo,undefined);
const docs=JSON.parse(backup.localStorage[DOCUMENT_KEY]);
assert.strictEqual(docs[0].memo,undefined);

// GD-06 / GD-07: Android bridge keeps folder URI and persistable permission hooks.
const android=fs.readFileSync('android/app/src/main/java/jp/co/tsubame/taxi/MainActivity.java','utf8');
assert.ok(/takePersistableUriPermission/.test(android),'Drive folder permission must be persisted');
assert.ok(/KEY_CLOUD_FOLDER_URI|KEY_CLOUD_BACKUP_URI|cloudBackupUri|CLOUD_BACKUP_URI/.test(android),'Drive folder URI must be stored');

// GD-08: changes queue a delayed sync instead of immediate repeated writes.
assert.ok(/if\\(CLOUD_BACKUP_KEYS\\.includes\\(String\\(key\\)\\)\\)queueCloudBackupSync\\(\\)/.test(html));
assert.ok(/setTimeout\\(\\(\\)=>syncCloudBackupNow\\(\\),1800\\)/.test(extract('queueCloudBackupSync')));

// GD-09 / GD-10: sync errors and disconnect do not clear localStorage.
assert.ok(/function syncCloudBackupNow\\(\\)[\\s\\S]*?catch\\(e\\)\\{cloudBackupStatus\\(false/.test(html));
assert.ok(/function disconnectCloudBackup\\(\\)[\\s\\S]*?AndroidCloudBackupBridge\\.disconnect\\(\\)/.test(html));
assert.strictEqual(localStorage.getItem(KEY),store[KEY]);

// GD-02 / GD-05 / GD-11 / GD-12 / GD-13: migration archive includes photo blobs and guarded restore.
assert.ok(/formatVersion:1,createdAt:new Date\\(\\)\\.toISOString\\(\\),localStorage:local,photos/.test(html));
assert.ok(/async function readAllStoredPhotos\\(\\)/.test(html));
assert.ok(/const photoList=b\\.photos===undefined\\?\\[\\]:b\\.photos/.test(html));
assert.ok(/const prepared=\\[\\],seen=new Set\\(\\)/.test(html));
assert.ok(/seen\\.has\\(id\\)/.test(html));
assert.ok(/writeRestoredPhotos|restoreStoredPhotos|storeOriginalPhoto/.test(html));
// Exercise the 1.8-second debounce with a fake Android bridge.
{
  let queuedDelay = 0, queuedTask = null;
  const queueContext = {
    window: { AndroidCloudBackupBridge: {} },
    AndroidCloudBackupBridge: { hasFolder: () => true },
    cloudSyncTimer: null,
    setTimeout: (fn, delay) => { queuedTask = fn; queuedDelay = delay; return 7; },
    clearTimeout: () => {}
  };
  vm.createContext(queueContext);
  vm.runInContext(extract('queueCloudBackupSync'), queueContext);
  queueContext.queueCloudBackupSync();
  assert.strictEqual(queuedDelay, 1800);
  assert.strictEqual(typeof queuedTask, 'function');
}

// A Drive write failure reports the error and leaves local records untouched.
{
  let status = '';
  const failureContext = {
    window: { AndroidCloudBackupBridge: {} },
    AndroidCloudBackupBridge: {
      hasFolder: () => true,
      saveJson: () => { throw new Error('synthetic Drive failure'); }
    },
    buildCloudBackupJson: () => '{}',
    cloudBackupStatus: (_ok, message) => { status = message; }
  };
  vm.createContext(failureContext);
  vm.runInContext(extract('syncCloudBackupNow'), failureContext);
  failureContext.syncCloudBackupNow();
  assert.ok(status.includes('同期を開始できませんでした'));
  assert.strictEqual(localStorage.getItem(KEY), store[KEY]);
}

console.log('Google Drive and phone-migration backup contract tests passed.');
