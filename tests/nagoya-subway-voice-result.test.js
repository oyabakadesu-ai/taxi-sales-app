'use strict';
const assert=require('node:assert/strict');
const {parseVoiceTimetableText,selectNextFromVoiceResult}=require('../lib/nagoya-subway-voice-result.js');

// Compact extract from the official all-times result for Nagoya -> Higashiyama Line / Fujigaoka.
const officialText='地下鉄 なごや ひがしやません さかえ ひがしやまこうえん ふじがおか方面。 平日の時刻表です。 22時。 2分。9分。16分。24分。32分。41分。50分。59分。 23時。 8分。17分。27分。37分。47分。57分。 0時。 7分ほしがおか行き。';
const parsed=parseVoiceTimetableText(officialText);
assert.equal(parsed.direction,'なごや ひがしやません さかえ ひがしやまこうえん ふじがおか方面');
assert.equal(parsed.dayType,'weekday');
assert.equal(parsed.complete,true);
assert.equal(parsed.trains.length,15);
assert.equal(parsed.trains[parsed.trains.length-1].time,'00:07');
assert.equal(parsed.trains[parsed.trains.length-1].operatingMinute,1447);

let result=selectNextFromVoiceResult(parsed,23*60+10);
assert.equal(result.time,'23:17');
assert.equal(result.isLastTrain,false);
result=selectNextFromVoiceResult(parsed,23*60+58);
assert.equal(result.time,'00:07');
assert.equal(result.isLastTrain,true);
result=selectNextFromVoiceResult(parsed,24*60+2);
assert.equal(result.time,'00:07');
assert.equal(result.isLastTrain,true);
result=selectNextFromVoiceResult(parsed,24*60+8);
assert.equal(result.status,'ended');
assert.equal(result.label,'本日の運行終了');

const partial=parseVoiceTimetableText('地下鉄 なごや方面。 平日 23時10分以降の時刻表です。 23時。 17分。27分。');
assert.equal(partial.complete,false);
assert.equal(selectNextFromVoiceResult(partial,23*60+10).status,'unsupported');
const empty=parseVoiceTimetableText('時刻表を表示できません。');
assert.equal(selectNextFromVoiceResult(empty,100).status,'unsupported');
console.log('Nagoya subway voice-result parser tests passed: full-day completeness, next train, final train, after-midnight rollover, service ended, partial-page rejection');
