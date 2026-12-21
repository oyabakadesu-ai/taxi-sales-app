(function(root){
'use strict';
const STORE_KEY='tsubameAssystEvidenceV1';
const DOC_KEY='taxiSalesDocumentsV1';
const STATUS=Object.freeze({confirmed:'確認済み',partial:'一部確認済み',planned:'予定',unpublished:'未掲載',unknown:'未確認',conflict:'矛盾あり',failed:'取得失敗',unreadable:'読み取り失敗',unreadableChar:'判読不能',missing:'ページなし',unsupported:'未対応形式',permission:'利用許可未確認'});
const now=()=>new Date().toISOString();
const text=v=>String(v==null?'':v).normalize('NFKC').replace(/[\s　]+/g,' ').trim();
const validDate=v=>{const s=String(v||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return '';const d=new Date(s+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s?s:''};
const amount=v=>{if(v===null||v===undefined||v==='')return null;const s=String(v).normalize('NFKC').replace(/[,\s円¥￥]/g,'');if(!/^\d+$/.test(s))return null;const n=Number(s);return Number.isSafeInteger(n)&&n>=0?n:null};
const clone=v=>JSON.parse(JSON.stringify(v));
function readStore(storage){
 try{const v=JSON.parse(storage.getItem(STORE_KEY)||'null');return v&&v.version===1&&Array.isArray(v.history)?v:{version:1,revision:0,history:[],events:[],stations:[]};}
 catch(e){return {version:1,revision:0,history:[],events:[],stations:[],storageError:String(e&&e.message||e)};}
}
function rowAmount(row){
 if(!row||typeof row!=='object')return null;
 const direct=amount(row.fare??row.amount??row.total);
 if(direct!==null)return direct;
 const candidates=Array.isArray(row.amounts)?row.amounts:(Array.isArray(row.amountCandidates)?row.amountCandidates:[]);
 const unique=[...new Set(candidates.map(amount).filter(v=>v!==null&&v>0))];
 if(unique.length===1)return unique[0];
 const textCandidates=String(row.amountText||'').match(/[0-9０-９][0-9０-９,，円¥￥\s]*/g)||[];
 const textValues=[...new Set(textCandidates.map(amount).filter(v=>v!==null&&v>0))];
 if(textValues.length===1)return textValues[0];
 const keys=['cash','ticket','card'];
 if(!keys.every(k=>amount(row[k])!==null))return null;
 const n=keys.reduce((sum,k)=>sum+amount(row[k]),0);
 return Number.isSafeInteger(n)?n:null;
}
function rowsOf(doc){return Array.isArray(doc&&(doc.rows||doc.handwrittenRows))?(doc.rows||doc.handwrittenRows):[];}
function dateOf(doc){return validDate(doc&&(doc.date||doc.workDate||doc.businessDate));}
function compareAmounts(a,b){
 const map=list=>new Map(list.map((r,i)=>[Number(r.rowNo??r.lineNo??i+1),rowAmount(r)]));
 const A=map(a),B=map(b),keys=[...new Set([...A.keys(),...B.keys()])];
 let matched=0,compared=0,conflicts=[];
 keys.forEach(k=>{const x=A.get(k),y=B.get(k);if(x===null||x===undefined||y===null||y===undefined)return;compared++;if(x===y)matched++;else conflicts.push({rowNo:k,printed:x,handwritten:y});});
 return {matched,compared,ratio:compared?matched/compared:0,conflicts};
}
function reconcileDailyReport(documents){
 const docs=Array.isArray(documents)?documents.filter(x=>x&&typeof x==='object'):[];
 const types=['sales','detail','handwritten'];
 const chosen={};types.forEach(type=>{const matches=docs.filter(d=>d.type===type);chosen[type]=matches.length===1?matches[0]:null;});
 const issues=[],evidence=[],dates={};
 types.forEach(type=>{const d=chosen[type];if(!d){issues.push({code:'PHOTO_'+type.toUpperCase()+'_COUNT',status:docs.some(x=>x.type===type)?'conflict':'missing',message:docs.some(x=>x.type===type)?type+'写真が複数あります':type+'写真がありません'});return;}dates[type]=dateOf(d);evidence.push({type,id:d.id??null,date:dates[type],readStatus:d.readStatus||d.ocrStatus||'unknown',savedAt:d.savedAt||null,source:'taxiSalesDocumentsV1',root:'documents['+docs.indexOf(d)+']'});});
 if(!dates.handwritten&&chosen.handwritten&&chosen.detail&&String(chosen.handwritten.pairedDetailId||'')===String(chosen.detail.id||'')){
  const paired=compareAmounts(rowsOf(chosen.detail),rowsOf(chosen.handwritten));
  if(paired.compared>=5&&paired.ratio>=0.8&&dates.detail){
   dates.handwritten=dates.detail;
   const item=evidence.find(x=>x.type==='handwritten');
   if(item){item.date=dates.detail;item.dateDerivedFrom='paired printed detail';item.datePairing={matched:paired.matched,compared:paired.compared,ratio:paired.ratio};}
  }
 }
 const knownDates=Object.entries(dates).filter(([,v])=>v);
 if(knownDates.length>1&&new Set(knownDates.map(([,v])=>v)).size>1)issues.push({code:'WORK_DATE_MISMATCH',status:'conflict',message:'3枚の日付が一致しません。自動統合しません。',dates});
 if(knownDates.length<3)issues.push({code:'WORK_DATE_INCOMPLETE',status:'unknown',message:'3枚すべての日付を確認できません。'});
 const detail=chosen.detail,hand=chosen.handwritten,sales=chosen.sales;
 let fareComparison=null;
 if(detail&&hand){
  const printed=rowsOf(detail),written=rowsOf(hand);
  if(printed.length&&written.length){fareComparison=compareAmounts(printed,written);if(fareComparison.compared<5)issues.push({code:'FARE_MATCH_INSUFFICIENT',status:'unknown',message:'金額照合できた行が5件未満です。'});else if(fareComparison.ratio<0.8)issues.push({code:'FARE_MISMATCH',status:'conflict',message:'印字明細と手書きの金額が80%未満しか一致しません。',comparison:fareComparison});}
  else issues.push({code:'FARE_ROWS_MISSING',status:'unknown',message:'印字明細または手書きの金額行が不足しています。'});
 }
 const sumRows=(rows,key)=>{const vals=rows.map(r=>amount(r&&r[key]));return vals.length&&vals.every(v=>v!==null)?vals.reduce((a,b)=>a+b,0):null;};
 if(detail&&sales){
  const rows=rowsOf(detail);
  const detailFare=rows.length&&rows.every(r=>rowAmount(r)!==null)?rows.reduce((n,r)=>n+rowAmount(r),0):null;
  const summarySales=amount(sales.sales??sales.salaryRevenue??sales.salary_revenue);
  if(detailFare!==null&&summarySales!==null&&detailFare!==summarySales)issues.push({code:'SALES_TOTAL_MISMATCH',status:'conflict',message:'明細の現収・チケット・カード合計と表面の売上が一致しません。',detailFare,summarySales});
  const cashRows=sumRows(rows,'cash'),cashSummary=amount(sales.cashRevenue??sales.cash_revenue);
  if(cashRows!==null&&cashSummary!==null&&cashRows!==cashSummary)issues.push({code:'CASH_TOTAL_MISMATCH',status:'conflict',message:'明細の現収合計と表面の現収が一致しません。',cashRows,cashSummary});
  const uncollectedRows=sumRows(rows,'uncollected'),uncollectedSummary=amount(sales.uncollectedRevenue??sales.uncollected_revenue);
  if(uncollectedRows!==null&&uncollectedSummary!==null&&uncollectedRows!==uncollectedSummary)issues.push({code:'UNCOLLECTED_TOTAL_MISMATCH',status:'conflict',message:'明細の未収合計と表面の未収が一致しません。',uncollectedRows,uncollectedSummary});
 }
 const allDatesMatch=knownDates.length===3&&new Set(knownDates.map(([,v])=>v)).size===1;
 const severe=issues.some(x=>x.status==='conflict');
 const ready=allDatesMatch&&!severe&&!!chosen.sales&&!!chosen.detail&&!!chosen.handwritten;
 return {status:severe?'conflict':ready?'confirmed':'partial',workDate:allDatesMatch?knownDates[0][1]:'',analysisEligible:ready,evidence,issues,fareComparison,documents:{sales:!!chosen.sales,detail:!!chosen.detail,handwritten:!!chosen.handwritten}};
}
function makeRecord(kind,data,meta){
 const m=meta&&typeof meta==='object'?meta:{};
 return {id:String(m.id||kind+'-'+Date.now()+'-'+Math.random().toString(36).slice(2,8)),kind,data:clone(data),status:m.status||'unknown',source:m.source||'',evidenceLocation:m.evidenceLocation||'',checkedAt:m.checkedAt||now(),targetDate:m.targetDate||'',notes:m.notes||''};
}
function create(options){
 const opts=options||{},storage=opts.storage||(root.localStorage||null);
 const memory={version:1,revision:0,history:[],events:[],stations:[]};
 function load(){return storage?readStore(storage):clone(memory);}
 function save(state){
  state.revision=(state.revision||0)+1;
  try{if(storage)storage.setItem(STORE_KEY,JSON.stringify(state));else Object.assign(memory,state);return {ok:true,revision:state.revision};}
  catch(e){return {ok:false,revision:state.revision,error:String(e&&e.message||e)};}
 }
 function append(record){
  const state=load();state.history.push(record);
  const result=save(state);
  return {...result,record};
 }
 function ingestDocuments(docs,meta){
  const list=Array.isArray(docs)?docs:[];
  const reconciliation=reconcileDailyReport(list);
  const record=makeRecord('daily-report-reconciliation',reconciliation,{...(meta||{}),status:reconciliation.status,source:'taxiSalesDocumentsV1',evidenceLocation:'documents[]'});
  const saved=append(record);
  return {...reconciliation,saveStatus:saved.ok?'保存成功':'保存失敗',saveError:saved.error||'',historyId:record.id};
 }
 function setEvents(events,meta){
  const rows=Array.isArray(events)?events:[],state=load();
  state.events=rows.map(e=>({data:clone(e),status:e&&e.evidence&&e.evidence.verified===true&&Number(e.evidenceVersion)===3?'confirmed':'unknown',source:(meta&&meta.source)||e&&e.sourceUrl||'',checkedAt:(meta&&meta.checkedAt)||now()}));
  const result=save(state);return {...result,count:rows.length,confirmed:state.events.filter(x=>x.status==='confirmed').length};
 }
 function setStations(dataset,meta){
  const rows=Array.isArray(dataset)?dataset:(dataset&&Array.isArray(dataset.stations)?dataset.stations:[]);
  const state=load();state.stations=rows.map(s=>({data:clone(s),status:(meta&&meta.status)||'unknown',source:(meta&&meta.source)||'',checkedAt:(meta&&meta.checkedAt)||now()}));
  const result=save(state);return {...result,count:rows.length};
 }
 function snapshot(){
  const state=load();
  return {version:1,revision:state.revision,historyCount:state.history.length,eventCount:state.events.length,verifiedEventCount:state.events.filter(x=>x.status==='confirmed').length,stationCount:state.stations.length,events:clone(state.events),stations:clone(state.stations),latest:state.history.length?clone(state.history[state.history.length-1]):null};
 }
 function buildAdvice(input){
  const x=input||{},history=Array.isArray(x.dailyReports)?x.dailyReports:[],events=Array.isArray(x.events)?x.events:[],stations=Array.isArray(x.stations)?x.stations:[];
  const eventRows=events.map(item=>item&&item.data&&typeof item.data==='object'?{...item.data,_assystStatus:item.status,_assystSource:item.source}:item);
  const stationRows=stations.map(item=>item&&item.data&&typeof item.data==='object'?{...item.data,_assystStatus:item.status,_assystSource:item.source}:item);
  const verifiedEvents=eventRows.filter(e=>e&&((e._assystStatus==='confirmed')||(e.evidence&&e.evidence.verified===true&&Number(e.evidenceVersion)===3)));
  const verifiedStations=stationRows.filter(s=>s&&s.name&&Number.isFinite(Number(s.lat))&&Number.isFinite(Number(s.lon))&&s._assystStatus!=='unknown');
  const validReports=history.filter(d=>d&&d.analysisEligible===true&&d.workDate);
  if(validReports.length<2)return {status:'insufficient',confidence:'判断不可',place:'',time:'',reason:'照合済みの日報実績が不足しています。',cautions:['イベントや駅の存在だけで需要を予測しません。'],evidence:[]};
  return {status:'insufficient',confidence:'低',place:'',time:'',reason:'実績とイベント・駅情報を同じ曜日・時間帯・場所で比較する材料がまだ不足しています。',cautions:['現時点では営業場所・時間を断定しません。'],evidence:validReports.map(d=>({date:d.workDate,source:'daily-report-reconciliation'})).concat(verifiedEvents.slice(0,5).map(e=>({title:e.title,date:e.dateKey,source:e.sourceUrl||'official-event-evidence'})),verifiedStations.slice(0,5).map(s=>({name:s.name,source:'station-inventory'})))};
 }
 function connect(){
  let docs=[];
  try{if(typeof opts.getDocuments==='function')docs=opts.getDocuments();else if(typeof root.getSavedDocuments==='function')docs=root.getSavedDocuments();}catch(e){return {ok:false,error:'日報データ取得失敗：'+String(e&&e.message||e)};}
  const daily=docs.length?ingestDocuments(docs,{source:'taxiSalesDocumentsV1',evidenceLocation:'getSavedDocuments()'}):{ok:true,skipped:true,reason:'保存済み日報はまだありません'};
  try{
   const events=JSON.parse(storage&&storage.getItem('tsubameEventRecordsV1')||'[]');
   if(Array.isArray(events))setEvents(events,{source:'tsubameEventRecordsV1',checkedAt:now()});
  }catch(e){}
  try{
   const stationData=root.TSUBAME_STATION_DATA;
   if(stationData&&Array.isArray(stationData.stations))setStations(stationData,{source:'TSUBAME_STATION_DATA',status:'unknown'});
  }catch(e){}
  return daily;
 }
 return Object.freeze({version:1,reconcileDailyReport,ingestDocuments,setEvents,setStations,snapshot,buildAdvice,connect,storageKey:STORE_KEY});
}
const api=Object.freeze({version:1,STATUS,create,reconcileDailyReport,normalizeDate:validDate,normalizeAmount:amount});
root.TSUBAME_ASSYST_CORE=api;
if(root.document){
 const start=()=>{
  try{
   const instance=create({storage:root.localStorage||null,getDocuments:()=>typeof root.getSavedDocuments==='function'?root.getSavedDocuments():[]});
   root.TSUBAME_ASSYST=instance;
   instance.connect();
   const originalEvents=root.renderVenueEventPages;
   if(typeof originalEvents==='function'&&!originalEvents.__assystWrapped){
    const wrappedEvents=function(payload){
     const result=originalEvents.apply(this,arguments);
     try{const events=JSON.parse(root.localStorage.getItem('tsubameEventRecordsV1')||'[]');if(Array.isArray(events))instance.setEvents(events,{source:'tsubameEventRecordsV1',checkedAt:now()});}catch(e){}
     return result;
    };
    wrappedEvents.__assystWrapped=true;root.renderVenueEventPages=wrappedEvents;
   }
   const originalSave=root.setSavedDocuments;
   if(typeof originalSave==='function'&&!originalSave.__assystWrapped){
    const wrappedSave=function(documents){
     const result=originalSave.apply(this,arguments);
     instance.connect();
     return result;
    };
    wrappedSave.__assystWrapped=true;root.setSavedDocuments=wrappedSave;
   }
  }catch(e){root.TSUBAME_ASSYST_INIT_ERROR=String(e&&e.message||e);}
 };
 if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',start,{once:true});else start();
}
})(typeof window!=='undefined'?window:globalThis);
