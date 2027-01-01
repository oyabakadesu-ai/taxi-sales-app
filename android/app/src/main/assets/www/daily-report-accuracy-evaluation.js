(function(root){
'use strict';
const KEY='tsubameDailyReportAccuracyGroundTruthV1',PANEL='dailyReportAccuracyPanel';
let busy=false,runStatus='not_run',lastRunError='',rows=[],workDate='2026-11-27',brainSummary=null;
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
function readTextFile(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||'').replace(/^\uFEFF/,''));reader.onerror=()=>reject(Error('JSONファイルを読み込めません。'));reader.readAsText(file,'UTF-8');});}
const HISTORY_KEY=KEY+'ByDate';
function getHistory(storage){try{return JSON.parse((storage||root.localStorage).getItem(HISTORY_KEY)||'{}')}catch(e){return {};}}
function readHistory(storage,date){const item=getHistory(storage)[date];return item&&Array.isArray(item.rows)?{rows:item.rows.map(x=>({...x})),brainSummary:item.brainSummary||null}: {rows:[],brainSummary:null};}
function writeHistory(storage,date,list,summary){if(!Array.isArray(list)||!list.length)return false;const target=storage||root.localStorage,history=getHistory(target);history[date]={rows:list.map(x=>({...x})),brainSummary:summary||null,savedAt:'local'};try{target.setItem(HISTORY_KEY,JSON.stringify(history));return true}catch(e){return false;}}
function saveHistory(){return writeHistory(root.localStorage,workDate,rows,brainSummary);}
function restoreHistory(date){const saved=readHistory(root.localStorage,date);rows=saved.rows;brainSummary=saved.brainSummary;}
function combinedScore(key,historyOverride,currentDate,currentRows){const history=historyOverride||getHistory(),date=currentDate||workDate,current=Array.isArray(currentRows)?currentRows:rows,all=[];['2026-11-27','2026-11-28'].forEach(d=>{const list=d===date?current:(history[d]?.rows||[]);list.forEach(x=>all.push({...x,workDate:x.workDate||d}));});const active=all.filter(x=>x.status==='confirmed'),expected=new Set();for(let n=1;n<=24;n++)expected.add('2026-11-27#'+n);for(let n=1;n<=25;n++)expected.add('2026-11-28#'+n);const expectedCancel='2026-11-28#20',counts=new Map(),statusById=new Map();all.forEach(x=>{const id=x.workDate+'#'+x.rowNo;counts.set(id,(counts.get(id)||0)+1);if(!statusById.has(id))statusById.set(id,[]);statusById.get(id).push(x.status);});const duplicates=[...counts.values()].reduce((n,c)=>n+(c>1?c-1:0),0),missing=[...expected].filter(id=>{const statuses=statusById.get(id)||[];return statuses.length===0||(id===expectedCancel?statuses.length!==1||statuses[0]!=='cancelled':statuses.length!==1||statuses[0]!=='confirmed');}),unexpected=[...statusById.keys()].filter(id=>!expected.has(id)),actual=new Set(active.map(x=>x.workDate+'#'+x.rowNo)),cancelledRows=all.filter(x=>x.status==='cancelled').length,scored=score(active,key),complete=duplicates===0&&missing.length===0&&unexpected.length===0&&actual.size===48&&cancelledRows===1;return {...scored,totalExpected:48,uniqueRows:actual.size,duplicateRows:duplicates,missingRows:missing.length,unexpectedRows:unexpected.length,cancelledRows,pass:complete&&scored.decided>=44&&scored.correct>=44&&scored.wrong===0&&scored.decided+scored.unresolved===48};}

function rowsForDate(entries,date){return (Array.isArray(entries)?entries:[]).filter(x=>x&&x.workDate===date&&['confirmed','cancelled'].includes(x.status)).map(x=>({...x,mlkitPrediction:null,brainPrediction:null,mlkitText:'',crossCheck:x.status==='cancelled'?'取消・採点対象外':'未照合'}));}
function savePack(p){try{root.localStorage.setItem(KEY,JSON.stringify(p));return true}catch(e){return false;}}
function brainValue(row){const b=root.TSUBAME_DAILY_REPORT_BRAIN;return b&&typeof b.handwrittenAmount==='function'?b.handwrittenAmount(row):null;}
function score(list,key){const eligible=list.filter(x=>x.status==='confirmed'),done=eligible.filter(x=>Number.isSafeInteger(x[key])),correct=done.filter(x=>x[key]===x.amountYen).length;return {eligible:eligible.length,decided:done.length,correct,wrong:done.length-correct,unresolved:eligible.length-done.length,accuracy:done.length?correct/done.length:null,coverage:eligible.length?done.length/eligible.length:0};}
function displayAmount(row){if(!row||row.status==='cancelled')return '取消';return Number.isSafeInteger(row.amountYen)?row.amountYen.toLocaleString('ja-JP'):'未確定';}
function say(t){const x=el('dailyAccuracyStatus');if(x)x.textContent=t;}
function setRunStatus(status,message){runStatus=status;lastRunError=status==='error'?String(message||''):'';const x=el('dailyAccuracyStatus');if(x){x.dataset.runStatus=status;x.textContent=(status==='not_run'?'未実行：':status==='running'?'実行中：':status==='complete'?'完了：':'エラー：')+String(message||'');}}
function historyStatus(history){const h=history||getHistory(),dates=['2026-11-27','2026-11-28'];const completed=dates.filter(d=>Array.isArray(h[d]?.rows)&&h[d].rows.some(x=>x&&x.workDate===d&&['confirmed','cancelled'].includes(x.status)));return {completedDates:completed,missingDates:dates.filter(d=>!completed.includes(d)),complete:completed.length===2};}
function showResults(){const host=el('dailyAccuracyResults');if(!host)return;if(!rows.length){const progress=historyStatus();if(!progress.completedDates.length){host.innerHTML='<section class="panel"><b>採点結果はまだありません</b><p>確定ラベル48件は端末内に保存済みです。まだ行別採点結果が保存されていないため、0/48を誤読や未判定として数えていません。対象日の写真3枚を読み取り、営業日を選んで「3枚を照合して端末内採点」を実行してください。11月27日・28日はそれぞれ別の日の3枚で採点します。</p></section>';return;}const ml=combinedScore('mlkitPrediction'),ai=combinedScore('brainPrediction');host.innerHTML='<section class="panel"><b>2営業日・48件の総合判定</b><p>採点済み：'+progress.completedDates.map(d=>d==='2026-11-27'?'11月27日':'11月28日').join('・')+'<br>未実行：'+progress.missingDates.map(d=>d==='2026-11-27'?'11月27日':'11月28日').join('・')+'<br>ML Kit：'+ml.correct+'/48 正解 ／ 誤読 '+ml.wrong+' ／ 未判定 '+ml.unresolved+'<br>日報専用AI：'+ai.correct+'/48 正解 ／ 誤読 '+ai.wrong+' ／ 未判定 '+ai.unresolved+'<br>一意行 '+Math.max(ml.uniqueRows,ai.uniqueRows)+'/48 ／ 重複 '+Math.max(ml.duplicateRows,ai.duplicateRows)+'</p></section>';return;}
 const card=(title,s)=>'<section class="panel"><b>'+title+'</b><p>正解 '+s.correct+'/'+s.decided+' ／ 誤読 '+s.wrong+' ／ 未判定 '+s.unresolved+'<br>正解率 '+(s.accuracy===null?'—':(s.accuracy*100).toFixed(1)+'%')+' ／ 判定率 '+(s.coverage*100).toFixed(1)+'%</p></section>';
 const state=brainSummary?'<section class="panel"><b>3枚照合の判定</b><p>'+escapeHtml(brainSummary.status)+'：'+escapeHtml(brainSummary.decision||'')+'<br>印字明細と手書きの一致 '+Number(brainSummary.comparison&&brainSummary.comparison.matched||0)+' / '+Number(brainSummary.comparison&&brainSummary.comparison.compared||0)+' 行<br>矛盾 '+Number(brainSummary.comparison&&brainSummary.comparison.conflicts&&brainSummary.comparison.conflicts.length||0)+' 行 ／ 未確認 '+Number(brainSummary.comparison&&brainSummary.comparison.pending&&brainSummary.comparison.pending.length||0)+' 行</p></section>':'';
 host.innerHTML=card('ML Kit単独（行ごとの切り抜きOCR）',score(rows,'mlkitPrediction'))+card('日報専用AI（手書き行の抽出・候補整理）',score(rows,'brainPrediction'))+state+
 '<div style="overflow:auto"><table style="width:100%;font-size:12px"><thead><tr><th>No.</th><th>正解</th><th>ML Kit</th><th>日報AI</th><th>印字照合</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+x.rowNo+'</td><td>'+displayAmount(x)+'</td><td>'+(x.mlkitPrediction??'未判定')+'</td><td>'+(x.brainPrediction??'未判定')+'</td><td>'+escapeHtml(x.crossCheck||'未照合')+'</td></tr>').join('')+'</tbody></table></div>'+
 '<p class="muted">ML Kit単独は各行cropを直接OCR。日報専用AIは手書き裏面全体の文字位置から行を組み立て、印字明細と行ごとに照合します。表面は営業日一致の確認に使います。表面・印字明細の日付が一致しない場合は、日報AIの照合を確定しません。自動修正はしません。</p>';
 const overallMl=combinedScore('mlkitPrediction'),overallBrain=combinedScore('brainPrediction');
 const combined='<section class="panel"><b>2営業日・48件の総合判定</b><p>ML Kit：'+overallMl.correct+'/48 正解 ／ 誤読 '+overallMl.wrong+' ／ 未判定 '+overallMl.unresolved+'<br>日報専用AI：'+overallBrain.correct+'/48 正解 ／ 誤読 '+overallBrain.wrong+' ／ 未判定 '+overallBrain.unresolved+'<br>一意行 '+Math.max(overallMl.uniqueRows,overallBrain.uniqueRows)+'/48 ／ 重複 '+Math.max(overallMl.duplicateRows,overallBrain.duplicateRows)+'<br>合格条件：44/48以上・誤読ゼロ・48行一意</p><p>ML Kit '+(overallMl.pass?'条件達成':'未達または未測定')+' ／ 日報専用AI '+(overallBrain.pass?'条件達成':'未達または未測定')+'</p></section>';
 host.innerHTML=combined+host.innerHTML;
 const b=el('dailyAccuracyExport');if(b)b.disabled=false;
}
function addPanel(){const host=el('appPage-reports');if(!host||el(PANEL))return;
 const p=root.document.createElement('section');p.className='panel';p.id=PANEL;
 p.innerHTML='<h2>日報OCR精度評価</h2><p class="muted">日報画面の「3枚まとめて選択」で読み取った同じ写真を使います。評価用に写真を選び直す必要はありません。確定ラベル48行だけを採点し、取消1行・不明値は除外します。写真・文字・売上・正解ラベルは端末内だけで扱います。</p>'+
 '<label>① 個人Libraryから保存した確定ラベルJSON<input id="dailyAccuracyLabels" type="file" accept="application/json,.json" style="display:block;width:100%;margin-top:5px"></label><div id="dailyAccuracyPackStatus" class="muted">正解データを取り込んでください。</div>'+
 '<label>② 営業日<select id="dailyAccuracyDate" style="display:block;width:100%;padding:8px"><option value="2026-11-27">2026年11月27日</option><option value="2026-11-28">2026年11月28日</option></select></label>'+
 '<button id="dailyAccuracyRun" type="button" disabled>3枚を照合して端末内採点</button><div id="dailyAccuracyStatus" class="muted" role="status" aria-live="polite">3枚のML Kit読み取りと正解データの取り込みを待っています。</div>'+
 '<button id="dailyAccuracyExport" type="button" class="secondary" disabled>採点結果を端末へ保存</button><div id="dailyAccuracyResults" style="display:grid;gap:9px;margin-top:10px"></div>';
 host.appendChild(p);
 el('dailyAccuracyLabels').addEventListener('change',async e=>{const f=e.target.files&&e.target.files[0];if(!f)return;try{const text=await readTextFile(f),pack=JSON.parse(text),v=validate(pack);if(!v.ok){const shape='（選択ファイル：'+String(f.name||'名称不明')+'、format：'+String(pack&&pack.format||'なし')+'、schemaVersion：'+String(pack&&pack.schemaVersion||'なし')+'、entries：'+(Array.isArray(pack&&pack.entries)?pack.entries.length:'なし')+'）';throw Error(v.error+shape);}if(!savePack(pack))throw Error('端末内に保存できませんでした。');el('dailyAccuracyPackStatus').textContent='取り込み成功：確定48件、取消1件（採点対象外）。端末内だけに保存しました。';say('正解データを端末内に保存しました。');}catch(err){el('dailyAccuracyPackStatus').textContent='取り込み失敗：'+err.message;}ready();});
 el('dailyAccuracyDate').addEventListener('change',e=>{saveHistory();workDate=e.target.value;restoreHistory(workDate);showResults();ready();});
 el('dailyAccuracyRun').addEventListener('click',run);el('dailyAccuracyExport').addEventListener('click',exportLocal);
 const v=validate(getPack());if(v.ok)el('dailyAccuracyPackStatus').textContent='端末内に確定ラベル保存済み：48件。取消1件は除外。';ready();
}
function ready(){const b=el('dailyAccuracyRun'),v=validate(getPack()),api=root.TSUBAME_MLKIT_EVALUATION,results=api&&api.getResults?api.getResults():[],types=new Set(results.map(x=>x.documentType)),hasThree=['表面','印字明細','手書き裏面'].every(x=>types.has(x));if(b)b.disabled=busy||!v.ok||!hasThree;if(!busy&&runStatus==='not_run'){if(!v.ok)say('採点待ち：確定ラベルJSONを取り込んでください。');else if(!hasThree)say('採点待ち：日報の3枚読み取り結果がそろっていません。表面・印字明細・手書き裏面を読み取ってください。');else say('採点準備完了：対象日の写真3枚と営業日を確認して採点を実行できます。');}}
function loadImage(file){return new Promise((resolve,reject)=>{const url=URL.createObjectURL(file),img=new Image();img.onload=()=>resolve({img,url});img.onerror=()=>{URL.revokeObjectURL(url);reject(Error('写真を開けません。'));};img.src=url;});}
function nativeRead(base64,rowNo){return new Promise((resolve,reject)=>{if(!root.AndroidJapaneseOcrBridge||typeof root.AndroidJapaneseOcrBridge.recognizeWithGeometry!=='function'){reject(Error('Android ML Kitブリッジを利用できません。'));return;}root.__nativeOcrCallbacks=root.__nativeOcrCallbacks||{};const id='accuracy-'+Date.now()+'-'+rowNo,timer=setTimeout(()=>{delete root.__nativeOcrCallbacks[id];reject(Error('No.'+rowNo+' の読み取りが時間切れです。'));},90000);root.__nativeOcrCallbacks[id]=(raw,error)=>{clearTimeout(timer);delete root.__nativeOcrCallbacks[id];if(error){reject(Error(String(error)));return;}try{resolve(JSON.parse(raw));}catch(e){reject(Error('ML Kit結果の形式が不正です。'));}};try{root.AndroidJapaneseOcrBridge.recognizeWithGeometry(base64,id)}catch(e){clearTimeout(timer);delete root.__nativeOcrCallbacks[id];reject(e);}});}
function fileData(file){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result||''));r.onerror=()=>reject(Error('写真を読み込めません。'));r.readAsDataURL(file);});}
function buildBrainContext(){
 const docs=Array.isArray(root.reportBatchParsedDocuments)?root.reportBatchParsedDocuments:[];
 const front=docs.find(x=>x&&x.type==='sales'),printed=docs.find(x=>x&&x.type==='detail'),hand=docs.find(x=>x&&x.type==='handwritten');
 if(!front||!printed||!hand)return {rows:[],summary:{status:'review',decision:'日報の3枚まとめ読み取り結果がそろっていません。',comparison:null},handRows:[],detailRows:[]};
 const frontDate=String(front.date||''),printedDate=String(printed.date||'');
 if(frontDate!==workDate||printedDate!==workDate)return {rows:[],summary:{status:'review',decision:'表面・印字明細の日付が選択した営業日と一致しません。',comparison:null},handRows:hand.handwrittenRows||[],detailRows:printed.rows||[]};
 const brain=root.TSUBAME_DAILY_REPORT_BRAIN;
 if(!brain||typeof brain.analyze!=='function')return {rows:[],summary:{status:'review',decision:'日報専用AIを読み込めません。',comparison:null},handRows:hand.handwrittenRows||[],detailRows:printed.rows||[]};
 let analysis;
 try{analysis=brain.analyze(docs)}catch(error){analysis={status:'review',decision:'日報専用AIの照合でエラーが発生しました。',comparison:null,issues:[String(error)]};}
 return {rows:Array.isArray(analysis.structuredRows)?analysis.structuredRows:[],summary:analysis,handRows:hand.handwrittenRows||[],detailRows:printed.rows||[]};
}

async function run(){if(busy)return;const pack=getPack(),v=validate(pack);if(!v.ok){setRunStatus('error','正解データを先に取り込んでください。');return;}
 const api=root.TSUBAME_MLKIT_EVALUATION,results=api&&api.getResults?api.getResults():[];
 const byType=new Map(results.map(x=>[x.documentType,x]));const front=byType.get('表面'),printed=byType.get('印字明細'),hand=byType.get('手書き裏面');
 if(!front||!printed||!hand){setRunStatus('not_run','先に日報の「3枚まとめて選択・読み取り」を完了してください。');return;}
 const spec=pack.imageSpecs[workDate],dateEntries=rowsForDate(pack.entries,workDate),targets=dateEntries.filter(x=>x.status==='confirmed').sort((a,b)=>a.rowNo-b.rowNo);
 if(!spec||!targets.length){setRunStatus('not_run','この営業日の確定ラベルがありません。');return;}
 busy=true;ready();setRunStatus('running','ML Kit単独評価を開始します。日報専用AIの照合結果は別欄で集計します。');rows=dateEntries.filter(x=>x.status==='cancelled');let loaded;
 try{
  const brain=buildBrainContext();brainSummary=brain.summary;
  const crossMatches=new Map((brain.summary.comparison&&brain.summary.comparison.matches||[]).map(x=>[Number(x.rowNo),x]));
  const crossConflicts=new Map((brain.summary.comparison&&brain.summary.comparison.conflicts||[]).map(x=>[Number(x.rowNo),x]));
  loaded=await loadImage(hand.sourceFile);const img=loaded.img;
  if(img.naturalWidth!==spec.width||img.naturalHeight!==spec.height)throw Error('手書き裏面の原本サイズが違います。');
  for(let i=0;i<targets.length;i++){
   const x=targets[i],[x0,y0,x1,y1]=x.cropBoxXYXY.map(Math.round);
   if(x0<0||y0<0||x1>img.naturalWidth||y1>img.naturalHeight||x1<=x0||y1<=y0)throw Error('No.'+x.rowNo+' の切り抜き位置が写真の範囲外です。');
   say('ML Kit単独のNo.'+x.rowNo+' を採点中…（'+(i+1)+'/'+targets.length+'）');
   const scale=3,c=root.document.createElement('canvas');c.width=(x1-x0)*scale;c.height=(y1-y0)*scale;const ctx=c.getContext('2d');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(img,x0,y0,x1-x0,y1-y0,0,0,c.width,c.height);
   const data=c.toDataURL('image/jpeg',.96),raw=data.slice(data.indexOf(',')+1);if(raw.length>12000000)throw Error('No.'+x.rowNo+' の画像データが上限超過です。');
   const ocr=await nativeRead(raw,x.rowNo),found=tokens(ocr.text||'');
   const brainRow=brain.rows.find(r=>Number(r.rowNo)===x.rowNo);
   const brainPrediction=brainRow&&Number.isSafeInteger(brainRow.handwrittenAmountYen)?brainRow.handwrittenAmountYen:null;
   const crossCheck=crossConflicts.has(x.rowNo)?'印字と矛盾':crossMatches.has(x.rowNo)?'印字と一致':'未照合';
   rows.push({workDate,rowNo:x.rowNo,amountYen:x.amountYen,status:x.status,mlkitText:String(ocr.text||''),mlkitPrediction:found.length===1?found[0]:null,brainPrediction:Number.isSafeInteger(brainPrediction)?brainPrediction:null,crossCheck});showResults();
  }
  saveHistory();showResults();const aiNotice=brainSummary&&brainSummary.status==='review'?' 日報専用AIは未照合：'+String(brainSummary.decision||'確認条件を満たしていません。'):' 日報専用AIの結果はML Kitと分けて表示しています。';setRunStatus('complete','ML Kit単独評価 '+rows.filter(x=>Number.isSafeInteger(x.mlkitPrediction)).length+'/48件を判定。'+aiNotice+' 端末内保存済み。');
 }catch(e){setRunStatus('error','採点停止：'+(e.message||e));}finally{if(loaded)URL.revokeObjectURL(loaded.url);busy=false;ready();}
}
function exportLocal(){if(!rows.length)return;saveHistory();const history=getHistory(),byDate={'2026-11-27':history['2026-11-27']?.rows||[],'2026-11-28':history['2026-11-28']?.rows||[]};byDate[workDate]=rows.map(x=>({...x}));const allRows=Object.values(byDate).flat();const payload={tool:'Tsubame local daily-report accuracy evaluation',createdAt:new Date().toISOString(),workDate,privacy:'Local device only. No image bytes. Do not share externally.',combined:{mlkit:combinedScore('mlkitPrediction'),dailyBrain:combinedScore('brainPrediction')},byDate,rows:allRows};const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=root.document.createElement('a');a.href=url;a.download='tsubame-daily-accuracy-'+workDate+'.json';root.document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);say('採点結果を端末のダウンロードへ保存しました。外部送信していません。');}
function init(){if(!el('appPage-reports')){setTimeout(init,250);return;}addPanel();const date=el('dailyAccuracyDate');if(date){workDate=date.value;restoreHistory(workDate);}showResults();ready();}
if(root.document){root.addEventListener('tsubame:mlkit-results-changed',ready);if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',init,{once:true});else init();}
root.TSUBAME_DAILY_REPORT_ACCURACY=Object.freeze({validate,tokens,score,brainValue,buildBrainContext,storageKey:KEY,historyKey:HISTORY_KEY,dateFromText,readHistory,writeHistory,rowsForDate,historyStatus,combinedScore,displayAmount,getResults:()=>({rows:rows.map(x=>({...x})),brainSummary})});
})(typeof window!=='undefined'?window:globalThis);
