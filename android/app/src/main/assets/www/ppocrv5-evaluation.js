(function(root){
'use strict';
const PANEL='ppocrv5EvaluationPanel';
let busy=false,lastRun=null;
const el=id=>root.document&&root.document.getElementById(id);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function say(value){const n=el('ppocrv5Status');if(n)n.textContent=value;}
function readFile(file){
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(String(reader.result||''));
  reader.onerror=()=>reject(new Error('写真を読み込めません。'));
  reader.readAsDataURL(file);
 });
}
function localPack(){
 try{return JSON.parse(root.localStorage.getItem('tsubameDailyReportAccuracyGroundTruthV1')||'null');}
 catch(error){return null;}
}
function getDate(){
 const select=el('dailyAccuracyDate');
 return select&&select.value?select.value:'2026-11-27';
}
function getSelectedDocs(){
 const api=root.TSUBAME_MLKIT_EVALUATION;
 const items=api&&typeof api.getResults==='function'?api.getResults():[];
 const byType=new Map(items.map(x=>[x.documentType,x]));
 return {items,front:byType.get('表面'),printed:byType.get('印字明細'),hand:byType.get('手書き裏面')};
}
function updateButton(){
 const button=el('ppocrv5Run');
 if(!button)return;
 const docs=getSelectedDocs();
 button.disabled=busy||!docs.front||!docs.printed||!docs.hand||!docs.front.sourceFile||!docs.printed.sourceFile||!docs.hand.sourceFile;
}
function metric(entries,predictions){
 const decided=entries.filter(x=>Number.isSafeInteger(predictions.get(x.rowNo)));
 const correct=decided.filter(x=>predictions.get(x.rowNo)===x.amountYen).length;
 return {eligible:entries.length,decided:decided.length,correct,wrong:decided.length-correct,unresolved:entries.length-decided.length,accuracy:decided.length?correct/decided.length:null,coverage:entries.length?decided.length/entries.length:0};
}
function display(run){
 const host=el('ppocrv5Results');if(!host)return;
 const m=run.ppScore,base=run.mlkitScore;
 const card=(name,s)=>'<section class="panel"><b>'+name+'</b><p>正解 '+s.correct+'/'+s.decided+' ／ 誤読 '+s.wrong+' ／ 未判定 '+s.unresolved+'<br>正解率 '+(s.accuracy===null?'—':(s.accuracy*100).toFixed(1)+'%')+' ／ 判定率 '+(s.coverage*100).toFixed(1)+'%</p></section>';
 const baseline=base?card('ML Kit（同じ営業日の行別OCR）',base):'<section class="panel"><b>ML Kit</b><p>先に既存の「3枚を照合して端末内採点」を実行すると、同じ正解ラベルで比較できます。</p></section>';
 const summary=run.ppBrain?'<section class="panel"><b>3枚照合（表面・印字は現在のML Kit、手書きはPP-OCRv5）</b><p>印字と手書きの一致 '+Number(run.ppBrain.comparison?.matched||0)+' / '+Number(run.ppBrain.comparison?.compared||0)+' 行<br>矛盾 '+Number(run.ppBrain.comparison?.conflicts?.length||0)+' 行 ／ 未確認 '+Number(run.ppBrain.comparison?.pending?.length||0)+' 行<br>'+esc(run.ppBrain.status)+'：'+esc(run.ppBrain.decision||'')+'</p></section>':'';
 const docs=run.documents.map(d=>'<tr><td>'+esc(d.name)+'</td><td>'+d.mlkitWords+'</td><td>'+d.ppWords+'</td><td>'+d.avgConfidence.toFixed(1)+'%</td></tr>').join('');
 const rows=run.rows.map(x=>'<tr><td>'+x.rowNo+'</td><td>'+x.amountYen.toLocaleString('ja-JP')+'</td><td>'+(x.prediction==null?'未判定':x.prediction.toLocaleString('ja-JP'))+'</td><td>'+(x.prediction==null?'未判定':x.prediction===x.amountYen?'一致':'不一致')+'</td></tr>').join('');
 host.innerHTML='<p><b>モデル：</b>'+esc(run.modelVersion)+' ／ 3枚すべてを端末内で認識</p>'+baseline+card('PP-OCRv5 Mobile（選択した営業日の確定ラベル）',m)+summary+
 '<section class="panel"><b>3枚の読み取り比較</b><div style="overflow:auto"><table style="width:100%;font-size:12px"><thead><tr><th>写真</th><th>ML Kit単語数</th><th>PP-OCRv5単語数</th><th>PP平均信頼度</th></tr></thead><tbody>'+docs+'</tbody></table></div></section>'+
 '<section class="panel"><b>手書き金額の行別比較</b><div style="overflow:auto"><table style="width:100%;font-size:12px"><thead><tr><th>No.</th><th>正解</th><th>PP-OCRv5</th><th>結果</th></tr></thead><tbody>'+rows+'</tbody></table></div></section>'+
 '<p class="muted">PP-OCRv5はML Kitと並行評価中。正解率・判定率を確認するまで既存OCRの置き換えはしません。写真・OCR文字・売上データは外部送信せず、モデルファイルだけを初回に取得します。</p>';
}
async function run(){
 if(busy)return;
 const pack=localPack(),date=getDate(),docs=getSelectedDocs();
 if(!pack||!Array.isArray(pack.entries)){say('先に確定ラベルJSONを端末へ取り込んでください。');return;}
 if(!docs.front||!docs.printed||!docs.hand){say('先に日報の「3枚まとめて選択・読み取り」を完了してください。');return;}
 if(!root.TSUBAME_PPOCRV5||typeof root.TSUBAME_PPOCRV5.prepareModels!=='function'){say('PP-OCRv5ブリッジが利用できません。');return;}
 const labels=pack.entries.filter(x=>x.workDate===date&&x.status==='confirmed').sort((a,b)=>a.rowNo-b.rowNo);
 if(!labels.length){say('この営業日の確定ラベルがありません。');return;}
 busy=true;updateButton();let runResult=null;
 try{
  say('PP-OCRv5モデルを確認中です。初回は約22MBをダウンロードします。写真は送信しません。');
  const prepared=await root.TSUBAME_PPOCRV5.prepareModels();
  const selected=[docs.front,docs.printed,docs.hand],types=['表面','印字明細','手書き裏面'],ppResults=[];
  for(let i=0;i<selected.length;i++){
   const item=selected[i];
   say(types[i]+'をPP-OCRv5で読み取り中…（'+(i+1)+'/3）');
   const dataUrl=await readFile(item.sourceFile),comma=dataUrl.indexOf(',');
   if(comma<0)throw new Error(types[i]+'の画像形式が不正です。');
   const raw=dataUrl.slice(comma+1);
   if(raw.length>12000000)throw new Error(types[i]+'の画像データが上限を超えています。');
   ppResults.push(await root.TSUBAME_PPOCRV5.recognizeWithGeometry(raw));
  }
  if(!docs.hand.openCvGeometry?.tableRegion||!Array.isArray(docs.hand.openCvGeometry?.handwrittenGridBoundaries))
   throw new Error('手書き裏面のOpenCV表位置・35行情報を取得できません。写真を再解析してください。');
  const ppHandRows=root.TSUBAME_PPOCRV5_ROW_GEOMETRY&&typeof root.TSUBAME_PPOCRV5_ROW_GEOMETRY.buildRows==='function'
   ?root.TSUBAME_PPOCRV5_ROW_GEOMETRY.buildRows(ppResults[2],docs.hand.openCvGeometry,ppResults[2].imageWidth||docs.hand.imageWidth,ppResults[2].imageHeight||docs.hand.imageHeight)
   :[];
  const brain=root.TSUBAME_DAILY_REPORT_BRAIN;
  if(!brain||typeof brain.handwrittenAmount!=='function')throw new Error('日報専用AIの金額判定機能を読み込めません。');
  const predictions=new Map();
  ppHandRows.forEach(row=>{
   const amount=brain.handwrittenAmount(row);
   if(Number.isSafeInteger(amount))predictions.set(Number(row.rowNo),amount);
  });
  const rows=labels.map(label=>({rowNo:label.rowNo,amountYen:label.amountYen,prediction:predictions.has(label.rowNo)?predictions.get(label.rowNo):null}));
  const ppScore=metric(labels,predictions);
  const parsed=docs.items.map(item=>item.parsedDocument).filter(Boolean);
  const ppDocs=parsed.map(doc=>doc&&doc.type==='handwritten'?{...doc,handwrittenRows:ppHandRows,rawText:ppResults[2].text}:doc);
  let ppBrain=null;
  if(typeof brain.analyze==='function'){
   try{ppBrain=brain.analyze(ppDocs);}catch(error){ppBrain={status:'review',decision:'3枚照合でエラーが発生しました。',comparison:null};}
  }
  const accuracy=root.TSUBAME_DAILY_REPORT_ACCURACY;
  const baseline=accuracy&&typeof accuracy.getResults==='function'?accuracy.getResults():null;
  const baseRows=(baseline?.rows||[]).filter(x=>x.workDate===date);
  const mlkitPredictions=new Map(baseRows.filter(x=>Number.isSafeInteger(x.mlkitPrediction)).map(x=>[x.rowNo,x.mlkitPrediction]));
  const mlkitScore=baseRows.length?metric(labels,mlkitPredictions):null;
  const documents=selected.map((item,i)=>{
   const words=Array.isArray(ppResults[i].words)?ppResults[i].words:[];
   const confidence=words.map(x=>Number(x.confidence)).filter(Number.isFinite);
   return {name:types[i],mlkitWords:Array.isArray(item.words)?item.words.length:0,ppWords:words.length,avgConfidence:confidence.length?confidence.reduce((a,b)=>a+b,0)/confidence.length:0};
  });
  runResult={workDate:date,modelVersion:prepared.modelVersion||ppResults[0].modelVersion||'PP-OCRv5 Mobile',ppScore,mlkitScore,rows,documents,ppBrain};
  lastRun=runResult;display(runResult);
  say('完了：3枚の比較と手書き金額'+labels.length+'件の採点が終わりました。');
 }catch(error){say('PP-OCRv5評価を停止しました：'+(error.message||error));}
 finally{busy=false;updateButton();}
}
function addPanel(){
 const host=el('dailyReportAccuracyPanel');if(!host||el(PANEL))return;
 const section=root.document.createElement('section');section.className='panel';section.id=PANEL;
 section.innerHTML='<h3>PP-OCRv5 Mobile ＋ ONNX Runtime 試作</h3><p class="muted">既存ML Kitと同じ3枚の写真を使って比較します。初回のみ認識モデル約22MBをダウンロードし、端末内に保存します。日報写真・OCR文字・売上データは送信しません。</p><button id="ppocrv5Run" type="button">PP-OCRv5を準備して3枚を比較</button><div id="ppocrv5Status" class="muted" role="status" aria-live="polite">日報3枚の読み取り結果を待っています。</div><div id="ppocrv5Results" style="display:grid;gap:9px;margin-top:10px"></div>';
 host.appendChild(section);
 el('ppocrv5Run').addEventListener('click',run);
 if(el('dailyAccuracyDate'))el('dailyAccuracyDate').addEventListener('change',updateButton);
 updateButton();
}
function init(){
 if(!el('appPage-reports')){setTimeout(init,250);return;}
 addPanel();
 const observer=new MutationObserver(()=>{addPanel();updateButton();});
 const host=el('appPage-reports');if(host&&!host.__ppocrv5Observer){observer.observe(host,{childList:true,subtree:true});host.__ppocrv5Observer=observer;}
 updateButton();
}
if(root.document){
 root.addEventListener('tsubame:mlkit-results-changed',updateButton);
 if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',init,{once:true});else init();
}
root.TSUBAME_PPOCRV5_EVALUATION=Object.freeze({getLastRun:()=>lastRun});
})(typeof window!=='undefined'?window:globalThis);
