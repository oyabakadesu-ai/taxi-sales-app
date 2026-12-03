// Safe pairing of printed detail sheets and handwritten check sheets.
// Dates are assigned only when every per-trip amount matches in the same order.
(function(){
  'use strict';
  function integerAmount(v){
    if(v===null||v===undefined||v==='')return null;
    const n=Number(String(v).replace(/[，,円¥￥\s]/g,''));
    return Number.isSafeInteger(n)&&n>=0?n:null;
  }
  function printedSequence(doc){
    if(!doc||doc.type!=='detail'||!Array.isArray(doc.rows)||!doc.rows.length)return null;
    const out=[];
    for(const row of doc.rows){
      const cash=integerAmount(row.cash),ticket=integerAmount(row.ticket),card=integerAmount(row.card);
      if(cash===null||ticket===null||card===null)return null;
      const total=cash+ticket+card;
      if(!Number.isSafeInteger(total)||total<=0)return null;
      out.push(total);
    }
    return out;
  }
  function handwrittenSequence(doc){
    if(!doc||doc.type!=='handwritten'||!Array.isArray(doc.rows)||!doc.rows.length)return null;
    const out=[];
    for(const row of doc.rows){
      const fare=integerAmount(row.fare);
      if(fare===null||fare<=0)return null;
      out.push(fare);
    }
    return out;
  }
  function sameSequence(a,b){
    return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>v===b[i]);
  }
  function reconcile(documents){
    const docs=Array.isArray(documents)?documents:[];
    const printed=docs.filter(d=>d.type==='detail');
    const handwritten=docs.filter(d=>d.type==='handwritten');
    const outcomes=[];
    for(const hand of handwritten){
      const handSeq=handwrittenSequence(hand);
      if(!printed.length){
        hand.pairingStatus='waiting_detail';
        hand.pairingMessage='印字詳細日報待ち';
        outcomes.push({id:hand.id,status:hand.pairingStatus});
        continue;
      }
      const usable=printed.map(d=>({doc:d,seq:printedSequence(d)})).filter(x=>x.seq);
      if(!handSeq||!usable.length){
        hand.pairingStatus='needs_data';
        hand.pairingMessage='1回ごとの金額データが不足';
        if(hand.pairingDateSource==='pairing'){hand.date='';delete hand.pairingDateSource;delete hand.pairedDetailId;}
        outcomes.push({id:hand.id,status:hand.pairingStatus});
        continue;
      }
      const matches=usable.filter(x=>sameSequence(handSeq,x.seq));
      if(matches.length===1){
        const detail=matches[0].doc;
        hand.pairingStatus='matched';
        hand.pairingMessage='全'+handSeq.length+'件の金額・順番が一致';
        hand.pairedDetailId=detail.id;
        if(!hand.date||hand.pairingDateSource==='pairing'){
          hand.date=detail.date||'';
          hand.pairingDateSource='pairing';
        }
      }else if(matches.length>1){
        hand.pairingStatus='ambiguous';
        hand.pairingMessage='複数の印字詳細日報に一致。日付は確定しません';
        if(hand.pairingDateSource==='pairing'){hand.date='';delete hand.pairingDateSource;delete hand.pairedDetailId;}
      }else{
        hand.pairingStatus='mismatch';
        const sameCount=usable.filter(x=>x.seq.length===handSeq.length).length;
        hand.pairingMessage=sameCount?'金額または並び順が不一致':'明細件数が不一致';
        if(hand.pairingDateSource==='pairing'){hand.date='';delete hand.pairingDateSource;delete hand.pairedDetailId;}
      }
      outcomes.push({id:hand.id,status:hand.pairingStatus,message:hand.pairingMessage,date:hand.date||''});
    }
    return {outcomes};
  }
  window.TSUBAME_DOCUMENT_PAIRING={printedSequence,handwrittenSequence,sameSequence,reconcile};
})();