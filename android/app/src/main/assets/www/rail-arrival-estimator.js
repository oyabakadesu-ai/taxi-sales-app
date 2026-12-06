(function(){
'use strict';
const LINIMO_STATIONS=['藤が丘','はなみずき通','杁ヶ池公園','長久手古戦場','芸大通','公園西','愛・地球博記念公園','陶磁資料館南','八草'];
const LINIMO_SEGMENT_MINUTES=[3,2,2,2,2,2,2,2];
const LINIMO_ROUTE_SOURCE='https://www.pref.aichi.jp/kotsu/linimoensenmap2.pdf';
function parseTime(value){
 const m=String(value||'').trim().match(/^(\\d{1,2}):(\\d{2})$/);
 if(!m)return null;
 const h=Number(m[1]),minute=Number(m[2]);
 if(h>29||minute>59)return null;
 return h*60+minute;
}
function formatTime(total){
 const n=((total%1440)+1440)%1440;
 return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
}
function serviceMinute(value){
 const n=parseTime(value);
 if(n===null)return null;
 return n<240?n+1440:n;
}
function estimateFromPreviousStation(args){
 args=args||{};
 const minutes=Number(args.travelMinutes);
 if(!Number.isFinite(minutes)||minutes<0||minutes>180)return null;
 const times=Array.isArray(args.departures)?args.departures:[];
 const arrivals=times.map(t=>{
  const base=serviceMinute(t);
  return base===null?null:{departure:String(t),arrival:formatTime(base+minutes),sort:base+minutes};
 }).filter(Boolean);
 if(!arrivals.length)return null;
 arrivals.sort((a,b)=>a.sort-b.sort);
 const last=arrivals[arrivals.length-1];
 return {direction:String(args.direction||'前駅方面から到着'),time:last.arrival,previousStation:String(args.previousStation||''),travelMinutes:minutes,sourceUrl:String(args.sourceUrl||''),sourceType:'概算',departure:last.departure};
}
function getLinimoSegmentMinutes(fromStation,toStation){
 const a=LINIMO_STATIONS.indexOf(String(fromStation||'').replace(/駅$/,''));
 const b=LINIMO_STATIONS.indexOf(String(toStation||'').replace(/駅$/,''));
 if(a<0||b<0||a===b)return null;
 let sum=0;
 for(let i=Math.min(a,b);i<Math.max(a,b);i++)sum+=LINIMO_SEGMENT_MINUTES[i];
 return sum;
}
function estimate(record){
 if(!record||!Array.isArray(record.directions))return null;
 const trains=record.directions.map(d=>estimateFromPreviousStation(d)).filter(Boolean);
 if(!trains.length)return null;
 return {station:record.station||'',line:record.line||'',timetableType:record.timetableType||'',revision:record.revision||'',sourceType:'概算',trains};
}
function get(st,date){
 const meta=[st&&st.operator,st&&st.network,st&&st.line,st&&st.brand].filter(Boolean).join(' ');
 if(!/リニモ|愛知高速交通|Linimo|東部丘陵線/i.test(meta))return null;
 const station=String(st&&st.name||'').replace(/駅$/,'').trim();
 const data=window.TSUBAME_RAIL_ESTIMATE_DATA||{};
 const record=data['リニモ']&&data['リニモ'][station];
 return estimate(record,date);
}
window.TSUBAME_RAIL_ARRIVAL_ESTIMATOR={
 estimateFromPreviousStation,
 getLinimoSegmentMinutes,
 estimate,
 get,
 linimoStations:LINIMO_STATIONS.slice(),
 linimoSegmentMinutes:LINIMO_SEGMENT_MINUTES.slice(),
 linimoRouteSource:LINIMO_ROUTE_SOURCE
};
})();