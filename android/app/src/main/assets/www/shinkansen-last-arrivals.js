/* JR Central Shinkansen basic timetable stop times for Nagoya. */
(function(){
'use strict';
function getNextDepartures(st,date){
 if(!st)return null;
 const meta=[st.operator,st.network,st.line,st.brand].filter(Boolean).join(' ');
 if(!/東海道新幹線|新幹線|Shinkansen/i.test(meta))return null;
 if(String(st.name||'').replace(/駅$/,'').trim()!=='名古屋')return null;
 const root=window.TSUBAME_SHINKANSEN_GENERATED||{};
 if(root.status!=='available'||!root.departures)return null;
 const d=date instanceof Date?new Date(date.getTime()):new Date(date||Date.now());
 const serviceDate=new Date(d.getTime());
 if(serviceDate.getHours()<4)serviceDate.setDate(serviceDate.getDate()-1);
 const type=window.TSUBAME_MEITETSU_ARRIVALS&&window.TSUBAME_MEITETSU_ARRIVALS.dayType
  ?window.TSUBAME_MEITETSU_ARRIVALS.dayType(serviceDate)==='holiday'?'holiday':'weekday'
  :(serviceDate.getDay()===0||serviceDate.getDay()===6?'holiday':'weekday');
 let queryTotal=d.getHours()*60+d.getMinutes()+(d.getHours()<4?1440:0);
 if(d.getSeconds()>0||d.getMilliseconds()>0)queryTotal++;
 return [
  {key:'to_tokyo',direction:'東京方面'},
  {key:'to_osaka',direction:'新大阪方面'}
 ].map(route=>{
  const rows=root.departures[route.key]&&root.departures[route.key][type]||[];
  const future=rows.map(item=>{
   const m=String(item.time||'').match(/^(\d{1,2}):(\d{2})$/);
   if(!m)return null;
   const hour=Number(m[1]),minute=Number(m[2]);
   return {time:item.time,total:hour*60+minute+(hour<4?1440:0),train:item.train,sourceUrl:item.sourceUrl};
  }).filter(item=>item&&item.total>=queryTotal).sort((a,b)=>a.total-b.total);
  return {direction:route.direction,next:future.length?future[0].time:null,train:future.length?future[0].train:null,isLast:future.length===1,hasSchedule:rows.length>0,sourceUrl:future.length?future[0].sourceUrl:'https://global.jr-central.co.jp/en/info/timetable/'};
 });
}
function get(st,date){
 if(!st)return null;
 const meta=[st.operator,st.network,st.line,st.brand].filter(Boolean).join(' ');
 if(!/東海道新幹線|新幹線|Shinkansen/i.test(meta))return null;
 if(String(st.name||'').replace(/駅$/,'').trim()!=='名古屋')return null;
 const root=window.TSUBAME_SHINKANSEN_GENERATED||{};
 const d=date instanceof Date?date:new Date(date||Date.now());
 const type=window.TSUBAME_MEITETSU_ARRIVALS&&window.TSUBAME_MEITETSU_ARRIVALS.dayType
  ?window.TSUBAME_MEITETSU_ARRIVALS.dayType(d)==='holiday'?'holiday':'weekday'
  :(d.getDay()===0||d.getDay()===6?'holiday':'weekday');
 const data=root.arrivals&&root.arrivals[type];
 if(!data)return null;
 return {
  station:'名古屋',
  line:'東海道新幹線',
  timetableType:type==='holiday'?'土休日・基本時刻表':'平日・基本時刻表',
  revision:root.revision||'',
  sourceType:'公式基本時刻表',
  sourceNote:root.sourceNote||'',
  trains:[
   {direction:'東京方面から到着',time:data.tokyo.time,train:data.tokyo.train,sourceUrl:'https://global.jr-central.co.jp/en/info/timetable/_pdf/shinkansen_west_bound2603.pdf'},
   {direction:'大阪方面から到着',time:data.osaka.time,train:data.osaka.train,sourceUrl:'https://global.jr-central.co.jp/en/info/timetable/_pdf/shinkansen_east_bound2603.pdf'}
  ]
 };
}
window.TSUBAME_SHINKANSEN_ARRIVALS={get,getNextDepartures};
window.receiveShinkansenTimetableData=function(raw){
 try{
  const result=typeof raw==='string'?JSON.parse(raw):raw;
  if(!result||!result.ok||result.status!=='available'||!result.arrivals||!result.departures)
   throw new Error(result&&result.error?result.error:'JR東海公式時刻表を確認できませんでした');
  window.TSUBAME_SHINKANSEN_GENERATED=result;
  window.TSUBAME_SHINKANSEN_RETRIEVED_AT=result.retrievedAt||Date.now();
  window.TSUBAME_SHINKANSEN_FETCH_ERROR=null;
  if(typeof refresh==='function')refresh();
 }catch(error){
  delete window.TSUBAME_SHINKANSEN_GENERATED;
  window.TSUBAME_SHINKANSEN_FETCH_ERROR=error&&error.message?error.message:String(error);
  console.warn('JR東海新幹線公式時刻表の取得・解析に失敗:',error);
  if(typeof refresh==='function')refresh();
 }
};
let shinkansenLastRequestAt=0;
window.requestShinkansenTimetables=function(force){
 if(!force&&Date.now()-shinkansenLastRequestAt<30*60*1000)return;
 shinkansenLastRequestAt=Date.now();
 const bridge=window.AndroidShinkansenTimetableBridge;
 if(bridge&&bridge.fetchShinkansenTimetables)bridge.fetchShinkansenTimetables();
};
window.requestShinkansenTimetables(false);
})();
