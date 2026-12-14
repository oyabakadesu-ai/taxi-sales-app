(function(root){
 'use strict';
 function classifyTemporalLabel(label){
  const value=String(label||'').normalize('NFKC').replace(/[\\s　]+/g,' ').trim();
  if(/最終入場|LAST\\s*ADMISSION/i.test(value))return {type:'lastAdmission',label:value};
  if(/開場|\\bOPEN\\b/i.test(value))return {type:'open',label:value};
  if(/開演|開始|試合開始|TIP\\s*OFF|\\bSTART(?:S|\\s*TIME)?\\b/i.test(value))return {type:'start',label:value};
  if(/終演|終了|試合終了|\\bEND(?:S|\\s*TIME)?\\b/i.test(value))return {type:'end',label:value};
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
 root.TSUBAME_INFORMATION_READER={classifyTemporalLabel,reconcileTemporalCandidates};
})(typeof window!=='undefined'?window:globalThis);
