// Offline dispatch-provider aggregation. No network or paid AI service is used.
(function(){
 'use strict';
 const PROVIDERS=['つばめ','Uber','GO','DiDi','S.RIDE','迎'];
 function classify(mark,row){
  const explicit=row&&String(row.dispatchProvider||row.provider||'').trim();
  if(PROVIDERS.includes(explicit))return explicit;
  const s=String(mark||'')+' '+String(row&&(row.dispatchMark||row.rawDispatch||row.note)||'');
  if(/S[・.\s_-]?RIDE|エスライド/i.test(s))return 'S.RIDE';
  if(/DiDi|ＤｉＤｉ|ディディ/i.test(s)||/(?:^|[^A-Z])D(?:$|[^A-Z])/.test(s))return 'DiDi';
  if(/Uber|ウーバー|[ＵU]/.test(s))return 'Uber';
  if(/GO|ゴー|[ＧG]/.test(s))return 'GO';
  if(/つばめ|ツバメ|[ツ本]/.test(s))return 'つばめ';
  if(/迎/.test(s))return '迎';
  if(row&&row.providerChecked===false)return 'つばめ';
  if(String(mark||'').trim())return 'つばめ';
  return '迎';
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
    const mark=hand&&Array.isArray(hand.dispatchMarks)?hand.dispatchMarks[index]:'';
    const provider=classify(mark,row);
    counts[provider]=(counts[provider]||0)+1;
    if(provider==='迎')unclassified++;
    const dispatchText=String(row.dispatchStatus||row.dispatchMark||row.rawLine||'');
    if(/迎/.test(dispatchText))dispatchYes++;
    else if(row.dispatchStatus==='なし'||row.dispatchStatus==='迎なし')dispatchNo++;
    rows.push({date:detail.date,index:index+1,provider,boardTime:row.boardTime||'',alightTime:row.alightTime||'',boardPlace:row.boardPlace||'',alightPlace:row.alightPlace||'',cash:row.cash,ticket:row.ticket,card:row.card,total:['cash','ticket','card'].reduce((a,k)=>a+(Number(row[k])||0),0)});
   });
  });
  return {counts,rides,dispatchYes,dispatchNo,unclassified,rows,details:details.length};
 }
 window.TSUBAME_DISPATCH_ANALYSIS={analyze,classify,providers:PROVIDERS};
})();