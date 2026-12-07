'use strict';
const assert=require('node:assert/strict');
const {parseVoiceTimetableText,selectNextFromVoiceResult}=require('../lib/nagoya-subway-voice-result.js');

const officialLikeText = `
地下鉄
めいじょうせん・めいこうせん なごやこう方面。
平日の時刻表です。
22時。
6分。16分。26分。36分。46分。56分。
23時。
6分。16分。26分。36分。44分。51分。
0時。
3分。20分。28分。
`;
const parsed=parseVoiceTimetableText(officialLikeText);
assert.equal(parsed.direction,'めいじょうせん・めいこうせん なごやこう方面');
assert.equal(parsed.dayType,'weekday');
assert.equal(parsed.trains.length,15);
assert.equal(parsed.trains[12].time,'00:03');
assert.equal(parsed.trains[12].operatingMinute,1443);
let result=selectNextFromVoiceResult(parsed,23*60+10);
assert.equal(result.time,'23:16');
assert.equal(result.isLastTrain,false);
result=selectNextFromVoiceResult(parsed,23*60+52);
assert.equal(result.time,'00:03');
assert.equal(result.isLastTrain,false);
result=selectNextFromVoiceResult(parsed,24*60+28);
assert.equal(result.status,'needs-completeness-check','do not claim ended without independently verified complete response');
const noTimes=parseVoiceTimetableText('地下鉄\n時刻表を表示できません。');
assert.equal(selectNextFromVoiceResult(noTimes,100).status,'unsupported');
console.log('Nagoya subway voice-result parser tests passed: direction/day type, next departure, midnight rollover, no false end-of-service');
