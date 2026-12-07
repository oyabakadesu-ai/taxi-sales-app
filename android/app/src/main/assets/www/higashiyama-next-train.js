(function(root){
 'use strict';
 function clockToServiceMinutes(value){
  const match=String(value||'').match(/^(\d{1,2}):(\d{2})$/);
  if(!match)return null;
  const hour=Number(match[1]),minute=Number(match[2]);
  if(hour<0||hour>27||minute<0||minute>59)return null;
  return (hour<4?hour+24:hour)*60+minute;
 }
 function localServiceMinutes(date){
  const hour=date.getHours(),minute=date.getMinutes();
  return (hour<4?hour+24:hour)*60+minute+date.getSeconds()/60;
 }
 function getNextTrain(directionData,now,serviceDayType){
  if(!(now instanceof Date)||!Number.isFinite(now.getTime()))throw new TypeError('now must be a valid Date');
  if(serviceDayType!=='weekday'&&serviceDayType!=='holiday')throw new TypeError('serviceDayType must be weekday or holiday');
  const schedules=directionData&&directionData.schedules;
  const source=schedules&&schedules[serviceDayType];
  if(!Array.isArray(source)||!source.length)return null;
  const current=localServiceMinutes(now);
  const trains=source.map(item=>{
   const minutes=clockToServiceMinutes(item&&item.time);
   return minutes===null?null:{...item,serviceMinutes:minutes};
  }).filter(item=>item&&item.serviceMinutes>current).sort((a,b)=>a.serviceMinutes-b.serviceMinutes);
  if(!trains.length)return null;
  const next=trains[0];
  const hasLaterTrain=trains.length>1;
  const result={time:next.time,destination:next.destination||'',nextDay:!!next.nextDay,isLastTrain:!hasLaterTrain,shortTurnMarker:next.shortTurnMarker||null};
  return result;
 }
 function serviceDayDate(now){
  const date=new Date(now.getTime());
  if(date.getHours()<4)date.setDate(date.getDate()-1);
  date.setHours(12,0,0,0);
  return date;
 }
 function isYearEndSpecialDate(now){
  const date=serviceDayDate(now);
  const month=date.getMonth()+1,day=date.getDate();
  return (month===12&&day===31)||(month===1&&day<=3);
 }
 function getServiceDayType(now,holidayDates){
  const date=serviceDayDate(now);
  const iso=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  const bundled=root.TSUBAME_JAPAN_HOLIDAY_DATES;
  const holidays=Array.isArray(holidayDates)?holidayDates:(Array.isArray(bundled)?bundled:[]);
  return date.getDay()===0||date.getDay()===6||holidays.includes(iso)?'holiday':'weekday';
 }
 const api={clockToServiceMinutes,localServiceMinutes,serviceDayDate,isYearEndSpecialDate,getServiceDayType,getNextTrain};
 root.TSUBAME_HIGASHIYAMA_NEXT_TRAIN=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
