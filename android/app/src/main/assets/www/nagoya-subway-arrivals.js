(function(global){
 'use strict';
 // Arrival display is built from the extracted official end-of-service tables.
 const TRANSFER_STATIONS = new Set([
  '名古屋','栄','伏見','今池','久屋大通','丸の内','上前津','金山',
  '御器所','八事','新瑞橋','平安通','本山','大曽根','鶴舞','名古屋大学'
 ]);
 const LINE_CODES = {H:'東山線',M:'名城線',E:'名港線',T:'鶴舞線',S:'桜通線',K:'上飯田線'};
 const SOURCE_URLS = {
  '東山線':'https://map.kotsu.city.nagoya.jp/rp/subway/TRP0000188.htm',
  '名城線':'https://www.kotsu.city.nagoya.jp/rp/subway/TRP0000189.htm',
  '名港線':'https://www.kotsu.city.nagoya.jp/rp/subway/TRP0000189.htm',
  '鶴舞線':'https://www.kotsu.city.nagoya.jp/rp/subway/TRP0000190.htm',
  '桜通線':'https://map.kotsu.city.nagoya.jp/rp/subway/TRP0000191.htm',
  '上飯田線':'https://www.kotsu.city.nagoya.jp/rp/subway/TRP0000192.htm'
 };
 function normalize(value){return String(value||'').replace(/駅$/,'').replace(/\s+/g,'').trim();}
 function clockMinutes(value){
  const m=String(value||'').replace(/着/g,'').trim().match(/^(\d{1,2}):(\d{2})$/);
  if(!m)return null;
  let n=Number(m[1])*60+Number(m[2]);
  if(n<240)n+=1440;
  return n;
 }
 function normalizeOfficialTime(value){
  const raw=String(value||'').replace(/着/g,'').trim();
  const colon=raw.match(/(\d{1,2}):(\d{2})/);
  if(colon)return String(Number(colon[1])).padStart(2,'0')+':'+colon[2];
  const japanese=raw.match(/(\d{1,2})時(\d{1,2})分/);
  if(japanese)return String(Number(japanese[1])).padStart(2,'0')+':'+String(Number(japanese[2])).padStart(2,'0');
  return '';
 }
 function clockText(value){
  const n=((value%1440)+1440)%1440;
  return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
 }
 function getLine(st){
  const meta=[st.operator,st.network,st.brand,st.line].filter(Boolean).join(' ');
  const codeMatch=String([st.line,st.network,st.brand].filter(Boolean).join(' ')).toUpperCase().match(/\b([SMEHTK])\s*0?\d{1,2}\b/);
  const code=codeMatch?codeMatch[1]:'';
  const hint=Object.values(LINE_CODES).find(name=>meta.includes(name));
  if(!/(名古屋市交通局|名古屋市営地下鉄|Nagoya Municipal Subway|Nagoya City Subway)/i.test(meta) &&
     !(/名古屋/.test(meta)&&(code||hint)))return null;
  return {code:code||(hint?Object.keys(LINE_CODES).find(k=>LINE_CODES[k]===hint):''),line:code?LINE_CODES[code]:hint};
 }
 function getLineData(line){
  const root=global.TSUBAME_NAGOYA_SUBWAY_END_DATA;
  if(!root||!root.lines)return null;
  if(line==='名城線'||line==='名港線')return root.lines['名城線・名港線']||null;
  return root.lines[line]||null;
 }
 function getDestinationIndex(label,rows){
  const cleaned=String(label||'').replace(/（[^）]*）/g,'').replace(/\([^)]*\)/g,'');
  const match=cleaned.match(/([^：:／/]+?)(?:行き?|方面)/);
  if(!match)return -1;
  const candidates=match[1].split(/[・、]/).map(normalize).filter(Boolean);
  for(const candidate of candidates){
   const index=rows.findIndex(row=>normalize(row[0])===candidate);
   if(index>=0)return index;
  }
  return -1;
 }
 function getSchedules(st){
  const identified=getLine(st);
  if(!identified||!identified.line)return [];
  const line=identified.line;
  const data=getLineData(line);
  if(!data)return [];
  const station=normalize(st.name);
  if(!station)return [];
  const tables=data.endTables||data.tables||[];
  const found=[];
  if(line==='上飯田線'){
   if(station==='上飯田'||station==='平安通'){
    // 公式ページは駅名を行見出しにせず、始発・終発の2駅間情報を別レイアウトで掲載。
    // 到着推定用の時刻行には変換せず、次発照会の対象駅としてのみ登録する。
    found.push({
     line,url:data.sourceUrl||SOURCE_URLS[line],station,
     rows:[['駅名','公式終発表（方向別別表）'],[station,'']],
     labels:[],forwardColumns:[],trains:[],
     context:'上飯田線 / '+(station==='上飯田'?'平安通方面行き':'犬山・小牧方面行き')+' / 終発',
     allowEstimate:false
    });
   }
   return found;
  }
  for(const table of tables){
   const context=String(table.context||'');
   if(!/終発/.test(context))continue;
   // The official Meijo/Meiko page combines both lines. Filter by its
   // most-specific section heading so Kanayama is not cross-matched.
   if(line==='名城線'||line==='名港線'){
    const section=context.split(' / ').reverse().find(part=>/名城線|名港線/.test(part))||context;
    if(line==='名城線'&&!/名城線/.test(section))continue;
    if(line==='名港線'&&!/名港線/.test(section))continue;
   }
   const rawRows=Array.isArray(table.rows)?table.rows:[];
   if(line==='上飯田線'){
    const stationHeaderIndex=rawRows.findIndex(row=>Array.isArray(row)&&row.filter(cell=>['平安通','上飯田','小牧','犬山'].includes(normalize(cell))).length>=2);
    if(stationHeaderIndex<0)continue;
    const headers=rawRows[stationHeaderIndex].map(x=>String(x||'').trim());
    const stationColumn=headers.findIndex(x=>normalize(x)===station);
    if(stationColumn<0)continue;
    const trains=[];
    // 上飯田線の終発表は複数の終電（犬山行・小牧行・上飯田行）が
    // 行ごとに並ぶため、「終発」行だけでなく後続の全行を調べる。
    const terminalStartIndex=rawRows.findIndex((row,index)=>index>stationHeaderIndex&&Array.isArray(row)&&row.some(cell=>/終発/.test(String(cell||''))));
    const kamiiidaRows=terminalStartIndex>=0?rawRows.slice(terminalStartIndex):[];
    kamiiidaRows.forEach(row=>{
     if(!Array.isArray(row))return;
     const raw=String(row[stationColumn]||'').trim();
     if(!raw)return;
     const weekday=raw.match(/平日\s*(\d{1,2})時(\d{2})分着?/);
     const holiday=raw.match(/(?:土曜日・日曜日・休日|土休日)\s*(\d{1,2})時(\d{2})分着?/);
     if(weekday)trains.push({direction:'犬山・小牧方面（平日）',time:String(Number(weekday[1])).padStart(2,'0')+':'+weekday[2],terminalArrival:/着/.test(raw)});
     if(holiday)trains.push({direction:'犬山・小牧方面（土休日）',time:String(Number(holiday[1])).padStart(2,'0')+':'+holiday[2],terminalArrival:/着/.test(raw)});
     if(!weekday&&!holiday){
      const time=normalizeOfficialTime(raw);
      if(time)trains.push({direction:(raw.match(/（([^）]+行)）/)||[])[1]||'犬山・小牧方面',time,terminalArrival:/着/.test(raw)});
     }
    });
    if(trains.length){
     // 音声読み上げ時刻表の検索用方面名は曜日情報を含めない。
     // 上飯田駅からは平安通方面、平安通駅からは上飯田・犬山・小牧方面を個別に検索する。
     const queryLabels=station==='上飯田'?['平安通方面']:['上飯田方面','犬山方面','小牧方面'];
     found.push({line,url:data.sourceUrl||SOURCE_URLS[line],station,rows:rawRows,labels:queryLabels,forwardColumns:[],trains,context:String(table.context||''),allowEstimate:false});
    }
    continue;
   }
   const headerIndex=rawRows.findIndex(row=>Array.isArray(row)&&/駅名/.test(String(row[0]||'')));
   if(headerIndex<0)continue;
   const headers=rawRows[headerIndex].map(x=>String(x||'').trim());
   const rows=rawRows.slice(headerIndex+1).filter(row=>Array.isArray(row)&&normalize(row[0]));
   const target=rows.findIndex(row=>normalize(row[0])===station);
   if(target<0||headers.length<2)continue;
   const labels=headers.slice(1);
   const forwardColumns=labels.map(label=>{
    if(line==='名城線')return null;
    const destination=getDestinationIndex(label,rows);
    return destination<0||destination===target?null:destination>target;
   });
   const targetRow=rows[target];
   const trains=labels.map((direction,i)=>{const rawTime=String(targetRow[i+1]||'').trim();return {direction,time:normalizeOfficialTime(rawTime)||rawTime,terminalArrival:/着/.test(rawTime)};}).filter(x=>x.time);
   found.push({
    line,url:data.sourceUrl||SOURCE_URLS[line],station,rows,labels,
    forwardColumns,trains,context:String(table.context||''),
    allowEstimate:line!=='名城線'&&!TRANSFER_STATIONS.has(station)
   });
  }
  return found;
 }
 function getNextTrainDirections(st){
  const identified=getLine(st);
  if(!identified||!identified.line)return [];
  const station=normalize(st.name);
  // 上飯田線の公式終発表は「駅名」列を持たない2駅間の特殊レイアウト。
  // 通常の終発表テーブル解析に通さず、公式ページの方向見出しを使う。
  if(identified.line==='上飯田線'){
   if(station==='上飯田')return ['平安通方面行き'];
   if(station==='平安通')return ['犬山・小牧方面行き'];
   return [];
  }
  const directions=[];
  getSchedules(st).forEach(schedule=>(schedule.trains||[]).forEach(train=>{
   if(train.direction&&!directions.includes(train.direction))directions.push(train.direction);
  }));
  return directions;
 }
 function get(st){
  const schedules=getSchedules(st);
  if(!schedules.length)return null;
  const trains=[];
  schedules.forEach(schedule=>{
   (schedule.trains||[]).forEach(train=>{
    // Intermediate stations must show the official departure time as-is.
    // Only rows explicitly marked 着 are terminal arrival times.
    trains.push({
     direction:train.direction,
     time:normalizeOfficialTime(train.time)||train.time.replace(/着/g,''),
     kind:'official',
     terminalArrival:train.terminalArrival===true||/着/.test(train.time)
    });
   });
  });
  return trains.length?{line:schedules[0].line,url:schedules[0].url,trains}:null;
 }
 global.TSUBAME_NAGOYA_SUBWAY_ARRIVALS={getSchedules,get,getLine,getNextTrainDirections,clockMinutes};
})(window);
