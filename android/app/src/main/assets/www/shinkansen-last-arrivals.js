/* JR Central Shinkansen basic timetable stop times for Nagoya. */
(function(){
'use strict';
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
   {direction:'東京方面から到着',kind:'official-arrival',time:data.tokyo.time,train:data.tokyo.train,sourceUrl:'https://global.jr-central.co.jp/en/info/timetable/_pdf/shinkansen_west_bound2603.pdf'},
   {direction:'大阪方面から到着',kind:'official-arrival',time:data.osaka.time,train:data.osaka.train,sourceUrl:'https://global.jr-central.co.jp/en/info/timetable/_pdf/shinkansen_east_bound2603.pdf'}
  ]
 };
}
window.TSUBAME_SHINKANSEN_ARRIVALS={get};
})();
