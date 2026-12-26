'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const html=fs.readFileSync('android/app/src/main/assets/www/index.html','utf8');
function extractFunction(source,name){
 const start=source.indexOf('function '+name+'(');
 assert.notEqual(start,-1,'missing '+name);
 let brace=source.indexOf('{',start),depth=0,quote=null,escaped=false;
 for(let i=brace;i<source.length;i++){
  const ch=source[i];
  if(quote){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch===quote)quote=null;continue;}
  if(ch==='"'||ch==="'"||ch==='`'){quote=ch;continue;}
  if(ch==='{')depth++;
  else if(ch==='}'&&--depth===0)return source.slice(start,i+1);
 }
 throw new Error('unterminated '+name);
}
const normalize=extractFunction(html,'normalizeOcrDigits');
const gridSource=extractFunction(html,'resolveHandwrittenRowGrid');
const parserSource=extractFunction(html,'buildHandwrittenRowsFromGeometry');
const cropStart=html.indexOf('async function readHandwrittenRowsByCrop(');
const cropEnd=html.indexOf('\nasync function ',cropStart+10);
assert.ok(cropStart>=0&&cropEnd>cropStart,'handwritten crop OCR function must exist');
const cropSource=html.slice(cropStart,cropEnd);
assert.ok(html.includes('手書き裏面の配車区分（レ点を確認して選択）'),'combined ride card must show a dedicated handwritten dispatch input');
assert.ok(html.includes('印字日報の迎マーク'),'combined ride card must show printed pickup-mark status');
assert.ok(html.includes('report-batch-dispatch-review')&&html.includes('grid-template-columns:minmax(0,1fr)'),'dispatch review controls must be stacked in a single mobile column');
assert.ok(html.includes('配車の判定結果'),'dispatch result must be grouped in its own readable section');

assert.ok(html.includes('value="present"')&&html.includes('value="none"'),'pickup mark must support present and explicitly confirmed absent states');
assert.ok(html.includes('OCRで見つからなかっただけでは「なし」にしません'),'OCR absence must not be treated as confirmed no-mark');
assert.ok(cropSource.includes('resolveHandwrittenRowGrid(item.openCvGeometry)'),'crop OCR must use OpenCV row boundaries');
assert.ok(parserSource.includes('resolveHandwrittenRowGrid(data?.openCvGeometry)'),'row parser must use OpenCV row boundaries');
const normalizeFn=new Function('return ('+normalize+')')();
const gridFn=new Function('return ('+gridSource+')')();
const make=(source)=>new Function('normalizeOcrDigits','resolveHandwrittenRowGrid','return ('+source+')')(normalizeFn,gridFn);
const after=make(parserSource);
function before(data){
 const words=data.words||[],found=[];
 for(let row=1;row<=35;row++){
  const cy=(.1207+(row-1)*.02025)*H;
  const rowWords=words.filter(w=>Math.abs((w.bbox.y0+w.bbox.y1)/2-cy)<=.02025*.46*H);
  const amounts=rowWords.filter(w=>{
   const x=(w.bbox.x0+w.bbox.x1)/2/W;
   return x>=.47&&x<=.615&&/[0-9０-９]/.test(w.text||'');
  });
  if(amounts.length)found.push({rowNo:row});
 }
 return found;
}
const W=1033,H=1536,step=.02025,measuredCenter=.129883;
function fixture(jitter){
 const words=[];
 for(let i=0;i<24;i++){
  const cy=(measuredCenter+i*step)*H+jitter;
  words.push({text:'1250',confidence:96,bbox:{x0:.50*W-18,x1:.50*W+18,y0:cy-6,y1:cy+6}});
 }
 return {width:W,height:H,words,openCvGeometry:{rowBoundaries:Array.from({length:13},(_,i)=>.119475+i*(.486/12))}};
}
for(const jitter of [0,2,5,8,12]){
 const data=fixture(jitter),candidates=[{data,imageWidth:W,imageHeight:H}];
 const oldRows=before(data),newRows=after(data,candidates);
 const expected=Array.from({length:24},(_,i)=>i+1);
 assert.equal(newRows.length,24,'candidate must preserve all 24 rows at '+jitter+'px OCR bbox jitter');
 assert.deepEqual(newRows.map(x=>x.rowNo),expected,'candidate must preserve exact row numbers at '+jitter+'px');
 if(jitter===2)assert.equal(oldRows.length,0,'baseline should reproduce row loss at 2px bbox offset');
 if(jitter>=5)assert.deepEqual(oldRows.map(x=>x.rowNo),Array.from({length:24},(_,i)=>i+2),'baseline should reproduce one-row shift at '+jitter+'px');
}

// OpenCV上下边界移动时，24行中心必须跟随照片实际表格位置，而不是固定在页面绝对位置。
{
 const top=.137,bottom=.623,grid=gridFn({rowBoundaries:[top,.1775,.218,.2585,.299,.3395,.380,.4205,.461,.5015,.542,.5825,bottom]});
 assert.equal(grid.source,'opencv_row_boundaries');
 assert.equal(grid.centers.length,24);
 assert.ok(Math.abs(grid.centers[0]-(top+(bottom-top)/48))<1e-9);
 assert.ok(Math.abs(grid.centers[23]-(bottom-(bottom-top)/48))<1e-9);
 const fallback=gridFn({rowBoundaries:[]});
 assert.equal(fallback.source,'fixed_fallback','missing OpenCV evidence must be explicitly distinguishable');
 assert.equal(fallback.centers.length,35);
}

console.log('Handwritten row alignment regression passed: baseline .1207 vs corrected .1296; 24 rows stable under 0–12px bbox jitter.');
