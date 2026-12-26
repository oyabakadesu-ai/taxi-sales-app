(function(root){
'use strict';
const KEY='tsubameDailyReportAccuracyGroundTruthV1',PANEL='dailyReportAccuracyPanel';
let busy=false,rows=[],workDate='2026-11-27',brainSummary=null;
const el=id=>root.document&&root.document.getElementById(id);
const escapeHtml=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function tokens(text){const a=String(text||'').normalize('NFKC').match(/[0-9][0-9,，]*/g)||[];return [...new Set(a.map(x=>Number(x.replace(/[，,]/g,''))).filter(n=>Number.isSafeInteger(n)&&n>=100&&n<=99999))];}
function dateFromText(text){const s=String(text||'').normalize('NFKC');const m=s.match(/(?:^|[^0-9])(20\d{2}|\d{2})\s*[/.年-]\s*(\d{1,2})\s*[/.月-]\s*(\d{1,2})\s*日?/);if(!m)return '';const y=Number(m[1])<100?2000+Number(m[1]):Number(m[1]),mo=Number(m[2]),d=Number(m[3]),dt=new Date(y,mo-1,d);return dt.getFullYear()===y&&dt.getMonth()===mo-1&&dt.getDate()===d?y+'-'+String(mo).padStart(2,'0')+'-'+String(d).padStart(2,'0'):'';}
function validate(pack){
 if(!pack||pack.format!=='tsubame-daily-report-ground-truth'||pack.schemaVersion!==1||!Array.isArray(pack.entries))return {ok:false,error:'正解データの形式が違います。'};
 const seen=new Set(),byDate={'2026-11-27':new Map(),'2026-11-28':new Map()};let confirmed=0,cancelled=0;
 for(const x of pack.entries){
  if(!['2026-11-27','2026-11-28'].includes(x.workDate)||!Number.isInteger(x.rowNo)||x.rowNo<1||x.rowNo>35||!Array.isArray(x.cropBoxXYXY)||x.cropBoxXYXY.length!==4||!x.cropBoxXYXY.every(Number.isFinite))return {ok:false,error:'日付・行番号・切り抜き位置が不正です。'};
  const k=x.workDate+'#'+x.rowNo;if(seen.has(k))return {ok:false,error:'行番号が重複しています。'};seen.add(k);byDate[x.workDate].set(x.rowNo,x);
  if(x.status==='confirmed'){if(!Number.isSafeInteger(x.amountYen)||x.amountYen<0)return {ok:false,error:'確定金額が不正です。'};confirmed++;}
  else if(x.status==='cancelled'){if(x.amountYen!==null)return {ok:false,error:'取消行は金額なしにしてください。'};cancelled++;}
  else if(!['unknown','unlabeled'].includes(x.status))return {ok:false,error:'不明なラベル状態です。'};
 }
 const specs=pack.imageSpecs||{};
 if(!['2026-11-27','2026-11-28'].every(d=>specs[d]&&typeof specs[d].filename==='string'&&Number.isInteger(specs[d].width)&&Number.isInteger(specs[d].height)))return {ok:false,error:'原本写真の確認情報がありません。'};
 const a=byDate['2026-11-27'],b=byDate['2026-11-28'];
 if(a.size!==24||b.size!==25||Array.from({length:24},(_,i)=>i+1).some(n=>a.get(n)?.status!=='confirmed')||Array.from({length:25},(_,i)=>i+1).some(n=>!b.has(n))||b.get(20)?.status!=='cancelled'||Array.from({length:24},(_,i)=>i+1).some(n=>n!==20&&b.get(n)?.status!=='confirmed'))return {ok:false,error:'営業日ごとの行数または取消行の位置が正解台帳と一致しません。'};
 return confirmed===48&&cancelled===1?{ok:true,confirmed,cancelled}:{ok:false,error:'確定48件・取消1件のデータではありません。'};
}
function getPack(){try{return JSON.parse(root.localStorage.getItem(KEY)||'null')}catch(e){return null;}}
function savePack(p){try{root.localStorage.setItem(KEY,JSON.stringify(p));return true}catch(e){return false;}}
function brainValue(row){const b=root.TSUBAME_DAILY_REPORT_BRAIN;return b&&typeof b.handwrittenAmount==='function'?b.handwrittenAmount(row):null;}
function score(list,key){const eligible=list.filter(x=>x.status==='confirmed'),done=eligible.filter(x=>Number.isSafeInteger(x[key])),correct=done.filter(x=>x[key]===x.amountYen).length;return {eligible:eligible.length,decided:done.length,correct,wrong:done.length-correct,unresolved:eligible.length-done.length,accuracy:done.length?correct/done.length:null,coverage:eligible.length?done.length/eligible.length:0};}
function say(t){const x=el('dailyAccuracyStatus');if(x)x.textContent=t;}
function showResults(){const host=el('dailyAccuracyResults');if(!host)return;if(!rows.length){host.innerHTML='';return;}
 const card=(title,s)=>'<section class="panel"><b>'+title+'</b><p>正解 '+s.correct+'/'+s.decided+' ／ 誤読 '+s.wrong+' ／ 未判定 '+s.unresolved+'<br>正解率 '+(s.accuracy===null?'—':(s.accuracy*100).toFixed(1)+'%')+' ／ 判定率 '+(s.coverage*100).toFixed(1)+'%</p></section>';
 const state=brainSummary?'<section class="panel"><b>3枚照合の判定</b><p>'+escapeHtml(brainSummary.status)+'：'+escapeHtml(brainSummary.decision||'')+'<br>印字明細と手書きの一致 '+Number(brainSummary.comparison&&brainSummary.comparison.matched||0)+' / '+Number(brainSummary.comparison&&brainSummary.comparison.compared||0)+' 行<br>矛盾 '+Number(brainSummary.comparison&&brainSummary.comparison.conflicts&&brainSummary.comparison.conflicts.length||0)+' 行 ／ 未確認 '+Number(brainSummary.comparison&&brainSummary.comparison.pending&&brainSummary.comparison.pending.length||0)+' 行</p></section>':'';
 host.innerHTML=card('ML Kit単独（行ごとの切り抜きOCR）',score(rows,'mlkitPrediction'))+card('日報専用AI（手書き行の抽出・候補整理）',score(rows,'brainPrediction'))+state+
 '<div style="overflow:auto"><table style="width:100%;font-size:12px"><thead><tr><th>No.</th><th>正解</th><th>ML Kit</th><th>日報AI</th><th>印字照合</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+x.rowNo+'</td><td>'+x.amountYen.toLocaleString('ja-JP')+'</td><td>'+(x.mlkitPrediction??'未判定')+'</td><td>'+(x.brainPrediction??'未判定')+'</td><td>'+escapeHtml(x.crossCheck||'未照合')+'</td></tr>').join('')+'</tbody></table></div>'+
 '<p class="muted">ML Kit単独は各行cropを直接OCR。日報専用AIは手書き裏面全体の文字位置から行を組み立て、印字明細との3枚照合も別に実行します。表面・印字明細の日付が一致しない場合は、日報AIの照合を確定しません。自動修正はしません。</p>';
 const b=el('dailyAccuracyExport');if(b)b.disabled=false;
}
function addPanel(){const host=el('appPage-reports');if(!host||el(PANEL))return;
 const p=root.document.createElement('section');p.className='panel';p.id=PANEL;
 p.innerHTML='<h2>日報OCR精度評価</h2><p class="muted">先に上の「端末内OCR評価（ML Kit）」で表面・印字明細・手書き裏面の3枚を読み取ってください。確定ラベル48行だけを採点し、取消1行・不明値は除外します。写真・文字・売上・正解ラベルは端末内だけで扱います。</p>'+
 '<label>① 個人Libraryから保存した確定ラベルJSON<input id="dailyAccuracyLabels" type="file" accept="application/json,.json" style="display:block;width:100%;margin-top:5px"></label><div id="dailyAccuracyPackStatus" class="muted">正解データを取り込んでください。</div>'+
 '<label>② 営業日<select id="dailyAccuracyDate" style="display:block;width:100%;padding:8px"><option value="2026-11-27">2026年11月27日</option><option value="2026-11-28">2026年11月28日</option></select></label>'+
 '<button id="dailyAccuracyRun" type="button" disabled>3枚を照合して端末内採点</button><div id="dailyAccuracyStatus" class="muted" role="status" aria-live="polite">3枚のML Kit読み取りと正解データの取り込みを待っています。</div>'+
 '<button id="dailyAccuracyExport" type="button" class="secondary" disabled>採点結果を端末へ保存</button><div id="dailyAccuracyResults" style="display:grid;gap:9px;margin-top:10px"></div>';
 host.appendChild(p);
 el('dailyAccuracyLabels').addEventListener('change',async e=>{const f=e.target.files&&e.target.files[0];if(!f)return;try{const pack=JSON.parse(await f.text()),v=validate(pack);if(!v.ok)throw Error(v.error);if(!savePack(pack))throw Error('端末内に保存できませんでした。');el('dailyAccuracyPackStatus').textContent='取り込み成功：確定48件、取消1件（採点対象外）。端末内だけに保存しました。';say('正解データを端末内に保存しました。');}catch(err){el('dailyAccuracyPackStatus').textContent='取り込み失敗：'+err.message;}ready();});
 el('dailyAccuracyDate').addEventListener('change',e=>{workDate=e.target.value;rows=[];brainSummary=null;showResults();ready();});
 el('dailyAccuracyRun').addEventListener('click',run);el('dailyAccuracyExport').addEventListener('click',exportLocal);
 const v=validate(getPack());if(v.ok)el('dailyAccuracyPackStatus').textContent='端末内に確定ラベル保存済み：48件。取消1件は除外。';ready();
}
function ready(){const b=el('dailyAccuracyRun'),v=validate(getPack()),api=root.TSUBAME_MLKIT_EVALUATION,results=api&&api.getResults?api.getResults():[],types=new Set(results.map(x=>x.documentType));if(b)b.disabled=busy||!v.ok||!['表面','印字明細','手書き裏面'].every(x=>types.has(x));}
function loadImage(file){return new Promise((resolve,reject)=>{const url=URL.createObjectURL(file),img=new Image();img.onload=()=>resolve({img,url});img.onerror=()=>{URL.revokeObjectURL(url);reject(Error('写真を開けません。'));};img.src=url;});}
function nativeRead(base64,rowNo){return new Promise((resolve,reject)=>{if(!root.AndroidJapaneseOcrBridge||typeof root.AndroidJapaneseOcrBridge.recognizeWithGeometry!=='function'){reject(Error('Android ML Kitブリッジを利用できません。'));return;}root.__nativeOcrCallbacks=root.__nativeOcrCallbacks||{};const id='accuracy-'+Date.now()+'-'+rowNo,timer=setTimeout(()=>{delete root.__nativeOcrCallbacks[id];reject(Error('No.'+rowNo+' の読み取りが時間切れです。'));},90000);root.__nativeOcrCallbacks[id]=(raw,error)=>{clearTimeout(timer);delete root.__nativeOcrCallbacks[id];if(error){reject(Error(String(error)));return;}try{resolve(JSON.parse(raw));}catch(e){reject(Error('ML Kit結果の形式が不正です。'));}};try{root.AndroidJapaneseOcrBridge.recognizeWithGeometry(base64,id)}catch(e){clearTimeout(timer);delete root.__nativeOcrCallbacks[id];reject(e);}});}
function fileData(file){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result||''));r.onerror=()=>reject(Error('写真を読み込めません。'));r.readAsDataURL(file);});}
function buildBrainContext(results){
 const front=results.find(x=>x.documentType==='表面'),printed=results.find(x=>x.documentType==='印字明細'),hand=results.find(x=>x.documentType==='手書き裏面');
 const frontDate=dateFromText(front.text),printedDate=dateFromText(printed.text);
 if(frontDate!==workDate||printedDate!==workDate)return {rows:[],summary:{status:'review',decision:'表面・印字明細の日付を確認できないか、選択した営業日と一致しません。',comparison:null},handRows:[]};
 let detail=null,handRows=[];
 try{if(typeof root.buildDetailRowsFromGeometry==='function')detail=root.buildDetailRowsFromGeometry([{data:printed,imageWidth:printed.imageWidth,imageHeight:printed.imageHeight,label:'ML Kit'}]);}catch(e){}
 try{if(typeof root.buildHandwrittenRowsFromGeometry==='function')handRows=root.buildHandwrittenRowsFromGeometry(hand,[{data:hand,imageWidth:hand.imageWidth,imageHeight:hand.imageHeight}])||[];}catch(e){}
 const brain=root.TSUBAME_DAILY_REPORT_BRAIN;
 if(!brain||!detail||!Array.isArray(detail.rows)||!handRows.length)return {rows:handRows,summary:{status:'review',decision:'3枚の日付は一致しましたが、印字明細または手書き行の抽出が不足しています。',comparison:null},handRows};
 let salesSummary={};
 try{if(typeof root.extractSalesSummary==='function')salesSummary=root.extractSalesSummary(front.text.split(/\r?\n/),front)||{};}catch(e){}
 const docs=[
  {type:'sales',date:frontDate,uncollectedRevenue:salesSummary.uncollectedRevenue??null,cashRevenue:salesSummary.cashRevenue??null,totalRevenue:salesSummary.totalRevenue??null,sales:salesSummary.sales??null},
  {type:'detail',date:printedDate,layout:detail.layout||'compact',rows:detail.rows},
  {type:'handwritten',date:workDate,handwrittenRows:handRows}
 ];
 let analysis;try{analysis=brain.analyze(docs)}catch(e){analysis={status:'review',decision:'日報専用AIの3枚照合でエラーが発生しました。',comparison:null,issues:[String(e)]};}
 return {rows:handRows,summary:analysis,handRows,detailRows:detail.rows};
}
async function run(){if(busy)return;const pack=getPack(),v=validate(pack);if(!v.ok){say('正解データを先に取り込んでください。');return;}
 const api=root.TSUBAME_MLKIT_EVALUATION,results=api&&api.getResults?api.getResults():[];
 const byType=new Map(results.map(x=>[x.documentType,x]));const front=byType.get('表面'),printed=byType.get('印字明細'),hand=byType.get('手書き裏面');
 if(!front||!printed||!hand){say('先に3枚すべてをML Kitで読み取ってください。');return;}
 const spec=pack.imageSpecs[workDate],targets=pack.entries.filter(x=>x.workDate===workDate&&x.status==='confirmed').sort((a,b)=>a.rowNo-b.rowNo);
 if(!spec||!targets.length){say('この営業日の確定ラベルがありません。');return;}
 if(hand.imageWidth!==spec.width||hand.imageHeight!==spec.height){say('手書き裏面の画像サイズが正解ラベル台帳と一致しません。原本写真を選び直してください。');return;}
 busy=true;ready();rows=[];let loaded;
 try{
  const brain=buildBrainContext(results);brainSummary=brain.summary;
  const crossMatches=new Map((brain.summary.comparison&&brain.summary.comparison.matches||[]).map(x=>[Number(x.rowNo),x]));
  const crossConflicts=new Map((brain.summary.comparison&&brain.summary.comparison.conflicts||[]).map(x=>[Number(x.rowNo),x]));
  loaded=await loadImage(hand.sourceFile);const img=loaded.img;
  if(img.naturalWidth!==spec.width||img.naturalHeight!==spec.height)throw Error('手書き裏面の原本サイズが違います。');
  for(let i=0;i<targets.length;i++){
   const x=targets[i],[x0,y0,x1,y1]=x.cropBoxXYXY.map(Math.round);
   if(x0<0||y0<0||x1>img.naturalWidth||y1>img.naturalHeight||x1<=x0||y1<=y0)throw Error('No.'+x.rowNo+' の切り抜き位置が写真の範囲外です。');
   say('ML Kit単独のNo.'+x.rowNo+' を採点中…（'+(i+1)+'/'+targets.length+'）');
   const c=root.document.createElement('canvas');c.width=x1-x0;c.height=y1-y0;c.getContext('2d').drawImage(img,x0,y0,x1-x0,y1-y0,0,0,c.width,c.height);
   const data=c.toDataURL('image/jpeg',.96),raw=data.slice(data.indexOf(',')+1);if(raw.length>12000000)throw Error('No.'+x.rowNo+' の画像データが上限超過です。');
   const ocr=await nativeRead(raw,x.rowNo),found=tokens(ocr.text||'');
   const handRow=brain.handRows.find(r=>Number(r.rowNo??r.lineNo)===x.rowNo);
   const brainPrediction=handRow?brainValue(handRow):null;
   const crossCheck=crossConflicts.has(x.rowNo)?'印字と矛盾':crossMatches.has(x.rowNo)?'印字と一致':'未照合';
   rows.push({workDate,rowNo:x.rowNo,amountYen:x.amountYen,status:x.status,mlkitText:String(ocr.text||''),mlkitPrediction:found.length===1?found[0]:null,brainPrediction:Number.isSafeInteger(brainPrediction)?brainPrediction:null,crossCheck});showResults();
  }
  say('完了：'+rows.length+'行。3枚照合の状態も表示しました。写真・OCR文字は端末外へ送っていません。');
 }catch(e){say('採点停止：'+(e.message||e));}finally{if(loaded)URL.revokeObjectURL(loaded.url);busy=false;ready();}
}
function exportLocal(){if(!rows.length)return;const payload={tool:'Tsubame local daily-report accuracy evaluation',createdAt:new Date().toISOString(),workDate,privacy:'Local device only. No image bytes. Do not share externally.',mlkit:score(rows,'mlkitPrediction'),dailyBrain:score(rows,'brainPrediction'),threeDocumentAnalysis:brainSummary,rows};const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=root.document.createElement('a');a.href=url;a.download='tsubame-daily-accuracy-'+workDate+'.json';root.document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);say('採点結果を端末のダウンロードへ保存しました。外部送信していません。');}
function init(){if(!el('appPage-reports')||!el('localMlKitEvaluationPanel')){setTimeout(init,250);return;}addPanel();const date=el('dailyAccuracyDate');if(date)workDate=date.value;ready();}
if(root.document){root.addEventListener('tsubame:mlkit-results-changed',ready);if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',init,{once:true});else init();}
root.TSUBAME_DAILY_REPORT_ACCURACY=Object.freeze({validate,tokens,score,brainValue,storageKey:KEY,dateFromText});
})(typeof window!=='undefined'?window:globalThis);
