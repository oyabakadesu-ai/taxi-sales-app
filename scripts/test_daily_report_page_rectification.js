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
const valid={confidence:.72,corners:[{x:.16,y:.12},{x:.83,y:.18},{x:.88,y:.89},{x:.10,y:.84}]};
assert.equal(validate(valid).valid,true,'perspective trapezoid with four in-frame corners should pass');
for(const corners of [
 [{x:.12,y:.10},{x:.90,y:.17},{x:.84,y:.91},{x:.08,y:.86}],
 [{x:.25,y:.05},{x:.85,y:.25},{x:.75,y:.96},{x:.10,y:.75}],
 [{x:.08,y:.20},{x:.92,y:.10},{x:.95,y:.80},{x:.10,y:.90}]
])assert.equal(validate({confidence:.65,corners}).valid,true,'different page positions and perspective angles should be accepted when geometry is sound');
assert.equal(validate({...valid,confidence:.1}).valid,false,'low-confidence page detections must fall back to the original image');
assert.equal(validate({corners:valid.corners.slice(0,3)}).valid,false,'three corners must be rejected');
assert.equal(validate({corners:[{x:-.1,y:.1},...valid.corners.slice(1)]}).valid,false,'out-of-frame corners must be rejected');
assert.equal(validate({corners:[{x:.40,y:.4},{x:.55,y:.4},{x:.55,y:.55},{x:.4,y:.55}]}).valid,false,'tiny page candidate must be rejected');
assert.equal(validate({corners:[{x:.1,y:.1},{x:.9,y:.9},{x:.1,y:.9},{x:.9,y:.1}]}).valid,false,'crossed/non-convex corners must be rejected');
assert.match(html,/rectifyReportPageWithOpenCV\(file\)/,'photo pipeline must attempt local page rectification');
assert.match(html,/AndroidDocumentAnalysisBridge\.rectifyPage\(base64,callbackId\)/,'native bridge must perform on-device rectification');
assert.match(html,/const analysisInputFile=pageResult\.file\|\|file/,'OCR must use corrected analysis image when available');
assert.match(html,/file,analysisFile,deskewDegrees,deskewStatus,pageStatus,pageEvidence/,'original file and corrected analysis file must remain separately tracked');
assert.match(html,/ctx\.drawImage\(video,0,0,outW,outH\)/,'camera must preserve the full frame for the shared pipeline');

assert.match(html,/function renderReportBatchImageComparisons\(results\)/,'batch review must render the correction comparison locally');
assert.match(html,/renderReportBatchImageComparisons\(results\)/,'each classified photo must receive a comparison preview');
assert.match(html,/reportBatchOriginalImage/,'review must show the original photo');
assert.match(html,/reportBatchCorrectedImage/,'review must show the OCR analysis image');
assert.match(html,/evidence\.corners/,'review must expose detected page corner coordinates');
assert.match(html,/evidence\.confidence/,'review must expose the page detection confidence score');
assert.match(html,/evidence\.reason\|\|evidence\.validationReason/,'review must explain correction failures');
assert.match(html,/createElementNS\('http:\/\/www\.w3\.org\/2000\/svg','polygon'\)/,'review must draw the detected quadrilateral over the original photo');
assert.match(html,/URL\.createObjectURL\(original\)/,'original preview must use a local object URL');
assert.match(html,/URL\.createObjectURL\(analysis\)/,'corrected preview must use a local object URL');

const java=fs.readFileSync('android/app/src/main/java/jp/co/tsubame/taxi/OpenCvPageRectifier.java','utf8');
assert.match(java,/Imgproc\.findContours/);
assert.match(java,/Imgproc\.convexHull/,'broken page-edge contours must be reduced to their outer hull');
assert.match(java,/new int\[\]\{5,11,21\}/,'multiple edge-closing strengths must be evaluated');
assert.match(java,/Imgproc\.approxPolyDP/);
assert.match(java,/Imgproc\.getPerspectiveTransform/);
assert.match(java,/Imgproc\.warpPerspective/);
assert.ok(java.includes('area<imageArea*.16'),'low-confidence/small page candidates must be rejected');
assert.match(java,/evidence\.put\("confidence",Math\.min\(1d,rectangularity\(best\)\)\)/,'reported confidence must be a normalized page-shape score');
console.log('Daily report page quadrilateral validation, perspective rectification wiring, and safe fallback tests passed');
