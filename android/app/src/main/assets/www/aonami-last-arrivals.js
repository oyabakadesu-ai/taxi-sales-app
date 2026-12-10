/* Aonami Line final-arrival times extracted from official station-row timetable PDFs. */
(function(){
 'use strict';
 function dayType(date){
  if(window.TSUBAME_MEITETSU_ARRIVALS&&window.TSUBAME_MEITETSU_ARRIVALS.dayType){
   return window.TSUBAME_MEITETSU_ARRIVALS.dayType(date);
  }
  const d=date instanceof Date?date:new Date(date||Date.now());
  return d.getDay()===0||d.getDay()===6?'holiday':'weekday';
 }
 function get(st,date){
  if(!st)return null;
  const operator=[st.operator,st.network,st.line,st.brand].filter(Boolean).join(' ');
  if(!/名古屋臨海高速鉄道|あおなみ線|Aonami/i.test(operator))return null;
  const name=String(st.name||'').replace(/駅$/,'').trim();
  const item=(window.TSUBAME_AONAMI_GENERATED||{}).stations?.[name];
  if(!item)return null;
  const type=dayType(date);
  const trains=item[type]||[];
  if(!trains.length)return null;
  return {
   station:name,
   line:'あおなみ線',
   timetableType:type==='holiday'?'土休日':'平日',
   revision:(window.TSUBAME_AONAMI_GENERATED||{}).revision+'改正',
   sourcePage:(window.TSUBAME_AONAMI_GENERATED||{}).sourcePage,
   trains
  };
 }
 function getNextDepartures(st,date){
  if(!st)return null;
  const operator=[st.operator,st.network,st.line,st.brand].filter(Boolean).join(' ');
  if(!/名古屋臨海高速鉄道|あおなみ線|Aonami/i.test(operator))return null;
  const name=String(st.name||'').replace(/駅$/,'').trim();
  const station=(window.TSUBAME_AONAMI_GENERATED||{}).departures?.[name];
  if(!station)return null;
  const d=date instanceof Date?new Date(date.getTime()):new Date(date||Date.now());
  const serviceDate=new Date(d.getTime());
  if(serviceDate.getHours()<4)serviceDate.setDate(serviceDate.getDate()-1);
  const type=dayType(serviceDate);
  let queryTotal=d.getHours()*60+d.getMinutes()+(d.getHours()<4?1440:0);
  if(d.getSeconds()>0||d.getMilliseconds()>0)queryTotal++;
  return Object.entries(station).map(([key,item])=>{
   const times=(item[type]||[]).map(time=>{
    const m=String(time).match(/^(\d{1,2}):(\d{2})$/);
    if(!m)return null;
    const hour=Number(m[1]),minute=Number(m[2]);
    if(hour>23||minute>59)return null;
    return {time,total:hour*60+minute+(hour<4?1440:0)};
   }).filter(Boolean).sort((a,b)=>a.total-b.total);
   const future=times.filter(x=>x.total>=queryTotal);
   return {
    direction:item.direction|| (key==='from_kinjo'?'名古屋方面':'金城ふ頭方面'),
    next:future.length?future[0].time:null,
    isLast:future.length===1,
    hasSchedule:times.length>0,
    sourceUrl:item.sourceUrl||''
   };
  });
 }
 window.TSUBAME_AONAMI_ARRIVALS={get,dayType,getNextDepartures};
 window.receiveAonamiTimetableData=function(raw){
  try{
   const result=typeof raw==='string'?JSON.parse(raw):raw;
   if(!result||!result.ok||!result.stations||!result.departures)throw new Error(result&&result.error?result.error:'あおなみ線公式時刻表を取得できませんでした');
   window.TSUBAME_AONAMI_GENERATED=result;
   window.TSUBAME_AONAMI_RETRIEVED_AT=result.retrievedAt||Date.now();
   window.TSUBAME_AONAMI_FETCH_ERROR=null;
   if(typeof refresh==='function')refresh();
  }catch(error){
   // Do not continue showing a previously loaded timetable as current after a failed refresh.
   delete window.TSUBAME_AONAMI_GENERATED;
   window.TSUBAME_AONAMI_FETCH_ERROR=error&&error.message?error.message:String(error);
   console.warn('あおなみ線公式時刻表の取得・解析に失敗:',error);
   if(typeof refresh==='function')refresh();
  }
 };
 let aonamiLastRequestAt=0;
 window.requestAonamiTimetables=function(force){
  if(!force&&Date.now()-aonamiLastRequestAt<30*60*1000)return;
  aonamiLastRequestAt=Date.now();
  const bridge=window.AndroidAonamiTimetableBridge;
  if(bridge&&bridge.fetchAonamiTimetables)bridge.fetchAonamiTimetables();
 };
 window.requestAonamiTimetables(false);
})();
