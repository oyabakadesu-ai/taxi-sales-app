// Offline time-and-location work history. All analysis stays on the device.
(function(){
 'use strict';
 const WEEKDAYS=['日','月','火','水','木','金','土'];
 const AREAS=[
  {name:'浄心・天神山',lat:35.190557,lon:136.885547,words:['天神山','浄心','押切','児玉','上名古屋','花の木']},
  {name:'名古屋駅・名駅',lat:35.1709,lon:136.8815,words:['名古屋駅','名駅','桜通口','太閤通口','ミッドランド','JPタワー','ルーセント','笹島','則武','椿町','名駅']},
  {name:'栄・伏見',lat:35.1678,lon:136.9066,words:['栄','錦','伏見','久屋大通','矢場町','オアシス21','中日ビル','広小路','丸の内','テレビ塔','栄町']},
  {name:'金山・熱田',lat:35.1428,lon:136.9005,words:['金山','熱田','神宮','伝馬町','日比野','西高蔵','沢上']},
  {name:'大須・上前津',lat:35.1587,lon:136.9055,words:['大須','上前津','矢場','鶴舞']},
  {name:'千種・今池',lat:35.1694,lon:136.9365,words:['千種','今池','池下','吹上','覚王山','車道','内山']},
  {name:'東山・星ヶ丘',lat:35.1608,lon:136.9855,words:['東山','星ヶ丘','本山','一社','藤が丘','名東','牧の原']},
  {name:'港・金城ふ頭',lat:35.0958,lon:136.8815,words:['港','金城ふ頭','名古屋港','築地口','ららぽーと','レゴランド','ガーデンふ頭']},
  {name:'名古屋城・丸の内',lat:35.1815,lon:136.8992,words:['名古屋城','市役所','県庁','丸の内','浅間町','浄心','名城']},
  {name:'瑞穂・桜山',lat:35.1318,lon:136.9340,words:['瑞穂','桜山','新瑞橋','八事','御器所','川名']},
  {name:'守山・大曽根',lat:35.1915,lon:136.9360,words:['大曽根','ナゴヤドーム','バンテリンドーム','矢田','守山','砂田橋']}
 ];
 function parseTime(value){const m=String(value||'').match(/^(\d{1,2})[:：](\d{2})$/);if(!m)return null;const h=Number(m[1]),min=Number(m[2]);return h>=0&&h<=23&&min>=0&&min<=59?h*60+min:null;}
 function distanceKm(a,b){const r=Math.PI/180,dx=(b.lat-a.lat)*r,dy=(b.lon-a.lon)*r;return 6371*2*Math.asin(Math.sqrt(Math.sin(dx/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dy/2)**2));}
 function matchArea(place){const s=String(place||'').replace(/[\s　]+/g,'');return AREAS.find(a=>a.words.some(w=>s.includes(w)))||null;}
 function areaFromLocation(location){
  if(!location||!Number.isFinite(location.lat)||!Number.isFinite(location.lon))return null;
  return AREAS.map(a=>({...a,distance:distanceKm(location,a)})).sort((a,b)=>a.distance-b.distance)[0];
 }
 function rowFare(row){
  const vals=['cash','ticket','card'].map(k=>row[k]);
  if(vals.every(v=>v!==null&&v!==undefined&&v!=='')){const n=vals.reduce((sum,v)=>sum+Number(v),0);return Number.isFinite(n)?n:null;}
  const n=Number(row.fare);return row.fare!==null&&row.fare!==undefined&&row.fare!==''&&Number.isFinite(n)?n:null;
 }
 function analyze(documents,now,location,eligibleDocumentIds){
  const current=now instanceof Date?now:new Date(),weekday=current.getDay(),slotStart=Math.floor(current.getHours()/2)*2,slotEnd=slotStart+2;
  const rows=[],byPlace=new Map(),byArea=new Map(),dates=new Set();
  (Array.isArray(documents)?documents:[]).forEach(doc=>{
   if(doc.type!=='detail'||!doc.date||!Array.isArray(doc.rows))return;
   const eligible=doc.analysisEligible===true||(Array.isArray(eligibleDocumentIds)&&eligibleDocumentIds.map(String).includes(String(doc.id)));
   if(!eligible)return;
   const date=new Date(doc.date+'T12:00:00');if(Number.isNaN(date.getTime())||date.getDay()!==weekday)return;
   doc.rows.forEach(row=>{
    if(row.isCancelled)return;
    const mins=parseTime(row.boardTime),place=String(row.boardPlace||'').replace(/[\\s　]+/g,' ').trim();
    if(mins===null||Math.floor(mins/120)*2!==slotStart||!place)return;
    const fare=rowFare(row),area=matchArea(place);
    const item={date:doc.date,time:row.boardTime,boardPlace:place,alightTime:row.alightTime||'',alightPlace:String(row.alightPlace||'').trim(),fare,area:area?.name||'地域判定なし',provider:row.dispatchProvider||row.provider||''};
    rows.push(item);dates.add(doc.date);
    const key=place.toLocaleLowerCase('ja-JP');
    if(!byPlace.has(key))byPlace.set(key,{place,count:0,dates:new Set(),fares:[]});
    const agg=byPlace.get(key);agg.count++;agg.dates.add(doc.date);if(fare!==null&&fare>=0)agg.fares.push(fare);
    if(area){if(!byArea.has(area.name))byArea.set(area.name,{name:area.name,count:0,dates:new Set(),fares:[],places:new Map()});const g=byArea.get(area.name);g.count++;g.dates.add(doc.date);if(fare!==null&&fare>=0)g.fares.push(fare);g.places.set(place,(g.places.get(place)||0)+1);}
   });
  });
  rows.sort((a,b)=>a.date.localeCompare(b.date)||String(a.time).localeCompare(String(b.time)));
  const ranked=[...byPlace.values()].map(x=>({...x,days:x.dates.size,avgFare:x.fares.length?x.fares.reduce((s,v)=>s+v,0)/x.fares.length:null,totalFare:x.fares.reduce((s,v)=>s+v,0)})).sort((a,b)=>b.count-a.count);
  const areaRanked=[...byArea.values()].map(x=>({...x,days:x.dates.size,avgFare:x.fares.length?x.fares.reduce((s,v)=>s+v,0)/x.fares.length:null,totalFare:x.fares.reduce((s,v)=>s+v,0),places:[...x.places.entries()].sort((a,b)=>b[1]-a[1]).slice(0,3)})).sort((a,b)=>b.count-a.count);
  const currentArea=areaFromLocation(location);
  const nearby=areaRanked.filter(x=>currentArea&&x.name===currentArea.name);
  const recommendations=nearby.length?nearby:areaRanked;
  return {weekday,slotStart,slotEnd,rows,ranked,areaRanked,recommendations,currentArea,dateCount:dates.size,enough:rows.length>0&&dates.size>=2};
 }
 function escapeHtml(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
 function render(container,documents,now,location,insideTaxiArea,eligibleDocumentIds){
  if(!container)return;
  const locationIsInArea=insideTaxiArea===true;
  const a=analyze(documents,now,locationIsInArea?location:null,eligibleDocumentIds),pad=n=>String(n).padStart(2,'0');
  const heading=WEEKDAYS[a.weekday]+'曜日 '+pad(a.slotStart)+':00〜'+pad(a.slotEnd)+':00';
  let html='<b>現在の時間帯：'+heading+'</b>';
  if(locationIsInArea&&a.currentArea)html+='<p class="muted">現在地の近いエリア：'+escapeHtml(a.currentArea.name)+'（中心から約'+a.currentArea.distance.toFixed(1)+'km）</p>';
  if(insideTaxiArea===false)html+='<p class="muted">現在地は営業圏外のため、現在地のエリア表示は行いません。以下は過去の営業実績全体の集計です。</p>';
  else if(insideTaxiArea===null&&location)html+='<p class="muted">営業圏を確認できないため、現在地のエリア表示は行いません。以下は過去の営業実績全体の集計です。</p>';
  if(!a.enough){html+='<p>同じ曜日・時間帯の過去の仕事データがまだ十分にありません。</p><p class="muted">日報を蓄積すると、実際の乗車場所・降車場所・売上をもとにおすすめを表示します。</p>';container.innerHTML=html;return;}
  const focus=a.currentArea?a.recommendations:a.areaRanked;
  if(focus.length){
   html+='<b>この場所・時間帯の営業実績</b><p class="muted">'+(a.currentArea&&a.recommendations.length?'現在地と同じエリアでの過去実績':'エリア判定できた過去の実績。現在地に近い順ではなく、実績順です')+'</p><ol>';
   focus.slice(0,3).forEach(x=>{html+='<li><b>'+escapeHtml(x.name)+'</b>：'+x.count+'乗車／'+x.days+'日';if(x.avgFare!==null)html+='・平均 '+Math.round(x.avgFare).toLocaleString('ja-JP')+'円/乗車';html+='<br><span class="muted">乗車場所例：'+x.places.map(p=>escapeHtml(p[0])+'（'+p[1]+'回）').join('、')+'</span></li>';});
   html+='</ol>';
  }
  const places=a.ranked.slice(0,3);
  html+='<b>乗車場所の実績上位</b><ol>'+places.map(x=>'<li>'+escapeHtml(x.place)+'：'+x.count+'回（'+x.days+'日）'+(x.avgFare!==null?'・平均 '+Math.round(x.avgFare).toLocaleString('ja-JP')+'円':'')+'</li>').join('')+'</ol>';
  const jobs=a.rows.slice(-8).reverse().map(x=>'<li><b>'+escapeHtml(x.date.replace(/-/g,'/'))+' '+escapeHtml(x.time)+'</b><br>'+escapeHtml(x.boardPlace)+(x.alightPlace?' → '+escapeHtml(x.alightPlace):'')+'<br><span class="muted">'+(x.fare!==null?'実績 '+Math.round(x.fare).toLocaleString('ja-JP')+'円':'売上未確認')+'</span></li>').join('');
  html+='<details><summary>過去の仕事（新しい順・最大8件）</summary><ol>'+jobs+'</ol></details>';
  html+='<p class="muted">対象：'+a.dateCount+'日分・'+a.rows.length+'乗車。効率の目安は実際の乗車回数・平均売上・実績日数です。待機時間・空車走行距離は使っていません。料金未確認の行は平均売上から除外しています。</p>';
  container.innerHTML=html;
 }
 function renderLive(container,now,location,insideTaxiArea,documents,assystAdvice,eligibleDocumentIds){
  if(!container)return;
  if(insideTaxiArea!==true){container.innerHTML=insideTaxiArea===false?'<b>現在地は営業圏外です。</b><p>つばめタクシーの営業圏内に戻ると、周辺の営業アドバイスを再開します。</p>':'<b>営業圏を確認しています。</b><p>営業圏の確認が完了するまで地域別の提案は表示しません。</p>';return;}
  const d=now instanceof Date?now:new Date(),hour=d.getHours(),minute=String(d.getMinutes()).padStart(2,'0'),weekday=WEEKDAYS[d.getDay()],area=areaFromLocation(location);
  const periods=[{from:5,to:9,spots:['名古屋駅・名駅','金山・熱田','千種・今池'],reason:'通勤・通学、出張、朝の通院などの移動が重なる時間帯'},{from:9,to:12,spots:['名古屋市美術館・白川公園','トヨタ産業技術記念館・ノリタケの森','名古屋城・本丸御殿'],reason:'美術館・記念館・観光施設の開館後。来館者や観光客の移動が考えられる午前の時間帯'},{from:12,to:16,spots:['徳川美術館・徳川園','名古屋市美術館・白川公園','トヨタ産業技術記念館・ノリタケの森'],reason:'昼食後の観光・文化施設への移動や、鑑賞後の駅・飲食店方面への移動が考えられる時間帯'},{from:16,to:19,spots:['名古屋駅・名駅','栄・伏見','金山・熱田'],reason:'文化施設の閉館前後から夕方の買い物・退勤・帰宅へ移る時間帯'},{from:19,to:23,spots:['栄・伏見','名古屋駅・名駅','金山・熱田'],reason:'飲食店・繁華街から駅や住宅地方面への移動が考えられる時間帯'},{from:23,to:5,spots:['栄・伏見','名古屋駅・名駅','金山・熱田'],reason:'飲食店の閉店・終電前後の移動が考えられる時間帯'}];
  const p=periods.find(x=>x.from<x.to?hour>=x.from&&hour<x.to:hour>=x.from||hour<x.to)||periods[1],spots=p.spots.slice();
  const history=analyze(documents,d,location,eligibleDocumentIds);
  let historyHtml='';
  if(history.enough){
   const localRows=history.currentArea?history.rows.filter(x=>x.area===history.currentArea.name):history.rows;
   const localDates=new Set(localRows.map(x=>x.date));
   if(localRows.length&&localDates.size>=2){
    const pickupMap=new Map(),destinationMap=new Map();
    localRows.forEach(x=>{
     pickupMap.set(x.boardPlace,(pickupMap.get(x.boardPlace)||0)+1);
     if(x.alightPlace)destinationMap.set(x.alightPlace,(destinationMap.get(x.alightPlace)||0)+1);
    });
    const pickups=[...pickupMap.entries()].sort((a,b)=>b[1]-a[1]).slice(0,3);
    const destinations=[...destinationMap.entries()].sort((a,b)=>b[1]-a[1]).slice(0,3);
    const fares=localRows.filter(x=>x.fare!==null&&x.fare>=0).map(x=>x.fare);
    const average=fares.length?Math.round(fares.reduce((sum,n)=>sum+n,0)/fares.length):null;
    historyHtml='<section style="margin:9px 0;padding:10px;border:1px solid #c9dfd1;border-radius:9px;background:#f4faf6"><b>📊 現在地周辺・過去の同条件実績</b><div style="margin-top:5px">同じ'+WEEKDAYS[history.weekday]+'曜日・'+String(history.slotStart).padStart(2,'0')+':00〜'+String(history.slotEnd).padStart(2,'0')+':00、'+escapeHtml(history.currentArea?history.currentArea.name:'営業圏内全体')+'で実乗車 '+localRows.length+'回（'+localDates.size+'日分）</div>';
    if(pickups.length)historyHtml+='<div style="margin-top:5px"><b>乗車実績の多い場所</b><ol>'+pickups.map(x=>'<li>'+escapeHtml(x[0])+'：'+x[1]+'回</li>').join('')+'</ol></div>';
    if(destinations.length)historyHtml+='<div><b>主な降車先</b><ol>'+destinations.map(x=>'<li>'+escapeHtml(x[0])+'：'+x[1]+'回</li>').join('')+'</ol></div>';
    if(average!==null)historyHtml+='<div>平均売上：<b>'+average.toLocaleString('ja-JP')+'円／乗車</b>（売上確認 '+fares.length+'回）</div>';
    historyHtml+='<div class="muted" style="margin-top:4px">同じ曜日・時間帯の確定日報を集計。待機時間・空車走行距離は不使用。実績に基づく候補で、乗車を保証するものではありません。</div></section>';
   }
  }
  if(area&&spots.includes(area.name))spots.sort((x,y)=>(x===area.name?-1:0)-(y===area.name?-1:0));
  let html='<b>現在：'+weekday+'曜日 '+String(hour).padStart(2,'0')+':'+minute+'</b><p class="muted">営業圏内でのアドバイス'+(area?' ／ 現在地の近いエリア：'+escapeHtml(area.name):'')+'</p>';
  if(assystAdvice&&(assystAdvice.status==='insufficient'||assystAdvice.status==='limited'||assystAdvice.status==='recommended'))html+='<section style="margin:9px 0;padding:10px;border:1px solid #d8dee3;border-radius:9px"><b>'+(assystAdvice.status==='insufficient'?'アッシーの判断：まだ判断できません':'アッシーの参考候補')+'</b>'+(assystAdvice.place?'<p><b>'+escapeHtml(assystAdvice.place)+'</b> ／ '+escapeHtml(assystAdvice.time||'時間未確定')+'</p>':'')+'<p>'+escapeHtml(assystAdvice.reason||'営業実績を確認しています。')+'</p>'+(Array.isArray(assystAdvice.cautions)?'<ul>'+assystAdvice.cautions.map(x=>'<li>'+escapeHtml(x)+'</li>').join('')+'</ul>':'')+'</section>';
  html+='<p>'+escapeHtml(p.reason)+'。以下は一般的な参考候補です。実績に基づく推薦ではありません。</p><ol>';
  spots.forEach(n=>{html+='<li><b>'+escapeHtml(n)+'</b>'+(area&&n===area.name?'（現在地に近い候補）':'')+'</li>';});
  html+='</ol>'+historyHtml+'<p class="muted">文化施設は休館日・開館時間・催事により人の動きが変わります。訪問前に営業状況を確認してください。曜日・時刻・営業圏内の一般的な需要傾向に基づく目安で、実際の乗車を保証するものではありません。</p>';container.innerHTML=html;
 }
 window.TSUBAME_TIME_LOCATION_ADVISOR={analyze,render ,renderLive};
})();