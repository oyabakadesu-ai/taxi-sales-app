(function(root){
'use strict';
const KEY='tsubameDailyReportAccuracyGroundTruthV1',PANEL='dailyReportAccuracyPanel';
let busy=false,rows=[],workDate='2026-11-27',imageFile=null;
const el=id=>root.document&&root.document.getElementById(id);
function tokens(text){const a=String(text||'').normalize('NFKC').match(/[0-9][0-9,，]*/g)||[];return [...new Set(a.map(x=>Number(x.replace(/[，,]/g,''))).filter(n=>Number.isSafeInteger(n)&&n>=100&&n<=99999))];}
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
 const rows27=byDate['2026-11-27'],rows28=byDate['2026-11-28'];
 if(rows27.size!==24||rows28.size!==25||Array.from({length:24},(_,i)=>i+1).some(n=>rows27.get(n)?.status!=='confirmed')||Array.from({length:25},(_,i)=>i+1).some(n=>!rows28.has(n))||rows28.get(20)?.status!=='cancelled'||Array.from({length:24},(_,i)=>i+1).some(n=>n!==20&&rows28.get(n)?.status!=='confirmed'))return {ok:false,error:'営業日ごとの行数または取消行の位置が正解台帳と一致しません。'};
 return confirmed===48&&cancelled===1?{ok:true,confirmed,cancelled}:{ok:false,error:'確定48件・取消1件のデータではありません。'};
}
function getPack(){try{return JSON.parse(root.localStorage.getItem(KEY)||'null')}catch(e){return null;}}
function savePack(p){try{root.localStorage.setItem(KEY,JSON.stringify(p));return true}catch(e){return false;}}
function brainValue(text,values){const b=root.TSUBAME_DAILY_REPORT_BRAIN;return b&&typeof b.handwrittenAmount==='function'?b.handwrittenAmount({amountText:text,amountCandidates:values.map(String),amounts:values.map(String)}):null;}
function score(list,key){const eligible=list.filter(x=>x.status==='confirmed'),done=eligible.filter(x=>Number.isSafeInteger(x[key])),correct=done.filter(x=>x[key]===x.amountYen).length;return {eligible:eligible.length,decided:done.length,correct,wrong:done.length-correct,unresolved:eligible.length-done.length,accuracy:done.length?correct/done.length:null,coverage:eligible.length?done.length/eligible.length:0};}
function say(t){const x=el('dailyAccuracyStatus');if(x)x.textContent=t;}
function showResults(){const host=el('dailyAccuracyResults');if(!host)return;if(!rows.length){host.innerHTML='';return;}
 const card=(title,s)=>'<section class="panel"><b>'+title+'</b><p>正解 '+s.correct+'/'+s.decided+' ／ 誤読 '+s.wrong+' ／ 未判定 '+s.unresolved+'<br>正解率 '+(s.accuracy===null?'—':(s.accuracy*100).toFixed(1)+'%')+' ／ 判定率 '+(s.coverage*100).toFixed(1)+'%</p></section>';
 host.innerHTML=card('ML Kit単独（OCR文字から直接抽出）',score(rows,'mlkitPrediction'))+card('日報専用AI（数字候補の整理・曖昧値保留）',score(rows,'brainPrediction'))+
 '<div style="overflow:auto"><table style="width:100%;font-size:12px"><thead><tr><th>No.</th><th>正解</th><th>ML Kit</th><th>日報AI</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+x.rowNo+'</td><td>'+x.amountYen.toLocaleString('ja-JP')+'</td><td>'+(x.mlkitPrediction??'未判定')+'</td><td>'+(x.brainPrediction??'未判定')+'</td></tr>').join('')+'</tbody></table></div>'+
 '<p class="muted">ML Kit単独は各行cropのOCR文字を直接判定。日報専用AIは文字位置から行を組み直し、既存の金額候補整理で判定します。3枚間の売上照合とは別の数字読み取り評価です。自動修正はしません。</p>';
 const b=el('dailyAccuracyExport');if(b)b.disabled=false;
}
function addPanel(){const host=el('localMlKitEvaluationPanel');if(!host||el(PANEL))return;
 const p=root.document.createElement('section');p.className='panel';p.id=PANEL;
 p.innerHTML='<h3>日報専用AI・数字読み取り精度の比較</h3><p class="muted">確定ラベル48行だけを採点。取消・不明行は除外。正解データは端末内に保存し、写真・OCR文字・売上情報・正解ラベルを外部送信しません。</p>'+
 '<label>① 個人Libraryから保存した確定ラベルJSON<input id="dailyAccuracyLabels" type="file" accept="application/json,.json" style="display:block;width:100%;margin-top:5px"></label><div id="dailyAccuracyPackStatus" class="muted">正解データを取り込んでください。</div>'+
 '<label>② 営業日<select id="dailyAccuracyDate" style="display:block;width:100%;padding:8px"><option value="2026-11-27">2026年11月27日</option><option value="2026-11-28">2026年11月28日</option></select></label>'+
 '<label>③ 手書き裏面の写真<input id="dailyAccuracyImage" type="file" accept="image/*" style="display:block;width:100%;margin-top:5px"></label>'+
 '<button id="dailyAccuracyRun" type="button" disabled>端末内で行ごとに読み取り・採点</button><div id="dailyAccuracyStatus" class="muted" role="status" aria-live="polite">正解データと写真を選択してください。</div>'+
 '<button id="dailyAccuracyExport" type="button" class="secondary" disabled>採点結果を端末へ保存</button><div id="dailyAccuracyResults" style="display:grid;gap:9px;margin-top:10px"></div>';
 host.appendChild(p);
 el('dailyAccuracyLabels').addEventListener('change',async e=>{const f=e.target.files&&e.target.files[0];if(!f)return;try{const pack=JSON.parse(await f.text()),v=validate(pack);if(!v.ok)throw Error(v.error);if(!savePack(pack))throw Error('端末内に保存できませんでした。');el('dailyAccuracyPackStatus').textContent='取り込み成功：確定48件、取消1件（採点対象外）。端末内だけに保存しました。';say('正解データを保存しました。');}catch(err){el('dailyAccuracyPackStatus').textContent='取り込み失敗：'+err.message;}ready();});
 el('dailyAccuracyDate').addEventListener('change',e=>{workDate=e.target.value;rows=[];showResults();ready();});
 el('dailyAccuracyImage').addEventListener('change',e=>{imageFile=e.target.files&&e.target.files[0]||null;ready();});
 el('dailyAccuracyRun').addEventListener('click',run);el('dailyAccuracyExport').addEventListener('click',exportLocal);
 const v=validate(getPack());if(v.ok)el('dailyAccuracyPackStatus').textContent='端末内に確定ラベル保存済み：48件。取消1件は除外。';ready();
}
function ready(){const b=el('dailyAccuracyRun'),v=validate(getPack());if(b)b.disabled=busy||!v.ok||!imageFile;}
function loadImage(file){return new Promise((resolve,reject)=>{const url=URL.createObjectURL(file),img=new Image();img.onload=()=>resolve({img,url});img.onerror=()=>{URL.revokeObjectURL(url);reject(Error('写真を開けません。'));};img.src=url;});}
function nativeRead(base64,rowNo){return new Promise((resolve,reject)=>{if(!root.AndroidJapaneseOcrBridge||typeof root.AndroidJapaneseOcrBridge.recognizeWithGeometry!=='function'){reject(Error('Android ML Kitブリッジを利用できません。'));return;}root.__nativeOcrCallbacks=root.__nativeOcrCallbacks||{};const id='accuracy-'+Date.now()+'-'+rowNo,timer=setTimeout(()=>{delete root.__nativeOcrCallbacks[id];reject(Error('No.'+rowNo+' の読み取りが時間切れです。'));},90000);root.__nativeOcrCallbacks[id]=(raw,error)=>{clearTimeout(timer);delete root.__nativeOcrCallbacks[id];if(error){reject(Error(String(error)));return;}try{resolve(JSON.parse(raw));}catch(e){reject(Error('ML Kit結果の形式が不正です。'));}};try{root.AndroidJapaneseOcrBridge.recognizeWithGeometry(base64,id)}catch(e){clearTimeout(timer);delete root.__nativeOcrCallbacks[id];reject(e);}});}
async function run(){if(busy)return;const pack=getPack(),v=validate(pack);if(!v.ok){say('正解データを先に取り込んでください。');return;}
 const targets=pack.entries.filter(x=>x.workDate===workDate&&x.status==='confirmed').sort((a,b)=>a.rowNo-b.rowNo);if(!targets.length){say('この日の確定ラベルがありません。');return;}
 busy=true;ready();rows=[];let loaded;const brainWords=[];
 try{say('写真を端末内で開いています…');loaded=await loadImage(imageFile);const img=loaded.img;const spec=pack.imageSpecs[workDate];if(img.naturalWidth!==spec.width||img.naturalHeight!==spec.height)throw Error('選んだ写真のサイズがこの営業日の原本と違います。'+spec.filename+'（'+spec.width+'×'+spec.height+'px）を選んでください。');
  for(let i=0;i<targets.length;i++){const x=targets[i],[x0,y0,x1,y1]=x.cropBoxXYXY.map(Math.round);if(x0<0||y0<0||x1>img.naturalWidth||y1>img.naturalHeight||x1<=x0||y1<=y0)throw Error('No.'+x.rowNo+' の切り抜き位置が写真の範囲外です。日付と写真を確認してください。');
   say('No.'+x.rowNo+' を読み取り中…（'+(i+1)+'/'+targets.length+'）');const c=root.document.createElement('canvas');c.width=x1-x0;c.height=y1-y0;c.getContext('2d').drawImage(img,x0,y0,x1-x0,y1-y0,0,0,c.width,c.height);const data=c.toDataURL('image/jpeg',.96),raw=data.slice(data.indexOf(',')+1);if(raw.length>12000000)throw Error('No.'+x.rowNo+' の画像データが上限超過です。');
   const result=await nativeRead(raw,x.rowNo),text=String(result.text||''),found=tokens(text);
   (Array.isArray(result.words)?result.words:[]).forEach(w=>{if(!w||!w.bbox)return;brainWords.push({...w,bbox:{x0:Number(w.bbox.x0)+x0,x1:Number(w.bbox.x1)+x0,y0:Number(w.bbox.y0)+y0,y1:Number(w.bbox.y1)+y0}});});
   rows.push({workDate,rowNo:x.rowNo,amountYen:x.amountYen,status:x.status,mlkitText:text,mlkitPrediction:found.length===1?found[0]:null,brainPrediction:null});showResults();
  }
  say('日報専用AIの行位置・金額候補を整理しています…');
  const parser=root.buildHandwrittenRowsFromGeometry,geometry={words:brainWords};
  const parsed=typeof parser==='function'?parser(geometry,[{data:geometry,imageWidth:img.naturalWidth,imageHeight:img.naturalHeight}]):[];
  const byRow=new Map((Array.isArray(parsed)?parsed:[]).map(x=>[Number(x.rowNo??x.lineNo),x]));
  rows.forEach(row=>{const candidate=byRow.get(row.rowNo);const value=candidate?brainValue(candidate.amountText,candidate.amountCandidates||candidate.amounts||[]):null;row.brainPrediction=Number.isSafeInteger(value)?value:null;});
  showResults();say('完了：'+rows.length+'行を端末内で採点しました。画像は保存していません。');
 }catch(e){say('採点停止：'+(e.message||e));}finally{if(loaded)URL.revokeObjectURL(loaded.url);busy=false;ready();}
}
function exportLocal(){if(!rows.length)return;const payload={tool:'Tsubame local daily-report accuracy evaluation',createdAt:new Date().toISOString(),workDate,privacy:'Local device only. No image bytes. Do not share externally.',mlkit:score(rows,'mlkitPrediction'),dailyBrain:score(rows,'brainPrediction'),rows};const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=root.document.createElement('a');a.href=url;a.download='tsubame-daily-accuracy-'+workDate+'.json';root.document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);say('採点結果を端末のダウンロードへ保存しました。外部送信していません。');}
function init(){if(!el('localMlKitEvaluationPanel')||!el('appPage-settings')){setTimeout(init,250);return;}addPanel();}
if(root.document){if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',init,{once:true});else init();}
root.TSUBAME_DAILY_REPORT_ACCURACY=Object.freeze({validate,tokens,score,brainValue,storageKey:KEY});
})(typeof window!=='undefined'?window:globalThis);
