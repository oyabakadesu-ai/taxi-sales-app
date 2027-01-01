'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
global.window=globalThis;
require('../android/app/src/main/assets/www/daily-report-field-validation.js');
require('../android/app/src/main/assets/www/document-pairing.js');
const validator=globalThis.TSUBAME_DAILY_REPORT_FIELD_VALIDATION;
const html=fs.readFileSync(path.join(__dirname,'../android/app/src/main/assets/www/index.html'),'utf8');
function extractFunction(source,name,asyncMode=false){
 const signature=(asyncMode?'async function ':'function ')+name+'(';
 const start=source.indexOf(signature);assert.notEqual(start,-1,'missing '+signature);
 const brace=source.indexOf('{',start);let depth=0,quote=null,escaped=false;
 for(let i=brace;i<source.length;i++){
  const ch=source[i];
  if(quote){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch===quote)quote=null;continue;}
  if(ch==='"'||ch==="'"){quote=ch;continue;}
  if(ch==='{')depth++;
  else if(ch==='}'&&--depth===0)return source.slice(start,i+1);
 }
 throw new Error('unterminated '+name);
}
const updateFn=extractFunction(html,'updateReportBatchCombinedCell');
const validateFn=extractFunction(html,'validateReportBatchReady');
const batchSaveFn=extractFunction(html,'saveReviewedReportBatch',true);
const saveFn=extractFunction(html,'saveDocument',true);
function makeDocs(count){
 const detailRows=[],handRows=[];
 for(let no=1;no<=count;no++){
  const missing=no===count;
  detailRows.push({rowNo:no,lineNo:no,boardTime:'06:00',alightTime:'06:10',boardPlace:'名古屋駅',alightPlace:'栄',
   boardTimeRaw:'06:00',alightTimeRaw:'06:10',boardPlaceRaw:'名古屋駅',alightPlaceRaw:'栄',
   cash:missing?null:1000,ticket:0,card:0,cashRaw:missing?'':'1000',ticketRaw:'0',cardRaw:'0',fare:missing?null:1000});
  handRows.push({rowNo:no,lineNo:no,amountText:missing?'':'1000',dispatchProvider:'GO',dispatchStatus:'manual',dispatchEvidence:['manual']});
 }
 Object.assign(detailRows[0],{boardTime:'06:05',boardTimeRaw:'25:80',alightTime:'25:80',alightTimeRaw:'25:80',boardPlace:'',boardPlaceRaw:'%%%%%%',alightPlace:'',alightPlaceRaw:'%%%%%%',cash:1030,cashRaw:'1O30',ticket:100,ticketRaw:'1O0',card:0,cardRaw:'X',fare:1030});
 handRows[0].dispatchProvider='G0';
 return [
  {type:'sales',date:'2026-11-27',startTime:'06:00',endTime:'18:00',operatingCount:30,dispatch:4,uncollectedRevenue:7000,cashRevenue:5000,totalRevenue:12000,sales:10000,pageStatus:'ok',rawText:'synthetic sales'},
  {type:'detail',date:'2026-11-27',rows:detailRows,pageStatus:'ok',rawText:'synthetic printed detail'},
  {type:'handwritten',date:'2026-11-27',handwrittenRows:handRows,pageStatus:'ok',rawText:'synthetic handwritten back'}
 ];
}
async function runScenario(count){
 const docs=makeDocs(count),results=docs.map(d=>({type:d.type,confirmed:true,file:{name:d.type+'.jpg'},name:d.type+'.jpg'}));
 const storage={},DOCUMENT_KEY='saved-documents';
 const elements={reportBatchFinalSave:{classList:{add(){},remove(){},toggle(){}}},reportBatchSaveStatus:{textContent:''},
  reportBatchValidationStatus:{textContent:''},reportBatchSaveButton:{disabled:false,textContent:'保存',setAttribute(){}},
  reportBatchFareMismatchCount:{textContent:''},documentType:{value:''},documentDate:{value:''},documentSaveStatus:{textContent:''}};
 const document={getElementById(id){return elements[id]||{classList:{add(){},remove(){},toggle(){}},setAttribute(){},textContent:'',value:''};}};
 const localStorage={getItem(k){return storage[k]??null;},setItem(k,v){storage[k]=String(v);}};
 const window={localStorage,reportBatchParsedDocuments:docs,reportBatchClassification:results,reportBatchOriginalParsedDocuments:JSON.parse(JSON.stringify(docs)),
  TSUBAME_DAILY_REPORT_FIELD_VALIDATION:validator,TSUBAME_DOCUMENT_PAIRING:globalThis.TSUBAME_DOCUMENT_PAIRING};
 const getSavedDocuments=()=>JSON.parse(localStorage.getItem(DOCUMENT_KEY)||'[]');
 const setSavedDocuments=a=>localStorage.setItem(DOCUMENT_KEY,JSON.stringify(a));
 const hasMojibake=()=>false,storeOriginalPhoto=async()=>{},reflectSalesDocument=()=>({reflected:false,issues:[]});
 const noop=()=>{},canUseReportPageCoordinates=()=>true;
 const compareReportBatchFare=(d,h)=>{
  const vals=[d.cash,d.ticket,d.card];
  if(!vals.every(v=>v!==null&&v!==undefined&&v!==''))return {status:'pending'};
  if(!h?.amountText)return {status:'pending'};
  const total=vals.reduce((n,v)=>n+Number(v),0),hand=Number(String(h.amountText).replace(/[,，]/g,''));
  return total===hand?{status:'matched',printed:total,hand}:{status:'mismatch',printed:total,hand};
 };
 let currentDocumentData=null,currentPhotoFile=null,reanalysisDocumentId=null;
 let savedPhotoBatchCurrentId=null,savedPhotoBatchDone=0,activeReportBatchIndex=null,batchReviewActive=false,currentOcrPageStatus='',currentOcrPageReason='';
 localStorage.setItem(DOCUMENT_KEY,JSON.stringify([{id:77,type:'detail',date:'2026-11-26',rows:[{rowNo:1,cash:500}]}]));
 const runtime=new Function('window','document','localStorage','DOCUMENT_KEY','validator','getSavedDocuments','setSavedDocuments','hasMojibake','storeOriginalPhoto','reflectSalesDocument','renderSavedDocuments','assistantRefreshCurrentAdvice','clearDraftPhoto','clearOcrDraft','updateReportBatchReviewState','renderReportBatchBrainStatus','renderReportBatchCombinedReview','canUseReportPageCoordinates','compareReportBatchFare',
  'let currentDocumentData=null,currentPhotoFile=null,reanalysisDocumentId=null,savedPhotoBatchCurrentId=null,savedPhotoBatchDone=0;\n'+saveFn+'\n'+validateFn+'\n'+batchSaveFn+'\n'+updateFn+'\nreturn {updateReportBatchCombinedCell,validateReportBatchReady,saveReviewedReportBatch};')
  (window,document,localStorage,DOCUMENT_KEY,validator,getSavedDocuments,setSavedDocuments,hasMojibake,storeOriginalPhoto,reflectSalesDocument,noop,noop,noop,noop,noop,noop,noop,canUseReportPageCoordinates,compareReportBatchFare);
 const first=docs[1].rows[0];
 assert.equal(validator.validateDetailRow(first,docs[2].handwrittenRows[0]).cash.status,'review');
 runtime.updateReportBatchCombinedCell('detail',1,'boardTime','06:05');
 runtime.updateReportBatchCombinedCell('detail',1,'alightTime','06:15');
 runtime.updateReportBatchCombinedCell('detail',1,'boardPlace','名古屋駅');
 runtime.updateReportBatchCombinedCell('detail',1,'alightPlace','栄');
 runtime.updateReportBatchCombinedCell('detail',1,'cash','1030');
 runtime.updateReportBatchCombinedCell('detail',1,'ticket','100');
 runtime.updateReportBatchCombinedCell('detail',1,'card','0');
 runtime.updateReportBatchCombinedCell('handwritten',1,'dispatchProvider','GO');
 runtime.updateReportBatchCombinedCell('handwritten',1,'amountText','1130');
 assert.equal(first.boardTimeRaw,'06:05');
 assert.equal(first.alightTimeRaw,'06:15');
 assert.equal(first.boardPlaceRaw,'名古屋駅');
 assert.equal(first.alightPlaceRaw,'栄');
 assert.equal(first.cashRaw,'1030');
 assert.equal(first.ticketRaw,'100');
 assert.equal(first.cardRaw,'0');
 assert.equal(first.fare,1130);
 assert.equal(docs[2].handwrittenRows[0].dispatchStatus,'manual');
 assert.equal(validator.validateDetailRow(first,docs[2].handwrittenRows[0]).needsReview,false,'manual correction must clear stale OCR errors');
 assert.equal(docs[2].handwrittenRows[0].amountText,'1130');
 assert.equal(results[1].confirmed,false,'editing requires re-confirmation');
 results.forEach(x=>x.confirmed=true);
 assert.equal(runtime.validateReportBatchReady().ready,true,'corrected three-photo synthetic set should pass reconciliation');
 const duplicate={...docs[1].rows[0]};docs[1].rows.push(duplicate);
 assert.equal(runtime.validateReportBatchReady().ready,false,'duplicate row numbers must block saving');
 docs[1].rows.pop();
 const overflow={...docs[1].rows[0],rowNo:31,lineNo:31};docs[1].rows.push(overflow);
 assert.equal(runtime.validateReportBatchReady().ready,false,'row 31 must block saving rather than be truncated');
 docs[1].rows.pop();
 assert.equal(runtime.validateReportBatchReady().ready,true,'valid rows should remain saveable after restoring the fixture');
 const saveOk=await runtime.saveReviewedReportBatch();
 assert.equal(saveOk,undefined);
 const saved=JSON.parse(localStorage.getItem(DOCUMENT_KEY)||'[]');
 assert.equal(saved.length,4,'three new documents should be stored once while preserving a legacy saved document');
 assert.equal(saved.find(x=>x.id===77)?.rows[0].cash,500,'legacy document fields must remain compatible');
 const storedDetail=saved.find(x=>x.type==='detail'&&x.date==='2026-11-27'),storedHand=saved.find(x=>x.type==='handwritten');
 assert.equal(storedDetail.rows.length,count);
 assert.equal(storedDetail.rows[0].cashRaw,'1030');
 assert.equal(storedDetail.rows[0].ticketRaw,'100');
 assert.equal(storedDetail.rows[0].cardRaw,'0');
 assert.equal(storedDetail.rows[0].boardPlace,'名古屋駅');
 assert.equal(storedHand.handwrittenRows[0].amountText,'1130');
 assert.equal(storedDetail.rows[count-1].cash,null,'unknown amount must remain null');
 assert.equal(storedDetail.rows[count-1].ticket,0,'explicit zero must remain zero');
 const reopened=JSON.parse(localStorage.getItem(DOCUMENT_KEY));
 assert.equal(reopened.find(x=>x.type==='detail'&&x.date==='2026-11-27').rows.length,count);
 assert.equal(reopened.find(x=>x.type==='detail'&&x.date==='2026-11-27').rows[0].cash,1030);
 assert.equal(reopened.find(x=>x.type==='detail'&&x.date==='2026-11-27').rows[count-1].cash,null);
 assert.equal(reopened.filter(x=>x.type==='detail').length,2,'reopen must not duplicate newly saved documents and must preserve the legacy document');
}
assert.ok(html.includes("if(rawField)row[rawField]=value===''?'':String(value)"),'manual edit must synchronize OCR raw text');
assert.ok(html.includes("if(field==='amountText'){row.amountCandidates=value?[value]:[];row.amounts=row.amountCandidates;}"),'handwritten manual amount must update the reconciliation candidates');
(async()=>{await runScenario(24);await runScenario(30);console.log('Daily report manual-edit, three-photo reconciliation, save/reload tests passed for 24 and 30 rows');})().catch(error=>{console.error(error);process.exitCode=1;});
