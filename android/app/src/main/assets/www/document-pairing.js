// Candidate matching of printed detail sheets and handwritten check sheets.
// A high amount-match ratio links candidate records; it does not mean the user has confirmed them.
(function(){
  'use strict';
  function integerAmount(v){
    if(v===null||v===undefined||v==='')return null;
    const n=Number(String(v).replace(/[，,円¥￥\s]/g,''));
    return Number.isSafeInteger(n)&&n>=0?n:null;
  }
  function rowList(doc){
    if(Array.isArray(doc&&doc.rows))return doc.rows;
    if(Array.isArray(doc&&doc.handwrittenRows))return doc.handwrittenRows;
    return [];
  }
  function printedSequence(doc){
    if(!doc||doc.type!=='detail')return null;
    const rows=rowList(doc);if(!rows.length)return null;
    const useRowNumbers=rows.some(row=>Number.isInteger(Number(row.rowNo))&&Number(row.rowNo)>0);
    return rows.map((row,index)=>{
      const cash=integerAmount(row.cash),ticket=integerAmount(row.ticket),card=integerAmount(row.card);
      if(cash===null||ticket===null||card===null)return useRowNumbers?{rowNo:Number(row.rowNo)||index+1,amount:null}:null;
      const total=cash+ticket+card;
      const amount=Number.isSafeInteger(total)&&total>0?total:null;
      return useRowNumbers?{rowNo:Number(row.rowNo)||index+1,amount}:amount;
    });
  }
  function handwrittenSequence(doc){
    if(!doc||doc.type!=='handwritten')return null;
    const rows=rowList(doc);if(!rows.length)return null;
    const useRowNumbers=rows.some(row=>Number.isInteger(Number(row.rowNo))&&Number(row.rowNo)>0);
    return rows.map((row,index)=>{
      const direct=integerAmount(row.fare??row.amount??row.total);
      if(direct!==null&&direct>0)return useRowNumbers?{rowNo:Number(row.rowNo)||index+1,amount:direct}:direct;
      // OCR parser historically stored these as amountCandidates; accept both schemas.
      const candidates=Array.isArray(row.amounts)?row.amounts:
        (Array.isArray(row.amountCandidates)?row.amountCandidates:[]);
      const parsed=candidates.map(integerAmount).filter(n=>n!==null&&n>0);
      const unique=[...new Set(parsed)];
      if(unique.length===1)return useRowNumbers?{rowNo:Number(row.rowNo)||index+1,amount:unique[0]}:unique[0];
      // amountText is editable UI text. Use it only when it contains one unambiguous amount.
      const textCandidates=String(row.amountText||'').match(/[0-9０-９][0-9０-９,，円¥￥\s]*/g)||[];
      const textAmounts=[...new Set(textCandidates.map(integerAmount).filter(n=>n!==null&&n>0))];
      return textAmounts.length===1?(useRowNumbers?{rowNo:Number(row.rowNo)||index+1,amount:textAmounts[0]}:textAmounts[0]):(useRowNumbers?{rowNo:Number(row.rowNo)||index+1,amount:null}:null);
    });
  }
  function compareSequences(a,b){
    if(!Array.isArray(a)||!Array.isArray(b)||!a.length||!b.length)return {matched:0,total:0,ratio:0};
    const keyed=a.some(x=>x&&typeof x==='object'&&Number.isInteger(x.rowNo))||b.some(x=>x&&typeof x==='object'&&Number.isInteger(x.rowNo));
    let matched=0,total=Math.max(a.length,b.length);
    if(keyed){
      const toMap=list=>new Map(list.map((x,index)=>x&&typeof x==='object'? [x.rowNo,x.amount]:[index+1,x]));
      const left=toMap(a),right=toMap(b);
      const keys=[...new Set([...left.keys(),...right.keys()])];
      total=Math.max(a.length,b.length,keys.length);
      for(const key of keys){const av=left.get(key),bv=right.get(key);if(av!==null&&av!==undefined&&bv!==null&&bv!==undefined&&av===bv)matched++;}
    }else{
      const length=Math.min(a.length,b.length);
      for(let i=0;i<length;i++)if(a[i]!==null&&b[i]!==null&&a[i]===b[i])matched++;
    }
    return {matched,total,ratio:total?matched/total:0};
  }
  function sameSequence(a,b){const x=compareSequences(a,b);return x.total>=5&&x.ratio>=0.8;}
  function reconcile(documents){
    const docs=Array.isArray(documents)?documents:[];
    const printed=docs.filter(d=>d.type==='detail');
    const handwritten=docs.filter(d=>d.type==='handwritten');
    const outcomes=[];
    for(const hand of handwritten){
      if(hand.pairedDetailId){
        const previous=printed.find(d=>String(d.id)===String(hand.pairedDetailId));
        if(previous&&previous.pairingDateSource==='handwritten'){
          previous.date=previous.printedDateBeforePairing||previous.date||'';
          delete previous.pairingDateSource;delete previous.printedDateBeforePairing;
        }
        delete hand.pairedDetailId;
      }
      const handSeq=handwrittenSequence(hand);
      if(!printed.length){
        hand.pairingStatus='waiting_detail';hand.pairingMessage='印字詳細日報待ち';
        outcomes.push({id:hand.id,status:hand.pairingStatus});continue;
      }
      const usable=printed.map(doc=>({doc,seq:printedSequence(doc)})).filter(x=>x.seq);
      if(!handSeq||!usable.length){
        hand.pairingStatus='needs_data';hand.pairingMessage='1回ごとの金額データが不足';
        if(hand.pairingDateSource==='pairing'){delete hand.pairedDetailId;delete hand.pairingDateSource;}
        outcomes.push({id:hand.id,status:hand.pairingStatus});continue;
      }
      const matches=usable.map(x=>({...x,comparison:compareSequences(handSeq,x.seq)}))
        .filter(x=>x.comparison.total>=5&&x.comparison.ratio>=0.8);
      if(matches.length===1){
        const detail=matches[0].doc,score=matches[0].comparison;
        hand.pairingStatus='matched';
        hand.pairingMessage='照合候補：金額 '+score.matched+'/'+score.total+'件一致（80%以上・最終確認前）';
        hand.pairedDetailId=detail.id;
        // 手書き裏面には営業日欄がない。金額列が印字明細と一致したら、
        // 日付は照合先の印字明細から引き継ぐ。手書き側の日付で上書きしない。
        const matchedDate=String(detail.date||'');
        if(/^\d{4}-\d{2}-\d{2}$/.test(matchedDate)){
          hand.date=matchedDate;
          hand.pairingDateSource='printed_detail';
        }else{
          hand.pairingDateSource='pairing';
        }
      }else if(matches.length>1){
        hand.pairingStatus='ambiguous';hand.pairingMessage='複数の印字詳細日報が照合候補です。日付は確定しません';
        delete hand.pairedDetailId;
      }else{
        hand.pairingStatus='mismatch';
        const best=usable.map(x=>compareSequences(handSeq,x.seq)).sort((a,b)=>b.ratio-a.ratio)[0];
        hand.pairingMessage=best?'照合候補未成立：金額一致 '+best.matched+'/'+best.total+'件（80%未満）':'金額を照合できません';
        if(hand.pairingDateSource==='pairing')delete hand.pairedDetailId;
      }
      outcomes.push({id:hand.id,status:hand.pairingStatus,message:hand.pairingMessage,date:hand.date||''});
    }
    return {outcomes};
  }
  window.TSUBAME_DOCUMENT_PAIRING={printedSequence,handwrittenSequence,compareSequences,sameSequence,reconcile};
})();
