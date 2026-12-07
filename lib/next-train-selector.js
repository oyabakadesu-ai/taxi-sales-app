/* Pure next-train selection logic. Not loaded by the app until data coverage passes. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TSUBAME_NEXT_TRAIN_SELECTOR=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
  'use strict';

  function validInstant(value){
    const n=value instanceof Date?value.getTime():Date.parse(value);
    return Number.isFinite(n)?n:null;
  }

  function selectNextTrains(options){
    const opts=options||{};
    const now=validInstant(opts.now);
    if(now===null)throw new TypeError('now must be a valid date/time');
    const directions=Array.isArray(opts.directions)?opts.directions:[];
    const trains=Array.isArray(opts.trains)?opts.trains:[];
    const complete=opts.complete===true;

    return directions.map(function(direction){
      const routeKey=String(direction.routeKey||'');
      const directionKey=String(direction.direction||'');
      const directionComplete=direction.complete===true || (direction.complete!==false && complete);
      const rows=trains.filter(function(train){
        return String(train.routeKey||'')===routeKey &&
          String(train.direction||'')===directionKey &&
          typeof train.serviceDate==='string' && /^\d{4}-\d{2}-\d{2}$/.test(train.serviceDate);
      }).map(function(train){
        return Object.assign({},train,{_instant:validInstant(train.departureAt)});
      }).filter(function(train){return train._instant!==null;})
       .sort(function(a,b){return a._instant-b._instant;});

      const next=rows.find(function(train){return train._instant>now;});
      if(!next){
        return {routeKey:routeKey,direction:directionKey,status:directionComplete?'ended':'unsupported',
          label:directionComplete?'本日の運行終了':'時刻表未対応'};
      }

      const sameOperatingDay=rows.filter(function(train){
        return train.serviceDate===next.serviceDate;
      });
      const last=sameOperatingDay.reduce(function(max,train){
        return Math.max(max,train._instant);
      },-Infinity);
      const result={
        routeKey:routeKey,
        direction:directionKey,
        status:'next',
        time:String(next.time||''),
        departureAt:next.departureAt,
        serviceDate:next.serviceDate,
        kind:next.kind||'official-departure',
        isLastTrain:sameOperatingDay.length>0 && next._instant===last
      };
      if(next.destination)result.destination=next.destination;
      if(next.sourceUrl)result.sourceUrl=next.sourceUrl;
      return result;
    });
  }

  return {selectNextTrains:selectNextTrains};
});
