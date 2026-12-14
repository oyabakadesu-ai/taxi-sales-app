(function(root){
 'use strict';
 function classifyTemporalLabel(label){
  const value=String(label||'').normalize('NFKC').replace(/[\s　]+/g,' ').trim();
  if(/最終入場|LAST\s*ADMISSION/i.test(value))return {type:'lastAdmission',label:value};
  if(/開場|\bOPEN\b/i.test(value))return {type:'open',label:value};
  if(/開演|開始|試合開始|TIP\s*OFF|\bSTART(?:S|\s*TIME)?\b/i.test(value))return {type:'start',label:value};
  if(/終演|終了|試合終了|\bEND(?:S|\s*TIME)?\b/i.test(value))return {type:'end',label:value};
  if(/開催日|公演日|日程|日時|DATE/i.test(value))return {type:'date',label:value};
  return {type:'unknown',label:value};
 }
 function reconcileTemporalCandidates(candidates,kind,normalizer){
  const rows=(Array.isArray(candidates)?candidates:[]).filter(item=>{
   if(!item||typeof item!=='object')return false;
   const label=classifyTemporalLabel(item.label||item.type);
   return label.type===kind;
  }).map(item=>{
   const raw=String(item.value==null?'':item.value).trim();
   const unpublished=/^(?:未定|未掲載|未発表|後日発表|調整中|TBA|---|――|ー{2,})$/i.test(raw);
   let value=raw;
   if(value&&!unpublished&&typeof normalizer==='function'){
    try{value=String(normalizer(value)||'').trim();}catch(e){}
   }
   return {...item,value,unpublished};
  });
  const values=[...new Set(rows.filter(item=>item.value&&!item.unpublished).map(item=>item.value))];
  if(values.length>1)return {status:'conflict',value:'',values,candidates:rows,conflicts:rows.filter(item=>item.value&&!item.unpublished)};
  if(values.length===1)return {status:'confirmed',value:values[0],values,candidates:rows,conflicts:[]};
  return {status:rows.some(item=>item.unpublished)?'unpublished':'missing',value:'',values:[],candidates:rows,conflicts:[]};
 }
 function decodeEventDisplayText(value){
  let text=String(value==null?'':value)
   .replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>/gi,' ')
   .replace(/<[^>]*>/g,' ')
   .replace(/&(#x[0-9a-f]+|#\d+|amp|nbsp|quot|apos|lt|gt|rsquo|lsquo|rdquo|ldquo);/gi,(match,entity)=>{
    const key=String(entity||'').toLowerCase();
    if(key==='amp')return '&'; if(key==='nbsp')return ' '; if(key==='quot')return '"';
    if(key==='apos')return "'"; if(key==='lt')return '<'; if(key==='gt')return '>';
    if(key==='rsquo'||key==='lsquo')return '’'; if(key==='rdquo'||key==='ldquo')return '”';
    const number=key.startsWith('#x')?parseInt(key.slice(2),16):Number(key.slice(1));
    return Number.isFinite(number)&&number>0&&number<=0x10ffff?String.fromCodePoint(number):' ';
   });
  return text.replace(/&amp;/gi,'&').replace(/[\u00a0\s]+/g,' ').trim();
 }
 function cleanEventDisplayTitle(value){
  let text=decodeEventDisplayText(value).normalize('NFKC');
  text=text.replace(/^20\d{2}\s+\d{1,2}[./]\d{1,2}\s+[A-Z]{2,9}\s+/i,'');
  text=text.replace(/\s*(?:\[\s*)?(?:OPEN|START|PRICE)(?:\s*\])?\s*[:：]?\s*(?:\d{1,2}[:：]\d{2}|\/|指定席|自由席|¥|￥).*$/i,'');
  text=text.replace(/\s*(?:お問合せ|お問い合わせ|READ\s+MORE).*$/i,'');
  text=text.replace(/\s+/g,' ').replace(/^[\s|｜:：/／・]+|[\s|｜:：/／・]+$/g,'').trim();
  const words=text.split(' '),deduped=[];
  words.forEach(word=>{if(!word||deduped[deduped.length-1]===word)return;deduped.push(word);});
  return deduped.join(' ').trim();
 }
 root.TSUBAME_INFORMATION_READER={classifyTemporalLabel,reconcileTemporalCandidates,decodeEventDisplayText,cleanEventDisplayTitle};
})(typeof window!=='undefined'?window:globalThis);
