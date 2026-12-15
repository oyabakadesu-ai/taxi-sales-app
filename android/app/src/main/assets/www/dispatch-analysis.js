// Conservative offline dispatch-provider aggregation. No network or paid AI service is used.
(function(){
 'use strict';
 const PROVIDERS=['つばめ','Uber','GO','DiDi','S.RIDE','迎'];
 function classify(mark,row){
  const explicit=String(row&&(row.dispatchProvider||row.provider||row.dispatchLabel)||'').trim();
  if(PROVIDERS.includes(explicit))return explicit;
  const token=String(mark||'').trim().replace(/[\\s　]/g,'');
  const exact={
   'Uber':'Uber','ウーバー':'Uber','Ｕｂｅｒ':'Uber','U':'Uber','Ｕ':'Uber',
   'GO':'GO','ＧＯ':'GO','ゴー':'GO','G':'GO','Ｇ':'GO',
   'DiDi':'DiDi','ＤｉＤｉ':'DiDi','ディディ':'DiDi','D':'DiDi','Ｄ':'DiDi',
   'S.RIDE':'S.RIDE','Ｓ．ＲＩＤＥ':'S.RIDE','エスライド':'S.RIDE','S':'S.RIDE','Ｓ':'S.RIDE',
   'つばめ':'つばめ','ツバメ':'つばめ','ツ':'つばめ','ス':'つばめ','本':'つばめ'
  };
  if(exact[token])return exact[token];
  if(row&&row.providerChecked===false)return 'つばめ';
  const printedDispatch=String(row&&(row.dispatchStatus||row.dispatchMark||row.dispatchLabel)||'').trim();
  if(/^(迎|迎車|あり|有)$/.test(printedDispatch))return '迎';
  // 外部配車会社のチェックがなければ、下車マークの有無に関係なく「つばめ」。
  // 数字や〇だけの記入はDiDi/S.RIDEの配車記号として扱わない。
  return 'つばめ';
 }
 function analyze(documents,from,to){
  const docs=Array.isArray(documents)?documents:[];
  const details=docs.filter(d=>d.type==='detail'&&d.date&&(!from||d.date>=from)&&(!to||d.date<=to));
  const hands=docs.filter(d=>d.type==='handwritten');
  const counts=Object.fromEntries(PROVIDERS.map(x=>[x,0]));
  let rides=0,dispatchYes=0,dispatchNo=0,unclassified=0;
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
    const provider=classify(mark,row);
    counts[provider]=(counts[provider]||0)+1;
    if(provider==='迎')unclassified++;
    const dispatchText=String(row.dispatchStatus||row.dispatchMark||'').trim();
    if(/^(迎|迎車|あり|有)$/.test(dispatchText))dispatchYes++;
    else if(/^(なし|迎なし|無)$/.test(dispatchText))dispatchNo++;
    const paymentComplete=['cash','ticket','card'].every(k=>row[k]!==null&&row[k]!==undefined&&row[k]!=='');
    rows.push({date:detail.date,index:index+1,provider,providerSource:handRow?.dispatchProvider?'手書き裏面の行番号一致':row.dispatchProvider||row.provider?'明細の明示値':row.providerChecked===false?'外部配車チェックなし':'チェック情報から特定できず',boardTime:row.boardTime||'',alightTime:row.alightTime||'',boardPlace:row.boardPlace||'',alightPlace:row.alightPlace||'',cash:row.cash,ticket:row.ticket,card:row.card,total:paymentComplete?['cash','ticket','card'].reduce((a,k)=>a+Number(row[k]),0):null});
   });
  });
  return {counts,rides,dispatchYes,dispatchNo,unclassified,rows,details:details.length};
 }
 window.TSUBAME_DISPATCH_ANALYSIS={analyze,classify,providers:PROVIDERS};
})();
