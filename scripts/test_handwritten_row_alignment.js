'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const html=fs.readFileSync('android/app/src/main/assets/www/index.html','utf8');
const analyzer=fs.readFileSync('android/app/src/main/java/jp/co/tsubame/taxi/OpenCvDocumentAnalyzer.java','utf8');
function extractFunction(source,name){
 const start=source.indexOf('function '+name+'(');assert.notEqual(start,-1,'missing '+name);
 let brace=source.indexOf('{',start),depth=0,quote=null,escaped=false;
 for(let i=brace;i<source.length;i++){
  const ch=source[i];
  if(quote){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch===quote)quote=null;continue;}
  if(ch==='"'||ch==="'"||ch==='`'){quote=ch;continue;}
  if(ch==='{')depth++;else if(ch==='}'&&--depth===0)return source.slice(start,i+1);
 }
 throw new Error('unterminated '+name);
}
const normalize=extractFunction(html,'normalizeOcrDigits');
const gridSource=extractFunction(html,'resolveHandwrittenRowGrid');
const rowCentersSource=extractFunction(html,'resolveHandwrittenRowCenters');
const parserSource=extractFunction(html,'buildHandwrittenRowsFromGeometry');
const cropStart=html.indexOf('async function readHandwrittenRowsByCrop(');
const cropEnd=html.indexOf('\nasync function ',cropStart+10);
assert.ok(cropStart>=0&&cropEnd>cropStart,'handwritten crop OCR function must exist');
const cropSource=html.slice(cropStart,cropEnd);
assert.ok(html.includes('手書き裏面の配車区分（レ点を確認して選択）'));
assert.ok(html.includes('印字日報の迎マーク'));
assert.ok(html.includes('OCRで見つからなかっただけでは「なし」にしません'));
assert.ok(cropSource.includes('resolveHandwrittenRowCenters(item.openCvGeometry,fullPageOcrData?.words||[],targetW,targetH)'));
assert.ok(parserSource.includes('resolveHandwrittenRowCenters(data?.openCvGeometry,words,width,height)'));
assert.ok(html.includes('rowAnchorCount:anchors.size'));
assert.ok(analyzer.includes('handwrittenGridBoundaries'));
assert.ok(analyzer.includes('height, 0.05, 2'),'weak horizontal-line pass must be isolated');
const normalizeFn=new Function('return ('+normalize+')')();
const gridFn=new Function('return ('+gridSource+')')();
const rowCentersFn=new Function('resolveHandwrittenRowGrid','normalizeOcrDigits','return ('+rowCentersSource+')')(gridFn,normalizeFn);
const make=source=>new Function('normalizeOcrDigits','resolveHandwrittenRowGrid','resolveHandwrittenRowCenters','return ('+source+')')(normalizeFn,gridFn,rowCentersFn);
const after=make(parserSource);
const W=1033,H=1536,top=179/H,step=(1250-179)/35/H;
const lines=Array.from({length:36},(_,i)=>top+i*step);
function fixture(jitter){
 const words=[];
 for(let i=0;i<24;i++){
  const cy=(lines[i]+lines[i+1])*H/2+jitter;
  words.push({text:'1250',confidence:96,bbox:{x0:.50*W-18,x1:.50*W+18,y0:cy-6,y1:cy+6}});
 }
 return {width:W,height:H,words,openCvGeometry:{handwrittenGridBoundaries:lines,rowBoundaries:[.11,.16,.21,.26,.31,.36,.41,.46,.51,.56,.61,.66,.71]}};
}
for(const jitter of [0,2,5,8,12]){
 const data=fixture(jitter),rows=after(data,[{data,imageWidth:W,imageHeight:H}]);
 assert.equal(rows.length,24,'24 filled rides must be retained at '+jitter+'px bbox jitter');
 assert.deepEqual(rows.map(x=>x.rowNo),Array.from({length:24},(_,i)=>i+1),'35-row paper grid must preserve actual ride row numbers');
}
{
 // Printed row-number labels are stronger anchors than an evenly spaced grid when
 // handwritten amounts sit close to a row separator (observed on 2026-11-27 No.24).
 const words=[];
 for(let i=1;i<=24;i++){
  const cy=199+(i-1)*31.13;
  words.push({text:String(i),confidence:99,bbox:{x0:.075*W,y0:cy-5,x1:.085*W,y1:cy+5}});
  words.push({text:i===24?'10130':'1250',confidence:96,bbox:{x0:.62*W,y0:cy-6,x1:.635*W,y1:cy+6}});
 }
 const data={openCvGeometry:{handwrittenGridBoundaries:lines},words};
 const aligned=rowCentersFn(data.openCvGeometry,words,W,H);
 assert.equal(aligned.rowAnchorCount,24);
 assert.ok(Math.abs(aligned.centers[23]*H-915)<.1,'No.24 must use its printed row-number anchor');
 const rows=after(data,[{data,imageWidth:W,imageHeight:H}]);
 assert.equal(rows.length,24);
 assert.deepEqual(rows[23].amountCandidates,['10130'],'No.24 amount must remain attached to row 24');
}
{
 const grid=gridFn({handwrittenGridBoundaries:lines});
 assert.equal(grid.source,'opencv_handwritten_grid');
 assert.equal(grid.centers.length,35,'36 boundaries must produce 35 row centers');
 assert.ok(Math.abs(grid.centers[0]-(179+((1250-179)/35)/2)/H)<1e-9);
 assert.ok(Math.abs(grid.centers[34]-(1250-((1250-179)/35)/2)/H)<1e-9);
 const fallback=gridFn({handwrittenGridBoundaries:[]});
 assert.equal(fallback.source,'fixed_fallback');
 assert.equal(fallback.centers.length,35);
 // Real 2026-11-28 image contains cancellation-stroke lines that create extra horizontal candidates.
 // The fitter must ignore those extra lines and still recover the 35-row form.
 const noisy28=[117,163,193,223,252,283,313,345,375,406,436,467,497,527,557,587,617,648,678,709,739,749,756,769,800,831,861,892,923,954,986,1017,1048,1079,1111,1143,1175,1207,1239,1276];
 const grid28=gridFn({handwrittenGridBoundaries:noisy28.map(v=>v/1536)});
 assert.equal(grid28.source,'opencv_handwritten_grid','cancellation-line noise must not force fixed fallback');
 assert.equal(grid28.centers.length,35);
 assert.equal(grid28.boundaryCount,36);
 assert.ok(Math.abs(grid28.step*1536-30.7)<1,'11/28 row pitch must be recovered from the photo');
}
assert.ok(cropSource.includes('source.canvas.width*.66'),'crop must include the full fare-cell right edge');
assert.match(cropSource,/x>=\.435&&x<=\.645/);
assert.match(parserSource,/amountLeft=\.435,amountRight=\.645/);
{
 const data={openCvGeometry:{handwrittenGridBoundaries:lines},words:[]};
 const expectedProviders=['つばめ','GO','Uber','DiDi','S.RIDE'],providerX=[.257,.287,.319,.349,.376];
 for(let i=0;i<24;i++){
  const cy=(lines[i]+lines[i+1])*H/2;
  data.words.push({text:'1250',confidence:98,bbox:{x0:.625*W,y0:cy-6,x1:.635*W,y1:cy+6}});
  const p=i%expectedProviders.length;
  data.words.push({text:'✓',confidence:95,bbox:{x0:(providerX[p]-.004)*W,y0:cy-7,x1:(providerX[p]+.004)*W,y1:cy+7}});
 }
 const rows=after(data,[{data,imageWidth:W,imageHeight:H}]);
 assert.equal(rows.length,24);
 for(let i=0;i<24;i++){
  assert.equal(rows[i].rowNo,i+1);
  assert.deepEqual(rows[i].amountCandidates,['1250']);
  assert.equal(rows[i].dispatchProvider,expectedProviders[i%expectedProviders.length]);
  assert.equal(rows[i].dispatchStatus,'read');
 }
}
console.log('Handwritten OCR regression passed: actual 35-row paper grid, 24 rides, full fare cell, five dispatch columns.');
