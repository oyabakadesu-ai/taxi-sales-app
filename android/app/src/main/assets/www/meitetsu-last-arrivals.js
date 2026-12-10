/* Official Meitetsu station-time extracts for supported Aichi taxi-area stations.
 * Timetable revision: 2026-03-14. Source PDFs are linked per direction.
 * Times are the official minute values printed on each station row; rows marked
 * through/no-stop are excluded. Do not substitute departure times from another station.
 */
(function(){
 'use strict';
 const SOURCE_ROOT='https://www.meitetsu.co.jp/train/timetable/__icsFiles/afieldfile/2026/02/25/';
 const CACHE_KEY='tsubame_meitetsu_timetable_cache_v1';
 // 以前に正常取得した公式時刻表があれば、通信前に端末内キャッシュから復元する。
 try{
  const cachedText=window.localStorage?window.localStorage.getItem(CACHE_KEY):null;
  if(cachedText){
   const cached=JSON.parse(cachedText);
   if(cached&&cached._departures){
    window.TSUBAME_MEITETSU_GENERATED=cached;
    window.TSUBAME_MEITETSU_CACHE_STALE=true;
    window.TSUBAME_MEITETSU_RETRIEVED_AT=cached.retrievedAt||null;
   }
  }
 }catch(error){console.warn('名鉄時刻表の端末内キャッシュを読み込めません:',error);}
 const schedules=Object.assign({},window.TSUBAME_MEITETSU_GENERATED||{});
 const holidays2026=new Set([
  '2026-01-01','2026-01-12','2026-02-11','2026-02-23','2026-03-20',
  '2026-04-29','2026-05-03','2026-05-04','2026-05-05','2026-05-06',
  '2026-07-20','2026-08-11','2026-09-21','2026-09-22','2026-09-23',
  '2026-10-12','2026-11-03','2026-11-23'
 ]);
 const holidays2027=new Set([
  '2027-01-01','2027-01-11','2027-02-11','2027-02-23','2027-03-21',
  '2027-03-22','2027-04-29','2027-05-03','2027-05-04','2027-05-05',
  '2027-07-19','2027-08-11','2027-09-20','2027-09-22','2027-09-23','2027-10-11',
  '2027-11-03','2027-11-23'
 ]);
 function nthWeekdayOfMonth(year,month,weekday,nth){
  const first=new Date(year,month-1,1).getDay();
  return 1+((weekday-first+7)%7)+(nth-1)*7;
 }
 function equinoxDay(year,spring){
  const base=spring?20.8431:23.2488;
  return Math.floor(base+0.242194*(year-1980)-Math.floor((year-1980)/4));
 }
 function calculatedNationalHolidays(year){
  const days=new Set();
  const add=(month,day)=>days.add(year+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0'));
  [[1,1],[2,11],[2,23],[4,29],[5,3],[5,4],[5,5],[8,11],[11,3],[11,23]].forEach(x=>add(x[0],x[1]));
  add(1,nthWeekdayOfMonth(year,1,1,2));
  add(7,nthWeekdayOfMonth(year,7,1,3));
  add(9,nthWeekdayOfMonth(year,9,1,3));
  add(10,nthWeekdayOfMonth(year,10,1,2));
  add(3,equinoxDay(year,true));
  add(9,equinoxDay(year,false));
  const originals=Array.from(days);
  // 振替休日：祝日が日曜日なら、次の祝日でない日を休日とする。
  originals.forEach(key=>{
   const d=new Date(key+'T12:00:00+09:00');
   if(d.getDay()===0){
    const next=new Date(d);next.setDate(next.getDate()+1);
    let nextKey;
    do{
     nextKey=next.getFullYear()+'-'+String(next.getMonth()+1).padStart(2,'0')+'-'+String(next.getDate()).padStart(2,'0');
     if(!days.has(nextKey))break;
     next.setDate(next.getDate()+1);
    }while(true);
    days.add(nextKey);
   }
  });
  // 国民の休日：祝日に挟まれた平日（5月4日など）。
  for(let month=1;month<=12;month++){
   const count=new Date(year,month,0).getDate();
   for(let day=2;day<count;day++){
    const key=year+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');
    const prev=year+'-'+String(month).padStart(2,'0')+'-'+String(day-1).padStart(2,'0');
    const next=year+'-'+String(month).padStart(2,'0')+'-'+String(day+1).padStart(2,'0');
    if(days.has(prev)&&days.has(next))days.add(key);
   }
  }
  return days;
 }
 function dayType(date){
  const d=date instanceof Date?date:new Date(date||Date.now());
  const key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  const year=d.getFullYear();
  const specialYearEnd=key>='2026-12-29'&&key<='2027-01-03';
  const holiday=specialYearEnd||(year===2026?holidays2026.has(key):year===2027?holidays2027.has(key):calculatedNationalHolidays(year).has(key));
  return d.getDay()===0||d.getDay()===6||holiday?'holiday':'weekday';
 }
 function normalizeName(name){return String(name||'').replace(/駅$/,'').trim();}
 // 平日ダイヤのみ公式公開されている路線は、土日祝日も平日値を採用する。
 // 土休日ダイヤが存在する場合は、必ず土休日値を優先する。
 function selectSchedule(item,type){
  if(!item)return {rows:[],usedWeekdayFallback:false};
  if(Array.isArray(item[type]))return {rows:item[type],usedWeekdayFallback:false};
  if(type==='holiday'&&Array.isArray(item.weekday))return {rows:item.weekday,usedWeekdayFallback:true};
  return {rows:[],usedWeekdayFallback:false};
 }
 function getNextDepartures(st,date){
  if(!st)return null;
  const op=[st.operator,st.network,st.line,st.brand].filter(Boolean).join(' ');
  if(!/名古屋鉄道|名鉄|Meitetsu/i.test(op))return null;
  const name=normalizeName(st.name);
  const item=(window.TSUBAME_MEITETSU_GENERATED||{})._departures?.[name];
  if(!item)return null;
  const d=date instanceof Date?new Date(date.getTime()):new Date(date||Date.now());
  const serviceDate=new Date(d.getTime());
  if(serviceDate.getHours()<4)serviceDate.setDate(serviceDate.getDate()-1);
  const type=dayType(serviceDate);
  const rows=Array.isArray(item[type])?item[type]:(type==='holiday'?(item.weekday||[]):[]);
  let queryTotal=d.getHours()*60+d.getMinutes()+(d.getHours()<4?1440:0);
  if(d.getSeconds()>0||d.getMilliseconds()>0)queryTotal++;
  const retrievedAt=window.TSUBAME_MEITETSU_RETRIEVED_AT||(window.TSUBAME_MEITETSU_GENERATED||{}).retrievedAt||null;
  return rows.map(row=>{
   const times=(row.times||[]).map(time=>{
    const match=String(time).match(/^(\d{1,2}):(\d{2})$/);
    if(!match)return null;
    const hour=Number(match[1]),minute=Number(match[2]);
    if(hour>23||minute>59)return null;
    return {time,total:hour*60+minute+(hour<4?1440:0)};
   }).filter(Boolean).sort((a,b)=>a.total-b.total);
   const future=times.filter(x=>x.total>=queryTotal);
   return {
    direction:row.direction||'方面未確認',
    next:future.length?future[0].time:null,
    isLast:future.length===1,
    hasSchedule:times.length>0,
    sourceUrl:row.sourceUrl||'',
    stale:window.TSUBAME_MEITETSU_CACHE_STALE===true,
    retrievedAt:retrievedAt
   };
  });
 }
 function get(st,date){
  if(!st)return null;
  const d=date instanceof Date?date:new Date(date||Date.now());
  // 公式路線別時刻表は現在も2026年3月14日改正として掲載。現行データを表示する。
  const name=normalizeName(st.name);
  const item=schedules[name];
  if(!item)return null;
  const op=[st.operator,st.network,st.line,st.brand].filter(Boolean).join(' ');
  if(!/名古屋鉄道|名鉄|Meitetsu/i.test(op))return null;
  const type=dayType(date);
  const selected=selectSchedule(item,type);
  if(!selected.rows.length)return null;
  const trains=selected.rows.map(t=>({
   direction:t.direction,
   time:t.time,
   sourceUrl:SOURCE_ROOT+t.pdf
  }));
  return {
   station:name,
   line:item.line,
   timetableType:type==='holiday'?(selected.usedWeekdayFallback?'平日ダイヤ（公式土休日データなし・平日値を使用）':'土休日'):'平日',
   revision:'2026年3月14日改正',
   sourcePage:'https://www.meitetsu.co.jp/train/timetable/',
   trains
  };
 }
 window.TSUBAME_MEITETSU_ARRIVALS={get:get,getNextDepartures:getNextDepartures,dayType:dayType,selectSchedule:selectSchedule};
 window.receiveMeitetsuTimetableData=function(raw){
  try{
   const result=typeof raw==='string'?JSON.parse(raw):raw;
   if(!result||!result.ok||!result._departures)throw new Error(result&&result.error?result.error:'名鉄時刻表を取得できませんでした');
   window.TSUBAME_MEITETSU_GENERATED=result;
   window.TSUBAME_MEITETSU_CACHE_STALE=false;
   window.TSUBAME_MEITETSU_RETRIEVED_AT=result.retrievedAt||Date.now();
   try{if(window.localStorage)window.localStorage.setItem(CACHE_KEY,JSON.stringify(result));}
   catch(cacheError){console.warn('名鉄時刻表を端末内に保存できません:',cacheError);}
   if(typeof refresh==='function')refresh();
  }catch(error){console.warn('名鉄公式時刻表の取得・解析に失敗:',error);}
 };
 let meitetsuLastRequestAt=0;
 window.requestMeitetsuTimetables=function(force){
  if(!force&&Date.now()-meitetsuLastRequestAt<30*60*1000)return;
  meitetsuLastRequestAt=Date.now();
  const bridge=window.AndroidMeitetsuTimetableBridge;
  const stations=window.TSUBAME_STATION_DATA&&Array.isArray(window.TSUBAME_STATION_DATA.stations)
   ?window.TSUBAME_STATION_DATA.stations.filter(st=>/名古屋鉄道|名鉄|Meitetsu/i.test([st.operator,st.network,st.line,st.brand].filter(Boolean).join(' '))).map(st=>String(st.name||'').replace(/駅$/,'').trim()).filter(Boolean)
   :[];
  const names=Array.from(new Set(stations));
  if(bridge&&names.length)bridge.fetchMeitetsuTimetables(JSON.stringify(names));
 };
 window.requestMeitetsuTimetables(false);
})();
