(function(root){
 'use strict';
 const callbacks=Object.create(null);
 let sequence=0;
 root.__nativePpOcrCallbacks=callbacks;
 function invoke(method,args,timeoutMs){
  return new Promise((resolve,reject)=>{
   const id=String(Date.now())+String(++sequence);
   const nativeBridge=root.AndroidPpOcrv5Bridge;
   if(!nativeBridge||typeof nativeBridge[method]!=='function'){
    reject(new Error('Android PP-OCRv5ブリッジを利用できません。'));return;
   }
   const timer=setTimeout(()=>{
    delete callbacks[id];
    reject(new Error('PP-OCRv5の処理が時間切れです。'));
   },timeoutMs);
   callbacks[id]=(payload,error)=>{
    clearTimeout(timer);
    delete callbacks[id];
    if(error){reject(new Error(String(error)));return;}
    try{resolve(JSON.parse(String(payload||'{}')));}
    catch(e){reject(new Error('PP-OCRv5の結果形式が不正です。'));}
   };
   try{nativeBridge[method].apply(nativeBridge,args.concat(id));}
   catch(error){clearTimeout(timer);delete callbacks[id];reject(error);}
  });
 }
 root.TSUBAME_PPOCRV5=Object.freeze({
  prepareModels:()=>invoke('prepareModels',[],600000),
  recognizeWithGeometry:base64=>invoke('recognizeWithGeometry',[String(base64||'')],180000),
  isAvailable:()=>!!root.AndroidPpOcrv5Bridge
 });
})(typeof window!=='undefined'?window:globalThis);
