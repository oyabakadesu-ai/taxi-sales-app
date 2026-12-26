(function(root){
'use strict';
function buildRows(result,openCvGeometry,imageWidth,imageHeight){
 const words=Array.isArray(result?.words)?result.words.filter(w=>w?.text&&w?.bbox&&[w.bbox.x0,w.bbox.x1,w.bbox.y0,w.bbox.y1].every(Number.isFinite)):[];
 const width=Number(imageWidth)||Number(result?.imageWidth)||0;
 const height=Number(imageHeight)||Number(result?.imageHeight)||0;
 const region=openCvGeometry?.tableRegion;
 if(!words.length||!(width>0&&height>0)||!region||![region.x,region.width].every(Number.isFinite)||region.width<=0)return [];
 if(!Array.isArray(openCvGeometry.handwrittenGridBoundaries)||openCvGeometry.handwrittenGridBoundaries.length<30)return [];
 if(typeof root.resolveHandwrittenRowCenters!=='function')return [];
 const grid=root.resolveHandwrittenRowCenters(openCvGeometry,words,width,height);
 if(grid.source!=='opencv_handwritten_grid'||grid.centers?.length!==35||!(grid.step>0))return [];
 const tableLeft=Number(region.x),tableWidth=Number(region.width);
 if(tableLeft<0||tableLeft+tableWidth>1.02||tableWidth<.5)return [];
 // Fare cells are selected relative to the detected table, not the photo edge.
 // 11/27 and 11/28 photos have different margins and widths.
 const amountLeft=tableLeft+tableWidth*.43;
 const cashRight=tableLeft+tableWidth*.55;
 const amountRight=tableLeft+tableWidth*.68;
 const maxDistance=grid.step*height*.65;
 const byRow=Array.from({length:35},()=>[]);
 for(const word of words){
  const cx=(word.bbox.x0+word.bbox.x1)/2,cy=(word.bbox.y0+word.bbox.y1)/2;
  if(cx<amountLeft*width||cx>amountRight*width||!/[0-9０-９]/.test(String(word.text)))continue;
  let nearest=-1,distance=Infinity;
  for(let i=0;i<35;i++){
   const d=Math.abs(cy-grid.centers[i]*height);
   if(d<distance){distance=d;nearest=i;}
  }
  if(nearest>=0&&distance<=maxDistance){
   const column=cx<cashRight*width?'cash':'uncollected';
   byRow[nearest].push({...word,column});
  }
 }
 const rows=[];
 for(let index=0;index<35;index++){
  const sorted=byRow[index].sort((a,b)=>a.bbox.x0-b.bbox.x0),groups=[];
  for(const word of sorted){
   const last=groups[groups.length-1],gap=last?word.bbox.x0-last.right:Infinity;
   if(last&&last.column===word.column&&gap<=width*.015){
    last.parts.push(String(word.text));last.right=Math.max(last.right,word.bbox.x1);
   }else groups.push({column:word.column,parts:[String(word.text)],right:word.bbox.x1});
  }
  const parsed=groups.map(g=>({column:g.column,text:g.parts.join(''),digits:g.parts.join('').normalize('NFKC').replace(/[^0-9]/g,'')}))
   .filter(g=>g.digits.length>=3);
  const candidates=[...new Set(parsed.map(g=>g.digits))];
  if(!candidates.length)continue;
  rows.push({rowNo:index+1,lineNo:String(index+1),rawLine:sorted.map(w=>w.text).join(' '),
   amountCandidates:candidates,amounts:candidates,amountText:candidates.join(' / '),
   cashText:parsed.filter(g=>g.column==='cash').map(g=>g.text).join(''),
   uncollectedText:parsed.filter(g=>g.column==='uncollected').map(g=>g.text).join(''),
   dispatchProvider:'',dispatchStatus:'unconfirmed',dispatchEvidence:[],dispatchCandidates:[],
   readSource:'ppocrv5_table_relative_geometry'});
 }
 return rows;
}
root.TSUBAME_PPOCRV5_ROW_GEOMETRY=Object.freeze({buildRows});
})(typeof window!=='undefined'?window:globalThis);
