'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('assert');
const source=fs.readFileSync('android/app/src/main/assets/www/information-reading-core.js','utf8');
const scope={};vm.runInNewContext(source,scope,{filename:'information-reading-core.js'});
const reader=scope.TSUBAME_INFORMATION_READER;
assert(reader&&reader.v2,'v2 must be added without replacing the legacy API');
for(const name of ['classifyTemporalLabel','reconcileTemporalCandidates','decodeEventDisplayText','cleanEventDisplayTitle'])assert.strictEqual(typeof reader[name],'function');
assert.strictEqual(reader.v2.version,2);
assert.strictEqual(reader.v2.classifyLabel,reader.classifyTemporalLabel);
assert.strictEqual(reader.v2.reconcile,reader.reconcileTemporalCandidates);
assert.strictEqual(reader.decodeEventDisplayText('&amp; 名古屋'),'& 名古屋');
assert.strictEqual(reader.cleanEventDisplayTitle('公演名 公演名 OPEN 18:00'),'公演名');
assert.strictEqual(reader.v2.normalizeClock('8時5分'),'08:05');
assert.strictEqual(reader.v2.normalizeClock('25:70'),'25:70');
const parsed=reader.v2.read([
 {label:'開催日',value:'2026年12月21日',source:'official-a'},
 {label:'開場',value:'18：00',source:'official-a'},
 {label:'開演',value:'18:30',source:'official-b'},
 {label:'終演',value:'未掲載',source:'official-b'},
 {label:'出演者',value:'出演者A',source:'official-b'}
]);
assert.strictEqual(parsed.version,2);
assert.strictEqual(parsed.status,'partial');
assert.strictEqual(parsed.fields.date.value,'2026年12月21日');
assert.strictEqual(parsed.fields.open.value,'18:00');
assert.strictEqual(parsed.fields.start.value,'18:30');
assert.strictEqual(parsed.fields.end.status,'unpublished');
assert.deepStrictEqual(Array.from(parsed.sources),['official-a','official-b']);
assert.strictEqual(parsed.unclassified.length,1);
const conflict=reader.v2.read([{label:'開演',value:'18:00'},{label:'開演',value:'19:00'}]);
assert.strictEqual(conflict.status,'conflict');
assert.strictEqual(conflict.fields.start.status,'conflict');
const missing=reader.v2.read([{label:'出演者',value:'不明'}]);
assert.strictEqual(missing.status,'missing');
assert.strictEqual(missing.fields.start.status,'missing');
const unpublished=reader.v2.read([{label:'開場',value:'未定'}]);
assert.strictEqual(unpublished.status,'unpublished');
assert.strictEqual(unpublished.fields.open.status,'unpublished');
console.log('TSUBAME_INFORMATION_READER.v2 and legacy API regression tests passed');

const htmlSource=fs.readFileSync('android/app/src/main/assets/www/index.html','utf8');
for(const name of ['clearReportPhotoSelection','clearReportFilesSelection','renderReportFilesPreview','clearStoredReportBatchSelection','persistReportBatchSelection','restoreReportBatchSelection','classifyReportOcrText','analyzeDocumentImageWithOpenCV','recognizeReportBatchWithNativeMlKit','readNativeDetailHeaderDate','classifyReportBatchFiles','setupReportFilesPreview']) {
 assert(new RegExp('function\\s+'+name+'\\s*\\(').test(htmlSource),'local report/OCR helper must remain: '+name);
}
assert(/id=["']reportFiles["']/.test(htmlSource),'local report file picker must remain');
assert(htmlSource.includes('onclick="classifyReportBatchFiles()"')||htmlSource.includes("onclick='classifyReportBatchFiles()'"),'local three-photo classification control must remain');
assert.doesNotMatch(htmlSource,new RegExp('AndroidShareBridge|assistantSharePhotoFiles|navigator\\.share'),'outbound ChatGPT sharing path must remain removed');
const classifierStart=htmlSource.indexOf('function classifyReportOcrText(text){');
const classifierEnd=htmlSource.indexOf('async function analyzeDocumentImageWithOpenCV',classifierStart);
assert(classifierStart>=0&&classifierEnd>classifierStart,'local report OCR classifier source must exist');
const classifierScope={normalizeOcrDigits:value=>String(value||'')};
vm.runInNewContext(htmlSource.slice(classifierStart,classifierEnd),classifierScope);
assert.strictEqual(classifierScope.classifyReportOcrText('営業日報 表面 2026/12/21 始業 終業 8:00 18:00 120,000').type,'sales');
assert.strictEqual(classifierScope.classifyReportOcrText('営業明細 乗車時刻 降車時刻 現収').type,'detail');
assert.strictEqual(classifierScope.classifyReportOcrText('つばめ Uber 迎え先 現金 未収').type,'handwritten');
console.log('Local report OCR preservation and outbound-share removal tests passed');
