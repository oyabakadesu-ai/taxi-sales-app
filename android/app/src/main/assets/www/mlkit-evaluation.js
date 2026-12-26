(function(){
 'use strict';
 const panelId='localMlKitEvaluationPanel', callbackKey='__nativeOcrCallbacks';
 let results=[],busy=false;
 const byId=id=>document.getElementById(id);
 const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function status(s){const e=byId('localMlKitStatus');if(e)e.textContent=s;}
 function addPanel(){
  const reports=byId('appPage-reports');if(!reports||byId(panelId))return;
  const p=document.createElement('section');p.className='panel';p.id=panelId;
  p.innerHTML='<h2>端末内OCR評価（ML Kit）</h2>'+
   '<p class="muted">選んだ画像を、アプリ搭載済みの日本語ML Kitで端末内処理します。写真・読み取り文字・売上データは送信しません。画像自体は保存せず、結果は画面を閉じるまでメモリー上に置きます。</p>'+
   '<div style="display:grid;gap:9px">'+
   '<label>① 表面（日報）<input id="mlkitEvalFront" type="file" accept="image/*" style="display:block;width:100%;margin-top:5px"></label>'+
   '<label>② 印字明細<input id="mlkitEvalPrinted" type="file" accept="image/*" style="display:block;width:100%;margin-top:5px"></label>'+
   '<label>③ 手書き裏面<input id="mlkitEvalHand" type="file" accept="image/*" style="display:block;width:100%;margin-top:5px"></label>'+
   '<button id="mlkitEvalRun" type="button">選んだ画像をML Kitで読み取る</button>'+
   '<div id="localMlKitStatus" class="muted" role="status" aria-live="polite">画像を選択してください。</div>'+
   '<div class="row" style="gap:8px;flex-wrap:wrap"><button id="mlkitEvalExport" type="button" class="secondary" disabled>読み取り結果を端末へ保存</button><button id="mlkitEvalClear" type="button" class="secondary">結果を消去</button></div>'+
   '<div id="mlkitEvalResults" style="display:grid;gap:10px"></div></div>';
  reports.appendChild(p);
  ['mlkitEvalFront','mlkitEvalPrinted','mlkitEvalHand'].forEach(id=>byId(id).addEventListener('change',()=>{results=[];render();status('写真が変更されました。3枚を読み取り直してください。');window.dispatchEvent(new Event('tsubame:mlkit-results-changed'));}));
  byId('mlkitEvalRun').addEventListener('click',runSelected);
  byId('mlkitEvalExport').addEventListener('click',exportResults);
  byId('mlkitEvalClear').addEventListener('click',()=>{results=[];render();status('画面上の読み取り結果を消去しました。');window.dispatchEvent(new Event('tsubame:mlkit-results-changed'));});
 }
 function nativeRead(base64){
  return new Promise((resolve,reject)=>{
   if(!window.AndroidJapaneseOcrBridge||typeof AndroidJapaneseOcrBridge.recognizeWithGeometry!=='function'){reject(new Error('Androidアプリ内でのみ実行できます。'));return;}
   window[callbackKey]=window[callbackKey]||{};
   const id=String(Date.now())+String(Math.floor(Math.random()*1000)).padStart(3,'0');
   const timer=setTimeout(()=>{delete window[callbackKey][id];reject(new Error('ML Kitの応答が時間内に返りませんでした。'));},90000);
   window[callbackKey][id]=(raw,error)=>{clearTimeout(timer);if(error){reject(new Error(error));return;}try{resolve(JSON.parse(raw));}catch(e){reject(new Error('ML Kit結果の形式が不正です。'));}};
   try{AndroidJapaneseOcrBridge.recognizeWithGeometry(base64,id);}catch(e){clearTimeout(timer);delete window[callbackKey][id];reject(e);}
  });
 }
 function dataUrl(file){
  return new Promise((resolve,reject)=>{
   if(!file||!/^image\//i.test(file.type)){reject(new Error('画像ファイルを選択してください。'));return;}
   if(file.size>8*1024*1024){reject(new Error('画像は8MB以下にしてください。'));return;}
   const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(new Error('画像を読み込めませんでした。'));reader.readAsDataURL(file);
  });
 }
 async function runSelected(){
  if(busy)return;
  const slots=[['表面',byId('mlkitEvalFront').files[0]],['印字明細',byId('mlkitEvalPrinted').files[0]],['手書き裏面',byId('mlkitEvalHand').files[0]]].filter(x=>x[1]);
  if(!slots.length){status('先に画像を選んでください。');return;}
  if(!window.AndroidJapaneseOcrBridge){status('Androidアプリ内でのみ実行できます。');return;}
  busy=true;byId('mlkitEvalRun').disabled=true;results=[];
  try{
   for(let i=0;i<slots.length;i++){
    const kind=slots[i][0],file=slots[i][1];status(kind+'を端末内で読み取り中…（'+(i+1)+'/'+slots.length+'）');
    const url=await dataUrl(file),base64=url.slice(url.indexOf(',')+1);
    if(base64.length>12000000)throw new Error('画像データがML Kitブリッジの上限を超えています。');
    const r=await nativeRead(base64);
    results.push({documentType:kind,fileName:file.name,sourceFile:file,processedAt:new Date().toISOString(),imageWidth:r.imageWidth||null,imageHeight:r.imageHeight||null,text:r.text||'',words:Array.isArray(r.words)?r.words.map(w=>{const copy=Object.assign({},w);delete copy.confidence;return copy;}):[]});render();
   }
   status('完了：'+results.length+'枚を現行アプリと同じML Kitで読み取りました。結果は端末内メモリーにあります。');
  }catch(e){status('読み取り停止：'+(e&&e.message?e.message:String(e)));}
  finally{busy=false;byId('mlkitEvalRun').disabled=false;window.dispatchEvent(new Event('tsubame:mlkit-results-changed'));}
 }
 function render(){
  const root=byId('mlkitEvalResults');if(!root)return;
  root.innerHTML=results.map(x=>'<article style="border:1px solid #d8e0e5;border-radius:9px;padding:10px"><b>'+esc(x.documentType)+'：'+esc(x.fileName)+'</b><div class="muted" style="font-size:12px">'+(x.imageWidth||'?')+'×'+(x.imageHeight||'?')+' px ／ 文字要素 '+x.words.length+'件</div><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;max-height:260px;overflow:auto;background:#f5f7f8;padding:9px;border-radius:6px">'+esc(x.text||'（文字を検出できませんでした）')+'</pre></article>').join('');
  const b=byId('mlkitEvalExport');if(b)b.disabled=!results.length;
 }
 function exportResults(){
  if(!results.length)return;
  const payload={tool:'AndroidJapaneseOcrBridge.recognizeWithGeometry',engine:'Google ML Kit Japanese Text Recognition 16.0.1',createdAt:new Date().toISOString(),privacy:'端末内処理。画像データは含めず、読み取り結果だけをこの端末へ保存。外部送信なし。',confidence:'ML Kitブリッジは信頼度を返さないため、確信度は表示しない。',results:results.map(({sourceFile,...item})=>item)};
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='mlkit-local-evaluation-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  status('結果を端末のダウンロードへ保存しました。写真データは含めていません。');
 }
 function init(){addPanel();if(!byId(panelId)){setTimeout(init,300);return;}if(!window.AndroidJapaneseOcrBridge)status('この機能はAndroidアプリ内で利用できます。ブラウザーでは実行できません。');}
 window.TSUBAME_MLKIT_EVALUATION=Object.freeze({getResults:()=>results.slice(),clear:()=>{results=[];render();status('画面上の読み取り結果を消去しました。');window.dispatchEvent(new Event('tsubame:mlkit-results-changed'));}});
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();