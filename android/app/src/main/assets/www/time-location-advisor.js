// Offline time-and-location work history. All analysis stays on the device.
(function(){
 'use strict';
 const WEEKDAYS=['日','月','火','水','木','金','土'];
 function parseTime(value){
  const m=String(value||'').match(/^(\d{1,2})[:：](\d{2})$/);
  if(!m)return null;
  const h=Number(m[1]),min=Number(m[2]);
  return h>=0&&h<=23&&min>=0&&min<=59?h*60+min:null;
 }
 function analyze(documents,now){
  const current=now instanceof Date?now:new Date();
  const weekday=current.getDay(),slotStart=Math.floor(current.getHours()/2)*2,slotEnd=slotStart+2;
  const rows=[],byPlace=new Map(),dates=new Set();
  (Array.isArray(documents)?documents:[]).forEach(doc=>{
   if(doc.type!=='detail'||!doc.date||!Array.isArray(doc.rows))return;
   const date=new Date(doc.date+'T12:00:00');
   if(Number.isNaN(date.getTime())||date.getDay()!==weekday)return;
   doc.rows.forEach(row=>{
    const mins=parseTime(row.boardTime);
    const place=String(row.boardPlace||'').replace(/[\s　]+/g,' ').trim();
    if(mins===null||Math.floor(mins/120)*2!==slotStart||!place)return;
    const paymentKeys=['cash','ticket','card'];
    const paymentValues=paymentKeys.map(k=>row[k]);
    const paymentComplete=paymentValues.every(v=>v!==null&&v!==undefined&&v!=='');
    const paymentPresent=paymentValues.some(v=>v!==null&&v!==undefined&&v!=='');
    const paymentTotal=paymentComplete?paymentValues.reduce((sum,v)=>sum+Number(v),0):null;
    const ocrFare=Number.isFinite(Number(row.fare))&&row.fare!==null&&row.fare!==''?Number(row.fare):null;
    const item={date:doc.date,time:row.boardTime,boardPlace:place,alightTime:row.alightTime||'',alightPlace:String(row.alightPlace||'').trim(),fare:paymentComplete?paymentTotal:null,ocrFare:paymentComplete?null:ocrFare,paymentIncomplete:paymentPresent&&!paymentComplete,provider:row.dispatchProvider||row.provider||'',rawLine:row.rawLine||''};
    rows.push(item);dates.add(doc.date);
    const key=place.toLocaleLowerCase('ja-JP');
    if(!byPlace.has(key))byPlace.set(key,{place,count:0,dates:new Set()});
    const agg=byPlace.get(key);agg.count++;agg.dates.add(doc.date);
   });
  });
  rows.sort((a,b)=>a.date.localeCompare(b.date)||String(a.time).localeCompare(String(b.time)));
  const ranked=[...byPlace.values()].sort((a,b)=>b.count-a.count);
  return {weekday,slotStart,slotEnd,rows,ranked,dateCount:dates.size,enough:rows.length>0&&dates.size>=2};
 }
 function render(container,documents,now){
  if(!container)return;
  const a=analyze(documents,now),pad=n=>String(n).padStart(2,'0');
  const heading=WEEKDAYS[a.weekday]+'曜日 '+pad(a.slotStart)+':00〜'+pad(a.slotEnd)+':00';
  if(!a.enough){
   container.innerHTML='<b>現在の時間帯：'+heading+'</b><p>同じ曜日・時間帯の過去の仕事データがまだ十分にありません。</p><p class="muted">日報を蓄積すると、実際の乗車場所・降車場所・売上を表示します。</p>';
   return;
  }
  const topPlaces=a.ranked.slice(0,3);
  const summaries=topPlaces.map(x=>'<li><b>'+escapeHtml(x.place)+'</b>：'+x.count+'回（'+x.dates.size+'日）</li>').join('');
  const jobs=a.rows.slice(-12).reverse().map(x=>{
   const route=escapeHtml(x.boardPlace)+(x.alightPlace?' → '+escapeHtml(x.alightPlace):' → 降車場所未取得');
   const fare=x.fare!==null?'・支払欄合計 '+Math.round(x.fare).toLocaleString('ja-JP')+'円':x.ocrFare!==null?'・OCR料金(仮) '+Math.round(x.ocrFare).toLocaleString('ja-JP')+'円':x.paymentIncomplete?'・支払欄一部未入力':'';
   const provider=x.provider?'・'+escapeHtml(x.provider):'';
   return '<li><b>'+escapeHtml(x.date.replace(/-/g,'/'))+' '+escapeHtml(x.time)+'</b><br>'+route+'<br><span class="muted">'+(x.alightTime?'降車 '+escapeHtml(x.alightTime)+' ・ ':'')+(provider?provider.slice(1)+' ':'')+fare+'</span></li>';
  }).join('');
  container.innerHTML='<b>現在の時間帯：'+heading+'</b><p>過去の同じ曜日・時間帯に実際に行った仕事です。</p><b>乗車場所の実績</b><ol>'+summaries+'</ol><b>過去の仕事（新しい順・最大12件）</b><ol>'+jobs+'</ol><p class="muted">対象：'+a.dateCount+'日分・'+a.rows.length+'件。乗車場所の回数順に表示しています。待機時間・空車走行距離は使っていません。</p>';
 }
 function escapeHtml(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
 window.TSUBAME_TIME_LOCATION_ADVISOR={analyze,render};
})();