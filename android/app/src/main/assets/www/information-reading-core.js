// Shared, conservative information-reading helpers used by report OCR and official event parsing.
(function(){
 'use strict';
 function normalize(value){
  return String(value===null||value===undefined?'':value).normalize('NFKC').replace(/[\\s　]+/g,' ').trim();
 }
 function reconcile(candidates,normalizer){
  const list=(Array.isArray(candidates)?candidates:[]).filter(x=>x&&x.value!==null&&x.value!==undefined&&x.value!=='').map(x=>{
   const normalized=typeof normalizer==='function'?normalizer(x.value):normalize(x.value);
   return normalized===''?null:{source:String(x.source||'unknown'),value:x.value,normalized};
  }).filter(Boolean);
  if(!list.length)return {status:'missing',value:null,sources:[],candidates:[]};
  const unique=[...new Set(list.map(x=>x.normalized))];
  if(unique.length!==1)return {status:'conflict',value:null,sources:list.map(x=>x.source),candidates:list};
  return {status:'confirmed',value:list[0].value,sources:list.map(x=>x.source),candidates:list};
 }
 function classify(scores,options){
  const opts=options||{},minimum=Number.isFinite(opts.minimumScore)?opts.minimumScore:5,margin=Number.isFinite(opts.minimumMargin)?opts.minimumMargin:2;
  const ranked=Object.entries(scores||{}).map(([type,score])=>({type,score:Number(score)||0})).sort((a,b)=>b.score-a.score);
  const best=ranked[0]||{type:'unknown',score:0},second=ranked[1]||{type:'unknown',score:0};
  const accepted=best.score>=minimum&&best.score-second.score>=margin;
  return {type:accepted?best.type:'unknown',score:best.score,margin:best.score-second.score,accepted,ranked};
 }
 function verifyEvidence(input){
  const data=input||{},fields=data.fields||{},required=Array.isArray(data.requiredFields)?data.requiredFields:[];
  const missing=required.filter(key=>normalize(fields[key])==='');
  const evidence=data.evidence||{},methods=Array.isArray(data.allowedMethods)?data.allowedMethods:[];
  const identity=Array.isArray(data.identityFields)?data.identityFields:[];
  const identityMatches=identity.every(key=>normalize(evidence[key])===normalize(fields[key]));
  const evidenceValid=evidence.verified===true&&(!methods.length||methods.includes(evidence.method))&&identityMatches;
  return {verified:missing.length===0&&evidenceValid,missing,evidenceValid};
 }
 window.TSUBAME_INFORMATION_READER={normalize,reconcile,classify,verifyEvidence};
})();
