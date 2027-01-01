(function(root){
 'use strict';
 const KNOWN_PROVIDERS=['つばめ','GO','Uber','DiDi','S.RIDE'];
 const empty=value=>value===null||value===undefined||String(value).trim()==='';
 const rawText=value=>String(value??'').normalize('NFKC').replace(/[\s　]+/g,' ').trim();
 function validateTime(value){
  const raw=rawText(value);
  if(!raw)return {status:'pending',value:null,raw};
  const match=raw.replace(/\s*[:：.]\s*/g,':').match(/^(\d{1,2}):(\d{2})$/);
  if(!match)return {status:'review',value:null,raw,reason:'時刻形式を確認'};
  const hour=Number(match[1]),minute=Number(match[2]);
  if(hour<0||hour>23||minute<0||minute>59)return {status:'review',value:null,raw,reason:'時刻の範囲外'};
  return {status:'valid',value:String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0'),raw};
 }
 function validateAmount(value){
  if(empty(value))return {status:'pending',value:null,raw:''};
  const raw=rawText(value);
  const normalized=raw.replace(/\s+/g,'').replace(/[円¥￥]/g,'').replace(/[,，]/g,'');
  if(!/^\d+$/.test(normalized))return {status:'review',value:null,raw,reason:'金額に数字以外の文字が含まれる'};
  const number=Number(normalized);
  if(!Number.isSafeInteger(number)||number<0)return {status:'review',value:null,raw,reason:'金額として扱えない値'};
  return {status:'valid',value:number,raw};
 }
 function validateLocation(value){
  const raw=rawText(value);
  if(!raw)return {status:'pending',value:'',raw};
  if(raw.length>48||/[\uFFFD\u0000-\u001F]/.test(raw)||/^[\p{P}\p{S}\s]+$/u.test(raw)||/^\d+$/.test(raw)||/(.)\1{5,}/u.test(raw))
   return {status:'review',value:'',raw,reason:'場所として不自然な文字列。原本確認が必要'};
  return {status:'candidate',value:raw,raw,reason:'地名・施設名の正誤は原本で確認'};
 }
 function validateDispatch(row){
  const provider=rawText(row?.dispatchProvider);
  const candidates=Array.isArray(row?.dispatchCandidates)?[...new Set(row.dispatchCandidates.map(rawText).filter(Boolean))]:[];
  if(candidates.length>1)return {status:'review',value:'',raw:provider,reason:'配車候補が複数'};
  if(provider&&!KNOWN_PROVIDERS.includes(provider))return {status:'review',value:'',raw:provider,reason:'配車区分が定義外'};
  if(provider){
   if(row?.dispatchStatus==='manual'||row?.dispatchStatus==='read')return {status:'candidate',value:provider,raw:provider,reason:'手書きチェック位置を原本で確認'};
   return {status:'review',value:'',raw:provider,reason:'手書きチェックの確証がありません'};
  }
  if(row?.dispatchStatus==='no_check_mark')return {status:'candidate',value:'',raw:'',reason:'手書き欄にチェックなしの確認が必要'};
  return {status:'pending',value:'',raw:provider};
 }
 function validateDetailRow(detail,handwritten){
  const d=detail&&typeof detail==='object'?detail:{},h=handwritten&&typeof handwritten==='object'?handwritten:{};
  const source=(raw,value)=>!empty(raw)?raw:value;
  const boardTime=validateTime(source(d.boardTimeRaw,d.boardTime)),alightTime=validateTime(source(d.alightTimeRaw,d.alightTime));
  const boardPlace=validateLocation(source(d.boardPlaceRaw,d.boardPlace)),alightPlace=validateLocation(source(d.alightPlaceRaw,d.alightPlace));
  const cash=validateAmount(source(d.cashRaw,d.cash)),ticket=validateAmount(source(d.ticketRaw,d.ticket)),card=validateAmount(source(d.cardRaw,d.card));
  const dispatch=validateDispatch(h);
  const timeConflict=boardTime.status==='valid'&&alightTime.status==='valid'&&boardTime.value===alightTime.value;
  const amountReady=[cash,ticket,card].every(x=>x.status==='valid');
  const fare=amountReady?cash.value+ticket.value+card.value:null;
  return {boardTime,alightTime,boardPlace,alightPlace,dispatch,cash,ticket,card,
   timeConflict,amountReady,fare,needsReview:[boardTime,alightTime,boardPlace,alightPlace,dispatch,cash,ticket,card].some(x=>x.status==='review')||timeConflict};
 }
 function inspectRows(rows,limit=30){
  const source=Array.isArray(rows)?rows:[],counts=new Map(),invalid=[],overflow=[];
  source.forEach((row,index)=>{
   const raw=row?.rowNo??row?.lineNo,no=Number(raw);
   if(!Number.isInteger(no)||no<1){invalid.push({index,rowNo:raw??null});return;}
   counts.set(no,(counts.get(no)||0)+1);
   if(no>limit)overflow.push(no);
  });
  const duplicates=[...counts].filter(([,count])=>count>1).map(([rowNo,count])=>({rowNo,count}));
  return {limit,count:source.length,validCount:source.length-invalid.length,duplicates,invalid,overflow:[...new Set(overflow)].sort((a,b)=>a-b),
   contiguousFrom1:source.length>0&&invalid.length===0&&duplicates.length===0&&overflow.length===0&&Array.from({length:Math.max(...counts.keys())},(_,i)=>i+1).every(no=>counts.has(no))};
 }
 root.TSUBAME_DAILY_REPORT_FIELD_VALIDATION=Object.freeze({version:1,validateTime,validateAmount,validateLocation,validateDispatch,validateDetailRow,inspectRows});
})(typeof window!=='undefined'?window:globalThis);
