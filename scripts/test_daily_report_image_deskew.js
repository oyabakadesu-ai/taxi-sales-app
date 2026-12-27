'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('android/app/src/main/assets/www/index.html','utf8');
function extract(name){
 const start=html.indexOf('function '+name+'(');
 assert.notEqual(start,-1,'missing '+name);
 let brace=html.indexOf('{',start),depth=0,quote=null,escaped=false;
 for(let i=brace;i<html.length;i++){
  const ch=html[i];
  if(quote){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch===quote)quote=null;continue;}
  if(ch==='"'||ch==="'"||ch==='\x60'){quote=ch;continue;}
  if(ch==='{')depth++;
  else if(ch==='}'&&--depth===0)return html.slice(start,i+1);
 }
 throw new Error('unterminated '+name);
}
const names=['getReportDeskewPlan','getDeskewedCanvasSize','mapNormalizedRectAfterDeskew','estimateOcrTextSkewDegrees'];
const scope={};
vm.runInNewContext(names.map(extract).join('\n')+';this.api={getReportDeskewPlan,getDeskewedCanvasSize,mapNormalizedRectAfterDeskew,estimateOcrTextSkewDegrees};',scope);
const {getReportDeskewPlan,getDeskewedCanvasSize,mapNormalizedRectAfterDeskew,estimateOcrTextSkewDegrees}=scope.api;
assert.deepEqual(JSON.parse(JSON.stringify(getReportDeskewPlan(null))),{status:'unavailable',angleDegrees:null});
assert.equal(getReportDeskewPlan(.1).status,'not_needed');
assert.equal(getReportDeskewPlan(-.8).status,'correct');
assert.equal(getReportDeskewPlan(6.5).status,'correct');
assert.equal(getReportDeskewPlan(7).status,'outside_safe_range');
for(const [width,height] of [[1033,1536],[1099,1536],[1500,2200]]){
 for(const angle of [-6.5,-4,-1,1,4,6.5]){
  const size=getDeskewedCanvasSize(width,height,angle);
  assert.ok(size.width>=width&&size.height>=height,'rotated canvas must expand, never crop');
  assert.ok(Number.isFinite(size.radians));
 }
}
for(const angle of [-6.5,-3,3,6.5]){
 const mapped=mapNormalizedRectAfterDeskew(1033,1536,angle,{x:.64,y:0,w:.23,h:.055});
 assert.ok(mapped.x>=0&&mapped.y>=0&&mapped.x+mapped.w<=1.000001&&mapped.y+mapped.h<=1.000001,'date crop must stay within the expanded deskewed image');
}
for(const expected of [-5,-2,0,2,5]){
 const words=[];
 for(let line=0;line<6;line++){
  for(let n=0;n<4;n++){
   const x=100+n*120,y=100+line*80+Math.tan(expected*Math.PI/180)*(x-100);
   words.push({text:'1250',confidence:95,block_num:1,par_num:line,line_num:line,bbox:{x0:x-20,x1:x+20,y0:y-8,y1:y+8}});
  }
 }
 const actual=estimateOcrTextSkewDegrees({words});
 assert.ok(Math.abs(actual-expected)<.15,'estimated skew '+actual+' should match '+expected);
}
assert.match(html,/analysisFile=nativeResult\.analysisFile\|\|file/);
assert.match(html,/URL\.createObjectURL\(item\.analysisFile\|\|item\.file\)/);
assert.match(html,/ctx\.drawImage\(video,0,0,outW,outH\)/,'camera capture must retain the full frame instead of cropping to the guide');
assert.match(html,/元写真は保持し、読み取り用だけ傾き補正した画像へ切り替える/);
console.log('Daily report deskew angle estimation, expanded canvas geometry, and shared camera/photo processing passed');
