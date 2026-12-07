/* Linimo official station departure times; no inferred arrivals. */
(function(){
'use strict';
function get(st,date){
 if(!st)return null;
 const meta=[st.operator,st.network,st.line,st.brand].filter(Boolean).join(' ');
 if(!/愛知高速交通|リニモ|Linimo|東部丘陵線/i.test(meta))return null;
 const name=String(st.name||'').replace(/駅$/,'').trim();
 const root=window.TSUBAME_LINIMO_GENERATED||{};
 const item=(root.stations||{})[name];
 if(!item)return null;
 const d=date instanceof Date?date:new Date(date||Date.now());
 const ymd=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
 let key='weekday1';
 const specialHoliday=ymd>='2026-12-29'&&ymd<='2027-01-03';
 const holiday=specialHoliday||(window.TSUBAME_MEITETSU_ARRIVALS&&window.TSUBAME_MEITETSU_ARRIVALS.dayType
  ?window.TSUBAME_MEITETSU_ARRIVALS.dayType(d)==='holiday'
  :(d.getDay()===0||d.getDay()===6));
 if(holiday)key='holiday';
 else if([2,3,8,9].includes(d.getMonth()+1))key='weekday2';
 const trains=item[key]||[];
 if(!trains.length)return null;
 return {
  station:name,
  line:'リニモ（東部丘陵線）',
  timetableType:key==='holiday'?'土休日':key==='weekday2'?'平日（8・9・2・3月）':'平日（4〜7・10〜1月）',
  revision:root.revision||'',
  sourceType:'公式発車',
  trains
 };
}
window.TSUBAME_LINIMO_ARRIVALS={get};
})();
