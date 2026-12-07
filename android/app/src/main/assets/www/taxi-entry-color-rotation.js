// Deterministic daily three-color rotation for Nagoya taxi station entry.
(function(root){
 'use strict';
 const CYCLE=Object.freeze(['赤','緑','青']);
 const ANCHOR_UTC=Date.UTC(2026,0,1);
 const DAY_MS=86400000;
 const CHANGE_HOUR=4;
 function getColor(date){
  if(!(date instanceof Date)||!Number.isFinite(date.getTime()))return null;
  // The station's operating day rolls over at 04:00, not midnight.
  // Work with local calendar fields so daylight-saving transitions cannot
  // turn a calendar-day adjustment into a 23/25-hour elapsed-time error.
  const effectiveDate=new Date(date.getTime());
  effectiveDate.setHours(12,0,0,0);
  if(date.getHours()<CHANGE_HOUR)effectiveDate.setDate(effectiveDate.getDate()-1);
  const year=effectiveDate.getFullYear(),month=effectiveDate.getMonth(),day=effectiveDate.getDate();
  const targetUtc=Date.UTC(year,month,day);
  const dayIndex=Math.floor((targetUtc-ANCHOR_UTC)/DAY_MS);
  const cycleIndex=((dayIndex%CYCLE.length)+CYCLE.length)%CYCLE.length;
  return {color:CYCLE[cycleIndex],cycleIndex,dayIndex,dateKey:year+'-'+String(month+1).padStart(2,'0')+'-'+String(day).padStart(2,'0'),changeHour:CHANGE_HOUR};
 }
 root.TSUBAME_TAXI_ENTRY_COLOR_ROTATION=Object.freeze({getColor,cycle:CYCLE.slice(),anchorDate:'2026-01-01',changeHour:CHANGE_HOUR});
})(typeof window!=='undefined'?window:globalThis);
