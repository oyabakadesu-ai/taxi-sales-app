/* Linimo last-arrival estimates from official station timetables. */
(function(){
'use strict';
function serviceDate(date){
 const d=date instanceof Date?new Date(date.getTime()):new Date(date||Date.now());
 if(d.getHours()<4)d.setDate(d.getDate()-1);
 return d;
}
function scheduleKey(date){
 const d=serviceDate(date);
 const ymd=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
 const specialHoliday=ymd>='2026-12-29'&&ymd<='2027-01-03';
 const holiday=specialHoliday||(window.TSUBAME_MEITETSU_ARRIVALS&&window.TSUBAME_MEITETSU_ARRIVALS.dayType
  ?window.TSUBAME_MEITETSU_ARRIVALS.dayType(d)==='holiday'
  :(d.getDay()===0||d.getDay()===6));
 if(holiday)return 'holiday';
 return [2,3,8,9].includes(d.getMonth()+1)?'weekday2':'weekday1';
}
function clockMinutes(value){
 const m=String(value||'').match(/^(\d{1,2}):(\d{2})$/);
 if(!m)return null;
 const hour=Number(m[1]),minute=Number(m[2]);
 if(hour>23||minute>59)return null;
 return hour*60+minute+(hour<4?1440:0);
}
function getNextDepartures(st,date){
 if(!st)return null;
 const meta=[st.operator,st.network,st.line,st.brand].filter(Boolean).join(' ');
 if(!/愛知高速交通|リニモ|Linimo|東部丘陵線/i.test(meta))return null;
 const name=String(st.name||'').replace(/駅$/,'').trim();
 const root=window.TSUBAME_LINIMO_GENERATED||{};
 const station=(root.departures||{})[name];
 if(!station)return null;
 const d=date instanceof Date?new Date(date.getTime()):new Date(date||Date.now());
 const key=scheduleKey(d);
 let queryTotal=d.getHours()*60+d.getMinutes()+(d.getHours()<4?1440:0);
 if(d.getSeconds()>0||d.getMilliseconds()>0)queryTotal++;
 return Object.entries(station).map(([direction,item])=>{
  const values=(item.schedules&&item.schedules[key]||[]).map(time=>({time,total:clockMinutes(time)})).filter(x=>x.total!==null).sort((a,b)=>a.total-b.total);
  const future=values.filter(x=>x.total>=queryTotal);
  return {
   direction:direction==='up'?'藤が丘方面':'八草方面',
   next:future.length?future[0].time:null,
   isLast:future.length===1,
   hasSchedule:values.length>0,
   sourceUrl:item.sourceUrl||''
  };
 });
}
function get(st,date){
 if(!st)return null;
 const meta=[st.operator,st.network,st.line,st.brand].filter(Boolean).join(' ');
 if(!/愛知高速交通|リニモ|Linimo|東部丘陵線/i.test(meta))return null;
 const name=String(st.name||'').replace(/駅$/,'').trim();
 const root=window.TSUBAME_LINIMO_GENERATED||{};
 const item=(root.stations||{})[name];
 if(!item)return null;
 const key=scheduleKey(date);
 const trains=item[key]||[];
 if(!trains.length)return null;
 return {
  station:name,
  line:'リニモ（東部丘陵線）',
  timetableType:key==='holiday'?'土休日':key==='weekday2'?'平日（8・9・2・3月）':'平日（4〜7・10〜1月）',
  revision:root.revision||'',
  sourceType:'概算',
  trains
 };
}
window.TSUBAME_LINIMO_ARRIVALS={get,getNextDepartures,scheduleKey};
window.receiveLinimoTimetableData=function(raw){
 try{
  const result=typeof raw==='string'?JSON.parse(raw):raw;
  if(!result||!result.ok||!result.stations||!result.departures||Object.keys(result.stations).length!==9)
   throw new Error(result&&result.error?result.error:'リニモ公式時刻表の駅別データが不足しています');
  window.TSUBAME_LINIMO_GENERATED=result;
  window.TSUBAME_LINIMO_RETRIEVED_AT=result.retrievedAt||Date.now();
  window.TSUBAME_LINIMO_FETCH_ERROR=null;
  if(typeof refresh==='function')refresh();
 }catch(error){
  delete window.TSUBAME_LINIMO_GENERATED;
  window.TSUBAME_LINIMO_FETCH_ERROR=error&&error.message?error.message:String(error);
  console.warn('リニモ公式時刻表の取得・解析に失敗:',error);
  if(typeof refresh==='function')refresh();
 }
};
let linimoLastRequestAt=0;
window.requestLinimoTimetables=function(force){
 if(!force&&Date.now()-linimoLastRequestAt<30*60*1000)return;
 linimoLastRequestAt=Date.now();
 const bridge=window.AndroidLinimoTimetableBridge;
 if(bridge&&bridge.fetchLinimoTimetables)bridge.fetchLinimoTimetables();
};
window.requestLinimoTimetables(false);
})();
