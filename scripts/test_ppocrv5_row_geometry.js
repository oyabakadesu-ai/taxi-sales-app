'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const helper=fs.readFileSync('android/app/src/main/assets/www/ppocrv5-row-geometry.js','utf8');
const mlkit=fs.readFileSync('android/app/src/main/assets/www/mlkit-evaluation.js','utf8');
const evaluation=fs.readFileSync('android/app/src/main/assets/www/ppocrv5-evaluation.js','utf8');
const html=fs.readFileSync('android/app/src/main/assets/www/index.html','utf8');
assert.match(mlkit,/openCvGeometry:item\.openCvGeometry\|\|null/);
assert.match(evaluation,/docs\.hand\.openCvGeometry/);
assert.match(evaluation,/TSUBAME_PPOCRV5_ROW_GEOMETRY\.buildRows/);
assert.match(html,/ppocrv5-row-geometry\.js/);
const context={resolveHandwrittenRowCenters:(geometry,words,width,height)=>({
 source:'opencv_handwritten_grid',step:30/1536,centers:Array.from({length:35},(_,i)=>(180+i*30+15)/height),rowAnchorCount:0
})};
vm.createContext(context);vm.runInContext(helper,context);
const build=context.TSUBAME_PPOCRV5_ROW_GEOMETRY.buildRows;
function fixture(left,tableWidth,values){
 const W=1200,H=1536,words=[];
 values.forEach((amount,index)=>{
  const y=195+index*30,x=(left+tableWidth*(index%2===0?.50:.61))*W;
  words.push({text:String(amount),confidence:.85,bbox:{x0:x-22,x1:x+22,y0:y-7,y1:y+7}});
  const noise=(left+tableWidth*.80)*W;
  words.push({text:'9999',confidence:.99,bbox:{x0:noise-20,x1:noise+20,y0:y-7,y1:y+7}});
 });
 return {result:{imageWidth:W,imageHeight:H,words},geometry:{available:true,
  handwrittenGridBoundaries:Array.from({length:36},(_,i)=>(180+i*30)/H),
  tableRegion:{x:left,y:.1,width:tableWidth,height:.8}},W,H};
}
const days=[
 {date:'2026-11-27',left:.061,width:.86,values:Array.from({length:24},(_,i)=>1250+i*37)},
 {date:'2026-11-28',left:.038,width:.86,values:Array.from({length:24},(_,i)=>750+i*41)}
];
let total=0;
for(const day of days){
 const f=fixture(day.left,day.width,day.values),rows=build(f.result,f.geometry,f.W,f.H);
 assert.equal(rows.length,24,day.date+' row count');
 rows.forEach((row,i)=>{
  assert.equal(row.rowNo,i+1);
  assert.deepEqual(Array.from(row.amountCandidates),[String(day.values[i])]);
  assert.equal(row.readSource,'ppocrv5_table_relative_geometry');total++;
 });
}
assert.equal(total,48,'two synthetic photo layouts must cover 48 labelled rows');
{
 const f=fixture(.06,.86,[1200]);
 assert.equal(build(f.result,{...f.geometry,tableRegion:null},f.W,f.H).length,0);
 assert.equal(build(f.result,{...f.geometry,handwrittenGridBoundaries:[]},f.W,f.H).length,0);
}
console.log('PP-OCRv5 geometry tests passed: 48 synthetic rows across two photo margins; relative amount columns; missing geometry stays unconfirmed.');
