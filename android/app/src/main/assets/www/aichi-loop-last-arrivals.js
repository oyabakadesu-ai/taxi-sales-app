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
window.receiveAichiLoopTimetableData=function(raw){
 try{
  const result=typeof raw==='string'?JSON.parse(raw):raw;
  if(!result||!result.ok||!result.stations||Object.keys(result.stations).length<20)
   throw new Error(result&&result.error?result.error:'愛環公式時刻表の確認駅数が不足しています');
  window.TSUBAME_AICHI_LOOP_ARRIVALS=result.stations;
  window.TSUBAME_AICHI_LOOP_RETRIEVED_AT=result.retrievedAt||Date.now();
  window.TSUBAME_AICHI_LOOP_FETCH_ERROR=null;
  if(typeof refresh==='function')refresh();
 }catch(error){
  delete window.TSUBAME_AICHI_LOOP_ARRIVALS;
  window.TSUBAME_AICHI_LOOP_FETCH_ERROR=error&&error.message?error.message:String(error);
  console.warn('愛環公式時刻表の取得・解析に失敗:',error);
  if(typeof refresh==='function')refresh();
 }
};
let aichiLoopLastRequestAt=0;
window.requestAichiLoopTimetables=function(force){
 if(!force&&Date.now()-aichiLoopLastRequestAt<30*60*1000)return;
 aichiLoopLastRequestAt=Date.now();
 const bridge=window.AndroidAichiLoopTimetableBridge;
 if(bridge&&bridge.fetchAichiLoopTimetables)bridge.fetchAichiLoopTimetables();
};
window.requestAichiLoopTimetables(false);
})();