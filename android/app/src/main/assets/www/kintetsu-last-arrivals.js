/* Official Kintetsu Nagoya Line last-departure data for taxi-area stations.
 * Generated timetable rows remain departures; never relabel them as arrivals.
 */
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
  if(!/近畿日本鉄道|近鉄|Kintetsu/i.test(operator))return null;
  const name=String(st.name||'').replace(/駅$/,'').trim();
  const generated=window.TSUBAME_KINTETSU_GENERATED||{};
  const item=(generated.stations||{})[name];
  if(!item)return null;
  const type=dayType(date);
  const rows=Array.isArray(item[type])?item[type]:[];
  if(!rows.length)return null;
  return {
   station:name,
   line:item.line||'近鉄名古屋線',
   timetableType:type==='holiday'?'土休日':'平日',
   revision:(generated.revision||'2026-03-14')+'改正',
   displayTitle:'最終発車時刻（公式時刻表・'+(type==='holiday'?'土休日':'平日')+'）',
   sourceNote:'駅の公式時刻表に記載された最終発車時刻です。到着時刻として読み替えていません。近鉄名古屋駅の到着時刻は、公式に「着」と確認できる資料が未取得のため未対応です。',
   sourcePage:generated.sourcePage||'https://eki.kintetsu.co.jp/norikae/T5',
   trains:rows.map(row=>({
    direction:row.direction,
    time:row.time,
    sourceUrl:row.sourceUrl,
    kind:'official-departure'
   }))
  };
 }
 window.TSUBAME_KINTETSU_ARRIVALS={get,dayType};
})();
