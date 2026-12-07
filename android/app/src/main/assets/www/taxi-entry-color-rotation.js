// Deterministic daily three-color rotation for Nagoya taxi station entry.
(function(root){
 'use strict';
 const CYCLE=Object.freeze(['赤','緑','青']);
 const ANCHOR_UTC=Date.UTC(2026,0,1);
 const DAY_MS=86400000;
 function getColor(date){
  if(!(date instanceof Date)||!Number.isFinite(date.getTime()))return null;
  const targetUtc=Date.UTC(date.getFullYear(),date.getMonth(),date.getDate());
  const dayIndex=Math.floor((targetUtc-ANCHOR_UTC)/DAY_MS);
  const cycleIndex=((dayIndex%CYCLE.length)+CYCLE.length)%CYCLE.length;
  return {color:CYCLE[cycleIndex],cycleIndex,dayIndex,dateKey:date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0')};
 }
 root.TSUBAME_TAXI_ENTRY_COLOR_ROTATION=Object.freeze({getColor,cycle:CYCLE.slice(),anchorDate:'2026-01-01'});
})(typeof window!=='undefined'?window:globalThis);
