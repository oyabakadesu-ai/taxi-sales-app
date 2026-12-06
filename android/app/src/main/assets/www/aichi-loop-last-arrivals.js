(function(){
'use strict';
const SOURCE='https://www.aikanrailway.co.jp/pdf/timetable/timetable_UD260314.pdf';
function get(st){
 const meta=[st&&st.operator,st&&st.network,st&&st.line,st&&st.brand].filter(Boolean).join(' ');
 if(!/愛知環状鉄道|Aichi Loop/i.test(meta))return null;
 const name=String(st&&st.name||'').replace(/駅$/,'').trim();
 const row=window.TSUBAME_AICHI_LOOP_ARRIVALS&&window.TSUBAME_AICHI_LOOP_ARRIVALS[name];
 if(!row||!Array.isArray(row.trains)||!row.trains.length)return null;
 return {station:name,line:row.line,revision:row.revision,timetableType:row.timetableType,sourceType:'公式時刻表',trains:row.trains};
}
window.TSUBAME_AICHI_LOOP_ARRIVALS_API={get,source:SOURCE};
})();