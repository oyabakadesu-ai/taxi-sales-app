'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const htmlPath = process.env.TSUBAME_HTML || path.join(__dirname, '../android/app/src/main/assets/www/index.html');
const mapPath = process.env.TSUBAME_MAP || path.join(__dirname, '../android/app/src/main/assets/www/ocr-coordinate-map.js');
const html = fs.readFileSync(htmlPath, 'utf8');
const versionManifest = JSON.parse(fs.readFileSync(path.join(path.dirname(htmlPath), 'version.json'), 'utf8'));
assert.equal(versionManifest.htmlSha256, crypto.createHash('sha256').update(fs.readFileSync(htmlPath)).digest('hex'), 'bundled HTML integrity hash must match the restored OCR changes');
const mapJson = JSON.parse(fs.readFileSync(path.join(path.dirname(mapPath), 'ocr-coordinate-map.v1.json'), 'utf8'));

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `missing function ${name}`);
  let brace = source.indexOf('{', start), depth = 0, quote = null, escaped = false;
  for (let i = brace; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`unterminated function ${name}`);
}

const normalize = extractFunction(html, 'normalizeOcrDigits');
const dateResolver = extractFunction(html, 'resolveUniqueReportDateCandidates');
const dateRegions = extractFunction(html, 'buildFullPageDateScanRegions');
const dateLineRegions = extractFunction(html, 'buildDateLineScanRegions');
const nativeDateParser = extractFunction(html, 'parseNativeReportDateText');
const normalizeDateCandidate = extractFunction(html, 'normalizeReportDateCandidate');
const headerDateReconciler = extractFunction(html, 'reconcileHeaderDateCandidates');
const handwrittenGrid = extractFunction(html, 'resolveHandwrittenRowGrid');
const handwrittenRowCenters = extractFunction(html, 'resolveHandwrittenRowCenters');
const detailParser = extractFunction(html, 'buildDetailRowsFromGeometry');
const handwrittenParser = extractFunction(html, 'buildHandwrittenRowsFromGeometry');
const fareComparator = extractFunction(html, 'compareReportBatchFare');
const paymentEnhancer = 'async ' + extractFunction(html, 'enhanceDetailPaymentOcr');
const totalHelper = extractFunction(html, 'calculateTotalRevenueFromCashAndUncollected');
const salesParser = extractFunction(html, 'extractSalesSummary');
const rowInputMapper = extractFunction(html, 'resolveReportBatchRowInputValues');

const runtime = new Function(`
  const window = { TSUBAME_OCR_COORDINATE_MAP: ${JSON.stringify(mapJson)} };
  let currentOcrGeometryData=null;
  const document={createElement(){return {width:0,height:0,getContext(){return {imageSmoothingEnabled:false,imageSmoothingQuality:'',drawImage(){}};}};}};
  let currentOcrDetailFirstRowCenterRatio=.0788;
  let currentOcrDetailRowStepRatio=.03155;
  let currentOcrDetailTableLeftRatio=.003;
  let currentOcrDetailLayoutProfile='compact';
  let currentOcrCoordinateValues={};
  const extractIndexCountsUnderHeaders=()=>({operatingCount:null,dispatch:null});
  const extractIndexCountsByGeometry=()=>({operatingCount:null,dispatch:null});
  const extractIndexCountsFromText=()=>({operatingCount:null,dispatch:null});
  const extractIndexCountsByStartEnd=()=>({operatingCount:null,dispatch:null});
  const extractAmountNearLabel=()=>null;
  ${normalize}
  ${dateResolver}
  ${dateRegions}
  ${dateLineRegions}
  ${nativeDateParser}
  ${normalizeDateCandidate}
  ${headerDateReconciler}
  ${totalHelper}
  ${salesParser}
  ${rowInputMapper}
  ${detailParser}
  ${handwrittenGrid}
  ${handwrittenRowCenters}
  ${handwrittenParser}
  ${fareComparator}
  ${paymentEnhancer}
  return { resolveUniqueReportDateCandidates, buildFullPageDateScanRegions, buildDateLineScanRegions, reconcileHeaderDateCandidates, buildDetailRowsFromGeometry, buildHandwrittenRowsFromGeometry, compareReportBatchFare, enhanceDetailPaymentOcr, extractSalesSummary, resolveReportBatchRowInputValues, setCoordinates(v){currentOcrCoordinateValues=v;}, setGeometry(v){currentOcrGeometryData=v;} , getGeometry(){return currentOcrGeometryData;} };
`)();

// Full-width date bands keep a complete date on one OCR crop instead of cutting it at a 4-column boundary.
{
 const regions=runtime.buildDateLineScanRegions(2704,1864);
 assert.equal(regions.length,7,'date scan must cover the page in seven full-width bands');
 assert.equal(regions[0].x,0,'first date band must include left edge');
 assert.equal(regions[0].w,2704,'date band must preserve full page width');
 assert.equal(regions[0].scale,2,'wide date bands must use a memory-conscious enlargement scale');
 for(let i=0;i<7;i++){
  assert.equal(regions[i].y,Math.floor(1864*i/7),'date bands must start at exact vertical boundaries');
  assert.equal(regions[i].h,Math.floor(1864*(i+1)/7)-Math.floor(1864*i/7),'date bands must have no vertical gaps');
 }
 const reader=html.slice(html.indexOf('async function readNativeDetailHeaderDate('),html.indexOf('function normalizeReportDateCandidate'));
 assert(reader.includes('buildDateLineScanRegions(source.width,source.height)'),'batch date OCR must try full-width bands first');
 assert(reader.includes('if(!candidates.some(item=>item.date))'),'small-crop fallback must run only when full-width OCR finds no date');
 assert(reader.includes('buildFullPageDateScanRegions(source.width,source.height)'),'full-page tiled fallback must remain available');
}

// Date candidates must be unique; a conflicting date or no date stays unconfirmed.
// The fallback scan must tile the complete image, including all four outer edges.
const edgeRegions=runtime.buildFullPageDateScanRegions(1000,700);
assert.equal(edgeRegions.length,28,'full-page fallback must use a 4x7 grid');
for(let row=0;row<7;row++){
 const band=edgeRegions.slice(row*4,row*4+4);
 assert.equal(band[0].x,0,'each row must include the left edge');
 assert.equal(band[3].x+band[3].w,1000,'each row must include the right edge');
 assert.equal(band[0].y,Math.floor(700*row/7),'row must start at its exact boundary');
 assert.equal(band[0].y+band[0].h,Math.floor(700*(row+1)/7),'row must end at the next exact boundary');
 for(let column=1;column<4;column++)assert.equal(band[column-1].x+band[column-1].w,band[column].x,'horizontal regions must have no gaps or overlaps');
}
assert.equal(edgeRegions[0].y,0,'top edge must be scanned');
assert.equal(edgeRegions[24].y+edgeRegions[24].h,700,'bottom edge must be scanned');
assert.equal(runtime.resolveUniqueReportDateCandidates([{date:'2026-11-27'},{date:'2026-11-27'}]),'2026-11-27');
assert.equal(runtime.resolveUniqueReportDateCandidates([{date:'2026-11-27'},{date:'2026-11-28'}]),'','conflicting dates must not select the first hit');
assert.equal(runtime.resolveUniqueReportDateCandidates([]),'','no date must remain unconfirmed');
assert.equal(runtime.reconcileHeaderDateCandidates([{region:'left',rawText:'26/11/27'},{region:'right',rawText:'26/11/27'}]).date,'2026-11-27','matching native page regions must confirm one date');
const nativeConflict=runtime.reconcileHeaderDateCandidates([{region:'upper',rawText:'26/11/27'},{region:'lower',rawText:'26/11/28'}]);
assert.equal(nativeConflict.status,'conflict','different dates found across page regions must be a conflict');
assert.equal(nativeConflict.date,'','native page date conflict must remain unconfirmed');
assert.equal(runtime.reconcileHeaderDateCandidates([]).status,'unconfirmed','no native page date must remain unconfirmed');
const nativeDateReader=html.slice(html.indexOf('async function readNativeDetailHeaderDate('),html.indexOf('function normalizeReportDateCandidate(',html.indexOf('async function readNativeDetailHeaderDate(')));
assert.ok(nativeDateReader.includes('buildFullPageDateScanRegions(source.width,source.height)'),'initial batch date reader must scan full-page regions');
assert.ok(!nativeDateReader.includes('右上の狭い範囲'),'initial batch date reader must not be limited to the old upper-right crop');

assert.ok(html.includes('dateLike=/\\d{1,4}\\s*'),'date candidate matcher must use digit and whitespace regex tokens');
const scannedRegions=runtime.buildFullPageDateScanRegions(1000,1500);
assert.equal(scannedRegions.length,28,'full-page fallback must scan the complete 4x7 grid');
assert.ok(scannedRegions.some(r=>r.y>=1200),'date scan must include lower page positions');
assert.ok(scannedRegions.some(r=>r.x>=650),'date scan must include right-side positions');
assert.ok(scannedRegions.some(r=>r.x<100),'date scan must include left-side positions');
assert.ok(html.includes("x.rowStatus==='unread'"),'detail UI must expose unread row status');
assert.ok(html.includes('OCR配置診断'),'detail UI must display layout and column diagnostics');
assert.ok(html.includes("x.paymentStatus||'未確認'"),'detail UI must display payment OCR completeness');

function word(text, x, y, width=18, height=12) {
  return {text, confidence:96, bbox:{x0:x-width/2,x1:x+width/2,y0:y-height/2,y1:y+height/2}};
}
function makeDetailFixture(profileName) {
  const profile = mapJson.detailProfiles[profileName];
  const W=1000,H=1500, cols=profile.columns, words=[];
  const add=(text, xNorm, yNorm)=>words.push(word(text,xNorm*W,yNorm*H));
  const first=profile.row.firstCenter, step=profile.row.rowStep;
  // Header plus 24 data rows, enough words to exercise the complete daily sheet.
  for (const [key,label] of [['boardPlace','乗車地'],['alightPlace','降車地'],['cash','現収'],['ticket','券'],['card','カード']]) {
    const c=cols[key]; add(label,(c[0]+c[1])/2,.055);
  }
  for(let i=0;i<24;i++){
    const y=first+i*step;
    const center=k=>(cols[k][0]+cols[k][1])/2;
    add('06:'+String(i).padStart(2,'0'),center('boardTime'),y);
    add('06:'+String(i+1).padStart(2,'0'),center('alightTime'),y);
    add('0:12',center('duration'),y);
    add('迎',center('dispatchMark'),y);
    add('地点A'+i,center('boardPlace'),y);
    add('地点B'+i,center('alightPlace'),y);
    add('2.5',center('distance'),y);
    add(String(300+i*13),center('cash'),y);
    add('0',center('ticket'),y);
    add('0',center('card'),y);
  }
  return {width:W,height:H,words};
}

// Re-entry after app restart restores locally stored photos and rebuilds volatile OCR state.
{
 assert.match(html,/restoreReportBatchSelection\(\)\.then\(restored=>\{/,'restored photos must trigger local OCR rebuild');
 assert.match(html,/if\(files\.length===3\)setTimeout\(\(\)=>classifyReportBatchFiles\(\),800\)/,'exactly three restored photos must be reclassified after startup');
 assert.match(html,/storeOriginalPhoto\(key,file\)/,'original photos must remain in local IndexedDB');
 assert.match(html,/window\.reportBatchParsedDocuments=results\.map\(\(\)=>null\)/,'parsed documents are rebuilt from restored photos');
}
{
 const mapped=runtime.resolveReportBatchRowInputValues(
  {boardTime:'06:12',alightTime:'06:25',boardPlace:'地点A',alightPlace:'地点B',cash:500,ticket:1200,card:0},
  {dispatchProvider:'GO'}
 );
 assert.deepEqual(mapped,{boardTime:'06:12',alightTime:'06:25',boardPlace:'地点A',alightPlace:'地点B',dispatchProvider:'GO',cash:500,ticket:1200,card:0},
  'time, places, dispatch, and three payment columns must map to their matching inputs');
 const unknown=runtime.resolveReportBatchRowInputValues(
  {boardTime:null,alightTime:'',boardPlace:null,alightPlace:'',cash:null,ticket:'',card:null},
  {dispatchProvider:''}
 );
 assert.deepEqual(unknown,{boardTime:'',alightTime:'',boardPlace:'',alightPlace:'',dispatchProvider:'',cash:'',ticket:'',card:''},
  'unknown OCR values must stay blank rather than becoming zero or inferred values');
 for(const field of ['boardTime','alightTime','boardPlace','alightPlace'])assert.ok(html.includes("textInput('detail',no,'"+field+"',mapped."+field+")"),field+' input must use mapped OCR value');
 for(const field of ['cash','ticket','card'])assert.ok(html.includes("numInput('detail',no,'"+field+"',mapped."+field+")"),field+' input must use mapped payment value');
 assert.ok(html.includes("mapped.dispatchProvider===v?'selected'"),'handwritten dispatch must select its matching provider option');
}
// Both supported layouts must read the three payment columns from their own coordinates.
for (const profile of ['compact','offset']) {
  const fixture=makeDetailFixture(profile);
  const parsed=runtime.buildDetailRowsFromGeometry([{score:100,label:profile,imageWidth:fixture.width,imageHeight:fixture.height,data:{words:fixture.words}}]);
  assert.ok(parsed, `${profile}: parser should return rows`);
  assert.equal(parsed.layout, profile, `${profile}: layout should be detected`);
  assert.equal(parsed.rows.length, 24, `${profile}: expected all 24 rows`);
  assert.deepEqual([parsed.rows[0].cash,parsed.rows[0].ticket,parsed.rows[0].card,parsed.rows[0].fare],[300,0,0,300],`${profile}: payment columns must stay distinct`);
  
{
 const fixture=makeDetailFixture('compact');
 const cancelRowY=(mapJson.detailProfiles.compact.row.firstCenter+4*mapJson.detailProfiles.compact.row.rowStep)*fixture.height;
 const cancelWords=fixture.words.concat([word('取消',90,cancelRowY)]);
 const cancelled=runtime.buildDetailRowsFromGeometry([{score:100,label:'synthetic-cancel-row',imageWidth:fixture.width,imageHeight:fixture.height,data:{words:cancelWords}}]);
 assert.equal(cancelled.rows.length,24,'cancelled row must not cause any of the 24 row slots to disappear');
 assert.equal(cancelled.rows[4].rowNo,5,'cancelled row must retain its original row number');
 assert.equal(cancelled.rows[4].isCancelled,true,'cancellation marker must be preserved');
 assert.equal(cancelled.rows[4].rowStatus,'cancelled','cancelled and unread rows must remain distinct');
 assert.equal(cancelled.rows[5].rowStatus,'candidate','ordinary populated rows must remain candidates');
}
assert.equal(parsed.rows[0].boardPlace,'地点A0');
  assert.equal(parsed.rows[0].alightPlace,'地点B0');
  for(let i=0;i<24;i++){
    assert.deepEqual([parsed.rows[i].cash,parsed.rows[i].ticket,parsed.rows[i].card,parsed.rows[i].fare],[300+i*13,0,0,300+i*13],`${profile}: payment row ${i+1}`);
    assert.equal(parsed.rows[i].boardPlace,'地点A'+i,`${profile}: boarding place row ${i+1}`);
    assert.equal(parsed.rows[i].alightPlace,'地点B'+i,`${profile}: alighting place row ${i+1}`);
  }
}

// Synthetic compact-layout geometry fixture; no real trip locations or fares.
{
  const W=1059,H=1536,cols=mapJson.detailProfiles.compact.columns,words=[];
  const add=(text,x,y)=>words.push(word(text,x*W,y*H));
  const center=key=>(cols[key][0]+cols[key][1])/2;
  for(const [key,label] of [['boardPlace','乗車地'],['alightPlace','降車地'],['cash','現収'],['ticket','チケット'],['card','カード']])add(label,center(key),.07);
  const time=m=>String(6+Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
  for(let i=0;i<24;i++){
    const y=.118+i*.0283;
    add(time(i),center('boardTime'),y); add(time(i+12),center('alightTime'),y);
    add('0:12',center('duration'),y); add('迎',center('dispatchMark'),y);
    add('地点A'+i,center('boardPlace'),y); add('地点B'+i,center('alightPlace'),y);
    add(String(300+i*10),center('cash'),y); add('0',center('ticket'),y); add('0',center('card'),y);
  }
  const parsed=runtime.buildDetailRowsFromGeometry([{score:100,label:'synthetic-compact-24-row',imageWidth:W,imageHeight:H,data:{words}}]);
  assert.equal(parsed.layout,'compact','synthetic compact fixture must not select offset payment columns');
  assert.equal(parsed.rows.length,24,'synthetic compact fixture must preserve all 24 rows');
  for(let i=0;i<24;i++)assert.deepEqual([parsed.rows[i].cash,parsed.rows[i].ticket,parsed.rows[i].card,parsed.rows[i].fare],[300+i*10,0,0,300+i*10],`printed amount row ${i+1}`);
}


 // Synthetic 24-row geometry fixture. No personal trip or sales data is embedded in the repository.
{
 const W=1059,H=1536,words=[];
 const add=(value,x,y)=>words.push(word(value,x*W,y*H,18,12));
 const first=.118,step=.0283;
 const cash=[0,0,0,0,0,0,707,0,0,0,0,0,0,1404,705,0,0,0,80,1100,0,1000,0,0];
 const ticket=[0,0,103,0,0,0,null,1608,1909,0,0,0,809,null,null,0,0,1707,1009,null,2257,null,0,10101];
 const card=[101,202,200,404,505,606,null,0,0,1503,1404,2202,0,null,null,1806,1907,0,0,null,0,null,3503,0];
 for(let i=0;i<24;i++){
  const y=first+i*step;
  add('07:'+String(i).padStart(2,'0'),.133,y);
  add('07:'+String(i+1).padStart(2,'0'),.170,y);
  add('0:02',.215,y);
  add('場所A'+(i+1),.320,y);add('場所B'+(i+1),.445,y);
  if(cash[i]!==null)add(String(cash[i]),.617,y);
  if(ticket[i]!==null)add(String(ticket[i]),.686,y);
  if(card[i]!==null)add(String(card[i]),.757,y);
 }
 const parsed=runtime.buildDetailRowsFromGeometry([{score:100,label:'synthetic-24-row-fixture',imageWidth:W,imageHeight:H,data:{words}}]);
 assert.ok(parsed,'synthetic geometry should parse');
 assert.equal(parsed.layout,'compact');
 assert.equal(parsed.rows.length,24);
 for(let i=0;i<24;i++){
  assert.equal(parsed.rows[i].cash,cash[i],'synthetic cash row '+(i+1));
  assert.equal(parsed.rows[i].ticket,ticket[i],'synthetic ticket row '+(i+1));
  assert.equal(parsed.rows[i].card,card[i],'synthetic card row '+(i+1));
  const values=[cash[i],ticket[i],card[i]].filter(v=>v!==null);
  assert.equal(parsed.rows[i].paymentObservedCount,values.length,'observed payment count row '+(i+1));
  assert.equal(parsed.rows[i].fareCandidate,values.reduce((a,b)=>a+b,0),'partial/complete amount candidate row '+(i+1));
  assert.equal(parsed.rows[i].paymentReadComplete,values.length===3,'blank payment cells remain unconfirmed row '+(i+1));
 }
}

// Synthetic ML Kit token-fragment fixture: clock values split across separate elements must still anchor all 24 rows.
{
 const W=1059,H=1536,words=[],cols=mapJson.detailProfiles.compact.columns,first=.118,step=.0283;
 const add=(text,x,y,width=8)=>words.push(word(text,x*W,y*H,width,12));
 for(const [key,label] of [['boardPlace','乗車地'],['alightPlace','降車地'],['cash','現収'],['ticket','チケット'],['card','カード']])add(label,(cols[key][0]+cols[key][1])/2,.07,24);
 for(let i=0;i<24;i++){
  const y=first+i*step;
  const time=(value,x)=>{const [hh,mm]=value.split(':');add(hh,x-.006,y,9);add(':',x,y,3);add(mm,x+.006,y,9);};
  time('06:'+String(i).padStart(2,'0'),.133);
  time('06:'+String(i+1).padStart(2,'0'),.170);
  add('0:12',.215,y,18);add('場所A'+i,.32,y,28);add('場所B'+i,.445,y,28);
  add(String(500+i),.617,y,24);add('0',.686,y,8);add('0',.757,y,8);
 }
 const parsed=runtime.buildDetailRowsFromGeometry([{score:100,label:'synthetic-split-time-elements',imageWidth:W,imageHeight:H,data:{words}}]);
 assert.ok(parsed,'fragmented ML Kit words must still produce a geometry parse');
 assert.equal(parsed.rows.length,24,'fragmented time tokens must preserve all 24 row numbers');
 for(let i=0;i<24;i++){
  assert.equal(parsed.rows[i].boardTime,'06:'+String(i).padStart(2,'0'),'split boarding time row '+(i+1));
  assert.equal(parsed.rows[i].alightTime,'06:'+String(i+1).padStart(2,'0'),'split alighting time row '+(i+1));
  assert.equal(parsed.rows[i].fare,500+i,'payment columns remain aligned after split time tokens row '+(i+1));
 }
}

// A printed amount split by ML Kit at the card-column boundary must not degrade to its first digit.
// A printed amount split by ML Kit at the card-column boundary must not degrade to its first digit.
{
  const W=1059,H=1536,words=[];
  const add=(text,x,y,width=10)=>words.push(word(text,x*W,y*H,width,12));
  const first=.118,step=.0283,cols=mapJson.detailProfiles.compact.columns;
  for(const [key,label] of [['boardPlace','乗車地'],['alightPlace','降車地'],['cash','現収'],['ticket','券'],['card','カード']])
    add(label,(cols[key][0]+cols[key][1])/2,.07);
  for(let i=0;i<4;i++){
    const y=first+i*step;
    add('06:'+String(i).padStart(2,'0'),.14,y); add('06:'+String(i+1).padStart(2,'0'),.18,y);
    add('地点A'+i,.32,y); add('地点B'+i,.45,y);
    add('0',(cols.cash[0]+cols.cash[1])/2,y);
    add('0',(cols.ticket[0]+cols.ticket[1])/2,y);
    if(i===0){add('1',.758,y,7);add('800',.770,y,16);}
    else if(i===1){add('1,',.758,y,9);add('900',.771,y,16);}
    else if(i===2){add('1',.758,y,7);add('900',.770,y,16);}
    else add('0',(cols.card[0]+cols.card[1])/2,y);
  }
  const parsed=runtime.buildDetailRowsFromGeometry([{score:100,label:'split-payment-token-edge',imageWidth:W,imageHeight:H,data:{words}}]);
  assert.ok(parsed&&parsed.rows.length===24,'24-row daily report must retain unread rows beyond the four populated fixture rows');
  assert.deepEqual(parsed.unreadRows,Array.from({length:20},(_,i)=>i+5),'missing rows must be listed as unread');
  for(let i=4;i<24;i++){
    assert.equal(parsed.rows[i].rowNo,i+1,'unread row number must be retained');
    assert.equal(parsed.rows[i].rowStatus,'unread','empty row must be explicitly marked unread');
    assert.equal(parsed.rows[i].cash,null,'unread cash must remain unknown');
    assert.equal(parsed.rows[i].ticket,null,'unread ticket must remain unknown');
    assert.equal(parsed.rows[i].card,null,'unread card must remain unknown');
    assert.equal(parsed.rows[i].fare,null,'unread fare must not be guessed as zero');
  }
  assert.equal(parsed.rows[0].card,1800,'a token beyond the column edge must join the leading digit');
  assert.equal(parsed.rows[1].card,1900,'a split comma and trailing digits must remain one amount');
  assert.equal(parsed.rows[2].card,1900,'split amount without comma must not be read as 1 yen');
  assert.equal(parsed.rows[3].card,0,'neighboring empty-cell zero must remain zero');
}

// A partial focused-crop token must not erase a longer full-page amount in the same cell.
const partialCropGuardTest=(async()=>{
  const sourceCanvas={width:1059,height:1536},first=.118,step=.0283;
  const rows=Array.from({length:24},(_,i)=>({rowNo:i+1}));
  const parsed={gridFirstRatio:first,gridStepRatio:step,rows,layout:'compact'};
  const prior=word('1800',.757*sourceCanvas.width,first*sourceCanvas.height,30,12);
  runtime.setGeometry({words:[prior]});
  const left=Math.floor(sourceCanvas.width*(mapJson.detailProfiles.compact.columns.cash[0]-.02));
  const top=Math.floor((first-step*.56)*sourceCanvas.height),scale=3;
  const p={x:(.757*sourceCanvas.width-left)*scale,y:(first*sourceCanvas.height-top)*scale};
  const local=(x,y)=>({x:(x*sourceCanvas.width-left)*scale,y:(y*sourceCanvas.height-top)*scale});
  const make=(text,q)=>({text,confidence:98,bbox:{x0:q.x-5,x1:q.x+5,y0:q.y-6,y1:q.y+6}});
  const cash=local(.617,first),ticket=local(.686,first),nextCard=local(.757,first+step);
  const mock={recognize:async()=>({data:{words:[
    make('1',p),make('0',cash),make('0',ticket),make('1900',nextCard)
  ]}})};
  const accepted=await runtime.enhanceDetailPaymentOcr(mock,sourceCanvas,parsed);
  assert.equal(accepted,3,'three complete neighboring crop cells should be accepted while the partial cell is rejected');
  assert.ok(runtime.getGeometry().words.includes(prior),'full-page 1,800 must be preserved against a partial crop result');
})();

// Focused payment crop maps enlarged ML Kit word boxes back to the original page coordinates.
(async()=>{
  await partialCropGuardTest;
  const sourceCanvas={width:1059,height:1536};
  const first=.118,step=.0283;
  const rows=Array.from({length:24},(_,i)=>({rowNo:i+1}));
  const parsed={gridFirstRatio:first,gridStepRatio:step,rows};
  const oldPayment=word('old',.617*sourceCanvas.width,first*sourceCanvas.height);
  const placeWord=word('地点A',.32*sourceCanvas.width,first*sourceCanvas.height);
  const existingCard=word('2468',.757*sourceCanvas.width,(first+step)*sourceCanvas.height);
  runtime.setGeometry({words:[oldPayment,placeWord,existingCard]});
  const scale=3,left=Math.floor(sourceCanvas.width*(mapJson.detailProfiles.compact.columns.cash[0]-.02)),top=Math.floor((first-step*.56)*sourceCanvas.height);
  const local=(x,y)=>({x:(x*sourceCanvas.width-left)*scale,y:(y*sourceCanvas.height-top)*scale});
  const cash=local(.617,first),ticket=local(.686,first),card=local(.757,first),next=local(.617,first+step);
  const make=(text,p)=>({text,confidence:95,bbox:{x0:p.x-5,x1:p.x+5,y0:p.y-6,y1:p.y+6}});
  const mockWorker={recognize:async canvas=>{
    assert.ok(canvas.width>500&&canvas.height>1000,'payment strip must be enlarged for small printed digits');
    return {data:{words:[make('0',cash),make('120',ticket),make('1180',card),make('1100',next)]}};
  }};
  const added=await runtime.enhanceDetailPaymentOcr(mockWorker,sourceCanvas,parsed);
  assert.equal(added,4,'all focused numeric candidates should be retained');
  const merged=runtime.getGeometry().words;
  assert.equal(merged.length,6,'only focused payment cells are replaced while other page OCR words remain');
  assert.ok(merged.includes(placeWord),'non-payment page OCR words must be preserved');
  assert.ok(merged.includes(existingCard),'an unrecognized neighboring payment cell must keep its full-page OCR result');
  assert.ok(!merged.includes(oldPayment),'low-resolution payment word in a recognized cell must be replaced');
  const centers=merged.filter(w=>w.source==='focused_payment_crop').map(w=>({
    x:((w.bbox.x0+w.bbox.x1)/2)/sourceCanvas.width,
    y:((w.bbox.y0+w.bbox.y1)/2)/sourceCanvas.height
  }));
  assert.ok(Math.abs(centers[0].x-.617)<.003&&Math.abs(centers[0].y-first)<.003,'cash amount must map to its original cell');
  assert.ok(Math.abs(centers[1].x-.686)<.003&&Math.abs(centers[1].y-first)<.003,'ticket amount must map to its original cell');
  assert.ok(Math.abs(centers[2].x-.757)<.003&&Math.abs(centers[2].y-first)<.003,'card amount must map to its original cell');
})().catch(error=>{console.error(error);process.exitCode=1;});
// Adjacent time fields can be concatenated by ML Kit (e.g. 06:110:12).
// Keep the first two clock values and do not mistake duration for the alighting time.
{
 const W=1059,H=1536,words=[],first=.118,step=.0283;
 const add=(t,x,y,width=18)=>words.push(word(t,x*W,y*H,width,12));
 const combined=['05:59 06:110:12','07:5007:56 0:06','08:08 08:13 0:05','08:24 08:29 0:05'];
 add('乗車地',.32,.07);add('降車地',.445,.07);add('現収',.617,.07);
 for(let i=0;i<4;i++){
  const y=first+i*step;
  add(combined[i],.14,y,95);
  add('迎',.245,y);add('場所A'+i,.32,y);add('場所B'+i,.445,y);
  add('1200',.617,y);add('0',.686,y);add('0',.757,y);
 }
 const parsed=runtime.buildDetailRowsFromGeometry([{score:100,label:'concatenated-time-fields',imageWidth:W,imageHeight:H,data:{words}}]);
 assert.ok(parsed&&parsed.rows.length===24,'24-row daily report must preserve unread rows after concatenated-time fixture rows');
 assert.deepEqual(parsed.unreadRows,Array.from({length:20},(_,i)=>i+5),'concatenated-time fixture must list remaining rows as unread');
 for(let i=4;i<24;i++){
  assert.equal(parsed.rows[i].rowStatus,'unread','remaining blank row must be marked unread');
  assert.equal(parsed.rows[i].fare,null,'remaining blank row must not receive a guessed fare');
 }
 assert.deepEqual([parsed.rows[0].boardTime,parsed.rows[0].alightTime],['05:59','06:11']);
 assert.deepEqual([parsed.rows[1].boardTime,parsed.rows[1].alightTime],['07:50','07:56']);
 assert.deepEqual([parsed.rows[2].boardTime,parsed.rows[2].alightTime],['08:08','08:13']);
}
// Synthetic row-5 mismatch fixture: preserve the disagreement without real sales data.
{
 const mismatch=runtime.compareReportBatchFare({cash:0,ticket:0,card:505},{amountText:'500'});
 assert.deepEqual(mismatch,{status:'mismatch',printed:505,hand:500,label:'不一致（印字 505円／手書き 500円）'});
 const matched=runtime.compareReportBatchFare({cash:0,ticket:0,card:808},{amountText:'808'});
 assert.equal(matched.status,'matched');
 const pending=runtime.compareReportBatchFare({cash:700,ticket:null,card:null},{amountText:'700'});
 assert.equal(pending.status,'pending','partial printed payment cells must not be treated as a confirmed fare');
}
// Sales front: direct printed total is used only as a candidate; disagreements remain blank.
runtime.setCoordinates({total_revenue:12500,uncollected_revenue:7500,cash_revenue:5000,salary_revenue:10000});
let summary=runtime.extractSalesSummary([],null);
assert.equal(summary.totalRevenue,12500);
assert.equal(summary.totalRevenueConflict,false);
assert.equal(summary.sales,10000);
runtime.setCoordinates({total_revenue:12501,uncollected_revenue:7500,cash_revenue:5000,salary_revenue:10000});
summary=runtime.extractSalesSummary([],null);
assert.equal(summary.totalRevenue,null);
assert.equal(summary.totalRevenueConflict,true);
runtime.setCoordinates({total_revenue:12500,salary_revenue:10000});
summary=runtime.extractSalesSummary([],null);
assert.equal(summary.totalRevenue,12500);
assert.match(summary.totalRevenueReadNote,/照合は未完了/);

// Handwritten back: row number, amount, and provider must remain on the same row.
const W=1000,H=1000, words=[];
const add=(t,x,y)=>words.push(word(t,x*W,y*H,16,12));
// Printed provider headings above the first ride row.
add('つばめ',.265,.095); add('Uber',.335,.095); add('GO',.295,.095); add('DiDi',.370,.095); add('S.RIDE',.405,.095);
const first=.1207,step=.02025;
add('1234',.50,first); add('✓',.265,first);
add('2345',.50,first+step); add('✓',.319,first+step);
add('3456',.50,first+2*step); add('レ',.287,first+2*step);
add('✓',.370,first+3*step); // provider-only row must not be discarded because its amount is blank.
add('4567',.50,first+4*step); add('/',.376,first+4*step);
add('5678',.50,first+5*step); add('✓',.319,first+5*step); add('／',.287,first+5*step); // ambiguous row stays unassigned.
add('6789',.50,first+6*step); add('□',.265,first+6*step); add('3',.376,first+6*step); // empty box and S.RIDE passenger count are not dispatch marks.
const handData={words};
const hand=runtime.buildHandwrittenRowsFromGeometry(handData,[{data:handData,imageWidth:W,imageHeight:H}]);
const byNo=new Map(hand.map(x=>[x.rowNo,x]));
assert.equal(byNo.get(1)?.dispatchProvider,'つばめ');
assert.equal(byNo.get(2)?.dispatchProvider,'Uber');
assert.equal(byNo.get(3)?.dispatchProvider,'GO');
assert.equal(byNo.get(4)?.dispatchProvider,'DiDi');
assert.equal(byNo.get(4)?.amountText,'');
assert.equal(byNo.get(5)?.dispatchProvider,'S.RIDE','a slash-like check mark in the S.RIDE column is a provider mark');
assert.equal(byNo.get(6)?.dispatchProvider,'');
assert.equal(byNo.get(6)?.dispatchStatus,'ambiguous');
assert.equal(byNo.get(7)?.dispatchProvider,'');
assert.equal(byNo.get(7)?.dispatchStatus,'unconfirmed');
assert.equal(byNo.get(7)?.dispatchProvider,'','S.RIDE passenger-count digits must never be treated as a dispatch mark');
assert.equal(byNo.get(1)?.amountText,'1234');
// Full 24-row handwritten synthetic fixture: retain row numbers and dispatch columns.
{
  const longWords=[]; const add=(t,x,y)=>longWords.push(word(t,x*W,y*H,18,12));
  add('つばめ',.265,.095); add('GO',.295,.095); add('Uber',.335,.095); add('DiDi',.370,.095); add('S.RIDE',.405,.095);
  for(let i=0;i<24;i++){
    const y=first+i*step; add(String(2000+i*31),.50,y);
    if(i===0)add('✓',.295,y);
    if(i===1)add('✓',.319,y);
    if(i===23)add('/',.376,y);
  }
  const longData={words:longWords};
  const longRows=runtime.buildHandwrittenRowsFromGeometry(longData,[{data:longData,imageWidth:W,imageHeight:H}]);
  const longByNo=new Map(longRows.map(x=>[x.rowNo,x]));
  assert.equal(longRows.length,24,'handwritten photo must keep all 24 active row numbers');
  assert.equal(longByNo.get(1)?.amountText,'2000');
  assert.equal(longByNo.get(24)?.amountText,'2713');
  assert.equal(longByNo.get(1)?.dispatchProvider,'GO');
  assert.equal(longByNo.get(2)?.dispatchProvider,'Uber');
  assert.equal(longByNo.get(24)?.dispatchProvider,'S.RIDE');
}
const noHeaderWords=[word('500',500,121),word('U',319,121)];
const noHeaderData={words:noHeaderWords};
const noHeader=runtime.buildHandwrittenRowsFromGeometry(noHeaderData,[{data:noHeaderData,imageWidth:W,imageHeight:H}]);
assert.equal(noHeader[0]?.dispatchProvider,'','provider letters without a check mark must remain unconfirmed');
assert.equal(noHeader[0]?.dispatchStatus,'unconfirmed');


{
 const words=[word('1200',500,121),word('✓',287,121)];
 const data={words};
 const rows=runtime.buildHandwrittenRowsFromGeometry(data,[{data,imageWidth:W,imageHeight:H}]);
 assert.equal(rows[0]?.dispatchProvider,'GO','a checkmark at the measured GO column must be classified even when the heading is unread');
}


{
 const words=[word('レ',257,121),word('✓',319,121),word('/',287,121),word('2',376,121),word('GO',287,121),word('Uber',319,121)];
 const data={words};
 const rows=runtime.buildHandwrittenRowsFromGeometry(data,[{data,imageWidth:W,imageHeight:H}]);
 const byRow=new Map(rows.map(row=>[row.rowNo,row]));
 assert.equal(byRow.get(1)?.dispatchProvider,'','multiple check marks in one row must remain ambiguous');
 assert.equal(byRow.get(1)?.dispatchStatus,'ambiguous');
}

// 2026-11-27 confirmed label geometry: row centers start at y=199px and advance ~31px.
{
 const W=1033,H=1536,first=.1296,step=.02025,words=[];
 for(let i=0;i<24;i++){
  const y=(199+i*31.1);
  words.push(word(String(2500+i*10),.50*W,y,34,14));
  if(i%2===1)words.push(word(String(2100+i*10),.57*W,y,34,14));
 }
 const data={words};
 const rows=runtime.buildHandwrittenRowsFromGeometry(data,[{data,imageWidth:W,imageHeight:H}]);
 const byRow=new Map(rows.map(row=>[row.rowNo,row]));
 assert.equal(byRow.size,24,'2026-11-27 handwritten layout must retain all 24 rows');
 for(let row=1;row<=24;row++)assert.ok(byRow.has(row),'handwritten row '+row+' must align to confirmed y-coordinate');
 assert.equal(byRow.get(1).cashText,'2500');
 assert.equal(byRow.get(24).cashText,'2730');
}

// Handwritten amounts can appear in either of the two adjacent cash/uncollected columns.
{
 const words=[word('2500',.50*W,first*H),word('2100',.57*W,(first+step)*H)];
 const data={words};
 const rows=runtime.buildHandwrittenRowsFromGeometry(data,[{data,imageWidth:W,imageHeight:H}]);
 const byRow=new Map(rows.map(row=>[row.rowNo,row]));
 assert.equal(byRow.get(1)?.cashText,'2500','left handwritten amount column must remain separate');
 assert.equal(byRow.get(1)?.uncollectedText,'');
 assert.equal(byRow.get(2)?.cashText,'');
 assert.equal(byRow.get(2)?.uncollectedText,'2100','right handwritten amount column must remain separate');
}
assert.match(html,/for\(const mode of \['contrast','binary'\]\)/,'handwritten crop OCR must compare both local image enhancements');
assert.match(html,/scale=3/,'handwritten row crops must be enlarged for small handwriting');
assert.match(html,/amountLeft=\.435,amountRight=\.645/,'handwritten amount detection must cover the full confirmed fare cell and exclude the name column');
assert.match(html,/enhanceDetailPaymentOcr\(paymentWorker,detailCanvas,currentDocumentData\)/,'three-photo batch review must run the focused payment OCR when needed');
assert.match(html,/const scale=3;/,'printed payment cells must be enlarged to 3x for small zero glyphs');

// Batch review must execute fixed-coordinate OCR before parsing the sales form.
assert.match(html,/async function readBatchSalesCoordinateFields\(item\)/);
assert.match(html,/await readBatchSalesCoordinateFields\(item\)/);
assert.match(html,/const candidates=await readFixedCoordinateField\(worker,canvas,fieldName\)/);
assert.match(html,/select\.value=\['sales','detail','handwritten'\]\.includes\(r\.type\)\?r\.type:''/);
assert.match(html,/parsed\.totalRevenueReadNote=summary\.totalRevenueReadNote/);
assert.match(html,/function openReportBatchCombinedReview\(\)/);
assert.match(html,/function renderReportBatchCombinedReview\(\)/);
assert.match(html,/3枚まとめて読み取り結果を見る/);
assert.match(html,/3枚まとめて確認済みにする/);
assert.match(html,/paymentObservedCount/);
assert.match(html,/印字・手書きの不一致/);
assert.match(html,/一致しない行があります.*保存できません/);
assert.match(html,/function compareReportBatchFare\(/);
assert.ok(html.includes("if(!/^20\\d{2}-\\d{2}-\\d{2}$/.test"),"batch date validation must use digit escapes");
// Sales review must expose both printed components so a mismatch can be checked against the source form.
assert.match(html,/uncollectedRevenue:'未収'/);
assert.match(html,/cashRevenue:'現収'/);
assert.match(html,/uncollectedRevenue:'number',cashRevenue:'number'/);
assert.match(html,/\['date','startTime','endTime','operatingCount','dispatch','uncollectedRevenue','cashRevenue','totalRevenue','sales'\]/);
assert.match(html,/numericFields=\['operatingCount','dispatch','uncollectedRevenue','cashRevenue','totalRevenue','sales','distance'\]/);
assert.match(html,/入力値で再照合/);

// Execute the real batch-save gate: a date conflict must keep saving disabled.
const saveGateSource=extractFunction(html,'validateReportBatchReady');
const saveGateRuntime=new Function(`\n  const window={reportBatchClassification:[],reportBatchParsedDocuments:[],TSUBAME_DOCUMENT_PAIRING:{reconcile(){throw new Error('date conflict must stop before pairing');}}};\n  const button={disabled:false};\n  const panel={classList:{toggle(){}}};\n  const status={textContent:''};\n  const document={getElementById(id){return id==='reportBatchSaveButton'?button:id==='reportBatchFinalSave'?panel:id==='reportBatchSaveStatus'||id==='reportBatchValidationStatus'?status:null;}};\n  const canUseReportPageCoordinates=()=>true;\n  const compareReportBatchFare=()=>({status:'match'});\n  ${saveGateSource}\n  return {window,button,validateReportBatchReady};\n`)();
saveGateRuntime.window.reportBatchClassification=[{confirmed:true},{confirmed:true},{confirmed:true}];
saveGateRuntime.window.reportBatchParsedDocuments=[
 {type:'sales',date:'2026-11-27'},
 {type:'detail',date:'2026-11-28',rows:[]},
 {type:'handwritten',handwrittenRows:[]}
];
const dateConflictGate=saveGateRuntime.validateReportBatchReady();
assert.equal(dateConflictGate.ready,false,'conflicting surface and printed dates must block batch saving');
assert.match(dateConflictGate.message,/日付が一致しません/);
assert.equal(saveGateRuntime.button.disabled,true,'save button must remain disabled on date conflict');
console.log('Daily report batch OCR mapping tests passed: compact/offset payments, front totals, editable revenue components, row-level dispatch, batch coordinate OCR, and type selection.');
