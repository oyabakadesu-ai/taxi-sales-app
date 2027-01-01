(function(root){
 'use strict';
 const STORAGE_KEY='tsubameDailyReportBrainLearningV1';
 const TYPES=['sales','detail','handwritten'];
 const now=()=>new Date().toISOString();
 const text=value=>String(value==null?'':value).normalize('NFKC').replace(/[\s　]+/g,' ').trim();
 const validDate=value=>{
  const valueText=String(value||'');
  if(!/^20\d{2}-\d{2}-\d{2}$/.test(valueText))return '';
  const date=new Date(valueText+'T00:00:00Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===valueText?valueText:'';
 };
 const amount=value=>{
  if(value===null||value===undefined||value==='')return null;
  const raw=text(value).replace(/[円¥￥,，]/g,'');
  if(!/^\d+$/.test(raw))return null;
  const number=Number(raw);
  return Number.isSafeInteger(number)&&number>=0?number:null;
 };
 function classifyDocument(doc){
  const explicit=TYPES.includes(doc&&doc.type)?doc.type:'';
  if(explicit)return {type:explicit,score:1,evidence:['画面で選択された帳票種別']};
  const raw=text(doc&&(doc.rawText||doc.text||doc.ocrText));
  const evidence=[];
  if(/給与対象営収|総営収|営業日報/.test(raw))evidence.push('営業日報の見出し・集計欄');
  if(/乗車地|降車地/.test(raw)&&/現収/.test(raw)&&/チケット|カード|プリペイド/.test(raw))evidence.push('印字明細の列見出し');
  if(/お迎え先|未収種別/.test(raw)&&/営業回数/.test(raw))evidence.push('手書き明細の列見出し');
  if(evidence.length>1)return {type:'ambiguous',score:.5,evidence};
  if(/給与対象営収|総営収|営業日報/.test(raw))return {type:'sales',score:.9,evidence};
  if(/乗車地|降車地/.test(raw)&&/現収/.test(raw))return {type:'detail',score:.9,evidence};
  if(/お迎え先|未収種別/.test(raw)&&/営業回数/.test(raw))return {type:'handwritten',score:.9,evidence};
  return {type:'unknown',score:0,evidence:[]};
 }
 function rowsOf(doc){
  if(Array.isArray(doc&&doc.rows))return doc.rows;
  if(Array.isArray(doc&&doc.handwrittenRows))return doc.handwrittenRows;
  return [];
 }
 function rowNo(row,index){return explicitRowNo(row);}
 function explicitRowNo(row){
  if(!row||typeof row!=='object')return null;
  const raw=row.rowNo??row.lineNo;
  if(raw===null||raw===undefined||String(raw).trim()==='')return null;
  const value=Number(raw);
  return Number.isInteger(value)&&value>0?value:null;
 }
 function groupRowsByNo(rows){
  const byNo=new Map(),unnumbered=[];
  rows.forEach((row,index)=>{
   const no=explicitRowNo(row),entry={row,index};
   if(no===null){unnumbered.push(entry);return;}
   if(!byNo.has(no))byNo.set(no,[]);
   byNo.get(no).push(entry);
  });
  return {byNo,unnumbered};
 }
 function handwrittenAmount(row){
  if(!row||typeof row!=='object')return null;
  const direct=amount(row.amount??row.fare??row.total);
  if(direct!==null)return direct;
  const candidates=Array.isArray(row.amountCandidates)?row.amountCandidates:(Array.isArray(row.amounts)?row.amounts:[]);
  const unique=[...new Set(candidates.map(amount).filter(v=>v!==null))];
  if(unique.length===1)return unique[0];
  const raw=String(row.amountText||'');
  const tokens=raw.match(/[0-9０-９][0-9０-９,，円¥￥]*/g)||[];
  const values=[...new Set(tokens.map(amount).filter(v=>v!==null))];
  return values.length===1?values[0]:null;
 }
 function handwrittenCandidates(row){
  if(!row||typeof row!=='object')return [];
  const source=Array.isArray(row.amountCandidates)?row.amountCandidates:(Array.isArray(row.amounts)?row.amounts:[]);
  const values=source.map(amount).filter(value=>value!==null);
  const raw=String(row.amountText||'');
  const tokens=raw.match(/[0-9０-９][0-9０-９,，円¥￥]*/g)||[];
  values.push(...tokens.map(amount).filter(value=>value!==null));
  const direct=amount(row.amount??row.fare??row.total);
  if(direct!==null)values.push(direct);
  return [...new Set(values)];
 }
 function printedAmount(row){
  if(!row||typeof row!=='object')return {value:null,complete:false,observed:0};
  if(row.isCancelled)return {value:null,complete:true,observed:0,cancelled:true};
  const keys=['cash','ticket','card'];
  const values=keys.map(key=>amount(row[key]));
  const observed=values.filter(value=>value!==null).length;
  if(observed!==3)return {value:null,complete:false,observed};
  const total=values.reduce((sum,value)=>sum+value,0);
  return {value:Number.isSafeInteger(total)?total:null,complete:true,observed};
 }
 function sequenceComparison(detail,hand){
  const printed=rowsOf(detail),written=rowsOf(hand);
  const left=groupRowsByNo(printed),right=groupRowsByNo(written);
  const keys=[...new Set([...left.byNo.keys(),...right.byNo.keys()])].sort((a,b)=>a-b);
  const conflicts=[],matches=[],pending=[];
  for(const key of keys){
   const leftRows=left.byNo.get(key)||[],rightRows=right.byNo.get(key)||[];
   if(leftRows.length>1||rightRows.length>1){
    const unresolved=Math.max(leftRows.length,rightRows.length);
    for(let i=0;i<unresolved;i++)pending.push({rowNo:key,reason:'同じ行番号が重複しているため対応関係を確定できません。'});
    continue;
   }
   const a=leftRows[0]||null,b=rightRows[0]||null;
   // A uniquely identified printed cancellation is authoritative, even when
   // the handwritten sheet omits that row.
   if(a&&a.row.isCancelled)continue;
   if(!a||!b){pending.push({rowNo:key,reason:'行が片方にありません'});continue;}
   const printedValue=printedAmount(a.row).value,handValue=handwrittenAmount(b.row);
   if(printedValue===null||handValue===null){pending.push({rowNo:key,printed:printedValue,handwritten:handValue,reason:'金額未確認'});continue;}
   if(printedValue===handValue)matches.push({rowNo:key,amount:printedValue});
   else conflicts.push({rowNo:key,printed:printedValue,handwritten:handValue});
  }
  left.unnumbered.forEach(entry=>{
   if(!entry.row?.isCancelled)pending.push({rowNo:null,side:'printed',index:entry.index,reason:'印字明細の行番号を読み取れないため照合できません。'});
  });
  right.unnumbered.forEach(entry=>{
   pending.push({rowNo:null,side:'handwritten',index:entry.index,reason:'手書き裏面の行番号を読み取れないため照合できません。'});
  });
  const compared=matches.length+conflicts.length+pending.length;
  const activePrintedRows=printed.filter(row=>!row?.isCancelled).length;
  const activeHandwrittenRows=written.filter(row=>{
   const no=explicitRowNo(row);
   if(no===null)return true;
   const printedRows=left.byNo.get(no)||[];
   return !(printedRows.length===1&&printedRows[0].row?.isCancelled);
  }).length;
  return {matched:matches.length,compared,ratio:compared?matches.length/compared:0,matches,conflicts,pending,printedRows:activePrintedRows,handwrittenRows:activeHandwrittenRows};
 }
 function readLearningStore(storage){
  try{
   const parsed=JSON.parse(storage&&storage.getItem(STORAGE_KEY)||'null');
   return parsed&&parsed.version===1&&Array.isArray(parsed.examples)?parsed:{version:1,revision:0,examples:[]};
  }catch(error){return {version:1,revision:0,examples:[],readError:String(error&&error.message||error)};}
 }
 function writeLearningStore(storage,value){
  try{if(!storage)return false;storage.setItem(STORAGE_KEY,JSON.stringify(value));return true;}catch(error){return false;}
 }
 function analyze(documents,options={}){
  let storage=options.storage||null;try{if(!storage)storage=root.localStorage||null;}catch(error){}
  const docs=Array.isArray(documents)?documents.filter(doc=>doc&&typeof doc==='object'):[];
  const classified=docs.map(doc=>({doc,classification:classifyDocument(doc)}));
  const selected={},issues=[],evidence=[];
  TYPES.forEach(type=>{
   const matches=classified.filter(item=>(item.doc.type===type||item.classification.type===type));
   selected[type]=matches.length===1?matches[0].doc:null;
   if(matches.length!==1)issues.push({code:matches.length?'DUPLICATE_DOCUMENT':'MISSING_DOCUMENT',severity:'review',type,count:matches.length});
   if(matches.length===1)evidence.push({type,source:'document',date:validDate(matches[0].doc.date||matches[0].doc.workDate),classification:matches[0].classification});
  });
  classified.filter(item=>!TYPES.includes(item.doc.type)&&!TYPES.includes(item.classification.type)).forEach(item=>issues.push({code:'DOCUMENT_TYPE_UNKNOWN',severity:'review',id:item.doc.id??null}));
  const sales=selected.sales,detail=selected.detail,hand=selected.handwritten;
  const dates={sales:validDate(sales&&(sales.date||sales.workDate)),detail:validDate(detail&&(detail.date||detail.workDate)),handwritten:validDate(hand&&(hand.date||hand.workDate))};
  if(dates.sales&&dates.detail&&dates.sales!==dates.detail)issues.push({code:'WORK_DATE_CONFLICT',severity:'block',dates});
  if(!dates.sales||!dates.detail)issues.push({code:'WORK_DATE_UNCONFIRMED',severity:'review',dates});
  let comparison=null;
  if(detail&&hand){
   comparison=sequenceComparison(detail,hand);
   if(comparison.conflicts.length)issues.push({code:'FARE_ROW_CONFLICT',severity:'block',rows:comparison.conflicts});
   if(comparison.pending.length)issues.push({code:'FARE_ROW_PENDING',severity:'review',rows:comparison.pending});
   if(comparison.compared<5||comparison.ratio<.8)issues.push({code:'FARE_PAIRING_WEAK',severity:'review',matched:comparison.matched,compared:comparison.compared,ratio:comparison.ratio});
   if(!dates.handwritten&&dates.detail&&comparison.compared>=5&&comparison.ratio>=.8){
    dates.handwritten=dates.detail;
    evidence.push({type:'handwritten',date:dates.detail,dateSource:'printed-detail amount pairing',matched:comparison.matched,compared:comparison.compared});
   }
   if(comparison.printedRows!==comparison.handwrittenRows)issues.push({code:'ROW_COUNT_DIFFERENCE',severity:'review',printed:comparison.printedRows,handwritten:comparison.handwrittenRows});
  }
  const detailRows=rowsOf(detail),handRows=rowsOf(hand);
  const detailGroups=groupRowsByNo(detailRows),handGroups=groupRowsByNo(handRows);
  const rowEntries=[];
  const rowKeys=[...new Set([...detailGroups.byNo.keys(),...handGroups.byNo.keys()])].sort((a,b)=>a-b);
  rowKeys.forEach(no=>{
   const printedEntries=detailGroups.byNo.get(no)||[],handEntries=handGroups.byNo.get(no)||[];
   if(printedEntries.length>1||handEntries.length>1){
    rowEntries.push({no,printedRow:null,handRow:null,duplicate:true,printedDuplicateCount:printedEntries.length,handwrittenDuplicateCount:handEntries.length});
   }else rowEntries.push({no,printedRow:printedEntries[0]?.row||null,handRow:handEntries[0]?.row||null});
  });
  detailGroups.unnumbered.forEach(entry=>{if(!entry.row?.isCancelled)rowEntries.push({no:null,printedRow:entry.row,handRow:null,missingRowNo:true});});
  handGroups.unnumbered.forEach(entry=>rowEntries.push({no:null,printedRow:null,handRow:entry.row,missingRowNo:true}));
  const structuredRows=rowEntries.map(entry=>{
   const no=entry.no,printedRow=entry.printedRow,handRow=entry.handRow;
   const printed=printedAmount(printedRow);
   const candidates=handwrittenCandidates(handRow);
   let status='pending',reason='印字または手書きの行情報が不足しています。';
   if(entry.duplicate)reason='行番号が重複しています。正しい行の対応を原本で確認してください。';
   else if(entry.missingRowNo)reason='行番号を読み取れないため、別の行と推測で対応づけません。';
   else if(printedRow&&printedRow.isCancelled){status='cancelled';reason='印字明細で取消行と確認されたため、金額照合・採点から除外します。'}
   else if(!printedRow){reason='印字明細に同じ行番号がありません。'}
   else if(!handRow){reason='手書き裏面に同じ行番号がありません。'}
   else if(!printed.complete){reason='印字の現収・チケット・カードの3欄がそろっていないため、小計を確定できません。'}
   else if(candidates.length===0){reason='手書き金額を読み取れませんでした。空欄を0円とは扱いません。'}
   else if(candidates.length>1){status='ambiguous';reason='手書き欄に複数の金額候補があります。取消線などを原本で確認してください。'}
   else if(candidates[0]===printed.value){status='matched';reason='同じ行番号で、印字3欄の合計と手書き金額が一致しました。'}
   else{status='conflict';reason='同じ行番号の印字合計と手書き金額が一致しません。どちらも自動修正しません。'}
   const paymentValues=printedRow?[amount(printedRow.cash),amount(printedRow.ticket),amount(printedRow.card)]:[];
   const paymentNames=[
    paymentValues[0]>0?'現金':'',
    paymentValues[1]>0?'チケット':'',
    paymentValues[2]>0?'カード/プリペイド':''
   ].filter(Boolean);
   const paymentMethod=!printedRow||paymentValues.every(value=>value===null)?'未確認':
    paymentValues.some(value=>value===null)?'一部確認（'+(paymentNames.join('・')||'方法未確定')+'）':
    paymentNames.join('・')||'記載なし';
   return {
    rowNo:no,status,reason,duplicateRowNo:entry.duplicate===true,
    duplicatePrintedCount:entry.printedDuplicateCount||0,duplicateHandwrittenCount:entry.handwrittenDuplicateCount||0,
    boardTime:printedRow?text(printedRow.boardTime):'',
    alightTime:printedRow?text(printedRow.alightTime):'',
    boardPlace:printedRow?text(printedRow.boardPlace):'',
    alightPlace:printedRow?text(printedRow.alightPlace):'',
    printedDispatchMark:printedRow?text(printedRow.dispatchMark):'',
    paymentMethod,
    printedComponents:printedRow?{cash:amount(printedRow.cash),ticket:amount(printedRow.ticket),card:amount(printedRow.card)}:null,
    printedAmountYen:printed.complete?printed.value:null,
    handwrittenCandidatesYen:candidates,
    handwrittenAmountYen:candidates.length===1?candidates[0]:null,
    cancelled:status==='cancelled',
    printedEvidence:printedRow?String(printedRow.rawLine||''):'',
    handwrittenEvidence:handRow?String(handRow.rawLine||handRow.amountText||''):'',
    dispatchProvider:handRow&&['つばめ','GO','Uber','DiDi','S.RIDE'].includes(handRow.dispatchProvider)?handRow.dispatchProvider:'',
    dispatchService:handRow&&['つばめ','GO','Uber','DiDi','S.RIDE'].includes(handRow.dispatchProvider)?handRow.dispatchProvider:'',
    dispatchStatus:handRow&&['read','manual','ambiguous','no_check_mark'].includes(handRow.dispatchStatus)?handRow.dispatchStatus:'unconfirmed',
    dispatchAbsenceConfirmed:handRow?.dispatchAbsenceConfirmed===true,
    dispatchEvidenceType:'handwritten_check_mark_only',
    dispatchEvidence:handRow&&Array.isArray(handRow.dispatchEvidence)?handRow.dispatchEvidence.filter(value=>String(value).startsWith('check_mark:')):[],
    printedDispatchMarkStatus:printedRow&&['present','none'].includes(printedRow.dispatchMarkStatus)?printedRow.dispatchMarkStatus:'unconfirmed'
   };
  });
  const inputSummary={
   documents:classified.map(item=>{
    const doc=item.doc,type=TYPES.includes(doc.type)?doc.type:item.classification.type;
    const rows=rowsOf(doc);
    return {type,date:validDate(doc.date||doc.workDate),rowCount:rows.length,textLength:String(doc.rawText||doc.text||doc.ocrText||'').length,geometryWordCount:Array.isArray(doc.words)?doc.words.length:null};
   }),
   front:{uncollectedRevenue:sales?amount(sales.uncollectedRevenue??sales.uncollected_revenue):null,cashRevenue:sales?amount(sales.cashRevenue??sales.cash_revenue):null,totalRevenue:sales?amount(sales.totalRevenue??sales.total_revenue):null,salaryRevenue:sales?amount(sales.sales??sales.salaryRevenue??sales.salary_revenue):null},
   printedRowCount:detailRows.length,handwrittenRowCount:handRows.length
  };
  const rowDecisionCounts={matched:structuredRows.filter(row=>row.status==='matched').length,conflict:structuredRows.filter(row=>row.status==='conflict').length,pending:structuredRows.filter(row=>row.status==='pending').length,ambiguous:structuredRows.filter(row=>row.status==='ambiguous').length,cancelled:structuredRows.filter(row=>row.status==='cancelled').length};
  const reasoning=[
   '表面・印字明細・手書き裏面を別々の帳票として受け取り、営業日と帳票種別を確認。',
   '印字明細と手書き裏面は、金額だけでなく行番号を対応づけて照合。',
   '配車サービスは手書き裏面のレ点・レ点状の斜線だけで判定し、サービス名のOCR文字や数字は判定根拠にしない。',
   'S.RIDE欄の数字は乗車人数として扱い、配車サービスのチェック印とは区別して無視する。',
   '配車サービスは手書き裏面のレ点で判定し、印字の迎マークは迎車料金の有無を示す別情報として保持。つばめのレ点があり迎マークなしの場合は迎車料金なしのつばめ配車。手上げは手書きのレ点なしと印字の迎マークなしを両方確認した場合だけ。',
   '印字の支払3欄がそろわない行、手書きに複数候補がある行は確定せず保留。',
   '取消行は売上照合の対象外。読み取れない欄を0円で補完せず、自動修正もしない。'
  ];
  const anomalies=[];
  if(detail){
   rowsOf(detail).forEach((row,index)=>{
    for(const field of ['cash','ticket','card']){
     const value=amount(row&&row[field]);
     if(value!==null&&value>0&&value<10){
      const suggestion=suggestCorrection(storage,{field,layout:detail.layout||'detail',observed:value});
      anomalies.push({code:'SUSPICIOUS_SMALL_AMOUNT',rowNo:rowNo(row,index),field,value,
       suggestion:suggestion.available?suggestion:null,action:'原本を再確認。自動修正しない'});
     }
    }
   });
  }
  if(anomalies.length)issues.push({code:'SUSPICIOUS_AMOUNT',severity:'review',rows:anomalies});
  let frontArithmetic=null;
  if(sales){
   const uncollected=amount(sales.uncollectedRevenue??sales.uncollected_revenue);
   const cash=amount(sales.cashRevenue??sales.cash_revenue);
   const total=amount(sales.totalRevenue??sales.total_revenue);
   if(uncollected!==null&&cash!==null&&total!==null){
    const calculated=uncollected+cash;
    frontArithmetic={uncollected,cash,total,calculated,match:calculated===total};
    if(!frontArithmetic.match)issues.push({code:'FRONT_REVENUE_ARITHMETIC_CONFLICT',severity:'block',...frontArithmetic});
   }else issues.push({code:'FRONT_REVENUE_ARITHMETIC_PENDING',severity:'review'});
  }
  const blocked=issues.some(issue=>issue.severity==='block');
  const review=issues.length>0;
  const allDocs=TYPES.every(type=>!!selected[type]);
  const allDates=!!dates.sales&&!!dates.detail&&dates.sales===dates.detail&&dates.handwritten===dates.detail;
  const status=blocked?'conflict':allDocs&&allDates&&!review&&comparison&&comparison.compared>=5?'confirmed':'review';
  return {
   version:1,status,workDate:allDates?dates.sales:'',dates,documentCount:docs.length,
   documentTypes:Object.fromEntries(TYPES.map(type=>[type,!!selected[type]])),
   comparison,frontArithmetic,structuredRows,rowDecisionCounts,inputSummary,reasoning,anomalies,issues,evidence,
   decision:status==='confirmed'?'3枚の内容に重大な矛盾は見つかりません。':blocked?'矛盾があるため確定しません。':'未確認項目があります。原本で確認してください。',
   autoCorrected:false
  };
 }
 function learnCorrection(storage,input){
  if(!input||input.confirmed!==true||input.saved!==true)return {saved:false,reason:'保存済みの手動確認データだけ学習できます'};
  const field=text(input.field),observed=text(input.observed),corrected=text(input.corrected),layout=text(input.layout||'unknown');
  if(!field||!observed||!corrected||observed===corrected)return {saved:false,reason:'学習できる修正内容がありません'};
  const store=readLearningStore(storage),key=[field,layout,observed].join('|');
  const found=store.examples.find(example=>example.key===key&&example.corrected===corrected);
  if(found){found.count++;found.updatedAt=now();}
  else store.examples.push({key,field,layout,observed,corrected,count:1,createdAt:now(),updatedAt:now()});
  store.revision++;
  return {saved:writeLearningStore(storage,store),revision:store.revision,exampleCount:store.examples.length};
 }
 function suggestCorrection(storage,input){
  const field=text(input&&input.field),observed=text(input&&input.observed),layout=text(input&&input.layout||'unknown');
  const store=readLearningStore(storage),key=[field,layout,observed].join('|');
  const matches=store.examples.filter(example=>example.key===key).sort((a,b)=>b.count-a.count);
  const total=matches.reduce((sum,example)=>sum+example.count,0),best=matches[0];
  if(!best||best.count<3||best.count/Math.max(1,total)<.8)return {available:false,autoApply:false};
  return {available:true,autoApply:false,candidate:best.corrected,confidence:best.count/total,support:best.count,reason:'過去の手動修正例に基づく候補。原本確認が必要'};
 }
 function learnFromConfirmedBatch(storage,originalDocs,correctedDocs,options={}){
  if(options.confirmed!==true||options.saved!==true)return {saved:0,skipped:true};
  const original=Array.isArray(originalDocs)?originalDocs:[],corrected=Array.isArray(correctedDocs)?correctedDocs:[];
  let saved=0;
  for(const type of TYPES){
   const before=original.find(doc=>doc&&doc.type===type),after=corrected.find(doc=>doc&&doc.type===type);
   if(!before||!after)continue;
   if(type==='detail'){
    const oldRows=rowsOf(before),newRows=rowsOf(after);
    newRows.forEach((row,index)=>{
     const currentNo=explicitRowNo(row);if(currentNo===null)return;if(oldRows.filter(item=>explicitRowNo(item)===currentNo).length!==1||newRows.filter(item=>explicitRowNo(item)===currentNo).length!==1)return;const old=oldRows.find(item=>explicitRowNo(item)===currentNo);if(!old)return;
     for(const field of ['cash','ticket','card']){
      const a=amount(old[field]),b=amount(row[field]);
      if(a!==null&&b!==null&&a!==b){const result=learnCorrection(storage,{confirmed:true,saved:true,field,layout:after.layout||'detail',observed:a,corrected:b});if(result.saved)saved++;}
     }
    });
   }else if(type==='handwritten'){
    const oldRows=rowsOf(before),newRows=rowsOf(after);
    newRows.forEach((row,index)=>{
     const currentNo=explicitRowNo(row);if(currentNo===null)return;if(oldRows.filter(item=>explicitRowNo(item)===currentNo).length!==1||newRows.filter(item=>explicitRowNo(item)===currentNo).length!==1)return;const old=oldRows.find(item=>explicitRowNo(item)===currentNo);if(!old)return;
     const a=handwrittenAmount(old),b=handwrittenAmount(row);
     if(a!==null&&b!==null&&a!==b){const result=learnCorrection(storage,{confirmed:true,saved:true,field:'handwritten_amount',layout:after.layout||'handwritten',observed:a,corrected:b});if(result.saved)saved++;}
    });
   }
  }
  return {saved,skipped:false,stats:getLearningStats(storage)};
 }
 function getLearningStats(storage){
  const store=readLearningStore(storage);
  return {revision:store.revision,examples:store.examples.length,observations:store.examples.reduce((sum,item)=>sum+Number(item.count||0),0)};
 }
 root.TSUBAME_DAILY_REPORT_BRAIN=Object.freeze({
  version:1,analyze,classifyDocument,sequenceComparison,printedAmount,handwrittenAmount,
  learnCorrection,suggestCorrection,learnFromConfirmedBatch,getLearningStats,
  storageKey:STORAGE_KEY
 });
})(typeof window!=='undefined'?window:globalThis);
