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
