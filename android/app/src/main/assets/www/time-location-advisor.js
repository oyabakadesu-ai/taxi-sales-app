// Offline time-and-location advice. All analysis stays on the device.
(function(){
 'use strict';
 const WEEKDAYS=['日','月','火','水','木','金','土'];
 function parseTime(value){
  const m=String(value||'').match(/^(\\d{1,2})[:：](\\d{2})$/);
  if(!m)return null;
  const h=Number(m[1]),min=Number(m[2]);
  return h>=0&&h<=23&&min>=0&&min<=59?h*60+min:null;
 }
 function analyze(documents,now){
  const current=now instanceof Date?now:new Date();
  const weekday=current.getDay(),slotStart=Math.floor(current.getHours()/2)*2,slotEnd=slotStart+2;
  const byPlace=new Map(),dates=new Set();
  (Array.isArray(documents)?documents:[]).forEach(doc=>{
   if(doc.type!=='detail'||!doc.date||!Array.isArray(doc.rows))return;
   const date=new Date(doc.date+'T12:00:00');
   if(Number.isNaN(date.getTime())||date.getDay()!==weekday)return;
   doc.rows.forEach(row=>{
    const mins=parseTime(row.boardTime);
    const place=String(row.boardPlace||'').replace(/[\\s　]+/g,' ').trim();
    if(mins===null||Math.floor(mins/120)*2!==slotStart||!place)return;
    const key=place.toLocaleLowerCase('ja-JP');
    if(!byPlace.has(key))byPlace.set(key,{place,count:0,dates:new Set(),fareTotal:0,fareCount:0});
    const item=byPlace.get(key);item.count++;item.dates.add(doc.date);dates.add(doc.date);
    const keys=['cash','ticket','card'];
    const complete=keys.every(k=>row[k]!==null&&row[k]!==undefined&&row[k]!=='');
    if(complete){item.fareTotal+=keys.reduce((sum,k)=>sum+Number(row[k]||0),0);item.fareCount++;}
   });
  });
  const ranked=[...byPlace.values()].filter(x=>x.count>=2&&x.dates.size>=2)
   .sort((a,b)=>b.count-a.count||(b.fareCount?b.fareTotal/b.fareCount:0)-(a.fareCount?a.fareTotal/a.fareCount:0));
  return {weekday,slotStart,slotEnd,ranked,rideCount:ranked.reduce((n,x)=>n+x.count,0),dateCount:dates.size,
   enough:ranked.length>0&&ranked[0].dates.size>=3&&ranked[0].count>=5};
 }
 function render(container,documents,now){
  if(!container)return;
  const a=analyze(documents,now),pad=n=>String(n).padStart(2,'0');
  const heading=WEEKDAYS[a.weekday]+'曜日 '+pad(a.slotStart)+':00〜'+pad(a.slotEnd)+':00';
  if(!a.enough){
   container.innerHTML='<b>現在の時間帯：'+heading+'</b><p>同じ曜日・時間帯の実績がまだ不足しています。</p><p class="muted">乗車時刻と乗車場所が確認できる日報を蓄積すると、過去の実績から候補エリアを表示します。根拠が足りない間はおすすめを作りません。</p>';
   return;
  }
  const top=a.ranked.slice(0,3);
  container.innerHTML='<b>現在の時間帯：'+heading+'</b><p>過去の同じ曜日・時間帯に仕事が確認できた場所です。</p>'+
   '<ol>'+top.map(x=>'<li><b>'+escapeHtml(x.place)+'</b>：'+x.count+'回／'+x.dates.size+'日'+(x.fareCount?'・平均乗車売上 '+Math.round(x.fareTotal/x.fareCount).toLocaleString('ja-JP')+'円':'・売上未集計')+'</li>').join('')+'</ol>'+
   '<p class="muted">対象実績：'+a.dateCount+'日分。これは乗車回数と乗車売上による候補表示です。待機時間・空車走行距離は未記録のため、時間当たりの本当の営業効率を示すものではありません。</p>';
 }
 function escapeHtml(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
 window.TSUBAME_TIME_LOCATION_ADVISOR={analyze,render};
})();