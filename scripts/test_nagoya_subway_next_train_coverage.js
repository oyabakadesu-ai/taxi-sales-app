'use strict';
const assert=require('node:assert/strict');
global.window={};
require('../android/app/src/main/assets/www/nagoya-subway-end-data.generated.js');
require('../android/app/src/main/assets/www/area-subway-stations.generated.js');
require('../android/app/src/main/assets/www/nagoya-subway-arrivals.js');
const inventory=window.TSUBAME_AREA_SUBWAY_STATIONS;
const api=window.TSUBAME_NAGOYA_SUBWAY_ARRIVALS;
assert.ok(inventory&&inventory.lines,'営業圏内地下鉄駅一覧がありません');
assert.ok(api&&api.getNextTrainDirections,'地下鉄方面判定APIがありません');
const expectedLines=['東山線','名城線','名港線','鶴舞線','桜通線','上飯田線'];
for(const line of expectedLines)assert.ok(Array.isArray(inventory.lines[line]),line+'の営業圏内駅一覧がありません');
let stationCount=0,directionCount=0;
for(const line of expectedLines){
 for(const station of inventory.lines[line]){
  stationCount++;
  const directions=api.getNextTrainDirections(station);
  assert.ok(Array.isArray(directions)&&directions.length>0,line+'/'+station.name+'の次発照会方面がありません');
  assert.equal(new Set(directions).size,directions.length,line+'/'+station.name+'に重複方面があります');
  directions.forEach(direction=>{
   assert.ok(typeof direction==='string'&&direction.trim(),line+'/'+station.name+'に空の方面名があります');
   directionCount++;
  });
  if(line==='上飯田線'){
   const expected=station.name==='上飯田'?'平安通方面行き':'犬山・小牧方面行き';
   assert.deepEqual(directions,[expected],station.name+'の上飯田線方向が不正です');
  }else{
   const schedules=api.getSchedules(station);
   assert.ok(schedules.length>0,line+'/'+station.name+'の公式終発表が解決できません');
   assert.ok(schedules.every(schedule=>schedule.line===line),line+'/'+station.name+'に別路線の終発表が混入しています');
   const tableDirections=[...new Set(schedules.flatMap(schedule=>(schedule.trains||[]).map(train=>train.direction).filter(Boolean)))];
   assert.deepEqual(directions,tableDirections,line+'/'+station.name+'の方面一覧と公式表が一致しません');
  }
 }
}
assert.ok(stationCount>0,'営業圏内地下鉄駅が0件です');
console.log('Nagoya subway next-train coverage passed: '+stationCount+' service-area stations / '+directionCount+' directions / 6 lines');
