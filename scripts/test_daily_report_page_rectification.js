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
  if(quote){if(escaped)escaped=false;else if(ch==='\\\\')escaped=true;else if(ch===quote)quote=null;continue;}
  if(ch==='"'||ch==="'"||ch==='\\x60'){quote=ch;continue;}
  if(ch==='{')depth++;
  else if(ch==='}'&&--depth===0)return html.slice(start,i+1);
 }
 throw new Error('unterminated '+name);
}
const scope={};
vm.runInNewContext(extract('validateReportPageEvidence')+';this.validate=validateReportPageEvidence;',scope);
const validate=scope.validate;
const valid={corners:[{x:.16,y:.12},{x:.83,y:.18},{x:.88,y:.89},{x:.10,y:.84}]};
assert.equal(validate(valid).valid,true,'perspective trapezoid with four in-frame corners should pass');
assert.equal(validate({corners:valid.corners.slice(0,3)}).valid,false,'three corners must be rejected');
assert.equal(validate({corners:[{x:-.1,y:.1},...valid.corners.slice(1)]}).valid,false,'out-of-frame corners must be rejected');
assert.equal(validate({corners:[{x:.40,y:.4},{x:.55,y:.4},{x:.55,y:.55},{x:.4,y:.55}]}).valid,false,'tiny page candidate must be rejected');
assert.equal(validate({corners:[{x:.1,y:.1},{x:.9,y:.9},{x:.1,y:.9},{x:.9,y:.1}]}).valid,false,'crossed/non-convex corners must be rejected');
assert.match(html,/rectifyReportPageWithOpenCV\(file\)/,'photo pipeline must attempt local page rectification');
assert.match(html,/AndroidDocumentAnalysisBridge\.rectifyPage\(base64,callbackId\)/,'native bridge must perform on-device rectification');
assert.match(html,/const analysisInputFile=pageResult\.file\|\|file/,'OCR must use corrected analysis image when available');
assert.match(html,/file,analysisFile,deskewDegrees,deskewStatus,pageStatus,pageEvidence/,'original file and corrected analysis file must remain separately tracked');
assert.match(html,/ctx\.drawImage\(video,0,0,outW,outH\)/,'camera must preserve the full frame for the shared pipeline');
const java=fs.readFileSync('android/app/src/main/java/jp/co/tsubame/taxi/OpenCvPageRectifier.java','utf8');
assert.match(java,/Imgproc\.findContours/);
assert.match(java,/Imgproc\.approxPolyDP/);
assert.match(java,/Imgproc\.getPerspectiveTransform/);
assert.match(java,/Imgproc\.warpPerspective/);
assert.ok(java.includes('area<imageArea*.16'),'low-confidence/small page candidates must be rejected');
console.log('Daily report page quadrilateral validation, perspective rectification wiring, and safe fallback tests passed');
