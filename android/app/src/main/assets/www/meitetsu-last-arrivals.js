/* Official Meitetsu station-time extracts for supported Aichi taxi-area stations.
 * Timetable revision: 2026-03-14. Source PDFs are linked per direction.
 * Times are the official minute values printed on each station row; rows marked
 * through/no-stop are excluded. Do not substitute departure times from another station.
 */
(function(){
 'use strict';
 const SOURCE_ROOT='https://www.meitetsu.co.jp/train/timetable/__icsFiles/afieldfile/2026/02/25/';
 const schedules={
  '徳重・名古屋芸大':{
   line:'犬山線',
   weekday:[
    {direction:'名鉄岐阜方面から到着',time:'23:42',pdf:'20260314_IY_W2.pdf'},
    {direction:'名鉄名古屋方面から到着',time:'23:57',pdf:'20260314_IY_W1.pdf'}
   ],
   holiday:[
    {direction:'名鉄岐阜方面から到着',time:'23:39',pdf:'20260314_IY_H2.pdf'},
    {direction:'名鉄名古屋方面から到着',time:'23:57',pdf:'20260314_IY_H1.pdf'}
   ]
  },
  '西春':{
   line:'犬山線',
   weekday:[
    {direction:'名鉄岐阜方面から到着',time:'23:46',pdf:'20260314_IY_W2.pdf'},
    {direction:'名鉄名古屋方面から到着',time:'00:09',pdf:'20260314_IY_W1.pdf'}
   ],
   holiday:[
    {direction:'名鉄岐阜方面から到着',time:'23:36',pdf:'20260314_IY_H2.pdf'},
    {direction:'名鉄名古屋方面から到着',time:'00:09',pdf:'20260314_IY_H1.pdf'}
   ]
  },
  '渕高':{
   line:'尾西線',
   weekday:[
    {direction:'津島方面から到着',time:'23:37',pdf:'20260314_BS_W2.pdf'},
    {direction:'名鉄一宮方面から到着',time:'23:52',pdf:'20260314_BS_W1.pdf'}
   ],
   holiday:[
    {direction:'津島方面から到着',time:'23:36',pdf:'20260314_BS_H2.pdf'},
    {direction:'名鉄一宮方面から到着',time:'23:51',pdf:'20260314_BS_H1.pdf'}
   ]
  }
 };
 const holidays2026=new Set([
  '2026-01-01','2026-01-12','2026-02-11','2026-02-23','2026-03-20',
  '2026-04-29','2026-05-03','2026-05-04','2026-05-05','2026-05-06',
  '2026-07-20','2026-08-11','2026-09-21','2026-09-22','2026-09-23',
  '2026-10-12','2026-11-03','2026-11-23'
 ]);
 const holidays2027=new Set([
  '2027-01-01','2027-01-11','2027-02-11','2027-02-23','2027-03-21',
  '2027-03-22','2027-04-29','2027-05-03','2027-05-04','2027-05-05',
  '2027-07-19','2027-08-11','2027-09-20','2027-09-23','2027-10-11',
  '2027-11-03','2027-11-23'
 ]);
 function dayType(date){
  const d=date instanceof Date?date:new Date(date||Date.now());
  const key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  const holiday=d.getFullYear()===2026?holidays2026.has(key):d.getFullYear()===2027?holidays2027.has(key):false;
  return d.getDay()===0||d.getDay()===6||holiday?'holiday':'weekday';
 }
 function normalizeName(name){return String(name||'').replace(/駅$/,'').trim();}
 function get(st,date){
  if(!st)return null;
  const d=date instanceof Date?date:new Date(date||Date.now());
  // 2026-10-23以降は公式の駅別時刻表が更新されているため、3/14改正の旧データを表示しない。
  // 新しい駅別到着データを確認できるまで公式時刻表リンクへ誘導する。
  if(d>=new Date('2026-10-23T00:00:00+09:00'))return null;
  const name=normalizeName(st.name);
  const item=schedules[name];
  if(!item)return null;
  const op=[st.operator,st.network,st.line,st.brand].filter(Boolean).join(' ');
  if(!/名古屋鉄道|名鉄|Meitetsu/i.test(op))return null;
  const type=dayType(date);
  const trains=item[type].map(t=>({
   direction:t.direction,
   time:t.time,
   sourceUrl:SOURCE_ROOT+t.pdf
  }));
  return {
   station:name,
   line:item.line,
   timetableType:type==='holiday'?'土休日':'平日',
   revision:'2026年3月14日改正',
   sourcePage:'https://www.meitetsu.co.jp/train/timetable/',
   trains
  };
 }
 window.TSUBAME_MEITETSU_ARRIVALS={get:get,dayType:dayType};
})();
