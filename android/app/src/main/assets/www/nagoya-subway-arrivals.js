(function(global){
 'use strict';
 // Official intermediate-station departure times and terminal arrival times are kept distinct.
 const TRANSFER_STATIONS = new Set([
  '名古屋','栄','伏見','今池','久屋大通','丸の内','上前津','金山',
  '御器所','八事','新瑞橋','平安通','本山','大曽根','鶴舞','名古屋大学'
 ]);
 const LINE_CODES = {H:'東山線',M:'名城線',E:'名港線',T:'鶴舞線',S:'桜通線',K:'上飯田線'};
 const SOURCE_URLS = {
  '東山線':'https://www.kotsu.city.nagoya.jp/rp/subway/TRP0000188.htm',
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
 function timetableType(date){
  const d=date instanceof Date?date:new Date(date||Date.now());
  if(global.TSUBAME_MEITETSU_ARRIVALS&&global.TSUBAME_MEITETSU_ARRIVALS.dayType)
   return global.TSUBAME_MEITETSU_ARRIVALS.dayType(d);
  return d.getDay()===0||d.getDay()===6?'holiday':'weekday';
 }
 function parseOfficialTime(value,date){
  const raw=String(value||'').trim();
  if(!raw)return null;
  const type=timetableType(date);
  function parse(text){
   let m=String(text||'').match(/(\d{1,2})\s*時\s*(\d{1,2})\s*分/);
   if(!m)m=String(text||'').match(/(\d{1,2}):(\d{2})/);
   if(!m)return null;
   const hour=Number(m[1]),minute=Number(m[2]);
   if(hour>29||minute>59)return null;
   return {time:clockText(hour*60+minute),arrival:/着/.test(text)};
  }
  const weekday=raw.match(/平日\s*(\d{1,2})\s*時\s*(\d{1,2})\s*分/);
  const holiday=raw.match(/(?:土曜日・日曜日・休日|土日祝|土休日)\s*(\d{1,2})\s*時\s*(\d{1,2})\s*分/);
  if(weekday&&holiday){
   const selected=type==='holiday'?holiday[0]:weekday[0];
   const parsed=parse(selected);
   if(parsed)parsed.arrival=/着/.test(raw.slice(Math.max(0,raw.indexOf(selected)),raw.indexOf(selected)+selected.length+3));
   return parsed;
  }
  return parse(raw);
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
  for(const table of tables){
   const context=String(table.context||'');
   if(!/終発/.test(context))continue;
   if(line==='名城線'||line==='名港線'){
    const section=context.split(' / ').reverse().find(part=>/名城線|名港線/.test(part))||context;
    if(line==='名城線'&&!/名城線/.test(section))continue;
    if(line==='名港線'&&!/名港線/.test(section))continue;
   }
   const rawRows=Array.isArray(table.rows)?table.rows:[];
   if(line==='鶴舞線'&&rawRows.length===2&&String(rawRows[1][0]||'').includes('終発')){
    const throughStation=context.includes('上小田井')?'上小田井':context.includes('赤池')?'赤池':'';
    if(throughStation&&throughStation===station){
     found.push({line,url:data.sourceUrl||SOURCE_URLS[line],station,directTrains:true,specialThrough:true,context,
      trains:[{direction:throughStation+'駅発・直通方面',time:String(rawRows[1][1]||'').trim()}]});
    }
    continue;
   }
   if(line==='上飯田線'){
    const header=rawRows[0]||[];
    const targetColumn=header.findIndex(cell=>normalize(cell)===station);
    if(targetColumn>=0){
     const trains=[];
     rawRows.slice(1).forEach(row=>{
      if(!Array.isArray(row))return;
      const label=String(row[0]||'').trim();
      if(!label||/^始発$/.test(label))return;
      const time=String(row[targetColumn]||'').trim();
      if(!time)return;
      const destination=label.match(/[（(]([^（）()\\s]+)行[）)]/);
      const direction=destination?destination[1]+'方面行き':
       (/終発/.test(label)?(targetColumn===1?'平安通方面':'上飯田方面'):'犬山方面行き');
      trains.push({direction,time});
     });
     if(trains.length)found.push({line,url:data.sourceUrl||SOURCE_URLS[line],station,trains,directTrains:true,context});
     continue;
    }
   }
   const headerIndex=rawRows.findIndex(row=>Array.isArray(row)&&/駅名/.test(String(row[0]||'')));
   if(headerIndex<0)continue;
   const headers=rawRows[headerIndex].map(x=>String(x||'').trim());
   const rows=rawRows.slice(headerIndex+1).filter(row=>Array.isArray(row)&&normalize(row[0]));
   const target=rows.findIndex(row=>normalize(row[0])===station);
   if(target<0||headers.length<2)continue;
   const labels=headers.slice(1);
   const targetRow=rows[target];
   const trains=labels.map((direction,i)=>({direction,time:String(targetRow[i+1]||'').trim(),columnIndex:i})).filter(x=>x.time);
   found.push({line,url:data.sourceUrl||SOURCE_URLS[line],station,rows,labels,trains,context});
  }
  return found;
 }
 function parseSpecialThroughTimes(value,date){
  const raw=String(value||'');
  const type=timetableType(date);
  let section=raw;
  if(/平日/.test(raw)&&/(?:土曜日・日曜日・休日|土日祝|土休日)/.test(raw)){
   if(type==='holiday'){
    const match=raw.match(/(?:土曜日・日曜日・休日|土日祝|土休日)(.*)$/);
    section=match?match[1]:'';
   }else{
    const match=raw.match(/平日(.*?)(?=(?:土曜日・日曜日・休日|土日祝|土休日)|$)/);
    section=match?match[1]:'';
   }
  }
  const out=[];
  const re=/(\d{1,2})\s*時\s*(\d{1,2})\s*分\s*[（(]([^）)]+)[）)]/g;
  let match;
  while((match=re.exec(section))){
   const hour=Number(match[1]),minute=Number(match[2]);
   if(hour>29||minute>59)continue;
   let destination=String(match[3]||'').replace(/行き?$/,'').replace(/方面$/,'').trim();
   const direction=destination.endsWith('行')?destination+'き':destination+'方面行き';
   out.push({direction,time:clockText(hour*60+minute),kind:'official-departure'});
  }
  return out;
 }
 function selectedDirectionIndexes(labels,date){
  const type=timetableType(date);
  const groups=new Map();
  labels.forEach((label,index)=>{
   const value=String(label||'');
   const kind=/土休日|土曜日・日曜日・休日|土日祝/.test(value)?'holiday':
    /平日/.test(value)?'weekday':/全日/.test(value)?'all':'generic';
   const key=value.replace(/[（(](?:平日|土休日|土曜日・日曜日・休日|土日祝|全日)[）)]/g,'').replace(/発$/,'').trim();
   if(!groups.has(key))groups.set(key,{weekday:[],holiday:[],all:[],generic:[]});
   groups.get(key)[kind].push(index);
  });
  const selected=new Set();
  groups.forEach(group=>{
   group.all.concat(group.generic).forEach(index=>selected.add(index));
   if(type==='holiday'){
    (group.holiday.length?group.holiday:group.weekday).forEach(index=>selected.add(index));
   }else{
    group.weekday.forEach(index=>selected.add(index));
   }
  });
  return selected;
 }
 function get(st,date){
  const schedules=getSchedules(st);
  if(!schedules.length)return null;
  const trains=[];
  schedules.forEach(schedule=>{
   if(schedule.directTrains){
    (schedule.trains||[]).forEach(train=>{
     if(schedule.specialThrough){
      parseSpecialThroughTimes(train.time,date).forEach(item=>trains.push(item));
      return;
     }
     const parsed=parseOfficialTime(train.time,date);
     if(parsed)trains.push({direction:train.direction,time:parsed.time,kind:parsed.arrival?'official-arrival':'official-departure'});
    });
    return;
   }
   const target=schedule.rows.findIndex(row=>normalize(row[0])===schedule.station);
   if(target<0)return;
   const selected=selectedDirectionIndexes(schedule.labels||[],date);
   (schedule.trains||[]).forEach((train,index)=>{
    if(!selected.has(Number.isInteger(train.columnIndex)?train.columnIndex:index))return;
    const parsed=parseOfficialTime(train.time,date);
    if(!parsed)return;
    trains.push({direction:train.direction,time:parsed.time,kind:parsed.arrival?'official-arrival':'official-departure'});
   });
  });
  return trains.length?{line:schedules[0].line,url:schedules[0].url,trains}:null;
 }
 global.TSUBAME_NAGOYA_SUBWAY_ARRIVALS={getSchedules,get,getLine,clockMinutes};
})(window);
