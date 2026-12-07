'use strict';
const assert=require('node:assert/strict');
const {selectNextTrains}=require('../lib/next-train-selector.js');
const directions=[{routeKey:'line-a',direction:'名古屋方面'}];
function train(time,serviceDate,departureAt){
  return {routeKey:'line-a',direction:'名古屋方面',time:time,serviceDate:serviceDate,
    departureAt:departureAt,kind:'official-departure',sourceUrl:'https://example.invalid/official'};
}
function select(now,trains,complete=true){
  return selectNextTrains({now:now,directions:directions,trains:trains,complete:complete})[0];
}
const day='2026-12-07';
const two=[train('23:15',day,'2026-12-07T23:15:00+09:00'),
           train('23:40',day,'2026-12-07T23:40:00+09:00')];
let result=select('2026-12-07T23:10:00+09:00',two);
assert.equal(result.status,'next');
assert.equal(result.time,'23:15');
assert.equal(result.isLastTrain,false,'23:15 is not last when 23:40 follows');

const finalOnly=[train('23:15',day,'2026-12-07T23:15:00+09:00')];
result=select('2026-12-07T23:10:00+09:00',finalOnly);
assert.equal(result.time,'23:15');
assert.equal(result.isLastTrain,true,'upcoming final train must retain its time and show 終電');

result=select('2026-12-07T23:16:00+09:00',finalOnly);
assert.equal(result.status,'ended');
assert.equal(result.label,'本日の運行終了');

result=select('2026-12-07T23:16:00+09:00',finalOnly,false);
assert.equal(result.status,'unsupported','incomplete data must not claim service has ended');
assert.equal(result.label,'時刻表未対応');

const midnight=[
  train('00:05','2026-12-07','2026-12-08T00:05:00+09:00'),
  train('00:20','2026-12-07','2026-12-08T00:20:00+09:00')
];
result=select('2026-12-08T00:07:00+09:00',midnight);
assert.equal(result.time,'24:20');
assert.equal(result.isLastTrain,true,'after-midnight service keeps its originating operating date');

const independent=[
  {routeKey:'line-b',direction:'栄方面'},
  {routeKey:'line-c',direction:'金山方面'}
];
const independentResult=selectNextTrains({
  now:'2026-12-07T23:10:00+09:00',
  directions:independent,
  complete:true,
  trains:[
    {routeKey:'line-b',direction:'栄方面',time:'23:15',serviceDate:day,departureAt:'2026-12-07T23:15:00+09:00'},
    {routeKey:'line-c',direction:'金山方面',time:'23:12',serviceDate:day,departureAt:'2026-12-07T23:12:00+09:00'},
    {routeKey:'line-c',direction:'金山方面',time:'23:30',serviceDate:day,departureAt:'2026-12-07T23:30:00+09:00'}
  ]
});
assert.equal(independentResult[0].time,'23:15');
assert.equal(independentResult[0].isLastTrain,true);
assert.equal(independentResult[1].time,'23:12');
assert.equal(independentResult[1].isLastTrain,false);

assert.equal(selectNextTrains({now:'2026-12-07T23:16:00+09:00',directions:[{routeKey:'line-a',direction:'名古屋方面',complete:true}],trains:[],complete:false})[0].status,'ended','direction-level complete coverage may independently prove service ended');\nassert.throws(()=>selectNextTrains({now:'invalid',directions:[],trains:[]}),TypeError);
console.log('Next-train selector tests passed: upcoming time, final-train badge, service ended, incomplete timetable, after-midnight service, independent directions');
