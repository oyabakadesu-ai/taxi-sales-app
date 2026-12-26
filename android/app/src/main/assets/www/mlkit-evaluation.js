(function(root){
 'use strict';
 const typeNames={sales:'表面',detail:'印字明細',handwritten:'手書き裏面'};
 function getResults(){
  const classified=Array.isArray(root.reportBatchClassification)?root.reportBatchClassification:[];
  const parsed=Array.isArray(root.reportBatchParsedDocuments)?root.reportBatchParsedDocuments:[];
  return classified.map((item,index)=>{
   const doc=parsed[index];
   if(!item||!doc||!typeNames[doc.type])return null;
   const geometry=item.geometry&&item.geometry.data?item.geometry.data:null;
   return {
    documentType:typeNames[doc.type],fileName:item.name||'',sourceFile:item.file||null,
    processedAt:item.processedAt||null,imageWidth:Number(item.imageWidth||item.geometry?.imageWidth)||null,
    imageHeight:Number(item.imageHeight||item.geometry?.imageHeight)||null,
    openCvGeometry:item.openCvGeometry||null,
    text:String(doc.rawText||item.rawText||''),words:Array.isArray(geometry?.words)?geometry.words:[],
    geometryData:geometry,parsedDocument:doc
   };
  }).filter(Boolean);
 }
 function notify(){
  try{root.dispatchEvent(new Event('tsubame:mlkit-results-changed'));}catch(error){}
 }
 function observe(){
  if(!root.document||typeof root.MutationObserver!=='function')return;
  const targets=['reportBatchClassifyResults','reportBatchCombinedReview'];
  targets.forEach(id=>{
   const node=root.document.getElementById(id);if(!node||node.__dailyReportBrainObserver)return;
   const observer=new root.MutationObserver(()=>notify());
   observer.observe(node,{childList:true,subtree:true,characterData:true});
   node.__dailyReportBrainObserver=observer;
  });
 }
 root.TSUBAME_MLKIT_EVALUATION=Object.freeze({
  getResults,
  clear:()=>({cleared:false,reason:'写真とOCR結果は日報の3枚まとめて確認画面で管理します。'}),
  source:'existing-report-batch-selection'
 });
 if(root.document){
  const init=()=>{observe();notify();};
  if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',init,{once:true});else init();
  root.document.addEventListener('change',event=>{
   if(event.target&&/^reportBatch(Type|RawText)/.test(event.target.id||''))notify();
  },true);
 }
})(typeof window!=='undefined'?window:globalThis);
