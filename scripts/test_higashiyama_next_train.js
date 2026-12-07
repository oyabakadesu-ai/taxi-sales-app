'use strict';
const assert=require('assert');
const api=require('../android/app/src/main/assets/www/higashiyama-next-train.js');
assert.strictEqual(api.clockToServiceMinutes('23:15'),1395);
assert.strictEqual(api.clockToServiceMinutes('00:15'),1455);
assert.strictEqual(api.clockToServiceMinutes('03:59'),1679);
assert.strictEqual(api.clockToServiceMinutes('04:00'),240);
assert.strictEqual(api.clockToServiceMinutes('28:00'),null);
const direction={schedules:{
 weekday:[
  {time:'23:15',destination:'藤が丘'},
  {time:'24:05',destination:'藤が丘',nextDay:true},
  {time:'24:25',destination:'星ヶ丘',nextDay:true},
  {time:'25:05',destination:'藤が丘',nextDay:true}
 ],
 holiday:[
  {time:'23:20',destination:'藤が丘'},
  {time:'24:10',destination:'藤が丘',nextDay:true}
 ]
}};
let result=api.getNextTrain(direction,new Date(2026,11,7,23,10,0),'weekday');
assert.strictEqual(result.time,'23:15');
assert.strictEqual(result.destination,'藤が丘');
assert.strictEqual(result.isLastTrain,false);
result=api.getNextTrain(direction,new Date(2026,11,7,23,16,0),'weekday');
assert.strictEqual(result.time,'24:05');
assert.strictEqual(result.nextDay,true);
assert.strictEqual(result.isLastTrain,false);
result=api.getNextTrain(direction,new Date(2026,11,8,0,10,0),'weekday');
assert.strictEqual(result.time,'24:25');
assert.strictEqual(result.destination,'星ヶ丘');
assert.strictEqual(result.isLastTrain,false);
result=api.getNextTrain(direction,new Date(2026,11,8,0,26,0),'weekday');
assert.strictEqual(result.time,'25:05');
assert.strictEqual(result.isLastTrain,true);
result=api.getNextTrain(direction,new Date(2026,11,7,23,10,0),'holiday');
assert.strictEqual(result.time,'23:20');
result=api.getNextTrain(direction,new Date(2026,11,8,3,59,0),'weekday');
assert.strictEqual(result,null);
const beforeFour=api.serviceDayDate(new Date(2026,11,8,0,30,0));
assert.strictEqual(beforeFour.getDate(),7);
assert.strictEqual(api.isYearEndSpecialDate(new Date(2026,11,31,12,0,0)),true);
assert.strictEqual(api.isYearEndSpecialDate(new Date(2027,0,1,3,59,0)),true);
assert.strictEqual(api.isYearEndSpecialDate(new Date(2027,0,3,23,0,0)),true);
assert.strictEqual(api.isYearEndSpecialDate(new Date(2026,11,30,23,0,0)),false);
assert.strictEqual(api.isYearEndSpecialDate(new Date(2026,11,31,3,59,0)),false);
assert.strictEqual(api.isYearEndSpecialDate(new Date(2027,0,4,4,0,0)),false);
const afterFour=api.serviceDayDate(new Date(2026,11,8,4,0,0));
assert.strictEqual(afterFour.getDate(),8);
assert.strictEqual(api.getServiceDayType(new Date(2026,11,7,23,10,0),[]),'weekday');
assert.strictEqual(api.getServiceDayType(new Date(2026,11,8,0,30,0),[]),'weekday');
assert.strictEqual(api.getServiceDayType(new Date(2026,11,12,23,10,0),[]),'holiday');
assert.strictEqual(api.getServiceDayType(new Date(2026,11,7,23,10,0),['2026-12-07']),'holiday');
global.TSUBAME_JAPAN_HOLIDAY_DATES=['2026-12-07'];
assert.strictEqual(api.getServiceDayType(new Date(2026,11,7,23,10,0)),'holiday');
assert.strictEqual(api.getNextTrain(direction,new Date(2026,11,7,23,15,30),'weekday').time,'24:05');
console.log('Higashiyama next-train selection tests passed');
