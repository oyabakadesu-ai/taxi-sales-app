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
 window.TSUBAME_AONAMI_ARRIVALS={get,dayType};
})();
