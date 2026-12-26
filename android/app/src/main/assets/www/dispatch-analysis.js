// Conservative offline dispatch classification. No network or paid AI service is used.
(function(){
 'use strict';
 const PROVIDERS=['つばめ','Uber','GO','DiDi','S.RIDE'];
 function classify(mark,row,handRow){
  row=row&&typeof row==='object'?row:{};
  handRow=handRow&&typeof handRow==='object'?handRow:{};
  const explicit=String(handRow.dispatchProvider||row.dispatchProvider||'').trim();
  if(PROVIDERS.includes(explicit)){
   if(explicit==='つばめ'){
    if(row.dispatchMarkStatus==='none'&&String(row.dispatchMark||'').trim()!=='迎')return 'つばめ（迎車料金なし）';
    if(row.dispatchMarkStatus==='present'||String(row.dispatchMark||'').trim()==='迎')return 'つばめ（迎マークあり）';
    return 'つばめ（迎マーク未確認）';
   }
   return explicit;
  }
  if(handRow.dispatchStatus==='ambiguous')return '未確認（レ点が複数）';
  const handwrittenNoMark=handRow.dispatchStatus==='no_check_mark'&&handRow.dispatchAbsenceConfirmed===true;
  const printedNoMark=row.dispatchMarkStatus==='none'&&String(row.dispatchMark||'').trim()!=='迎';
  if(handwrittenNoMark&&printedNoMark)return '手上げ';
  if(row.dispatchMarkStatus==='present'||String(row.dispatchMark||'').trim()==='迎')return '迎マークあり（配車会社未確認）';
  return '';
 }
 function analyze(documents,from,to){
  const docs=Array.isArray(documents)?documents:[];
  const details=docs.filter(d=>d.type==='detail'&&d.date&&(!from||d.date>=from)&&(!to||d.date<=to));
  const hands=docs.filter(d=>d.type==='handwritten');
  const counts=Object.fromEntries(PROVIDERS.map(x=>[x,0]));
  let rides=0,dispatchYes=0,dispatchNo=0,unclassified=0,handUps=0;
  const rows=[];
  details.forEach(detail=>{
   const hand=hands.find(h=>h.pairedDetailId===detail.id)||
    hands.find(h=>h.date===detail.date&&h.pairingStatus==='matched');
   (detail.rows||[]).forEach((row,index)=>{
    rides++;
    const rowNo=Number(row.rowNo??row.lineNo??index+1);
    const handRow=hand&&Array.isArray(hand.handwrittenRows)?hand.handwrittenRows.find(x=>Number(x.rowNo??x.lineNo)===rowNo):null;
    const legacyMarks=hand&&Array.isArray(hand.dispatchMarks)&&hand.dispatchMarks.length===(detail.rows||[]).length?hand.dispatchMarks[index]:'';
    const mark=handRow?.dispatchProvider||legacyMarks||'';
    const effectiveHandRow=handRow||(PROVIDERS.includes(String(legacyMarks||''))?{dispatchProvider:legacyMarks,dispatchStatus:'read'}:null);
    const label=classify(mark,row,effectiveHandRow);
    const provider=PROVIDERS.includes(String(effectiveHandRow?.dispatchProvider||row.dispatchProvider||''))?String(effectiveHandRow?.dispatchProvider||row.dispatchProvider):'';
    if(provider)counts[provider]=(counts[provider]||0)+1;
    if(label==='手上げ')handUps++;
    if(!label)unclassified++;
    if(row.dispatchMarkStatus==='present'||String(row.dispatchMark||'').trim()==='迎')dispatchYes++;
    else if(row.dispatchMarkStatus==='none')dispatchNo++;
    const paymentComplete=['cash','ticket','card'].every(k=>row[k]!==null&&row[k]!==undefined&&row[k]!=='');
    rows.push({date:detail.date,index:rowNo,provider,dispatchLabel:label||'未確認',providerSource:handRow?.dispatchEvidence?.length?'手書き裏面のレ点':provider?'手動確認':'未確認',handwrittenNoMarkConfirmed:handRow?.dispatchAbsenceConfirmed===true,printedNoMarkConfirmed:row.dispatchMarkStatus==='none',printedDispatchMark:row.dispatchMark||'',boardTime:row.boardTime||'',alightTime:row.alightTime||'',boardPlace:row.boardPlace||'',alightPlace:row.alightPlace||'',cash:row.cash,ticket:row.ticket,card:row.card,total:paymentComplete?['cash','ticket','card'].reduce((a,k)=>a+Number(row[k]),0):null});
   });
  });
  return {counts,rides,dispatchYes,dispatchNo,handUps,unclassified,rows,details:details.length};
 }
 window.TSUBAME_DISPATCH_ANALYSIS={analyze,classify,providers:PROVIDERS};
})();
