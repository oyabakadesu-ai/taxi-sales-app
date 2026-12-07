'use strict';
const assert=require('assert');
const data=require('../higashiyama-timetable-normalized.json');
const api=require('../android/app/src/main/assets/www/higashiyama-next-train.js');
assert.equal(data.stationCount,22);
assert.equal(data.directionCount,42);
let directions=0, weekdayDepartures=0, holidayDepartures=0;
for(const [station,stationData] of Object.entries(data.stations)){
 for(const [destination,direction] of Object.entries(stationData.directions)){
  directions++;
  const weekday=direction.schedules.weekday;
  const holiday=direction.schedules.holiday;
  assert(Array.isArray(weekday)&&weekday.length>0,station+'/'+destination+' weekday schedule missing');
  assert(Array.isArray(holiday)&&holiday.length>0,station+'/'+destination+' holiday schedule missing');
  weekdayDepartures+=weekday.length; holidayDepartures+=holiday.length;
  for(const [kind,schedule] of [['weekday',weekday],['holiday',holiday]]){
   const now=new Date(2026,11,7,12,0,0);
   const result=api.getNextTrain(direction,now,kind);
   assert(result&&/^\d{2}:\d{2}$/.test(result.time),station+'/'+destination+'/'+kind+' next train missing');
   const current=api.localServiceMinutes(now);
   const later=schedule.filter(item=>api.clockToServiceMinutes(item.time)>current);
   assert.equal(result.isLastTrain,later.length===1,station+'/'+destination+'/'+kind+' last-train flag mismatch');
  }
 }
}
assert.equal(directions,42);
assert.equal(weekdayDepartures,11362);
assert.equal(holidayDepartures,9262);
console.log('Official Higashiyama timetable integration passed: 22 stations / 42 directions / '+weekdayDepartures+' weekday and '+holidayDepartures+' holiday departures');
